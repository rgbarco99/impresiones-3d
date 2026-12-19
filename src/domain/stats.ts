/* Statistics: everything is derived from prints, spools, maintenance and
   shopping; nothing here is stored. Activity figures are scoped to a period
   (by print date); stock, amortization, maintenance and shopping describe the
   situation today. */

import { effectiveHours, isClosed, pricePerGram, printedShare, type PrintCosts, type SpoolStock } from './calc'
import { maintenanceStates } from './maintenance'
import type { DataSet, Filament, FailureCause, IsoDate, Print, PrintStatus, Project } from './types'

export type StatsPeriod = '30' | '90' | 'year' | 'all'
export type BucketSize = 'week' | 'month'

export interface PeriodRange {
  sFrom: IsoDate | null // null: since the first print
  sTo: IsoDate
  sBucket: BucketSize
}

const DAY_MS = 86_400_000
const toDay = (sDate: IsoDate) => Date.parse(`${sDate}T00:00:00Z`)
const isoOf = (iTime: number): IsoDate => new Date(iTime).toISOString().slice(0, 10)
export const addDays = (sDate: IsoDate, iDays: number): IsoDate => isoOf(toDay(sDate) + iDays * DAY_MS)

export function periodRange(sPeriod: StatsPeriod, sToday: IsoDate): PeriodRange {
  if (sPeriod === '30') return { sFrom: addDays(sToday, -29), sTo: sToday, sBucket: 'week' }
  if (sPeriod === '90') return { sFrom: addDays(sToday, -89), sTo: sToday, sBucket: 'week' }
  if (sPeriod === 'year') return { sFrom: `${sToday.slice(0, 4)}-01-01`, sTo: sToday, sBucket: 'month' }
  return { sFrom: null, sTo: sToday, sBucket: 'month' }
}

export const inRange = (sDate: IsoDate, oRange: PeriodRange) => (!oRange.sFrom || sDate >= oRange.sFrom) && sDate <= oRange.sTo

/* ── Buckets (weeks or months) ──────────────────────────────────────── */

export interface Bucket {
  sKey: string
  sLabel: string
  sFrom: IsoDate
  sTo: IsoDate
  fFilament: number
  fElectricity: number
  fAmortization: number
  fTotal: number
  fHours: number
  fGrams: number
  iClosed: number
  iOk: number
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic']

/** Monday of the week of a date. */
const weekStart = (sDate: IsoDate): IsoDate => {
  const iWeekday = (new Date(toDay(sDate)).getUTCDay() + 6) % 7
  return addDays(sDate, -iWeekday)
}

function emptyBuckets(sFrom: IsoDate, sTo: IsoDate, sSize: BucketSize): Bucket[] {
  const aBuckets: Bucket[] = []
  const blank = { fFilament: 0, fElectricity: 0, fAmortization: 0, fTotal: 0, fHours: 0, fGrams: 0, iClosed: 0, iOk: 0 }
  if (sSize === 'month') {
    let iYear = Number(sFrom.slice(0, 4))
    let iMonth = Number(sFrom.slice(5, 7)) - 1
    const sLast = sTo.slice(0, 7)
    const bManyYears = sFrom.slice(0, 4) !== sTo.slice(0, 4)
    for (;;) {
      const sKey = `${iYear}-${String(iMonth + 1).padStart(2, '0')}`
      if (sKey > sLast) break
      const sEnd = isoOf(Date.UTC(iYear, iMonth + 1, 0))
      aBuckets.push({ sKey, sLabel: bManyYears || iMonth === 0 ? `${MONTHS[iMonth]} ${String(iYear).slice(2)}` : MONTHS[iMonth], sFrom: `${sKey}-01`, sTo: sEnd, ...blank })
      iMonth++
      if (iMonth === 12) {
        iMonth = 0
        iYear++
      }
    }
    return aBuckets
  }
  for (let sStart = weekStart(sFrom); sStart <= sTo; sStart = addDays(sStart, 7)) {
    aBuckets.push({ sKey: sStart, sLabel: `${Number(sStart.slice(8, 10))} ${MONTHS[Number(sStart.slice(5, 7)) - 1]}`, sFrom: sStart, sTo: addDays(sStart, 6), ...blank })
  }
  return aBuckets
}

/* ── Summary of a period ────────────────────────────────────────────── */

export interface CountRow {
  sLabel: string
  iCount: number
}

export interface FailureRow {
  sCause: FailureCause | 'Sin causa'
  iCount: number
  fLost: number
}

export interface MaterialRow {
  sMaterial: string
  fGrams: number
  fCost: number
  iClosed: number // closed prints that used the material
  iOk: number
}

export interface ColorRow {
  sColor: string
  sHex?: string
  fGrams: number
}

export interface SpoolRow {
  oFilament: Filament
  fGrams: number
}

export interface PurgeRow {
  oPrint: Print
  fPct: number
  fPurgeG: number
}

export interface RankRow {
  oPrint: Print
  fValue: number
}

export interface ProjectCostRow {
  oProject: Project
  fPerUnit: number
  fTotal: number
  iParts: number
}

export interface PeriodStats {
  oRange: PeriodRange
  aBuckets: Bucket[]
  aClosed: Print[]
  fTotal: number
  fFilament: number
  fElectricity: number
  fAmortization: number
  fHours: number
  fGrams: number
  fWeeklyHours: number
  iClosed: number
  iOk: number
  iFailed: number
  fSuccessRate: number // OK / closed
  fLost: number // cost of failed and cancelled prints
  fAvgPerUnit: number // mean cost per unit of OK prints that are not parts of a piece
  fPurgeAvgPct: number // mean purge share of multicolour prints with a known split
  aByStatus: CountRow[]
  aFailures: FailureRow[]
  aByMaterial: MaterialRow[]
  aByKind: { sKind: 'Un color' | 'Multicolor'; iClosed: number; iOk: number }[]
  aByColor: ColorRow[]
  aBySpool: SpoolRow[]
  aPurge: PurgeRow[]
  aProjects: ProjectCostRow[]
  aTopTime: RankRow[]
  aTopCost: RankRow[]
  aTopGrams: RankRow[]
}

const STATUS_ORDER: PrintStatus[] = ['OK', 'Fallida', 'Cancelada', 'En curso', 'Pendiente']
const NO_SPOOL = 'Sin bobina asignada'

const sortDesc = <T>(aRows: T[], fnValue: (oRow: T) => number) => aRows.sort((oLeft, oRight) => fnValue(oRight) - fnValue(oLeft))

export function periodStats(
  oData: DataSet,
  mCosts: Map<string, PrintCosts>,
  mFilaments: Map<string, Filament>,
  sPeriod: StatsPeriod,
  sToday: IsoDate,
): PeriodStats {
  const oRange = periodRange(sPeriod, sToday)
  const aInRange = oData.prints.filter((oPrint) => inRange(oPrint.date, oRange))
  const aClosed = aInRange.filter(isClosed)
  const costOf = (oPrint: Print) => mCosts.get(oPrint.id)

  // Buckets from the start of the period (or the first print) to today
  const sFirst = aClosed.reduce<IsoDate | null>((sMin, oPrint) => (!sMin || oPrint.date < sMin ? oPrint.date : sMin), null)
  const aBuckets = emptyBuckets(oRange.sFrom ?? sFirst ?? sToday, oRange.sTo, oRange.sBucket)
  const bucketOf = (sDate: IsoDate) => aBuckets.find((oBucket) => sDate >= oBucket.sFrom && sDate <= oBucket.sTo)

  const oStats: PeriodStats = {
    oRange,
    aBuckets,
    aClosed,
    fTotal: 0,
    fFilament: 0,
    fElectricity: 0,
    fAmortization: 0,
    fHours: 0,
    fGrams: 0,
    fWeeklyHours: 0,
    iClosed: aClosed.length,
    iOk: 0,
    iFailed: 0,
    fSuccessRate: 0,
    fLost: 0,
    fAvgPerUnit: 0,
    fPurgeAvgPct: 0,
    aByStatus: [],
    aFailures: [],
    aByMaterial: [],
    aByKind: [],
    aByColor: [],
    aBySpool: [],
    aPurge: [],
    aProjects: [],
    aTopTime: [],
    aTopCost: [],
    aTopGrams: [],
  }

  const mFailures = new Map<FailureRow['sCause'], FailureRow>()
  const mMaterials = new Map<string, MaterialRow>()
  const mColors = new Map<string, ColorRow>()
  const mSpools = new Map<string, SpoolRow>()
  const mKinds = { 'Un color': { iClosed: 0, iOk: 0 }, Multicolor: { iClosed: 0, iOk: 0 } }
  const aUnitCosts: number[] = []
  const aPurgePcts: number[] = []

  for (const oPrint of aClosed) {
    const oCosts = costOf(oPrint)
    if (!oCosts) continue
    const bOk = oPrint.status === 'OK'
    oStats.fTotal += oCosts.fTotal
    oStats.fFilament += oCosts.fFilament
    oStats.fElectricity += oCosts.fElectricity
    oStats.fAmortization += oCosts.fAmortization
    oStats.fHours += oCosts.fHours
    oStats.fGrams += oCosts.fGrams
    if (bOk) oStats.iOk++
    else {
      oStats.iFailed++
      oStats.fLost += oCosts.fTotal
      const sCause = oPrint.failureCause ?? 'Sin causa'
      const oFailure = mFailures.get(sCause) ?? { sCause, iCount: 0, fLost: 0 }
      oFailure.iCount++
      oFailure.fLost += oCosts.fTotal
      mFailures.set(sCause, oFailure)
    }

    const oBucket = bucketOf(oPrint.date)
    if (oBucket) {
      oBucket.fFilament += oCosts.fFilament
      oBucket.fElectricity += oCosts.fElectricity
      oBucket.fAmortization += oCosts.fAmortization
      oBucket.fTotal += oCosts.fTotal
      oBucket.fHours += oCosts.fHours
      oBucket.fGrams += oCosts.fGrams
      oBucket.iClosed++
      if (bOk) oBucket.iOk++
    }

    // Consumption by material, colour and spool (failed prints up to the % reached)
    const fShare = printedShare(oPrint)
    const aMaterialsUsed = new Set<string>()
    for (const oUsage of oPrint.usage) {
      const oFilament = mFilaments.get(oUsage.filamentId)
      const fGrams = oUsage.grams * fShare
      const sMaterial = oFilament?.material || NO_SPOOL
      aMaterialsUsed.add(sMaterial)
      const oMaterial = mMaterials.get(sMaterial) ?? { sMaterial, fGrams: 0, fCost: 0, iClosed: 0, iOk: 0 }
      oMaterial.fGrams += fGrams
      oMaterial.fCost += oFilament ? fGrams * pricePerGram(oFilament) : 0
      mMaterials.set(sMaterial, oMaterial)
      if (!oFilament) continue
      const sColorKey = `${oFilament.color}|${oFilament.colorHex ?? ''}`
      const oColor = mColors.get(sColorKey) ?? { sColor: oFilament.color, sHex: oFilament.colorHex, fGrams: 0 }
      oColor.fGrams += fGrams
      mColors.set(sColorKey, oColor)
      const oSpool = mSpools.get(oFilament.id) ?? { oFilament, fGrams: 0 }
      oSpool.fGrams += fGrams
      mSpools.set(oFilament.id, oSpool)
    }
    for (const sMaterial of aMaterialsUsed) {
      const oMaterial = mMaterials.get(sMaterial)!
      oMaterial.iClosed++
      if (bOk) oMaterial.iOk++
    }
    const oKind = mKinds[oPrint.usage.length > 1 ? 'Multicolor' : 'Un color']
    oKind.iClosed++
    if (bOk) oKind.iOk++

    if (bOk && !oPrint.projectId) aUnitCosts.push(oCosts.fPerUnit)
    const fSliced = (oPrint.modelG ?? 0) + (oPrint.purgeG ?? 0)
    if (oPrint.usage.length > 1 && fSliced > 0 && oPrint.purgeG !== undefined) {
      aPurgePcts.push(oCosts.fPurgePct)
      oStats.aPurge.push({ oPrint, fPct: oCosts.fPurgePct, fPurgeG: oPrint.purgeG * fShare })
    }

    oStats.aTopTime.push({ oPrint, fValue: oCosts.fHours })
    oStats.aTopCost.push({ oPrint, fValue: oCosts.fTotal })
    oStats.aTopGrams.push({ oPrint, fValue: oCosts.fGrams })
  }

  const iDays = Math.max(1, Math.round((toDay(oRange.sTo) - toDay(oRange.sFrom ?? sFirst ?? sToday)) / DAY_MS) + 1)
  oStats.fWeeklyHours = (oStats.fHours / iDays) * 7
  oStats.fSuccessRate = oStats.iClosed > 0 ? oStats.iOk / oStats.iClosed : 0
  oStats.fAvgPerUnit = aUnitCosts.length ? aUnitCosts.reduce((fSum, fValue) => fSum + fValue, 0) / aUnitCosts.length : 0
  oStats.fPurgeAvgPct = aPurgePcts.length ? aPurgePcts.reduce((fSum, fValue) => fSum + fValue, 0) / aPurgePcts.length : 0

  oStats.aByStatus = STATUS_ORDER.map((sStatus) => ({ sLabel: sStatus, iCount: aInRange.filter((oPrint) => oPrint.status === sStatus).length })).filter((oRow) => oRow.iCount > 0)
  oStats.aFailures = sortDesc([...mFailures.values()], (oRow) => oRow.iCount * 1000 + oRow.fLost)
  oStats.aByMaterial = sortDesc([...mMaterials.values()], (oRow) => oRow.fGrams)
  oStats.aByKind = (['Un color', 'Multicolor'] as const).map((sKind) => ({ sKind, ...mKinds[sKind] })).filter((oRow) => oRow.iClosed > 0)
  oStats.aByColor = sortDesc([...mColors.values()], (oRow) => oRow.fGrams)
  oStats.aBySpool = sortDesc([...mSpools.values()], (oRow) => oRow.fGrams)
  sortDesc(oStats.aPurge, (oRow) => oRow.fPct)
  for (const aTop of [oStats.aTopTime, oStats.aTopCost, oStats.aTopGrams]) sortDesc(aTop, (oRow) => oRow.fValue)

  // Pieces in parts with a closed part in the period: total of all their parts / complete pieces
  const aProjectIds = new Set(aClosed.map((oPrint) => oPrint.projectId).filter((sId): sId is string => !!sId))
  oStats.aProjects = sortDesc(
    oData.projects
      .filter((oProject) => aProjectIds.has(oProject.id))
      .map((oProject) => {
        const aParts = oData.prints.filter((oPrint) => oPrint.projectId === oProject.id && isClosed(oPrint))
        const fTotal = aParts.reduce((fSum, oPart) => fSum + (costOf(oPart)?.fTotal ?? 0), 0)
        return { oProject, fTotal, fPerUnit: fTotal / Math.max(1, oProject.units || 1), iParts: aParts.length }
      }),
    (oRow) => oRow.fPerUnit,
  )
  return oStats
}

/* ── Today: stock ───────────────────────────────────────────────────── */

export interface StockRow {
  oFilament: Filament
  oStock: SpoolStock
  fValue: number // remaining grams at the spool's price
  fDailyG: number // grams a day over the last 90 days
  iDaysLeft: number | null // null: no recent use
}

export interface StockStats {
  aRows: StockRow[] // open and unopened spools, the ones running out first on top
  fGrams: number
  fValue: number
  iOpen: number
  iUnopened: number
}

export function stockStats(oData: Pick<DataSet, 'filaments' | 'prints'>, mStock: Map<string, SpoolStock>, sToday: IsoDate, iDays = 90): StockStats {
  const sFrom = addDays(sToday, -iDays)
  const mRecent = new Map<string, number>()
  for (const oPrint of oData.prints) {
    if (!(isClosed(oPrint) || oPrint.status === 'En curso') || oPrint.date <= sFrom || oPrint.date > sToday) continue
    for (const oUsage of oPrint.usage) mRecent.set(oUsage.filamentId, (mRecent.get(oUsage.filamentId) ?? 0) + oUsage.grams * printedShare(oPrint))
  }
  const aRows = oData.filaments
    .filter((oFilament) => oFilament.status !== 'Agotado')
    .map((oFilament): StockRow => {
      const oStock = mStock.get(oFilament.id) ?? { fRemainingG: 0, fRemainingPct: 0, fConsumedG: 0, fSpentG: 0, bEstimated: false, iPrintCount: 0 }
      const fDailyG = (mRecent.get(oFilament.id) ?? 0) / iDays
      return {
        oFilament,
        oStock,
        fValue: oStock.fRemainingG * pricePerGram(oFilament),
        fDailyG,
        iDaysLeft: fDailyG > 0 ? Math.floor(oStock.fRemainingG / fDailyG) : null,
      }
    })
    .sort(
      (oLeft, oRight) =>
        Number(oLeft.oFilament.status === 'Sin abrir') - Number(oRight.oFilament.status === 'Sin abrir') ||
        (oLeft.iDaysLeft ?? Infinity) - (oRight.iDaysLeft ?? Infinity) ||
        oLeft.oStock.fRemainingPct - oRight.oStock.fRemainingPct,
    )
  return {
    aRows,
    fGrams: aRows.reduce((fSum, oRow) => fSum + oRow.oStock.fRemainingG, 0),
    fValue: aRows.reduce((fSum, oRow) => fSum + oRow.fValue, 0),
    iOpen: aRows.filter((oRow) => oRow.oFilament.status !== 'Sin abrir').length,
    iUnopened: aRows.filter((oRow) => oRow.oFilament.status === 'Sin abrir').length,
  }
}

/* ── Today: maintenance and shopping ────────────────────────────────── */

export interface MaintenanceStats {
  iScheduled: number // tasks with an interval
  iOnTime: number // scheduled tasks neither overdue nor never done
  fCompliance: number
  aNext: ReturnType<typeof maintenanceStates> // scheduled tasks, most urgent first
}

export function maintenanceStats(oData: Pick<DataSet, 'maintenance' | 'prints' | 'settings'>, sToday: IsoDate): MaintenanceStats {
  const aScheduled = maintenanceStates(oData, sToday).filter((oState) => oState.sLevel !== 'none')
  const iOnTime = aScheduled.filter((oState) => oState.sLevel === 'ok' || oState.sLevel === 'soon').length
  return { iScheduled: aScheduled.length, iOnTime, fCompliance: aScheduled.length ? iOnTime / aScheduled.length : 0, aNext: aScheduled }
}

export interface ShoppingBlockRow {
  sBlock: string
  fSpent: number
  fPlannedMax: number // max of the bought items that had one
  iBought: number
  iPending: number
}

export interface ShoppingStats {
  fSpent: number
  fPendingMin: number
  fPendingMax: number
  fComparedActual: number // bought items with both a real cost and a maximum
  fComparedMax: number
  aBlocks: ShoppingBlockRow[]
}

export function shoppingStats(oData: Pick<DataSet, 'shopping'>): ShoppingStats {
  const mBlocks = new Map<string, ShoppingBlockRow>()
  const oStats: ShoppingStats = { fSpent: 0, fPendingMin: 0, fPendingMax: 0, fComparedActual: 0, fComparedMax: 0, aBlocks: [] }
  for (const oItem of oData.shopping) {
    const sBlock = oItem.block?.trim() || 'Sin bloque'
    const oBlock = mBlocks.get(sBlock) ?? { sBlock, fSpent: 0, fPlannedMax: 0, iBought: 0, iPending: 0 }
    if (oItem.bought) {
      const fActual = oItem.actualCost ?? 0
      oStats.fSpent += fActual
      oBlock.fSpent += fActual
      oBlock.iBought++
      if (oItem.actualCost !== undefined && oItem.max !== undefined) {
        oStats.fComparedActual += oItem.actualCost
        oStats.fComparedMax += oItem.max
        oBlock.fPlannedMax += oItem.max
      }
    } else {
      oBlock.iPending++
      oStats.fPendingMin += oItem.min ?? oItem.max ?? 0
      oStats.fPendingMax += oItem.max ?? oItem.min ?? 0
    }
    mBlocks.set(sBlock, oBlock)
  }
  oStats.aBlocks = sortDesc([...mBlocks.values()], (oRow) => oRow.fSpent)
  return oStats
}

/** Hours of the closed prints in a range, for quick checks. */
export const hoursIn = (aPrints: Print[], oRange: PeriodRange) =>
  aPrints.filter((oPrint) => isClosed(oPrint) && inRange(oPrint.date, oRange)).reduce((fSum, oPrint) => fSum + effectiveHours(oPrint), 0)
