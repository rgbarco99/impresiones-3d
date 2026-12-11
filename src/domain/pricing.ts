/* Sale prices. A cost basis per unit (real, from a print or piece, or
   estimated, from a sliced .3mf or typed by hand) becomes one suggested price
   per customer circle: each circle decides which costs are passed on, the
   margin, a platform commission, a minimum and how to round. */

import { currentRates, isClosed, pricePerGram, type PrintCosts } from './calc'
import { bestSpool } from './colors'
import type { DataSet, Filament, IsoDate, PlateFilament, Print, Settings } from './types'

export type CircleKey = 'family' | 'friend' | 'friendOfFriend' | 'customer' | 'platform'

export interface PricingCircle {
  key: CircleKey
  name: string // private name (Familia, Amigo…)
  publicName: string // what shared price lists show (T1, T2…)
  shareKey?: string // random part of the shared price list address, created on first publish
  electricity: boolean
  amortization: boolean
  failures: boolean // surcharge for the failure rate of the recent period
  finishing: boolean // finishing / painting hours at the hourly rate
  packaging: boolean
  marginPct: number // on the cost passed on
  commissionPct: number // share of the final price kept by a platform
  minPrice: number // per unit
  rounding: number // round up to this step (0 = cents)
}

export interface PricingSettings {
  finishingRate: number // € per hour of finishing or painting
  packagingCost: number // € per unit
  failureWindowDays: number
  circles: PricingCircle[]
}

export const DEFAULT_PRICING: PricingSettings = {
  finishingRate: 8,
  packagingCost: 0.5,
  failureWindowDays: 90,
  circles: [
    { key: 'family', name: 'Familia', publicName: 'T1', electricity: false, amortization: false, failures: false, finishing: false, packaging: false, marginPct: 0, commissionPct: 0, minPrice: 0, rounding: 0.1 },
    { key: 'friend', name: 'Amigo', publicName: 'T2', electricity: true, amortization: true, failures: false, finishing: false, packaging: false, marginPct: 0, commissionPct: 0, minPrice: 0, rounding: 0.5 },
    { key: 'friendOfFriend', name: 'Amigo de un amigo', publicName: 'T3', electricity: true, amortization: true, failures: true, finishing: true, packaging: false, marginPct: 30, commissionPct: 0, minPrice: 2, rounding: 0.5 },
    { key: 'customer', name: 'Cliente', publicName: 'T4', electricity: true, amortization: true, failures: true, finishing: true, packaging: true, marginPct: 60, commissionPct: 0, minPrice: 5, rounding: 1 },
    { key: 'platform', name: 'Tienda o plataforma', publicName: 'T5', electricity: true, amortization: true, failures: true, finishing: true, packaging: true, marginPct: 60, commissionPct: 12, minPrice: 6, rounding: 1 },
  ],
}

/** Pricing rules in force: the saved ones, completed with the defaults for anything missing. */
export function pricingOf(oSettings: Pick<Settings, 'pricing'>): PricingSettings {
  const oSaved = oSettings.pricing
  if (!oSaved) return structuredClone(DEFAULT_PRICING)
  return {
    ...DEFAULT_PRICING,
    ...oSaved,
    circles: DEFAULT_PRICING.circles.map((oDefault) => ({ ...oDefault, ...oSaved.circles?.find((oCircle) => oCircle.key === oDefault.key) })),
  }
}

/* ── Cost basis ─────────────────────────────────────────────────────── */

/** Cost of one unit before any rule. */
export interface CostBasis {
  fFilament: number
  fElectricity: number
  fAmortization: number
  fMinutes: number // machine time per unit
  fGrams: number
  bFailuresIncluded: boolean // a piece in parts already carries its own failed attempts
  bEstimated: boolean // from a slicing or typed values, not from a finished print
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

export function basisFromPrint(oPrint: Print, oCosts: PrintCosts): CostBasis {
  return { ...perUnit(oCosts, oPrint.units), bFailuresIncluded: false, bEstimated: false }
}

/** Piece in parts: every closed part, failed attempts included, over the complete pieces. */
export function basisFromProject(sProjectId: string, iPieces: number, aPrints: Print[], mCosts: Map<string, PrintCosts>): CostBasis {
  const oSum = { fFilament: 0, fElectricity: 0, fAmortization: 0, fHours: 0, fGrams: 0 }
  for (const oPrint of aPrints) {
    if (oPrint.projectId !== sProjectId || !isClosed(oPrint)) continue
    const oCosts = mCosts.get(oPrint.id)
    if (!oCosts) continue
    oSum.fFilament += oCosts.fFilament
    oSum.fElectricity += oCosts.fElectricity
    oSum.fAmortization += oCosts.fAmortization
    oSum.fHours += oCosts.fHours
    oSum.fGrams += oCosts.fGrams
  }
  return { ...perUnit(oSum, iPieces), bFailuresIncluded: true, bEstimated: false }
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
  return { ...perUnit(oSum, iUnits), bFailuresIncluded: false, bEstimated: true }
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
    bFailuresIncluded: false,
    bEstimated: true,
  }
}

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

/* ── Price per circle ───────────────────────────────────────────────── */

export interface PriceLine {
  sKey: 'filament' | 'electricity' | 'amortization' | 'failures' | 'finishing' | 'packaging'
  sLabel: string
  fValue: number
}

export interface CircleQuote {
  oCircle: PricingCircle
  aLines: PriceLine[] // what is passed on, per unit
  fPassedOn: number
  fPrice: number // per unit, after margin, commission, minimum and rounding
  fTotal: number // × units
  fCommission: number // per unit
  fRealCost: number // per unit: filament, electricity, amortization, expected failures and packaging when used
  fProfit: number // per unit: price − commission − real cost (finishing time is the maker's pay)
  fMarginPct: number // profit / price
  bAtMinimum: boolean
}

export interface QuoteInput {
  oBasis: CostBasis
  iUnits: number
  fFinishingHours: number // per unit
  fFailureRate: number
}

export const roundUp = (fValue: number, fStep: number): number => {
  if (fStep <= 0) return Math.ceil(fValue * 100 - 1e-6) / 100
  return Math.round(Math.ceil(fValue / fStep - 1e-6) * fStep * 100) / 100
}

export function quoteCircle(oCircle: PricingCircle, oInput: QuoteInput, oRules: Pick<PricingSettings, 'finishingRate' | 'packagingCost'>): CircleQuote {
  const { oBasis } = oInput
  const fMachine = oBasis.fFilament + oBasis.fElectricity + oBasis.fAmortization
  const fFailures = oBasis.bFailuresIncluded ? 0 : fMachine * oInput.fFailureRate
  const aLines: PriceLine[] = [{ sKey: 'filament', sLabel: 'Filamento', fValue: oBasis.fFilament }]
  if (oCircle.electricity) aLines.push({ sKey: 'electricity', sLabel: 'Luz', fValue: oBasis.fElectricity })
  if (oCircle.amortization) aLines.push({ sKey: 'amortization', sLabel: 'Amortización', fValue: oBasis.fAmortization })
  if (oCircle.failures && fFailures > 0) aLines.push({ sKey: 'failures', sLabel: 'Recargo por fallos', fValue: fFailures })
  if (oCircle.finishing && oInput.fFinishingHours > 0) aLines.push({ sKey: 'finishing', sLabel: 'Acabado', fValue: oInput.fFinishingHours * oRules.finishingRate })
  if (oCircle.packaging && oRules.packagingCost > 0) aLines.push({ sKey: 'packaging', sLabel: 'Embalaje', fValue: oRules.packagingCost })

  const fPassedOn = aLines.reduce((fSum, oLine) => fSum + oLine.fValue, 0)
  const fBeforeCommission = fPassedOn * (1 + oCircle.marginPct / 100)
  const fCommissionShare = Math.min(0.95, Math.max(0, oCircle.commissionPct / 100))
  const fRaw = fBeforeCommission / (1 - fCommissionShare)
  const bAtMinimum = fRaw < oCircle.minPrice
  const fPrice = roundUp(Math.max(fRaw, oCircle.minPrice), oCircle.rounding)
  const fCommission = fPrice * fCommissionShare
  const fRealCost = fMachine + fFailures + (oCircle.packaging ? oRules.packagingCost : 0)
  const fProfit = fPrice - fCommission - fRealCost
  return {
    oCircle,
    aLines,
    fPassedOn,
    fPrice,
    fTotal: Math.round(fPrice * Math.max(1, oInput.iUnits) * 100) / 100,
    fCommission,
    fRealCost,
    fProfit,
    fMarginPct: fPrice > 0 ? fProfit / fPrice : 0,
    bAtMinimum,
  }
}

export const quoteAll = (oRules: PricingSettings, oInput: QuoteInput): CircleQuote[] => oRules.circles.map((oCircle) => quoteCircle(oCircle, oInput, oRules))

/** "T3 · Amigo de un amigo": the tier as seen in the app. */
export const tierLabel = (oCircle: Pick<PricingCircle, 'name' | 'publicName'>): string =>
  oCircle.publicName && oCircle.publicName !== oCircle.name ? `${oCircle.publicName} · ${oCircle.name}` : oCircle.name

/** Same rule with a price fixed by hand: commission and profit follow that price. */
export function withPrice(oQuote: CircleQuote, fPrice: number, iUnits: number): CircleQuote {
  const fCommissionShare = Math.min(0.95, Math.max(0, oQuote.oCircle.commissionPct / 100))
  const fCommission = fPrice * fCommissionShare
  const fProfit = fPrice - fCommission - oQuote.fRealCost
  return { ...oQuote, fPrice, fTotal: Math.round(fPrice * Math.max(1, iUnits) * 100) / 100, fCommission, fProfit, fMarginPct: fPrice > 0 ? fProfit / fPrice : 0, bAtMinimum: false }
}

/** Saved inputs of a quote, enough to price it again with the rules in force. */
export interface PricedItem {
  basis: CostBasis
  units: number
  finishingHours: number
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
  const oInput: QuoteInput = { oBasis: oItem.basis, iUnits: oItem.units, fFinishingHours: oItem.finishingHours, fFailureRate: oItem.failureRate }
  return oRules.circles.map((oCircle) => {
    const oSuggested = quoteCircle(oCircle, oInput, oRules)
    const fFixed = oItem.prices?.[oCircle.key]
    const bFixed = fFixed !== undefined && Number.isFinite(fFixed)
    return { oCircle, fSuggested: oSuggested.fPrice, bFixed, oQuote: bFixed ? withPrice(oSuggested, fFixed, oItem.units) : oSuggested }
  })
}

/** Random part of a shared price list address: hard to guess, not secret (the app repo is public). */
export function newShareKey(): string {
  const aBytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(aBytes, (iByte) => (iByte % 36).toString(36)).join('')
}

/** Rules with a share key for every tier; returns null when nothing had to be added. */
export function withShareKeys(oRules: PricingSettings): PricingSettings | null {
  if (oRules.circles.every((oCircle) => oCircle.shareKey)) return null
  return { ...oRules, circles: oRules.circles.map((oCircle) => (oCircle.shareKey ? oCircle : { ...oCircle, shareKey: newShareKey() })) }
}

