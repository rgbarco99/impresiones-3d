import { describe, expect, it } from 'vitest'
import { orderPictures, salePictures } from './salePictures'
import type { Filament, GalleryEntry, Order, Print, Project, Quote, SaleLine } from './types'

const sNow = '2026-12-12T00:00:00Z'
const makePrint = (oFields: Partial<Print>): Print => ({ id: 'p', createdAt: sNow, updatedAt: sNow, title: 'Pieza', date: '2026-12-01', status: 'OK', units: 1, minutes: 60, usage: [], ...oFields }) as Print
const makeLine = (oFields: Partial<SaleLine>): SaleLine => ({ id: crypto.randomUUID(), source: 'print', title: 'x', units: 1, price: 5, suggestedPrice: 5, unitCost: 1, handMinutes: 0, ...oFields })
const oRed = { id: 'f-red', colorHex: '#c0392b' } as Filament
const oBlue = { id: 'f-blue', colorHex: '#2b5fc0' } as Filament

const oData = {
  filaments: [oRed, oBlue],
  prints: [
    makePrint({ id: 'p-photo', title: 'Soporte mando', photo: 'photos/mando.webp', usage: [{ filamentId: 'f-red', grams: 40 }] }),
    makePrint({ id: 'p-bare', title: 'Llavero', usage: [{ filamentId: 'f-red', grams: 4 }, { filamentId: 'f-blue', grams: 3 }] }),
    makePrint({ id: 'p-carded', title: 'Maceta' }),
    makePrint({ id: 'p-part', title: 'Spiderman: cabeza', projectId: 'pr-1', photo: 'photos/cabeza.webp', usage: [{ filamentId: 'f-blue', grams: 30 }] }),
    makePrint({ id: 'p-extra', title: 'Imán', photo: 'https://cdn.example/iman.jpg' }),
  ],
  projects: [{ id: 'pr-1', createdAt: sNow, updatedAt: sNow, name: 'Spiderman', units: 1 } as Project],
  quotes: [{ id: 'q-file', title: 'Encargo', source: 'file' } as Quote, { id: 'q-print', title: 'Mando', source: 'print', printId: 'p-photo' } as Quote],
  gallery: [
    { id: 'g-pot', createdAt: sNow, updatedAt: sNow, title: 'Maceta', printId: 'p-carded', photos: ['photos/maceta-real.webp'], showPrintTime: true, published: true } as GalleryEntry,
    { id: 'g-file', createdAt: sNow, updatedAt: sNow, title: 'Encargo', quoteId: 'q-file', photos: ['photos/encargo.webp'], showPrintTime: false, published: true } as GalleryEntry,
    { id: 'g-mando', createdAt: sNow, updatedAt: sNow, title: 'Soporte mando', printId: 'p-photo', photos: [], showPrintTime: true, published: true } as GalleryEntry,
  ],
}

describe('pictures of a sale', () => {
  it('takes the own photo, then the gallery cover, then the spool colours', () => {
    const aPictures = salePictures({ lines: [makeLine({ printId: 'p-photo' }), makeLine({ printId: 'p-carded' }), makeLine({ printId: 'p-bare' })] }, oData)
    expect(aPictures.map((oPicture) => oPicture.aPhotos)).toEqual([['photos/mando.webp'], ['photos/maceta-real.webp'], []])
    expect(aPictures[2].aColors).toEqual(['#c0392b', '#2b5fc0'])
  })
  it('uses a part photo for a project and reaches quotes through their piece or card', () => {
    const aPictures = salePictures({ lines: [makeLine({ source: 'project', projectId: 'pr-1' }), makeLine({ source: 'quote', quoteId: 'q-file' })] }, oData)
    expect(aPictures.map((oPicture) => [oPicture.sTitle, oPicture.aPhotos])).toEqual([
      ['Spiderman', ['photos/cabeza.webp']],
      ['Encargo', ['photos/encargo.webp']],
    ])
  })
  it('shows each piece once, keeps at most four and skips loose lines', () => {
    const aPictures = salePictures(
      {
        lines: [
          makeLine({ printId: 'p-photo' }),
          makeLine({ source: 'quote', quoteId: 'q-print' }),
          makeLine({ source: 'custom' }),
          makeLine({ printId: 'p-bare' }),
          makeLine({ printId: 'p-carded' }),
          makeLine({ source: 'project', projectId: 'pr-1' }),
          makeLine({ printId: 'p-extra' }),
        ],
      },
      oData,
    )
    expect(aPictures.map((oPicture) => oPicture.sTitle)).toEqual(['Soporte mando', 'Llavero', 'Maceta', 'Spiderman'])
  })
})

describe('pictures of a print made for an order', () => {
  it('take the card of the print it was copied from', () => {
    const oCopy = makePrint({ id: 'p-copy', title: 'Maceta', saleId: 's1' })
    expect(salePictures({ lines: [makeLine({ printId: 'p-copy' })] }, { ...oData, prints: [...oData.prints, oCopy] })[0].aPhotos).toEqual(['photos/maceta-real.webp'])
  })
})

describe('pictures of an order', () => {
  it('goes through the gallery card of each item', () => {
    const aItems: Order['items'] = [
      { itemId: 'g-mando', title: 'Soporte mando', qty: 2, unitPrice: 8 },
      { itemId: 'g-pot', title: 'Maceta', qty: 1, unitPrice: 6 },
      { itemId: 'gone', title: 'Retirada', qty: 1, unitPrice: 3 },
    ]
    expect(orderPictures({ items: aItems }, oData).map((oPicture) => oPicture.aPhotos)).toEqual([['photos/mando.webp'], ['photos/maceta-real.webp']])
  })
  it('keeps the next photos as fallbacks when the first one cannot load', () => {
    const oWithCover = { ...oData, prints: oData.prints.map((oPrint) => (oPrint.id === 'p-carded' ? { ...oPrint, photo: 'https://cdn.example/maceta.jpg' } : oPrint)) }
    expect(salePictures({ lines: [makeLine({ printId: 'p-carded' })] }, oWithCover)[0].aPhotos).toEqual(['https://cdn.example/maceta.jpg', 'photos/maceta-real.webp'])
  })
})
