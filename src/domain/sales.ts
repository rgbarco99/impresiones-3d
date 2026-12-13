/* Sales: what was sold, to whom, for how much and what it really cost.
   The cost and the suggested price of a line are frozen when the line is set,
   so later changes in rates or rules do not rewrite past profit. Hands-on time
   is the maker's pay, as in the calculator, not a cost. */

import { projectSummary, type PrintCosts } from './calc'
import { basisFromPrint, basisFromProject, feeWithMinimum, orderFee, quoteCircle, type CircleKey, type CostBasis, type PricingSettings } from './pricing'
import type { Customer, DataSet, IsoDate, PaymentMethod, Print, Project, Quote, Sale, SaleLine, SaleStatus } from './types'
import { lineWork, type WorkData } from './orderLines'

export const SALE_STATUSES: SaleStatus[] = ['Encargada', 'Lista', 'Entregada']
export const SALE_STATUS_COLOR: Record<SaleStatus, string> = { Encargada: 'info', Lista: 'warning', Entregada: 'success' }
export const PAYMENT_METHODS: PaymentMethod[] = ['Bizum', 'Efectivo', 'Transferencia', 'Plataforma', 'Otro']

/* ── Totals ─────────────────────────────────────────────────────────── */

export interface SaleTotals {
  iUnits: number
  fLines: number // goods at the charged prices
  fCharged: number // goods + extras charged − discount
  fCommission: number
  fLineCost: number
  fExtrasCost: number
  fCost: number // goods + extras + commission
  fProfit: number
  fMarginPct: number // profit / charged
  fGifted: number // cost of the units given away (price 0)
}

const cents = (fValue: number) => Math.round(fValue * 100) / 100

export function saleTotals(oSale: Pick<Sale, 'lines' | 'extras' | 'discount' | 'commissionPct'> & Partial<Pick<Sale, 'orderFee' | 'orderCost'>>): SaleTotals {
  let iUnits = 0
  let fLines = 0
  let fLineCost = 0
  let fGifted = 0
  for (const oLine of oSale.lines) {
    const iLineUnits = Math.max(0, oLine.units || 0)
    iUnits += iLineUnits
    fLines += (oLine.price || 0) * iLineUnits
    fLineCost += (oLine.unitCost || 0) * iLineUnits
    if (!oLine.price) fGifted += (oLine.unitCost || 0) * iLineUnits
  }
  // The order fee and its packing materials count as one more extra
  const fExtrasCharged = oSale.extras.reduce((fSum, oExtra) => fSum + (oExtra.charged || 0), 0) + (oSale.orderFee || 0)
  const fExtrasCost = oSale.extras.reduce((fSum, oExtra) => fSum + (oExtra.cost || 0), 0) + (oSale.orderCost || 0)
  const fCharged = Math.max(0, fLines + fExtrasCharged - (oSale.discount || 0))
  const fCommission = fCharged * Math.min(0.95, Math.max(0, (oSale.commissionPct || 0) / 100))
  const fCost = fLineCost + fExtrasCost + fCommission
  const fProfit = fCharged - fCost
  return {
    iUnits,
    fLines: cents(fLines),
    fCharged: cents(fCharged),
    fCommission,
    fLineCost,
    fExtrasCost,
    fCost,
    fProfit,
    fMarginPct: fCharged > 0 ? fProfit / fCharged : 0,
    fGifted,
  }
}

/* ── Stock of finished items ────────────────────────────────────────── */

export type ItemKind = 'print' | 'project'

const lineItemId = (oLine: Pick<SaleLine, 'source' | 'printId' | 'projectId'>, sKind: ItemKind) =>
  sKind === 'print' ? (oLine.source === 'print' ? oLine.printId : undefined) : oLine.source === 'project' ? oLine.projectId : undefined

/** Units of a print or piece already in sales (gifts included), optionally leaving one sale out. */
export function soldUnits(aSales: Sale[], sKind: ItemKind, sId: string, sExceptSaleId?: string): number {
  let iSold = 0
  for (const oSale of aSales) {
    if (oSale.id === sExceptSaleId) continue
    for (const oLine of oSale.lines) if (lineItemId(oLine, sKind) === sId) iSold += Math.max(0, oLine.units || 0)
  }
  return iSold
}

/** Units made: a correct print's units, or the pieces of a piece in parts once every part is done. */
export function madeUnits(oData: Pick<DataSet, 'prints' | 'projects'>, sKind: ItemKind, sId: string, mCosts: Map<string, PrintCosts>): number {
  if (sKind === 'print') {
    const oPrint = oData.prints.find((oCandidate) => oCandidate.id === sId)
    return oPrint?.status === 'OK' ? Math.max(1, oPrint.units || 1) : 0
  }
  const oProject = oData.projects.find((oCandidate) => oCandidate.id === sId)
  if (!oProject) return 0
  const oSummary = projectSummary(oProject, oData.prints, mCosts)
  return oSummary.iDone > 0 && oSummary.iOpen === 0 ? Math.max(1, oProject.units || 1) : 0
}

export interface Stock {
  iMade: number
  iSold: number
  iAvailable: number
}

/**
 * Units ready for sale from a quote: the ones set aside when quoting, plus the units made beyond
 * what later orders needed (a set of parts that makes 4 for an order of 2), less the units later
 * sales took from stock. Units kept for oneself never count.
 */
export function quoteStock(
  oQuote: Pick<Quote, 'source' | 'printId' | 'projectId' | 'forSale' | 'forSaleAt' | 'createdAt'>,
  aSales: Sale[],
  oWork: WorkData = { prints: [], projects: [] },
): number {
  const sKind: ItemKind | null = oQuote.source === 'project' ? 'project' : oQuote.source === 'print' ? 'print' : null
  const sId = sKind === 'project' ? oQuote.projectId : oQuote.printId
  if (!sKind || !sId) return 0
  const iSetAside = Math.max(0, Math.round(oQuote.forSale ?? 0))
  const sSince = oQuote.forSaleAt ?? oQuote.createdAt
  let iStock = iSetAside
  for (const oSale of aSales) {
    if (oSale.createdAt <= sSince) continue
    for (const oLine of oSale.lines) {
      if (lineItemId(oLine, sKind) !== sId) continue
      const oLineWork = lineWork(oSale, oLine, oWork)
      iStock += oLineWork.iSurplusReady - oLineWork.iFromStock
    }
  }
  return Math.max(0, iStock)
}

export function itemStock(oData: Pick<DataSet, 'prints' | 'projects' | 'sales'>, sKind: ItemKind, sId: string, mCosts: Map<string, PrintCosts>, sExceptSaleId?: string): Stock {
  const iMade = madeUnits(oData, sKind, sId, mCosts)
  const iSold = soldUnits(oData.sales, sKind, sId, sExceptSaleId)
  return { iMade, iSold, iAvailable: Math.max(0, iMade - iSold) }
}

/* ── Pricing a line ─────────────────────────────────────────────────── */

/** Cost basis per unit of what a line sells; custom lines have none. */
export function lineBasis(oLine: Pick<SaleLine, 'source' | 'printId' | 'projectId' | 'quoteId'>, oData: Pick<DataSet, 'prints' | 'projects' | 'quotes'>, mCosts: Map<string, PrintCosts>): CostBasis | null {
  if (oLine.source === 'print') {
    const oPrint = oData.prints.find((oCandidate) => oCandidate.id === oLine.printId)
    const oCosts = oPrint ? mCosts.get(oPrint.id) : undefined
    return oPrint && oCosts ? basisFromPrint(oPrint, oCosts) : null
  }
  if (oLine.source === 'project') {
    const oProject = oData.projects.find((oCandidate) => oCandidate.id === oLine.projectId)
    return oProject ? basisFromProject(oProject.id, oProject.units || 1, oData.prints, mCosts) : null
  }
  if (oLine.source === 'quote') return oData.quotes.find((oCandidate) => oCandidate.id === oLine.quoteId)?.basis ?? null
  return null
}

export interface LinePricing {
  fSuggested: number // per unit, by the tier (or the price fixed on the quote for that tier)
  fUnitCost: number // real cost per unit, as in the calculator
}

export function priceLine(
  oBasis: CostBasis,
  sCircle: CircleKey,
  oRules: PricingSettings,
  fHandMinutes: number,
  fFailureRate: number,
  fFixedPrice?: number,
): LinePricing {
  const oCircle = oRules.circles.find((oCandidate) => oCandidate.key === sCircle) ?? oRules.circles[0]
  const oQuote = quoteCircle(oCircle, { oBasis, iUnits: 1, fHandMinutes, fFailureRate }, oRules, fFixedPrice)
  return { fSuggested: oQuote.fPrice, fUnitCost: oQuote.fUnitRealCost }
}

/** Order fee of a tier for goods worth fGoods: preparation and delivery, raised to the minimum order; and its packing cost. */
export function saleFee(sCircle: CircleKey, oRules: PricingSettings, fGoods: number): { fFee: number; fCost: number; fTopUp: number } {
  const oCircle = oRules.circles.find((oCandidate) => oCandidate.key === sCircle) ?? oRules.circles[0]
  const { fFee, fTopUp } = feeWithMinimum(oCircle, fGoods, orderFee(oCircle, oRules))
  return { fFee, fCost: oCircle.packaging ? oRules.packagingCost : 0, fTopUp }
}

/** Same product in two lines: same print, piece or quote (custom lines by title). */
export function productKey(oLine: Pick<SaleLine, 'source' | 'printId' | 'projectId' | 'quoteId' | 'title'>): string {
  if (oLine.source === 'print') return `print:${oLine.printId}`
  if (oLine.source === 'project') return `project:${oLine.projectId}`
  if (oLine.source === 'quote') return `quote:${oLine.quoteId}`
  return `custom:${oLine.title.trim().toLocaleLowerCase('es')}`
}

export interface PastPrice {
  fPrice: number
  sDate: IsoDate
  sCustomerId?: string
}

/** Last price charged for the same product, to this customer and to anyone. */
export function lastPrices(aSales: Sale[], oLine: SaleLine, sCustomerId: string | undefined, sExceptSaleId?: string): { oToCustomer?: PastPrice; oAny?: PastPrice } {
  const sKey = productKey(oLine)
  let oToCustomer: PastPrice | undefined
  let oAny: PastPrice | undefined
  for (const oSale of aSales) {
    if (oSale.id === sExceptSaleId) continue
    for (const oCandidate of oSale.lines) {
      if (productKey(oCandidate) !== sKey) continue
      const oPast = { fPrice: oCandidate.price, sDate: oSale.date, sCustomerId: oSale.customerId }
      if (!oAny || oSale.date > oAny.sDate) oAny = oPast
      if (sCustomerId && oSale.customerId === sCustomerId && (!oToCustomer || oSale.date > oToCustomer.sDate)) oToCustomer = oPast
    }
  }
  return { oToCustomer, oAny }
}

/** A customer introduced by someone else starts in the friend-of-a-friend tier. */
/** Someone introduced by a customer starts as Amigo too (Amigo de un amigo was retired). */
export const suggestedCircle = (_sReferredBy: string | undefined): CircleKey => 'friend'

/* ── Building lines ─────────────────────────────────────────────────── */

export const newLineId = (): string => crypto.randomUUID().slice(0, 8)

export function lineForPrint(oPrint: Print, iUnits: number, fHandMinutes = 0): SaleLine {
  return { id: newLineId(), source: 'print', printId: oPrint.id, title: oPrint.title, units: iUnits, price: 0, suggestedPrice: 0, unitCost: 0, handMinutes: fHandMinutes }
}

export function lineForProject(oProject: Project, iUnits: number, fHandMinutes = 0): SaleLine {
  return { id: newLineId(), source: 'project', projectId: oProject.id, title: oProject.name, units: iUnits, price: 0, suggestedPrice: 0, unitCost: 0, handMinutes: fHandMinutes }
}

/** A quote becomes a line of its print or piece when it has one, else a line of the quote (an order not printed yet). */
export function lineForQuote(oQuote: Quote): SaleLine {
  const oBase = { id: newLineId(), quoteId: oQuote.id, title: oQuote.title, units: 1, price: 0, suggestedPrice: 0, unitCost: 0, handMinutes: oQuote.handMinutes || 0 }
  if (oQuote.source === 'print' && oQuote.printId) return { ...oBase, source: 'print', printId: oQuote.printId, units: Math.max(1, oQuote.units) }
  if (oQuote.source === 'project' && oQuote.projectId) return { ...oBase, source: 'project', projectId: oQuote.projectId, units: Math.max(1, oQuote.units) }
  return { ...oBase, source: 'quote' }
}

/* ── Figures ────────────────────────────────────────────────────────── */

/** Finished: delivered and paid (a gift needs no payment). */
export const isDone = (oSale: Sale): boolean => oSale.status === 'Entregada' && (oSale.paid || saleTotals(oSale).fCharged === 0)

export interface SalesFigures {
  iSales: number // in the period
  fCharged: number // in the period, finished or not
  iDone: number // finished in the period
  fProfit: number // of the finished sales in the period
  fMarginPct: number // profit / charged, finished sales in the period
  fGifted: number // in the period
  iPending: number // not finished, any date
  fFutureProfit: number // profit still to come from them
  iUnpaid: number // any date
  fUnpaid: number
  iToDeliver: number // ordered or ready, any date
}

export function salesFigures(aSales: Sale[], sFrom?: IsoDate): SalesFigures {
  const oFigures: SalesFigures = { iSales: 0, fCharged: 0, iDone: 0, fProfit: 0, fMarginPct: 0, fGifted: 0, iPending: 0, fFutureProfit: 0, iUnpaid: 0, fUnpaid: 0, iToDeliver: 0 }
  let fDoneCharged = 0
  for (const oSale of aSales) {
    const oTotals = saleTotals(oSale)
    const bDone = isDone(oSale)
    if (!oSale.paid && oTotals.fCharged > 0) {
      oFigures.iUnpaid++
      oFigures.fUnpaid += oTotals.fCharged
    }
    if (oSale.status !== 'Entregada') oFigures.iToDeliver++
    if (!bDone) {
      oFigures.iPending++
      oFigures.fFutureProfit += oTotals.fProfit
    }
    if (sFrom && oSale.date < sFrom) continue
    oFigures.iSales++
    oFigures.fCharged += oTotals.fCharged
    oFigures.fGifted += oTotals.fGifted
    if (bDone) {
      oFigures.iDone++
      oFigures.fProfit += oTotals.fProfit
      fDoneCharged += oTotals.fCharged
    }
  }
  oFigures.fMarginPct = fDoneCharged > 0 ? oFigures.fProfit / fDoneCharged : 0
  return oFigures
}

export interface CustomerFigures {
  iSales: number
  fCharged: number
  fUnpaid: number
  sLast?: IsoDate
}

export function customerFigures(aSales: Sale[], sCustomerId: string): CustomerFigures {
  const oFigures: CustomerFigures = { iSales: 0, fCharged: 0, fUnpaid: 0 }
  for (const oSale of aSales) {
    if (oSale.customerId !== sCustomerId) continue
    const { fCharged } = saleTotals(oSale)
    oFigures.iSales++
    oFigures.fCharged += fCharged
    if (!oSale.paid) oFigures.fUnpaid += fCharged
    if (!oFigures.sLast || oSale.date > oFigures.sLast) oFigures.sLast = oSale.date
  }
  return oFigures
}

/** Revenue and profit per tier and per product, for Estadísticas. */
export function salesBreakdown(aSales: Sale[], sFrom?: IsoDate) {
  const mByCircle = new Map<CircleKey, { fCharged: number; fProfit: number; iSales: number }>()
  const mByProduct = new Map<string, { sTitle: string; iUnits: number; fCharged: number; fProfit: number }>()
  for (const oSale of aSales) {
    if (sFrom && oSale.date < sFrom) continue
    const oTotals = saleTotals(oSale)
    const oCircle = mByCircle.get(oSale.circle) ?? { fCharged: 0, fProfit: 0, iSales: 0 }
    oCircle.fCharged += oTotals.fCharged
    oCircle.fProfit += oTotals.fProfit
    oCircle.iSales++
    mByCircle.set(oSale.circle, oCircle)
    // Discount, extras and commission are shared out over the goods by value
    const fShare = oTotals.fLines > 0 ? (oTotals.fCharged - oTotals.fCommission - oTotals.fExtrasCost) / oTotals.fLines : 0
    for (const oLine of oSale.lines) {
      const sKey = productKey(oLine)
      const oProduct = mByProduct.get(sKey) ?? { sTitle: oLine.title, iUnits: 0, fCharged: 0, fProfit: 0 }
      const fRevenue = oLine.price * oLine.units
      oProduct.iUnits += oLine.units
      oProduct.fCharged += fRevenue
      oProduct.fProfit += fRevenue * fShare - oLine.unitCost * oLine.units
      mByProduct.set(sKey, oProduct)
    }
  }
  return { mByCircle, aProducts: [...mByProduct.values()].sort((oLeft, oRight) => oRight.fProfit - oLeft.fProfit) }
}

/** Customer name, or a neutral label when the sale has none. */
export const customerName = (aCustomers: Customer[], sId: string | undefined): string => aCustomers.find((oCustomer) => oCustomer.id === sId)?.name ?? 'Sin cliente'

