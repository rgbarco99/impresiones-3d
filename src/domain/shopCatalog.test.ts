import { describe, expect, it } from 'vitest'
import { DEFAULT_PRICING } from './pricing'
import { quoteStock } from './sales'
import { cardHash, entryReady, liveHash } from './shopCatalog'
import type { DataSet, GalleryEntry, Quote, Sale, SaleLine } from './types'

const sQuoted = '2026-12-12T10:00:00Z'
const makeQuote = (oFields: Partial<Quote>): Quote =>
  ({
    id: 'q1',
    createdAt: sQuoted,
    updatedAt: sQuoted,
    title: 'Soporte mando',
    date: '2026-12-12',
    source: 'print',
    printId: 'p1',
    units: 1,
    handMinutes: 0,
    basis: { fFilament: 1, fElectricity: 0.1, fAmortization: 0.4, fMinutes: 120, fGrams: 50, bFailuresIncluded: false, bEstimated: false },
    failureRate: 0,
    ...oFields,
  }) as Quote
const makeSale = (sCreatedAt: string, aLines: Partial<SaleLine>[]): Sale =>
  ({
    id: `s-${sCreatedAt}`,
    createdAt: sCreatedAt,
    updatedAt: sCreatedAt,
    lines: aLines.map((oLine, iIndex) => ({ id: `l${iIndex}`, source: 'print', title: 'x', units: 1, price: 5, suggestedPrice: 5, unitCost: 1, handMinutes: 0, ...oLine })),
  }) as Sale
const oCard: GalleryEntry = { id: 'g1', createdAt: sQuoted, updatedAt: sQuoted, title: 'Soporte mando', photos: ['photos/a.webp'], showPrintTime: true, published: true, printId: 'p1', quoteId: 'q1' }

describe('units ready for sale', () => {
  it('counts the units set aside when quoting, less the ones sold since', () => {
    const oQuote = makeQuote({ forSale: 2 })
    const aSales = [makeSale('2026-12-01T00:00:00Z', [{ printId: 'p1', units: 3 }]), makeSale('2026-12-13T00:00:00Z', [{ printId: 'p1', units: 1 }, { printId: 'other', units: 4 }])]
    expect(quoteStock(oQuote, aSales)).toBe(1)
    expect(quoteStock(makeQuote({ forSale: 2, forSaleAt: '2026-12-14T00:00:00Z' }), aSales)).toBe(2)
  })
  it('keeps nothing for sale without a figure, for a file quote or a card without quote', () => {
    expect(quoteStock(makeQuote({}), [])).toBe(0)
    expect(quoteStock(makeQuote({ source: 'file', printId: undefined, forSale: 3 }), [])).toBe(0)
    expect(entryReady({ quoteId: undefined }, { quotes: [], sales: [] })).toBe(0)
    expect(entryReady({ quoteId: 'q1' }, { quotes: [makeQuote({ forSale: 3 })], sales: [] })).toBe(3)
  })
  it('a piece in parts counts its sales by piece', () => {
    const oQuote = makeQuote({ source: 'project', printId: undefined, projectId: 'pr1', forSale: 2 })
    expect(quoteStock(oQuote, [makeSale('2026-12-13T00:00:00Z', [{ source: 'project', projectId: 'pr1', units: 1 }])])).toBe(1)
  })
})

describe('what counts as a change to publish', () => {
  const oData = { quotes: [makeQuote({ forSale: 1 })] }
  it('ignores what follows by itself: costs, sales and dates', () => {
    const sBefore = cardHash(oCard, oData, DEFAULT_PRICING)
    expect(sBefore.startsWith('v2:')).toBe(true)
    expect(cardHash({ ...oCard, updatedAt: '2026-12-20T00:00:00Z', publishedHash: 'x' }, oData, DEFAULT_PRICING)).toBe(sBefore)
    // The units ready go online by themselves, not as a card change
    expect(cardHash(oCard, { quotes: [makeQuote({ forSale: 5 })] }, DEFAULT_PRICING)).toBe(sBefore)
  })
  it('sees what was decided: the card, its quote prices and the rules', () => {
    const sBefore = cardHash(oCard, oData, DEFAULT_PRICING)
    expect(cardHash({ ...oCard, title: 'Otro' }, oData, DEFAULT_PRICING)).not.toBe(sBefore)
    expect(cardHash(oCard, { quotes: [makeQuote({ prices: { friend: 6 } })] }, DEFAULT_PRICING)).not.toBe(sBefore)
    expect(cardHash(oCard, oData, { ...DEFAULT_PRICING, machineRate: 0.3 })).not.toBe(sBefore)
  })
  it('publishes by itself when the units ready change', () => {
    const oBase = { customers: [], discounts: [], settings: {} as DataSet['settings'], gallery: [oCard], quotes: [makeQuote({ forSale: 2 })], sales: [] as Sale[] }
    const sBefore = liveHash(oBase)
    expect(liveHash({ ...oBase, sales: [makeSale('2026-12-13T00:00:00Z', [{ printId: 'p1', units: 1 }])] })).not.toBe(sBefore)
    expect(liveHash({ ...oBase, sales: [makeSale('2026-12-01T00:00:00Z', [{ printId: 'p1', units: 1 }])] })).toBe(sBefore)
  })
})
