/* Sale prices, priced the way small print shops do it:
     price = (real costs + your hands-on time + printer time) / (1 − commission − margin)
   A cost basis per unit (real, from a print or piece, or estimated, from a
   sliced .3mf or typed by hand) becomes one price per customer tier. Each tier
   decides which costs are passed on, how much of your hourly rate is charged,
   whether printer time is charged, the margin kept on the price, a platform
   commission, a minimum per order and how to round. Work that happens once per
   order (preparing it, packing and handing it over) is a separate order fee. */

import { currentRates, isClosed, pricePerGram, type PrintCosts } from './calc'
import { bestSpool } from './colors'
import type { DataSet, Filament, IsoDate, PlateFilament, Print, Settings } from './types'

export type CircleKey = 'family' | 'friend' | 'customer' | 'platform'

/* «Amigo de un amigo» (T3) was retired on 12/12/2026: Familia moved up to T2 with
   Amigo's old rule and Amigo to T3 with its rule. Records saved before keep the old key. */
const RETIRED_CIRCLES: Record<string, CircleKey> = { friendOfFriend: 'friend' }
/** A tier key as it is now: retired keys become the tier that took their rule. */
export const currentCircle = (sKey: string): CircleKey => RETIRED_CIRCLES[sKey] ?? (sKey as CircleKey)

export interface PricingCircle {
  key: CircleKey
  name: string // private name (Familia, Amigo…)
  publicName: string // short name (T1, T2…)
  shareKey?: string // legacy: address of the old public price lists
  electricity: boolean
  amortization: boolean
  failures: boolean // surcharge for the failure rate of the recent period
  packaging: boolean // packing materials, once per order
  laborPct: number // share of your hourly rate charged for hands-on time (0–100)
  machine: boolean // the printer's extra per busy hour, on top of its amortization
  marginPct: number // share of the price kept as profit
  commissionPct: number // share of the price kept by a platform
  minOrder: number // minimum for a whole order
  rounding: number // round prices up to this step (0 = cents)
}

/** Minutes of hands-on work that do not depend on the piece. */
export interface HandMinutes {
  order: number // per order: slicing, checking files, talking to the customer
  plate: number // per plate: removing the parts, cleaning and changing the plate
  piece: number // per piece: supports, brim, cleaning
  delivery: number // per order: packing and handing over
}

export interface PricingSettings {
  version: 3
  laborRate: number // € per hour of your hands-on time, what a stranger pays for it
  machineRate: number // € per printer hour charged on top of its amortization (shown together as «Impresora»)
  packagingCost: number // € per order
  failureWindowDays: number
  minutes: HandMinutes
  circles: PricingCircle[]
}

export const DEFAULT_PRICING: PricingSettings = {
  version: 3,
  laborRate: 15,
  machineRate: 0.2,
  packagingCost: 0.5,
  failureWindowDays: 90,
  minutes: { order: 10, plate: 5, piece: 3, delivery: 5 },
  circles: [
    { key: 'family', name: 'Familia', publicName: 'T2', electricity: true, amortization: true, failures: false, packaging: false, laborPct: 40, machine: false, marginPct: 0, commissionPct: 0, minOrder: 0, rounding: 0.5 },
    { key: 'friend', name: 'Amigo', publicName: 'T3', electricity: true, amortization: true, failures: true, packaging: false, laborPct: 70, machine: true, marginPct: 10, commissionPct: 0, minOrder: 5, rounding: 0.5 },
    { key: 'customer', name: 'Cliente', publicName: 'T4', electricity: true, amortization: true, failures: true, packaging: true, laborPct: 100, machine: true, marginPct: 25, commissionPct: 0, minOrder: 10, rounding: 1 },
    { key: 'platform', name: 'Tienda o plataforma', publicName: 'T5', electricity: true, amortization: true, failures: true, packaging: true, laborPct: 100, machine: true, marginPct: 25, commissionPct: 12, minOrder: 12, rounding: 1 },
  ],
}

/** Highest margin + commission allowed: the price divides by what is left. */
export const MAX_SHARE = 0.9

/**
 * Pricing rules in force: the saved ones, completed with the defaults. Rules
 * saved before version 2 used another formula: only their names are kept.
 */
export function pricingOf(oSettings: Pick<Settings, 'pricing'>): PricingSettings {
  const oSaved = oSettings.pricing as Partial<PricingSettings> | undefined
  if (!oSaved) return structuredClone(DEFAULT_PRICING)
  if ((oSaved.version as number) !== 2 && oSaved.version !== 3) {
    return {
      ...structuredClone(DEFAULT_PRICING),
      circles: DEFAULT_PRICING.circles.map((oDefault) => {
        const oOld = oSaved.circles?.find((oCircle) => oCircle.key === oDefault.key)
        return { ...oDefault, ...(oOld ? { name: oOld.name || oDefault.name, publicName: oOld.publicName || oDefault.publicName } : {}) }
      }),
    }
  }
  // Version 2 had five tiers: Familia takes Amigo's rule, Amigo takes Amigo de un amigo's
  const aSaved = (oSaved.version as number) === 2 ? shiftedCircles(oSaved.circles ?? []) : (oSaved.circles ?? [])
  return {
    ...structuredClone(DEFAULT_PRICING),
    ...oSaved,
    version: 3,
    minutes: { ...DEFAULT_PRICING.minutes, ...oSaved.minutes },
    circles: DEFAULT_PRICING.circles.map((oDefault) => ({ ...oDefault, ...aSaved.find((oCircle) => oCircle.key === oDefault.key) })),
  }
}

function shiftedCircles(aOld: PricingCircle[]): PricingCircle[] {
  const oRuleOf = (sKey: string) => aOld.find((oCircle) => (oCircle.key as string) === sKey)
  const aShifted: PricingCircle[] = []
  const oFriend = oRuleOf('friend')
  const oFriendOfFriend = oRuleOf('friendOfFriend')
  if (oFriend) aShifted.push({ ...oFriend, key: 'family', name: 'Familia', publicName: 'T2' })
  if (oFriendOfFriend) aShifted.push({ ...oFriendOfFriend, key: 'friend', name: 'Amigo', publicName: 'T3' })
  return [...aShifted, ...aOld.filter((oCircle) => oCircle.key === 'customer' || oCircle.key === 'platform')]
}

/* ── Cost basis ─────────────────────────────────────────────────────── */

/** Cost of one unit before any rule. */
export interface CostBasis {
  fFilament: number
  fElectricity: number
  fAmortization: number
  fMinutes: number // machine time per unit
  fGrams: number
  fPlates?: number // plates per unit (plate changes); missing in old quotes = one per unit
  bFailuresIncluded: boolean // a piece in parts already carries its own failed attempts
  bEstimated: boolean // from a slicing or typed values, not from a finished print
  iOpenParts?: number // piece in progress: parts not printed yet, counted with their sliced time and grams
}

const perUnit = (oCosts: Pick<PrintCosts, 'fFilament' | 'fElectricity' | 'fAmortization' | 'fHours' | 'fGrams'>, iUnits: number) => {
  const iDivisor = Math.max(1, iUnits)
  return {
    fFilament: oCosts.fFilament / iDivisor,
    fElectricity: oCosts.fElectricity / iDivisor,
    fAmortization: oCosts.fAmortization / iDivisor,
    fMinutes: (oCosts.fHours * 60) / iDivisor,
    fGrams: oCosts.fGrams / iDivisor,
  }
}

/** A print: its real cost once closed; still to print (pending or running), what its slicing says. */
export function basisFromPrint(oPrint: Print, oCosts: PrintCosts): CostBasis {
  return { ...perUnit(oCosts, oPrint.units), fPlates: 1 / Math.max(1, oPrint.units || 1), bFailuresIncluded: false, bEstimated: !isClosed(oPrint) }
}

/**
 * Piece in parts: every closed part, failed attempts included, plus the parts still
 * to print (pending or running) with their sliced time, grams and proposed spools,
 * over the complete pieces. With parts still to print it is an estimate.
 */
export function basisFromProject(sProjectId: string, iPieces: number, aPrints: Print[], mCosts: Map<string, PrintCosts>): CostBasis {
  const oSum = { fFilament: 0, fElectricity: 0, fAmortization: 0, fHours: 0, fGrams: 0 }
  let iPlates = 0
  let iOpen = 0
  for (const oPrint of aPrints) {
    if (oPrint.projectId !== sProjectId) continue
    if (!isClosed(oPrint)) iOpen++
    iPlates++ // failed attempts also took a plate change
    const oCosts = mCosts.get(oPrint.id)
    if (!oCosts) continue
    oSum.fFilament += oCosts.fFilament
    oSum.fElectricity += oCosts.fElectricity
    oSum.fAmortization += oCosts.fAmortization
    oSum.fHours += oCosts.fHours
    oSum.fGrams += oCosts.fGrams
  }
  return { ...perUnit(oSum, iPieces), fPlates: iPlates / Math.max(1, iPieces), bFailuresIncluded: true, bEstimated: iOpen > 0, ...(iOpen ? { iOpenParts: iOpen } : {}) }
}

/** Average price per gram of the spools of a material type (PLA, PETG…), or of all spools. */
export function averagePricePerGram(aFilaments: Filament[], sType?: string): number {
  const sWanted = (sType ?? '').toLowerCase()
  const aPriced = aFilaments.filter((oFilament) => oFilament.price > 0 && oFilament.nominalWeightG > 0)
  const aMatching = sWanted ? aPriced.filter((oFilament) => oFilament.material.toLowerCase().includes(sWanted)) : []
  const aPool = aMatching.length ? aMatching : aPriced
  if (aPool.length === 0) return 0.02 // 20 €/kg when no spool has a price
  return aPool.reduce((fSum, oFilament) => fSum + pricePerGram(oFilament), 0) / aPool.length
}

export interface EstimatedPlate {
  minutes: number
  filaments: Pick<PlateFilament, 'slot' | 'type' | 'colorHex' | 'grams'>[]
}

/**
 * Plates of a sliced file: each filament priced with the spool it would use
 * (same choice as when registering the print), or the average of its
 * material; electricity and amortization at today's rates, start-up per plate.
 */
export function basisFromPlates(aPlates: EstimatedPlate[], iUnits: number, oData: Pick<DataSet, 'settings' | 'shopping' | 'prints' | 'filaments'>, sToday: IsoDate): CostBasis {
  const oRates = currentRates(oData, sToday)
  const oSum = { fFilament: 0, fElectricity: 0, fAmortization: 0, fHours: 0, fGrams: 0 }
  for (const oPlate of aPlates) {
    let fAll = 0
    for (const oSliced of oPlate.filaments) {
      if (!(oSliced.grams > 0)) continue
      fAll += oSliced.grams
      // Spool of the same material and closest colour; without one, the average price of the material
      const sBase = oSliced.type.toUpperCase().split(/[\s-]/)[0]
      const bHasMaterial = oData.filaments.some((oFilament) => oFilament.status !== 'Agotado' && oFilament.material.toUpperCase().startsWith(sBase))
      const oSpool = bHasMaterial ? bestSpool(oSliced, oData.filaments) : undefined
      const fPerGram = oSpool && pricePerGram(oSpool) > 0 ? pricePerGram(oSpool) : averagePricePerGram(oData.filaments, sBase)
      oSum.fFilament += oSliced.grams * fPerGram
    }
    const fHours = oPlate.minutes / 60
    oSum.fHours += fHours
    oSum.fGrams += fAll
    oSum.fElectricity += oPlate.minutes > 0 ? (oRates.startupKwh + oRates.runningKw * fHours) * oRates.eurPerKwh : 0
    oSum.fAmortization += fHours * oRates.amortEurPerHour
  }
  return { ...perUnit(oSum, iUnits), fPlates: aPlates.length / Math.max(1, iUnits), bFailuresIncluded: false, bEstimated: true }
}

/** Typed by hand: grams at a price per kilo, machine time and number of plates (start-ups). */
export function basisFromManual(
  oManual: { fGrams: number; fPricePerKg: number; fMinutes: number; iPlates: number },
  iUnits: number,
  oData: Pick<DataSet, 'settings' | 'shopping' | 'prints'>,
  sToday: IsoDate,
): CostBasis {
  const oRates = currentRates(oData, sToday)
  const fHours = Math.max(0, oManual.fMinutes) / 60
  const iPlates = Math.max(oManual.fMinutes > 0 ? 1 : 0, oManual.iPlates)
  return {
    ...perUnit(
      {
        fFilament: (Math.max(0, oManual.fGrams) * Math.max(0, oManual.fPricePerKg)) / 1000,
        fElectricity: (oRates.startupKwh * iPlates + oRates.runningKw * fHours) * oRates.eurPerKwh,
        fAmortization: fHours * oRates.amortEurPerHour,
        fHours,
        fGrams: Math.max(0, oManual.fGrams),
      },
      iUnits,
    ),
    fPlates: iPlates / Math.max(1, iUnits),
    bFailuresIncluded: false,
    bEstimated: true,
  }
}

/**
 * Commission with a fixed price («Por encargo»): nothing is printed yet, so it
 * carries no filament, electricity or printer; only the hands-on time counts.
 */
export const commissionBasis = (): CostBasis => ({
  fFilament: 0,
  fElectricity: 0,
  fAmortization: 0,
  fMinutes: 0,
  fGrams: 0,
  fPlates: 0,
  bFailuresIncluded: true,
  bEstimated: true,
})

/* ── Failure surcharge ──────────────────────────────────────────────── */

/** Cost of failed and cancelled prints over the cost of the correct ones, in the window. */
export function failureRate(aPrints: Print[], mCosts: Map<string, PrintCosts>, sToday: IsoDate, iDays: number): { fRate: number; iFailed: number; iOk: number } {
  const sFrom = new Date(Date.parse(`${sToday}T00:00:00Z`) - iDays * 86_400_000).toISOString().slice(0, 10)
  let fFailed = 0
  let fOk = 0
  let iFailed = 0
  let iOk = 0
  for (const oPrint of aPrints) {
    if (!isClosed(oPrint) || oPrint.date <= sFrom || oPrint.date > sToday) continue
    const fTotal = mCosts.get(oPrint.id)?.fTotal ?? 0
    if (oPrint.status === 'OK') {
      fOk += fTotal
      iOk++
    } else {
      fFailed += fTotal
      iFailed++
    }
  }
  return { fRate: fOk > 0 ? fFailed / fOk : 0, iFailed, iOk }
}

/* ── Price per tier ─────────────────────────────────────────────────── */

export type PriceLineKey = 'filament' | 'electricity' | 'printer' | 'failures' | 'labor' | 'orderLabor' | 'packaging'

export interface PriceLine {
  sKey: PriceLineKey
  sLabel: string
  fValue: number // € passed on (per unit or per order)
  sDetail?: string // how it was worked out
}

export interface QuoteInput {
  oBasis: CostBasis
  iUnits: number // units of the order
  fHandMinutes: number // extra hands-on minutes per unit for this piece (assembly, gluing, painting)
  fFailureRate: number
}

/** What a tier charges, split into what is paid per unit and once per order. */
export interface CircleQuote {
  oCircle: PricingCircle
  aUnitLines: PriceLine[]
  fUnitBase: number // per unit, before margin and commission
  fSuggested: number // unit price by the rule
  fPrice: number // unit price in force (the rule or a typed one)
  aOrderLines: PriceLine[]
  fOrderBase: number
  fFee: number // order fee (preparation and delivery), raised to reach the minimum
  fTopUp: number // part of the fee that only reaches the minimum order
  iUnits: number
  fTotal: number // units × price + fee
  fCommission: number // on the total
  fUnitRealCost: number // filament, electricity, amortization and expected failures
  fOrderRealCost: number // packing materials
  fRealCost: number // order total
  fProfit: number // total − commission − real cost
  fMarginPct: number // profit / total
  fHandHours: number // your hands-on time for the order
  fHourly: number // profit per hands-on hour (0 without hands-on time)
  fMachineHours: number
  bAtMinimum: boolean
}

export const roundUp = (fValue: number, fStep: number): number => {
  if (fValue <= 0) return 0
  if (fStep <= 0) return Math.ceil(fValue * 100 - 1e-6) / 100
  return Math.round(Math.ceil(fValue / fStep - 1e-6) * fStep * 100) / 100
}

const sMin = (fMinutes: number) => `${Math.round(fMinutes * 10) / 10} min`.replace('.', ',')
const sHours = (fMinutes: number) => {
  const iMinutes = Math.round(fMinutes)
  return iMinutes >= 60 ? `${Math.floor(iMinutes / 60)} h ${String(iMinutes % 60).padStart(2, '0')} min` : `${iMinutes} min`
}
const sEur = (fValue: number) => `${(Math.round(fValue * 100) / 100).toFixed(2).replace('.', ',')} €`
const divisorOf = (oCircle: PricingCircle) => 1 - Math.min(MAX_SHARE, Math.max(0, (oCircle.commissionPct + oCircle.marginPct) / 100))

/** Hands-on minutes per unit: the piece itself, its share of plate changes and the extra work of this piece. */
export function unitHandMinutes(oBasis: CostBasis, fExtra: number, oMinutes: HandMinutes): number {
  return oMinutes.piece + oMinutes.plate * (oBasis.fPlates ?? 1) + Math.max(0, fExtra)
}
export const orderHandMinutes = (oMinutes: HandMinutes): number => oMinutes.order + oMinutes.delivery

/** Unit part of a tier's price: costs passed on, your time and the printer, before margin and commission. */
export function unitLines(oCircle: PricingCircle, oInput: Omit<QuoteInput, 'iUnits'>, oRules: Pick<PricingSettings, 'laborRate' | 'machineRate' | 'minutes'>): PriceLine[] {
  const { oBasis } = oInput
  const fMachineCost = oBasis.fFilament + oBasis.fElectricity + oBasis.fAmortization
  const fFailures = oBasis.bFailuresIncluded ? 0 : fMachineCost * oInput.fFailureRate
  const aLines: PriceLine[] = [{ sKey: 'filament', sLabel: 'Filamento', fValue: oBasis.fFilament, sDetail: `${Math.round(oBasis.fGrams * 10) / 10} g`.replace('.', ',') }]
  if (oCircle.electricity) aLines.push({ sKey: 'electricity', sLabel: 'Luz', fValue: oBasis.fElectricity })
  // Printer: its amortization (a cost) plus, in the tiers that pay it, an extra per hour it is busy
  const fAmortization = oCircle.amortization ? oBasis.fAmortization : 0
  const fBusy = oCircle.machine && oRules.machineRate > 0 ? (oBasis.fMinutes / 60) * oRules.machineRate : 0
  if (fAmortization > 0 || fBusy > 0) {
    const aParts = [fAmortization > 0 ? `amortización ${sEur(fAmortization)}` : '', fBusy > 0 ? `${sEur(oRules.machineRate)}/h extra` : ''].filter(Boolean)
    aLines.push({ sKey: 'printer', sLabel: 'Impresora', fValue: fAmortization + fBusy, sDetail: `${sHours(oBasis.fMinutes)}: ${aParts.join(' + ')}` })
  }
  if (oCircle.failures && fFailures > 0) aLines.push({ sKey: 'failures', sLabel: 'Fallos esperados', fValue: fFailures, sDetail: `${Math.round(oInput.fFailureRate * 1000) / 10} %`.replace('.', ',') })
  const fMinutes = unitHandMinutes(oBasis, oInput.fHandMinutes, oRules.minutes)
  if (oCircle.laborPct > 0 && fMinutes > 0) {
    const fRate = (oRules.laborRate * oCircle.laborPct) / 100
    aLines.push({ sKey: 'labor', sLabel: 'Tu tiempo', fValue: (fMinutes / 60) * fRate, sDetail: `${sMin(fMinutes)} a ${sEur(fRate)}/h` })
  }
  return aLines
}

/** Order part: preparing, packing and handing over, and the packing materials. Same for any piece. */
export function orderLines(oCircle: PricingCircle, oRules: Pick<PricingSettings, 'laborRate' | 'packagingCost' | 'minutes'>): PriceLine[] {
  const aLines: PriceLine[] = []
  const fMinutes = orderHandMinutes(oRules.minutes)
  if (oCircle.laborPct > 0 && fMinutes > 0) {
    const fRate = (oRules.laborRate * oCircle.laborPct) / 100
    aLines.push({ sKey: 'orderLabor', sLabel: 'Preparar y entregar', fValue: (fMinutes / 60) * fRate, sDetail: `${sMin(fMinutes)} a ${sEur(fRate)}/h` })
  }
  if (oCircle.packaging && oRules.packagingCost > 0) aLines.push({ sKey: 'packaging', sLabel: 'Embalaje', fValue: oRules.packagingCost })
  return aLines
}

/** Order fee of a tier on its own (for carts and sales): preparation, delivery and packing after margin and commission. */
export function orderFee(oCircle: PricingCircle, oRules: Pick<PricingSettings, 'laborRate' | 'packagingCost' | 'minutes'>): number {
  const fBase = orderLines(oCircle, oRules).reduce((fSum, oLine) => fSum + oLine.fValue, 0)
  return roundUp(fBase / divisorOf(oCircle), oCircle.rounding)
}

/** Order fee raised so the order reaches the tier's minimum. */
export function feeWithMinimum(oCircle: PricingCircle, fGoods: number, fFee: number): { fFee: number; fTopUp: number } {
  const fTopUp = Math.max(0, Math.round((oCircle.minOrder - fGoods - fFee) * 100) / 100)
  return { fFee: fFee + fTopUp, fTopUp }
}

export function quoteCircle(oCircle: PricingCircle, oInput: QuoteInput, oRules: PricingSettings, fFixedPrice?: number): CircleQuote {
  const { oBasis } = oInput
  const iUnits = Math.max(1, Math.round(oInput.iUnits || 1))
  const fDivisor = divisorOf(oCircle)
  const aUnitLines = unitLines(oCircle, oInput, oRules)
  const fUnitBase = aUnitLines.reduce((fSum, oLine) => fSum + oLine.fValue, 0)
  const fSuggested = roundUp(fUnitBase / fDivisor, oCircle.rounding)
  const fPrice = fFixedPrice !== undefined && Number.isFinite(fFixedPrice) && fFixedPrice >= 0 ? fFixedPrice : fSuggested
  const aOrderLines = orderLines(oCircle, oRules)
  const fOrderBase = aOrderLines.reduce((fSum, oLine) => fSum + oLine.fValue, 0)
  const { fFee, fTopUp } = feeWithMinimum(oCircle, fPrice * iUnits, roundUp(fOrderBase / fDivisor, oCircle.rounding))
  const fTotal = Math.round((fPrice * iUnits + fFee) * 100) / 100

  const fMachineCost = oBasis.fFilament + oBasis.fElectricity + oBasis.fAmortization
  const fUnitRealCost = fMachineCost + (oBasis.bFailuresIncluded ? 0 : fMachineCost * oInput.fFailureRate)
  const fOrderRealCost = oCircle.packaging ? oRules.packagingCost : 0
  const fRealCost = fUnitRealCost * iUnits + fOrderRealCost
  const fCommission = fTotal * Math.min(MAX_SHARE, Math.max(0, oCircle.commissionPct / 100))
  const fProfit = fTotal - fCommission - fRealCost
  const fHandHours = (unitHandMinutes(oBasis, oInput.fHandMinutes, oRules.minutes) * iUnits + orderHandMinutes(oRules.minutes)) / 60
  return {
    oCircle,
    aUnitLines,
    fUnitBase,
    fSuggested,
    fPrice,
    aOrderLines,
    fOrderBase,
    fFee,
    fTopUp,
    iUnits,
    fTotal,
    fCommission,
    fUnitRealCost,
    fOrderRealCost,
    fRealCost,
    fProfit,
    fMarginPct: fTotal > 0 ? fProfit / fTotal : 0,
    fHandHours,
    fHourly: fHandHours > 0 ? fProfit / fHandHours : 0,
    fMachineHours: (oBasis.fMinutes * iUnits) / 60,
    bAtMinimum: fTopUp > 0,
  }
}

export const quoteAll = (oRules: PricingSettings, oInput: QuoteInput): CircleQuote[] => oRules.circles.map((oCircle) => quoteCircle(oCircle, oInput, oRules))

/** "T3 · Amigo de un amigo": the tier as seen in the app. */
export const tierLabel = (oCircle: Pick<PricingCircle, 'name' | 'publicName'>): string =>
  oCircle.publicName && oCircle.publicName !== oCircle.name ? `${oCircle.publicName} · ${oCircle.name}` : oCircle.name

/** Saved inputs of a quote, enough to price it again with the rules in force. */
export interface PricedItem {
  basis: CostBasis
  units: number
  handMinutes: number
  failureRate: number
  prices?: Partial<Record<CircleKey, number>> // per unit, fixed by hand
}

export interface TierPrice {
  oCircle: PricingCircle
  fSuggested: number
  bFixed: boolean // price typed by hand
  oQuote: CircleQuote // with the price in force
}

export function tierPrices(oItem: PricedItem, oRules: PricingSettings): TierPrice[] {
  const oInput: QuoteInput = { oBasis: oItem.basis, iUnits: oItem.units, fHandMinutes: oItem.handMinutes || 0, fFailureRate: oItem.failureRate }
  return oRules.circles.map((oCircle) => {
    const fFixed = oItem.prices?.[oCircle.key]
    const bFixed = fFixed !== undefined && Number.isFinite(fFixed)
    const oQuote = quoteCircle(oCircle, oInput, oRules, bFixed ? fFixed : undefined)
    return { oCircle, fSuggested: oQuote.fSuggested, bFixed, oQuote }
  })
}

/** Random part of an address or code: hard to guess. */
export function newShareKey(iLength = 6): string {
  const aBytes = crypto.getRandomValues(new Uint8Array(iLength))
  return Array.from(aBytes, (iByte) => (iByte % 36).toString(36)).join('')
}
