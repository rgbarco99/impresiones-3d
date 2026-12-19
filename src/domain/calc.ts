/* Derived values: everything here is computed from stored facts, never stored itself
   (the only exception is FrozenRates, captured on purpose when a print is closed). */

import type {
  AmortScenario,
  DataSet,
  Filament,
  FrozenRates,
  IsoDate,
  IsoDateTime,
  Print,
  PrintStatus,
  Project,
  Settings,
  StockAdjustment,
} from './types'
import { runningState } from './running'

/** Built-in scenario: real hours printed so far instead of an estimated lifetime. */
export const ACTUAL_SCENARIO_ID = 'actual'

/** Low-stock threshold for spools flagged "Notificar" without their own value. */
export const DEFAULT_ALERT_THRESHOLD_G = 150

/** Grams the printer purges when a spool is loaded: little, but it adds up. */
export const DEFAULT_PURGE_ON_LOAD_G = 2

/** Statuses that count as machine time (same rule as Notion: no Pending, no In progress). */
export const CLOSED_STATUSES: PrintStatus[] = ['OK', 'Fallida', 'Cancelada']

/** Statuses whose filament is already off the spool (an in-progress print is consuming it). */
const STOCK_STATUSES: PrintStatus[] = ['OK', 'Fallida', 'Cancelada', 'En curso']

/** Today in the device's time zone (a print at 00:30 in Madrid belongs to that day, not to the UTC one). */
export const todayIso = (): IsoDate => {
  const dNow = new Date()
  return new Date(dNow.getTime() - dNow.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

export const isClosed = (oPrint: Pick<Print, 'status'>): boolean => CLOSED_STATUSES.includes(oPrint.status)

/** Entry of a dated history that applies on sDate (latest "from" not after it). */
export function effectiveAt<T extends { from: IsoDate }>(aHistory: T[], sDate: IsoDate = todayIso()): T | undefined {
  return [...aHistory]
    .filter((oEntry) => oEntry.from <= sDate)
    .sort((oLeft, oRight) => oRight.from.localeCompare(oLeft.from))[0]
}

/** Like effectiveAt, but falls back to the oldest entry for dates before the first one. */
function effectiveOrFirst<T extends { from: IsoDate }>(aHistory: T[], sDate: IsoDate): T | undefined {
  return effectiveAt(aHistory, sDate) ?? [...aHistory].sort((oLeft, oRight) => oLeft.from.localeCompare(oRight.from))[0]
}

/* ── Amortization ──────────────────────────────────────────────────── */

/** Printer value plus bought spare parts flagged as printer spares. */
export function amortizationBase(oData: Pick<DataSet, 'settings' | 'shopping'>): number {
  const fSpares = oData.shopping
    .filter((oItem) => oItem.bought && oItem.isPrinterSpare)
    .reduce((fSum, oItem) => fSum + (oItem.actualCost ?? 0), 0)
  return oData.settings.amortization.printerValue + fSpares
}

export function eurPerHour(fBase: number, iLifeHours: number): number {
  return iLifeHours > 0 ? fBase / iLifeHours : 0
}

/** Fraction of the sliced job actually printed: failed and cancelled prints stop at completedPct. */
export function printedShare(oPrint: Pick<Print, 'status' | 'completedPct'>): number {
  if (oPrint.status === 'Fallida' || oPrint.status === 'Cancelada') return (oPrint.completedPct ?? 100) / 100
  return 1
}

/** Machine hours of one print; failed or cancelled prints count up to the % they reached. */
export function effectiveHours(oPrint: Pick<Print, 'status' | 'minutes' | 'completedPct'>): number {
  return (oPrint.minutes / 60) * printedShare(oPrint)
}

/** Hours actually printed, from every closed print registered. */
export function realPrinterHours(aPrints: Pick<Print, 'status' | 'minutes' | 'completedPct'>[]): number {
  return aPrints.filter(isClosed).reduce((fSum, oPrint) => fSum + effectiveHours(oPrint), 0)
}

export interface ResolvedScenario extends AmortScenario {
  bActual: boolean
}

export function actualScenario(oData: Pick<DataSet, 'prints'>): ResolvedScenario {
  return { id: ACTUAL_SCENARIO_ID, name: 'Actual', lifeHours: realPrinterHours(oData.prints), bActual: true }
}

/** Active scenario, including the built-in "Actual" one (life hours = real hours). */
export function resolveActiveScenario(oData: Pick<DataSet, 'settings' | 'prints'>): ResolvedScenario | undefined {
  const oAmort = oData.settings.amortization
  if (oAmort.activeScenarioId === ACTUAL_SCENARIO_ID) return actualScenario(oData)
  const oScenario = oAmort.scenarios.find((oCandidate) => oCandidate.id === oAmort.activeScenarioId) ?? oAmort.scenarios[0]
  return oScenario ? { ...oScenario, bActual: false } : undefined
}

/* ── Print costs ───────────────────────────────────────────────────── */

type CostInputs = Pick<DataSet, 'settings' | 'shopping' | 'prints'>

/** Rates that would be frozen for a print dated sDate if it were closed now. */
export function currentRates(oData: CostInputs, sDate: IsoDate): FrozenRates {
  const oRate = effectiveOrFirst(oData.settings.electricity, sDate)
  const oPower = effectiveOrFirst(oData.settings.power, sDate)
  const oScenario = resolveActiveScenario(oData)
  return {
    eurPerKwh: oRate?.eurPerKwh ?? 0,
    startupKwh: oPower?.startupKwh ?? 0,
    runningKw: oPower?.runningKw ?? 0,
    amortEurPerHour: oScenario ? eurPerHour(amortizationBase(oData), oScenario.lifeHours) : 0,
    amortScenarioId: oScenario?.id ?? '',
  }
}

export const pricePerGram = (oFilament: Pick<Filament, 'price' | 'nominalWeightG'>): number =>
  oFilament.nominalWeightG > 0 ? oFilament.price / oFilament.nominalWeightG : 0

export interface PrintCosts {
  fHours: number
  fGrams: number // filament actually used (prorated for failed prints)
  fPurgePct: number
  fFilament: number
  fElectricity: number
  fAmortization: number
  fTotal: number
  fPerUnit: number
  oRates: FrozenRates
  bFrozen: boolean
  aMissingFilamentIds: string[]
}

export function printCosts(oPrint: Print, oData: CostInputs, mFilaments: Map<string, Filament>): PrintCosts {
  const fShare = printedShare(oPrint)
  const fHours = effectiveHours(oPrint)
  const oRates = oPrint.rates ?? currentRates(oData, oPrint.date)
  const aMissingFilamentIds: string[] = []

  let fFilament = 0
  let fUsageGrams = 0
  for (const oUsage of oPrint.usage) {
    fUsageGrams += oUsage.grams
    const oFilament = mFilaments.get(oUsage.filamentId)
    if (!oFilament) aMissingFilamentIds.push(oUsage.filamentId)
    else fFilament += oUsage.grams * fShare * pricePerGram(oFilament)
  }

  const fSlicedGrams = (oPrint.modelG ?? 0) + (oPrint.purgeG ?? 0)
  // Startup energy is spent whenever the printer runs, even if the print fails
  const fElectricity = oPrint.minutes > 0 ? (oRates.startupKwh + oRates.runningKw * fHours) * oRates.eurPerKwh : 0
  const fAmortization = fHours * oRates.amortEurPerHour
  const fTotal = fFilament + fElectricity + fAmortization

  return {
    fHours,
    fGrams: (fUsageGrams > 0 ? fUsageGrams : fSlicedGrams) * fShare,
    fPurgePct: fSlicedGrams > 0 ? (oPrint.purgeG ?? 0) / fSlicedGrams : 0,
    fFilament,
    fElectricity,
    fAmortization,
    fTotal,
    fPerUnit: fTotal / Math.max(oPrint.units || 1, 1),
    oRates,
    bFrozen: oPrint.rates !== undefined,
    aMissingFilamentIds,
  }
}

/** Closing a print freezes the rates in force, so later setting changes do not rewrite it. */
export function withFrozenRates(oPrint: Print, oData: CostInputs): Print {
  if (!isClosed(oPrint) || oPrint.rates) return oPrint
  return { ...oPrint, rates: currentRates(oData, oPrint.date) }
}

/* ── Spool stock ───────────────────────────────────────────────────── */

const normalize = (sValue: string | undefined): string => (sValue ?? '').trim().toLocaleLowerCase('es')

/** A weighing is a scale reading; a spend (purge) only takes grams away. */
export const isWeighing = (oEntry: Pick<StockAdjustment, 'spentG'>): boolean => oEntry.spentG === undefined

/** True if what happened is later than the weighing (same day: compare creation times). */
function isAfterWeighing(oEvent: { date: IsoDate; createdAt: IsoDateTime }, oWeighing: StockAdjustment): boolean {
  if (oEvent.date !== oWeighing.date) return oEvent.date > oWeighing.date
  return oEvent.createdAt > oWeighing.createdAt
}

/** Grams purged when loading this spool, as set up or by default. */
export const purgeOnLoadG = (oSettings: Pick<Settings, 'purgeOnLoadG'> | undefined): number =>
  oSettings?.purgeOnLoadG ?? DEFAULT_PURGE_ON_LOAD_G

export interface SpoolStock {
  fRemainingG: number
  fRemainingPct: number
  fConsumedG: number
  fSpentG: number // of the consumed grams, those gone outside a print (purges)
  oLastWeighing?: StockAdjustment
  bEstimated: boolean // some consumption comes from an estimated split
  iPrintCount: number
}

export function spoolStock(oFilament: Filament, oData: Pick<DataSet, 'prints' | 'stock'>): SpoolStock {
  const aOwnEntries = oData.stock.filter((oAdjustment) => oAdjustment.filamentId === oFilament.id)
  const oLastWeighing = aOwnEntries
    .filter(isWeighing)
    .sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date) || oRight.createdAt.localeCompare(oLeft.createdAt))[0]

  let fConsumedG = 0
  let bEstimated = false
  let iPrintCount = 0
  for (const oPrint of oData.prints) {
    const oUsage = oPrint.usage.find((oCandidate) => oCandidate.filamentId === oFilament.id)
    if (!oUsage) continue
    iPrintCount++
    if (!STOCK_STATUSES.includes(oPrint.status)) continue
    if (oLastWeighing && !isAfterWeighing(oPrint, oLastWeighing)) continue
    fConsumedG += oUsage.grams * printedShare(oPrint)
    if (oPrint.usageEstimated) bEstimated = true
  }

  /* Grams gone without a print: the purge of each load */
  let fSpentG = 0
  for (const oEntry of aOwnEntries) {
    if (isWeighing(oEntry)) continue
    if (oLastWeighing && !isAfterWeighing(oEntry, oLastWeighing)) continue
    fSpentG += oEntry.spentG ?? 0
  }
  fConsumedG += fSpentG

  const fStartG = oLastWeighing
    ? oLastWeighing.measuredG - oLastWeighing.tareG
    : oFilament.nominalWeightG - (oFilament.usedBeforeG ?? 0)
  const fRemainingG = Math.max(0, fStartG - fConsumedG)
  return {
    fRemainingG,
    fRemainingPct: oFilament.nominalWeightG > 0 ? Math.min(1, fRemainingG / oFilament.nominalWeightG) : 0,
    fConsumedG,
    fSpentG,
    oLastWeighing,
    bEstimated,
    iPrintCount,
  }
}

/** Another unopened spool of the same material and colour is waiting. */
export function hasSpare(oFilament: Filament, aFilaments: Filament[]): boolean {
  return aFilaments.some(
    (oOther) =>
      oOther.id !== oFilament.id &&
      oOther.status === 'Sin abrir' &&
      normalize(oOther.material) === normalize(oFilament.material) &&
      normalize(oOther.color) === normalize(oFilament.color),
  )
}

/* Traffic light for what is left on a spool: red below its alert threshold,
   orange under 40 %, green otherwise. */
export type StockLevel = 'ok' | 'mid' | 'low'
export const STOCK_LEVEL_COLOR: Record<StockLevel, string> = { ok: 'success', mid: 'warning', low: 'error' }
export const MID_STOCK_RATIO = 0.4

export function stockLevel(oFilament: Pick<Filament, 'alertThresholdG'>, oStock: Pick<SpoolStock, 'fRemainingG' | 'fRemainingPct'>): StockLevel {
  if (oStock.fRemainingG < (oFilament.alertThresholdG ?? DEFAULT_ALERT_THRESHOLD_G)) return 'low'
  return oStock.fRemainingPct < MID_STOCK_RATIO ? 'mid' : 'ok'
}

export interface LowStockEntry {
  oFilament: Filament
  oStock: SpoolStock
  fThresholdG: number
}

/** Spools flagged "Notificar", below their threshold and without a spare. */
export function lowStockFilaments(oData: Pick<DataSet, 'filaments' | 'prints' | 'stock'>): LowStockEntry[] {
  return oData.filaments
    .filter((oFilament) => oFilament.notify && oFilament.status !== 'Agotado')
    .map((oFilament) => ({
      oFilament,
      oStock: spoolStock(oFilament, oData),
      fThresholdG: oFilament.alertThresholdG ?? DEFAULT_ALERT_THRESHOLD_G,
    }))
    .filter((oEntry) => oEntry.oStock.fRemainingG < oEntry.fThresholdG && !hasSpare(oEntry.oFilament, oData.filaments))
}

/* ── Prints in several parts ────────────────────────────────────────── */

export interface ProjectSummary {
  aParts: Print[]
  sStatus: PrintStatus
  iDone: number // OK parts
  iOpen: number // pending or in progress
  iFailed: number // failed or cancelled attempts
  fTotal: number
  fFilament: number
  fElectricity: number
  fAmortization: number
  fPerUnit: number // per complete piece
  fHours: number
  fGrams: number
  fLost: number // spent on failed attempts
  sDate: IsoDate | null // latest part
}

/**
 * Print time still ahead: every pending part, what is left of the ones on the
 * printer, and the failed plates that nobody has queued again. A failed attempt
 * with a pending retry counts once, through that retry.
 */
export function remainingMinutes(aParts: Print[], dNow: Date): number {
  let fMinutes = 0
  const mPlates = new Map<string, Print[]>()
  for (const oPart of aParts) {
    if (oPart.status === 'Pendiente') fMinutes += oPart.minutes
    else if (oPart.status === 'En curso') fMinutes += runningState(oPart, dNow).iLeftMinutes ?? oPart.minutes
    // Plates are grouped to tell a retry of the same plate from a second copy of it
    const sKey = oPart.plateIndex ? `placa:${oPart.plateIndex}` : `parte:${oPart.id}`
    mPlates.set(sKey, [...(mPlates.get(sKey) ?? []), oPart])
  }
  for (const aPlate of mPlates.values()) {
    if (aPlate.some((oPart) => oPart.status === 'OK' || oPart.status === 'Pendiente' || oPart.status === 'En curso')) continue
    // Nothing queued for this plate: its last attempt is the one to repeat
    const oLast = [...aPlate].sort((oLeft, oRight) => oLeft.date.localeCompare(oRight.date))[aPlate.length - 1]
    if (oLast) fMinutes += oLast.minutes
  }
  return Math.round(fMinutes)
}

/** Plate order first, then date: the order in which the piece is built. */
export function sortParts(aParts: Print[]): Print[] {
  return [...aParts].sort(
    (oLeft, oRight) =>
      (oLeft.plateIndex ?? Number.MAX_SAFE_INTEGER) - (oRight.plateIndex ?? Number.MAX_SAFE_INTEGER) ||
      oLeft.date.localeCompare(oRight.date) ||
      oLeft.createdAt.localeCompare(oRight.createdAt),
  )
}

/**
 * Status of the whole piece: in progress while any part is running or some are
 * done and others pending; OK when nothing is left open and at least one part
 * came out; failed attempts alone never close it.
 */
/**
 * Complete pieces the parts add up to. Every plate has to bring its copies for each
 * piece, so it is the plate that yields fewest: 4 bases and 4 logos make 4 supports,
 * never 8. Plates printed more than once add up; failed and cancelled parts give nothing.
 */
export function piecesFromParts(aParts: Pick<Print, 'status' | 'units' | 'plateIndex' | 'title'>[]): number {
  const mByPlate = new Map<string, number>()
  for (const oPart of aParts) {
    if (oPart.status === 'Fallida' || oPart.status === 'Cancelada') continue
    const sKey = oPart.plateIndex !== undefined ? `plate:${oPart.plateIndex}` : `title:${oPart.title}`
    mByPlate.set(sKey, (mByPlate.get(sKey) ?? 0) + Math.max(1, oPart.units || 1))
  }
  return mByPlate.size > 0 ? Math.min(...mByPlate.values()) : 0
}

export function projectStatus(aParts: Pick<Print, 'status'>[]): PrintStatus {
  if (aParts.length === 0) return 'Pendiente'
  const iDone = aParts.filter((oPart) => oPart.status === 'OK').length
  const iOpen = aParts.filter((oPart) => oPart.status === 'Pendiente' || oPart.status === 'En curso').length
  if (aParts.some((oPart) => oPart.status === 'En curso')) return 'En curso'
  if (iOpen > 0) return iDone > 0 ? 'En curso' : 'Pendiente'
  if (iDone > 0) return 'OK'
  return aParts.some((oPart) => oPart.status === 'Fallida') ? 'Fallida' : 'Cancelada'
}

export function projectSummary(oProject: Pick<Project, 'id' | 'units'>, aPrints: Print[], mCosts: Map<string, PrintCosts>): ProjectSummary {
  const aParts = sortParts(aPrints.filter((oPrint) => oPrint.projectId === oProject.id))
  const oSummary: ProjectSummary = {
    aParts,
    sStatus: projectStatus(aParts),
    iDone: 0,
    iOpen: 0,
    iFailed: 0,
    fTotal: 0,
    fFilament: 0,
    fElectricity: 0,
    fAmortization: 0,
    fPerUnit: 0,
    fHours: 0,
    fGrams: 0,
    fLost: 0,
    sDate: null,
  }
  for (const oPart of aParts) {
    const oCosts = mCosts.get(oPart.id)
    if (oPart.status === 'OK') oSummary.iDone++
    else if (oPart.status === 'Fallida' || oPart.status === 'Cancelada') oSummary.iFailed++
    else oSummary.iOpen++
    if (!oSummary.sDate || oPart.date > oSummary.sDate) oSummary.sDate = oPart.date
    if (!oCosts) continue
    oSummary.fTotal += oCosts.fTotal
    oSummary.fFilament += oCosts.fFilament
    oSummary.fElectricity += oCosts.fElectricity
    oSummary.fAmortization += oCosts.fAmortization
    oSummary.fHours += oCosts.fHours
    oSummary.fGrams += oCosts.fGrams
    if (oPart.status === 'Fallida' || oPart.status === 'Cancelada') oSummary.fLost += oCosts.fTotal
  }
  oSummary.fPerUnit = oSummary.fTotal / Math.max(1, oProject.units || 1)
  return oSummary
}
