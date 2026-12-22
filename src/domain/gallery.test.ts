import { describe, expect, it } from 'vitest'
import { galleryStatus, isOwnDesign, knownCredits, licenseAllowsSelling, modelKey, normalizeLicense, publicEntry, publicHash, sharePage, slugify, uniqueSlug } from './gallery'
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
    const sHash = `v2:${publicHash(oPublic)}`
    expect(galleryStatus({ published: true, publishedHash: sHash }, sHash)).toBe('published')
    expect(galleryStatus({ published: true, publishedHash: 'v2:other' }, sHash)).toBe('changed')
    // Fingerprints from before version 2 cannot be compared: shown as published until the next publish
    expect(galleryStatus({ published: true, publishedHash: 'abc123' }, sHash)).toBe('published')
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

describe('credits from the model', () => {
  it('normalises the licence written in a .3mf', () => {
    expect(normalizeLicense('Standard Digital File License')).toBe('Standard Digital File License (MakerWorld)')
    expect(normalizeLicense('BY-NC-SA')).toBe('CC BY-NC-SA 4.0')
    expect(normalizeLicense('CC BY 3.0')).toBe('CC BY 3.0')
    expect(normalizeLicense('cc0')).toBe('CC0 (dominio público)')
    expect(normalizeLicense('Licencia rara')).toBe('Licencia rara')
  })
  it('recognises the same model link', () => {
    expect(modelKey('https://makerworld.com/es/models/3339362-cat#profileId-1')).toBe(modelKey('https://www.makerworld.com/models/3339362-cat?from=x'))
  })
  it('finds author and licence in other records with the same link', () => {
    const oData = {
      prints: [{ ...aPrints[0], id: 'other', modelUrl: 'https://makerworld.com/en/models/1-x', designer: 'Studio Wymr' }],
      projects: [{ ...oProject, modelUrl: 'https://makerworld.com/models/1-x#p', license: 'CC BY 4.0' }],
      gallery: [],
    }
    expect(knownCredits({ modelUrl: 'https://makerworld.com/es/models/1-x' }, oData)).toEqual({ designer: 'Studio Wymr', license: 'CC BY 4.0' })
    expect(knownCredits({ modelUrl: 'https://makerworld.com/es/models/2-y', designer: 'Propio' }, oData)).toEqual({ designer: 'Propio' })
  })
})

describe('own design', () => {
  it('knows the licence of a model made here', () => {
    expect(isOwnDesign('Diseño propio')).toBe(true)
    expect(isOwnDesign('  diseño propio  ')).toBe(true)
    expect(isOwnDesign('CC BY 4.0')).toBe(false)
    expect(isOwnDesign(undefined)).toBe(false)
  })
})
