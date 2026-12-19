import { describe, expect, it } from 'vitest'
import { DEFAULT_PRICING } from './pricing'
import { quoteStock } from './sales'
import { buildCatalogue, cardHash, entryReady, liveHash, orderedOutside, shopItem } from './shopCatalog'
import type { Customer, DataSet, GalleryEntry, Order, Quote, Sale, SaleLine } from './types'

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
    expect(entryReady({ quoteId: undefined }, { quotes: [], sales: [], prints: [] })).toBe(0)
    expect(entryReady({ quoteId: 'q1' }, { quotes: [makeQuote({ forSale: 3 })], sales: [], prints: [] })).toBe(3)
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
    const oBase = { customers: [], discounts: [], settings: {} as DataSet['settings'], gallery: [oCard], quotes: [makeQuote({ forSale: 2 })], sales: [] as Sale[], orders: [] as Order[] }
    const sBefore = liveHash(oBase)
    expect(liveHash({ ...oBase, sales: [makeSale('2026-12-13T00:00:00Z', [{ printId: 'p1', units: 1 }])] })).not.toBe(sBefore)
    expect(liveHash({ ...oBase, sales: [makeSale('2026-12-01T00:00:00Z', [{ printId: 'p1', units: 1 }])] })).toBe(sBefore)
  })
})

const makeCustomer = (sId: string, oFields: Partial<Customer> = {}): Customer =>
  ({ id: sId, createdAt: sQuoted, updatedAt: sQuoted, name: `Cliente ${sId}`, circle: 'family', invite: { code: `CODE${sId}`, createdAt: sQuoted }, ...oFields }) as Customer
const makeOrder = (sId: string, sCustomerId: string, aItemIds: string[], sCreatedAt = sQuoted): Order =>
  ({ id: sId, createdAt: sCreatedAt, updatedAt: sCreatedAt, number: `P-${sId}`, customerId: sCustomerId, items: aItemIds.map((sItemId) => ({ itemId: sItemId, title: sItemId, qty: 1, unitPrice: 5 })), status: 'Aceptado' }) as Order

describe('pieces not available now', () => {
  const oData = { gallery: [oCard], prints: [], projects: [], quotes: [makeQuote({})], sales: [] as Sale[] }
  it('stay in the catalogue in grey, without prices for anyone', () => {
    const oCatalogue = buildCatalogue({ ...oData, gallery: [{ ...oCard, unavailable: true }] }, new Map(), new Map(), DEFAULT_PRICING, 0, '')
    expect(oCatalogue.aRows).toHaveLength(1)
    expect(oCatalogue.aRows[0]!.oItem.unavailable).toBe(true)
    expect(oCatalogue.aRows[0]!.oPrices).toBeNull()
    expect(oCatalogue.oSnapshot.items).toEqual({}) // the inbox turns down an order for it
    expect(buildCatalogue(oData, new Map(), new Map(), DEFAULT_PRICING, 0, '').oSnapshot.items.g1).toBeDefined()
  })
  it('change the fingerprint of their card only', () => {
    const oQuotes = { quotes: [makeQuote({})] }
    const sBefore = cardHash(oCard, oQuotes, DEFAULT_PRICING)
    expect(cardHash({ ...oCard, unavailable: false }, oQuotes, DEFAULT_PRICING)).toBe(sBefore)
    expect(cardHash({ ...oCard, unavailable: true }, oQuotes, DEFAULT_PRICING)).not.toBe(sBefore)
    expect(shopItem(oCard, { ...oData, quotes: [] }, new Map()).unavailable).toBeUndefined()
  })
})

describe('ordered pieces that left the catalogue', () => {
  const oWithdrawn: GalleryEntry = { ...oCard, id: 'g2', title: 'Placa Metallica', published: false }
  const oBase = {
    customers: [makeCustomer('c1'), makeCustomer('c2'), makeCustomer('c3', { invite: { code: 'CODEX', createdAt: sQuoted, revoked: true } })],
    orders: [makeOrder('o1', 'c1', ['g1', 'g2']), makeOrder('o2', 'c2', ['g1']), makeOrder('o3', 'c3', ['g2'])],
    gallery: [oCard, oWithdrawn],
  }
  it('go with the invitation of whoever ordered them, while the order is in «Tus pedidos»', () => {
    const mOrdered = orderedOutside(oBase)
    expect([...mOrdered.keys()]).toEqual(['c1'])
    expect(mOrdered.get('c1')!.map((oEntry) => oEntry.id)).toEqual(['g2'])
    const aOld = Array.from({ length: 20 }, (_, iIndex) => makeOrder(`n${iIndex}`, 'c1', ['g1'], `2026-12-13T00:00:${String(iIndex).padStart(2, '0')}Z`))
    expect(orderedOutside({ ...oBase, orders: [...oBase.orders, ...aOld] }).has('c1')).toBe(false)
    expect(orderedOutside({ ...oBase, gallery: [oCard] }).size).toBe(0) // card deleted: nothing to show
  })
  it('publish by themselves when they appear', () => {
    const oLive = { ...oBase, discounts: [], settings: {} as DataSet['settings'], quotes: [], sales: [] as Sale[] }
    const sNone = liveHash({ ...oLive, orders: [] })
    expect(liveHash({ ...oLive, orders: [], gallery: [oCard] })).toBe(liveHash({ ...oLive, orders: [makeOrder('o2', 'c2', ['g1'])], gallery: [oCard] }))
    expect(liveHash(oLive)).not.toBe(sNone)
  })
})

describe('commissions with a fixed price', () => {
  const oQuote = makeQuote({ id: 'q-enc', source: 'commission', printId: undefined, photo: 'photos/enc.webp', prices: { friend: 25, customer: 25 } })
  const oEntry: GalleryEntry = { ...oCard, id: 'g-enc', title: 'Soporte a medida', printId: undefined, quoteId: 'q-enc', showPrintTime: false }
  const oData = { gallery: [oEntry], prints: [], projects: [], quotes: [oQuote], sales: [] as Sale[] }
  it('are asked for instead of added to the cart, with their price and nothing ready', () => {
    const oItem = shopItem(oEntry, oData, new Map())
    expect(oItem).toMatchObject({ title: 'Soporte a medida', request: true, available: 0 })
    expect(oItem.printMinutes).toBeUndefined()
    const oCatalogue = buildCatalogue(oData, new Map(), new Map(), DEFAULT_PRICING, 0, '')
    expect(oCatalogue.oSnapshot.items['g-enc']).toMatchObject({ title: 'Soporte a medida', prices: { friend: 25, customer: 25 } })
  })
  it('leave the fingerprint of the other cards alone and spot a change of price', () => {
    expect(cardHash(oCard, { quotes: [makeQuote({})] }, DEFAULT_PRICING)).toBe(cardHash(oCard, { quotes: [makeQuote({})] }, DEFAULT_PRICING))
    const sBefore = cardHash(oEntry, oData, DEFAULT_PRICING)
    expect(cardHash(oEntry, { quotes: [{ ...oQuote, prices: { friend: 30 } }] }, DEFAULT_PRICING)).not.toBe(sBefore)
  })
})

describe('commissions by code', () => {
  const oPrivate: GalleryEntry = { ...oCard, id: 'g-planta', title: 'Planta piraña', published: false, privateCode: 'ABCDEFGH', privateFor: 'c-primo' }
  const oData = { gallery: [oCard, oPrivate], prints: [], projects: [], quotes: [makeQuote({})], sales: [] as Sale[] }
  it('are priced and filed for the inbox without entering the catalogue, only for their person', () => {
    const oCatalogue = buildCatalogue(oData, new Map(), new Map(), DEFAULT_PRICING, 0, '')
    expect(oCatalogue.aRows.map((oRow) => oRow.oEntry.id)).toEqual(['g1'])
    expect(oCatalogue.aPrivate.map((oRow) => oRow.oEntry.id)).toEqual(['g-planta'])
    expect(oCatalogue.oSnapshot.items['g-planta']).toMatchObject({ title: 'Planta piraña', only: 'c-primo' })
    expect(oCatalogue.oSnapshot.items.g1).not.toHaveProperty('only')
  })
  it('go online by themselves when created, changed or given to someone else', () => {
    const oLive = { customers: [], discounts: [], settings: {} as DataSet['settings'], quotes: [makeQuote({})], sales: [] as Sale[], orders: [] as Order[] }
    const sWithout = liveHash({ ...oLive, gallery: [oCard] })
    const sWith = liveHash({ ...oLive, gallery: [oCard, oPrivate] })
    expect(sWith).not.toBe(sWithout)
    expect(liveHash({ ...oLive, gallery: [oCard, { ...oPrivate, title: 'Planta (rosa)' }] })).not.toBe(sWith)
    expect(liveHash({ ...oLive, gallery: [oCard, { ...oPrivate, privateFor: undefined }] })).not.toBe(sWith)
  })
})
