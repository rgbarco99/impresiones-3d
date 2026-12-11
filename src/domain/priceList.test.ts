import { describe, expect, it } from 'vitest'
import { DEFAULT_PRICING } from './pricing'
import { publicQuote, quoteCard, quoteHash, quotePhoto } from './priceList'
import type { Filament, GalleryEntry, Print, Project, Quote } from './types'

const oBlack: Filament = {
  id: 'black', createdAt: '', updatedAt: '', name: 'PLA Basic Negro', brand: 'Bambu Lab', material: 'PLA Basic', color: 'Negro', colorHex: '#000000',
  status: 'En uso', nominalWeightG: 1000, price: 20, usedBeforeG: 0, notify: false,
}
const mFilaments = new Map([[oBlack.id, oBlack]])
const oPrint: Print = {
  id: 'p1', createdAt: '', updatedAt: '', title: 'Soporte mando', date: '2026-12-01', status: 'OK', units: 2, minutes: 90,
  usage: [{ filamentId: 'black', grams: 40 }], photo: 'photos/p1.webp',
}
const oProject: Project = { id: 'pr', createdAt: '', updatedAt: '', name: 'Gato', units: 1 }
const oCard: GalleryEntry = {
  id: 'g1', createdAt: '', updatedAt: '', title: 'Soporte', printId: 'p1', slug: 'soporte', photos: ['photos/cover.webp'],
  commercialUse: true, showPrintTime: false, published: true,
}
const oQuote: Quote = {
  id: 'q1', createdAt: '', updatedAt: '', title: ' Soporte mando ', date: '2026-12-11', source: 'print', printId: 'p1', units: 2, finishingHours: 0,
  basis: { fFilament: 0.8, fElectricity: 0.05, fAmortization: 0.26, fMinutes: 90, fGrams: 40, bFailuresIncluded: false, bEstimated: false },
  failureRate: 0, prices: { friend: 3 }, published: true,
}
const oData = { gallery: [oCard], prints: [oPrint], projects: [oProject] }

describe('price lists', () => {
  it('links a quote to the published card of its print', () => {
    expect(quoteCard(oQuote, oData.gallery)?.id).toBe('g1')
    expect(quoteCard(oQuote, [{ ...oCard, published: false }])).toBeUndefined()
    expect(quoteCard({ projectId: 'pr' }, oData.gallery)).toBeUndefined()
  })

  it('takes the card cover first, then the print picture', () => {
    expect(quotePhoto(oQuote, oData)).toBe('photos/cover.webp')
    expect(quotePhoto(oQuote, { ...oData, gallery: [] })).toBe('photos/p1.webp')
  })

  it('publishes one item per tier with that price and no costs', () => {
    const oItems = publicQuote(oQuote, oData, mFilaments, DEFAULT_PRICING, new Map([['g1', 'soporte-negro']]))
    expect(Object.keys(oItems)).toEqual(DEFAULT_PRICING.circles.map((oCircle) => oCircle.key))
    expect(oItems.friend.price).toBe(3)
    expect(oItems.friend.title).toBe('Soporte mando')
    expect(oItems.friend.slug).toBe('soporte-negro')
    expect(oItems.friend.photo).toBe('fotos/cover.webp')
    expect(oItems.friend.materials).toEqual(['PLA Basic'])
    const sJson = JSON.stringify(oItems)
    for (const sPrivate of ['fFilament', 'Amigo', 'cost', 'notes']) expect(sJson).not.toContain(sPrivate)
  })

  it('changes its fingerprint when a published price changes', () => {
    const sBefore = quoteHash(publicQuote(oQuote, oData, mFilaments, DEFAULT_PRICING, new Map()))
    const sAfter = quoteHash(publicQuote({ ...oQuote, prices: { friend: 3.5 } }, oData, mFilaments, DEFAULT_PRICING, new Map()))
    expect(sAfter).not.toBe(sBefore)
    expect(quoteHash(publicQuote({ ...oQuote, notes: 'privado' }, oData, mFilaments, DEFAULT_PRICING, new Map()))).toBe(sBefore)
  })
})
