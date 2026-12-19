import { describe, expect, it } from 'vitest'
import { cardForQuote, cardOfQuote, quoteShopState, quotesToPublish } from './quoteShop'
import type { GalleryEntry, Print, Quote } from './types'

const sNow = '2026-12-12T00:00:00Z'
const makeQuote = (oFields: Partial<Quote>): Quote => ({
  id: 'q1', createdAt: sNow, updatedAt: sNow, title: 'Soporte mando', date: '2026-12-12', source: 'print', units: 1, handMinutes: 0,
  basis: { fFilament: 1, fElectricity: 0.1, fAmortization: 0.4, fHours: 2, fGrams: 70, fPlates: 1 }, failureRate: 0, ...oFields,
} as Quote)
const oPrint = { id: 'p1', createdAt: sNow, updatedAt: sNow, title: 'Soporte mando PS5', date: '2026-12-01', status: 'OK', units: 1, minutes: 120, usage: [], photo: 'photos/a.webp', modelUrl: 'https://makerworld.com/es/models/1-x#profileId-2', designer: 'Studio', license: 'CC BY 4.0' } as Print
const oCard = (oFields: Partial<GalleryEntry>): GalleryEntry => ({ id: 'g1', createdAt: sNow, updatedAt: sNow, title: 'Ficha', photos: [], showPrintTime: true, published: false, ...oFields })

describe('quotes in the shop', () => {
  it('makes a card from the piece when there is none', () => {
    const oDraft = cardForQuote(makeQuote({ printId: 'p1' }), { gallery: [], prints: [oPrint], projects: [] })
    expect(oDraft).toMatchObject({ title: 'Soporte mando', printId: 'p1', photos: ['photos/a.webp'], creditUrl: 'https://makerworld.com/es/models/1-x', designer: 'Studio', license: 'CC BY 4.0', commercialUse: true, published: true, forSale: true, quoteId: 'q1' })
    expect(oDraft.id).toBeUndefined()
  })
  it('reuses the card of the same print and moves it to this quote', () => {
    const oDraft = cardForQuote(makeQuote({ id: 'q2', printId: 'p1' }), { gallery: [oCard({ printId: 'p1', quoteId: 'q1', title: 'Mía' })], prints: [oPrint], projects: [] })
    expect(oDraft).toMatchObject({ id: 'g1', title: 'Mía', quoteId: 'q2', published: true, forSale: true })
  })
  it('tells published, changed and unpublished apart', () => {
    const aGallery = [oCard({ quoteId: 'q1', published: true })]
    expect(quoteShopState({ id: 'q1' }, aGallery, new Map([['g1', 'published']]))).toBe('published')
    expect(quoteShopState({ id: 'q1' }, aGallery, new Map([['g1', 'changed']]))).toBe('changed')
    expect(quoteShopState({ id: 'q9' }, aGallery, new Map())).toBe('unpublished')
    expect(quoteShopState({ id: 'q1' }, [oCard({ quoteId: 'q1', published: false })], new Map())).toBe('unpublished')
    expect(cardOfQuote({ id: 'q1' }, aGallery)?.id).toBe('g1')
  })
  it('makes the card of a commission from its own photo and description', () => {
    const oQuote = makeQuote({ id: 'q-enc', source: 'commission', title: '  Soporte a medida  ', photo: 'photos/enc.webp', notes: 'Se acuerda por WhatsApp', prices: { friend: 25, customer: 25 } })
    const oDraft = cardForQuote(oQuote, { gallery: [], prints: [oPrint], projects: [] })
    expect(oDraft).toMatchObject({ title: 'Soporte a medida', photos: ['photos/enc.webp'], description: 'Se acuerda por WhatsApp', showPrintTime: false, published: true, forSale: true, quoteId: 'q-enc' })
    expect(oDraft.printId).toBeUndefined()
  })
  it('publishes the newest quote of each piece and every loose one', () => {
    const aChosen = quotesToPublish([
      makeQuote({ id: 'old', printId: 'p1', date: '2026-12-01' }),
      makeQuote({ id: 'new', printId: 'p1', date: '2026-12-10' }),
      makeQuote({ id: 'file', source: 'file' }),
      makeQuote({ id: 'hand', source: 'manual' }),
    ])
    expect(aChosen.map((oQuote) => oQuote.id).sort()).toEqual(['file', 'hand', 'new'])
  })
})
