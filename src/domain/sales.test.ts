import { describe, expect, it } from 'vitest'
import { DEFAULT_PRICING, type CostBasis } from './pricing'
import { customerFigures, itemStock, lastPrices, lineForQuote, priceLine, productKey, saleTotals, salesBreakdown, salesFigures, soldUnits } from './sales'
import type { PrintCosts } from './calc'
import type { Print, Project, Quote, Sale, SaleLine } from './types'

const line = (oFields: Partial<SaleLine>): SaleLine => ({
  id: Math.random().toString(36).slice(2), source: 'print', printId: 'p1', title: 'Soporte', units: 1, price: 3, suggestedPrice: 3, unitCost: 1, finishingHours: 0, ...oFields,
})
const sale = (oFields: Partial<Sale>): Sale => ({
  id: Math.random().toString(36).slice(2), createdAt: '', updatedAt: '', date: '2026-12-01', circle: 'friend', commissionPct: 0, status: 'Entregada', paid: true,
  lines: [line({})], extras: [], discount: 0, ...oFields,
})
const oBasis: CostBasis = { fFilament: 1, fElectricity: 0.1, fAmortization: 0.4, fMinutes: 120, fGrams: 50, bFailuresIncluded: false, bEstimated: false }

describe('saleTotals', () => {
  it('adds goods and extras, takes off discount, cost and commission', () => {
    const oTotals = saleTotals(sale({
      lines: [line({ units: 2, price: 5, unitCost: 1.5 })],
      extras: [{ label: 'Envío', cost: 4, charged: 4.5 }],
      discount: 1,
      commissionPct: 10,
    }))
    expect(oTotals.fLines).toBe(10)
    expect(oTotals.fCharged).toBe(13.5)
    expect(oTotals.fCommission).toBeCloseTo(1.35, 6)
    expect(oTotals.fCost).toBeCloseTo(3 + 4 + 1.35, 6)
    expect(oTotals.fProfit).toBeCloseTo(13.5 - 8.35, 6)
    expect(oTotals.fMarginPct).toBeCloseTo((13.5 - 8.35) / 13.5, 6)
    expect(oTotals.iUnits).toBe(2)
  })

  it('counts a price of 0 as a gift: cost without income', () => {
    const oTotals = saleTotals(sale({ lines: [line({ units: 2, price: 0, unitCost: 1.2 })] }))
    expect(oTotals.fCharged).toBe(0)
    expect(oTotals.fGifted).toBeCloseTo(2.4, 6)
    expect(oTotals.fProfit).toBeCloseTo(-2.4, 6)
    expect(oTotals.fMarginPct).toBe(0)
  })
})

describe('stock', () => {
  const oPrint: Print = { id: 'p1', createdAt: '', updatedAt: '', title: 'Soporte', date: '2026-11-01', status: 'OK', units: 4, minutes: 60, usage: [] }
  const oFailed: Print = { ...oPrint, id: 'p2', status: 'Fallida' }
  const oProject: Project = { id: 'pr', createdAt: '', updatedAt: '', name: 'Gato', units: 2 }
  const aParts: Print[] = [
    { ...oPrint, id: 'a', projectId: 'pr', units: 1 },
    { ...oPrint, id: 'b', projectId: 'pr', units: 1, status: 'Pendiente' },
  ]
  const mCosts = new Map<string, PrintCosts>()
  const aSales = [sale({ id: 's1', lines: [line({ units: 1 }), line({ units: 1, price: 0 })] }), sale({ id: 's2', lines: [line({ source: 'project', printId: undefined, projectId: 'pr', units: 1 })] })]

  it('subtracts sold and gifted units from the units made', () => {
    expect(soldUnits(aSales, 'print', 'p1')).toBe(2)
    expect(soldUnits(aSales, 'print', 'p1', 's1')).toBe(0)
    const oData = { prints: [oPrint, oFailed, ...aParts], projects: [oProject], sales: aSales }
    expect(itemStock(oData, 'print', 'p1', mCosts)).toEqual({ iMade: 4, iSold: 2, iAvailable: 2 })
    expect(itemStock(oData, 'print', 'p2', mCosts).iMade).toBe(0)
  })

  it('makes the pieces of a piece in parts available only when every part is done', () => {
    const oOpen = { prints: aParts, projects: [oProject], sales: [] }
    expect(itemStock(oOpen, 'project', 'pr', mCosts).iMade).toBe(0)
    const oDone = { prints: aParts.map((oPart) => ({ ...oPart, status: 'OK' as const })), projects: [oProject], sales: aSales }
    expect(itemStock(oDone, 'project', 'pr', mCosts)).toEqual({ iMade: 2, iSold: 1, iAvailable: 1 })
  })
})

describe('pricing a line', () => {
  it('suggests the tier price and freezes the real cost of the calculator', () => {
    const oFriend = priceLine(oBasis, 'friend', DEFAULT_PRICING, 0, 0.1)
    expect(oFriend.fSuggested).toBe(1.5)
    expect(oFriend.fUnitCost).toBeCloseTo(1.5 * 1.1, 6)
    expect(priceLine(oBasis, 'friend', DEFAULT_PRICING, 0, 0.1, 4).fSuggested).toBe(4)
  })

  it('turns a quote into a line of its print, its piece or the order', () => {
    const oQuote = { id: 'q', title: 'Gato', source: 'file', units: 3, finishingHours: 0.5 } as Quote
    expect(lineForQuote(oQuote)).toMatchObject({ source: 'quote', quoteId: 'q', units: 1, finishingHours: 0.5 })
    expect(lineForQuote({ ...oQuote, source: 'print', printId: 'p1' })).toMatchObject({ source: 'print', printId: 'p1', quoteId: 'q', units: 3 })
  })
})

describe('history and figures', () => {
  const aSales = [
    sale({ id: 'a', date: '2026-11-01', customerId: 'sergio', lines: [line({ price: 2.5 })] }),
    sale({ id: 'b', date: '2026-12-02', customerId: 'ana', lines: [line({ price: 3 })], paid: false, status: 'Lista' }),
    sale({ id: 'c', date: '2026-12-05', customerId: 'sergio', circle: 'customer', lines: [line({ source: 'custom', printId: undefined, title: 'Llavero', price: 6, unitCost: 0.5 })] }),
  ]

  it('finds the last price of the same product, to the customer and to anyone', () => {
    const oPrices = lastPrices(aSales, line({}), 'sergio')
    expect(oPrices.oToCustomer).toMatchObject({ fPrice: 2.5, sDate: '2026-11-01' })
    expect(oPrices.oAny).toMatchObject({ fPrice: 3, sCustomerId: 'ana' })
    expect(productKey(line({ source: 'custom', title: ' Llavero ' }))).toBe('custom:llavero')
  })

  it('sums revenue, profit, unpaid and pending deliveries', () => {
    const oAll = salesFigures(aSales)
    expect(oAll.iSales).toBe(3)
    expect(oAll.fCharged).toBeCloseTo(11.5, 6)
    expect(oAll.fProfit).toBeCloseTo(11.5 - 2.5, 6)
    expect(oAll.iUnpaid).toBe(1)
    expect(oAll.fUnpaid).toBe(3)
    expect(oAll.iToDeliver).toBe(1)
    const oDecember = salesFigures(aSales, '2026-12-01')
    expect(oDecember.iSales).toBe(2)
    expect(oDecember.iUnpaid).toBe(1) // unpaid is always all time
    expect(customerFigures(aSales, 'sergio')).toMatchObject({ iSales: 2, fCharged: 8.5, fUnpaid: 0, sLast: '2026-12-05' })
  })

  it('breaks revenue down by tier and by product', () => {
    const { mByCircle, aProducts } = salesBreakdown(aSales)
    expect(mByCircle.get('friend')).toMatchObject({ iSales: 2, fCharged: 5.5 })
    expect(aProducts[0]).toMatchObject({ sTitle: 'Llavero', iUnits: 1, fCharged: 6, fProfit: 5.5 })
  })
})
