import { describe, expect, it } from 'vitest'
import { galleryStatus, licenseAllowsSelling, publicEntry, publicHash, sharePage, slugify, uniqueSlug } from './gallery'
import type { Filament, GalleryEntry, Print, Project } from './types'

const oBlack: Filament = {
  id: 'black', createdAt: '', updatedAt: '', name: 'PLA Basic Negro', brand: 'Bambu Lab', material: 'PLA Basic', color: 'Negro', colorHex: '#000000',
  status: 'En uso', nominalWeightG: 1000, price: 20, usedBeforeG: 0, notify: false,
}
const oSilk: Filament = { ...oBlack, id: 'silk', material: 'PLA Silk+', color: 'Dorado', colorHex: '#E4BD68' }
const mFilaments = new Map([oBlack, oSilk].map((oFilament) => [oFilament.id, oFilament]))
const part = (sId: string, sStatus: Print['status'], iMinutes: number, aUsage: Print['usage']): Print => ({
  id: sId, createdAt: '', updatedAt: '', title: sId, date: '2026-11-0' + sId.length, status: sStatus, units: 1, minutes: iMinutes, usage: aUsage, projectId: 'gato',
})
const oProject: Project = { id: 'gato', createdAt: '', updatedAt: '', name: 'Gato', units: 2 }
const aPrints = [
  part('a', 'OK', 120, [{ filamentId: 'black', grams: 50 }]),
  part('bb', 'OK', 60, [{ filamentId: 'silk', grams: 80 }]),
  part('ccc', 'Fallida', 500, [{ filamentId: 'black', grams: 10 }]),
]
const oEntry: GalleryEntry = {
  id: 'g', createdAt: '2026-12-01T10:00:00Z', updatedAt: '', title: '  Gato de Schrödinger ', projectId: 'gato',
  photos: ['photos/abc.webp', 'https://makerworld.bblmw.com/x.jpg'], commercialUse: false, showPrintTime: true, published: true, description: 'Dos placas',
}

describe('slugs', () => {
  it('builds readable, unique addresses', () => {
    expect(slugify('Gato de Schrödinger (x4)')).toBe('gato-de-schrodinger-x4')
    expect(uniqueSlug('Gato', ['gato', 'gato-2'])).toBe('gato-3')
  })
})

describe('publicEntry', () => {
  const oPublic = publicEntry(oEntry, { prints: aPrints, projects: [oProject] }, mFilaments, 'gato')
  it('publishes only public fields, derived from the correct parts', () => {
    expect(oPublic).toEqual({
      slug: 'gato',
      title: 'Gato de Schrödinger',
      description: 'Dos placas',
      photos: ['fotos/abc.webp', 'https://makerworld.bblmw.com/x.jpg'],
      materials: ['PLA Silk+', 'PLA Basic'],
      colors: [{ name: 'Dorado', hex: '#E4BD68' }, { name: 'Negro', hex: '#000000' }],
      printMinutes: 90, // (120 + 60) / 2 pieces; the failed attempt does not count
      date: '2026-11-02',
    })
    expect(JSON.stringify(oPublic)).not.toMatch(/commercial|cost|price|notes/i)
  })
  it('tracks unpublished changes by fingerprint', () => {
    const sHash = publicHash(oPublic)
    expect(galleryStatus({ published: true, publishedHash: sHash }, sHash)).toBe('published')
    expect(galleryStatus({ published: true, publishedHash: 'old' }, sHash)).toBe('changed')
    expect(galleryStatus({ published: false, publishedHash: sHash }, sHash)).toBe('withdrawing')
    expect(galleryStatus({ published: false }, sHash)).toBe('draft')
  })
})

describe('licences and share page', () => {
  it('knows which licences allow selling', () => {
    expect(licenseAllowsSelling('CC BY-NC-SA 4.0')).toBe(false)
    expect(licenseAllowsSelling('CC BY 4.0')).toBe(true)
    expect(licenseAllowsSelling('Otra NC')).toBe(false)
    expect(licenseAllowsSelling('Otra')).toBeUndefined()
  })
  it('escapes text in the share page and points to the card', () => {
    const sHtml = sharePage({ slug: 'gato', title: 'Gato <"raro">', materials: ['PLA'] }, 'https://x.github.io/app/', 'https://x.github.io/app/galeria/fotos/a.og.jpg')
    expect(sHtml).toContain('Gato &lt;&quot;raro&quot;&gt;')
    expect(sHtml).toContain('og:image" content="https://x.github.io/app/galeria/fotos/a.og.jpg"')
    expect(sHtml).toContain('location.replace("../../#/g/gato")')
  })
})
