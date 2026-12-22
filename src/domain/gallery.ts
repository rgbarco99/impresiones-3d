/* Public gallery: what a card shows to anyone. Built from the private entry
   plus what can be derived from its print or piece (materials, colours, time);
   costs, notes and internal flags are never part of it. */

import { colorSwatch } from './colors'
import type { DataSet, Filament, GalleryEntry, IsoDate, Print } from './types'

export interface PublicColor {
  name: string
  hex?: string
}

/** One card as published in galeria.json. */
export interface PublicGalleryEntry {
  slug: string
  title: string
  description?: string
  photos: string[] // "fotos/<id>.webp" relative to the gallery folder, or a web address
  designer?: string
  creditUrl?: string
  license?: string
  materials: string[]
  colors: PublicColor[]
  printMinutes?: number // per complete piece, only when the entry allows it
  date: IsoDate
}

export interface PublicGallery {
  generatedAt: string
  entries: PublicGalleryEntry[]
}

/** "Gato de Schrödinger (x4)" → "gato-de-schrodinger-x4" */
export function slugify(sTitle: string): string {
  const sSlug = sTitle
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
  return sSlug || 'ficha'
}

export function uniqueSlug(sTitle: string, aTaken: Iterable<string>): string {
  const oTaken = new Set(aTaken)
  const sBase = slugify(sTitle)
  if (!oTaken.has(sBase)) return sBase
  for (let iIndex = 2; ; iIndex++) if (!oTaken.has(`${sBase}-${iIndex}`)) return `${sBase}-${iIndex}`
}

/** Prints behind an entry: the print itself, or the correct parts of the piece. */
export function entryPrints(oEntry: Pick<GalleryEntry, 'printId' | 'projectId'>, aPrints: Print[]): Print[] {
  if (oEntry.projectId) return aPrints.filter((oPrint) => oPrint.projectId === oEntry.projectId && oPrint.status === 'OK')
  if (oEntry.printId) return aPrints.filter((oPrint) => oPrint.id === oEntry.printId)
  return []
}

/** Materials and colours of the spools used, in order of grams. */
export function entryFilaments(aPrints: Print[], mFilaments: Map<string, Filament>): { aMaterials: string[]; aColors: PublicColor[] } {
  const mGrams = new Map<string, number>()
  for (const oPrint of aPrints) for (const oUsage of oPrint.usage) mGrams.set(oUsage.filamentId, (mGrams.get(oUsage.filamentId) ?? 0) + oUsage.grams)
  const aSpools = [...mGrams]
    .sort(([, fLeft], [, fRight]) => fRight - fLeft)
    .map(([sId]) => mFilaments.get(sId))
    .filter((oFilament): oFilament is Filament => !!oFilament)
  const aMaterials = [...new Set(aSpools.map((oFilament) => oFilament.material))]
  const mColors = new Map<string, PublicColor>()
  for (const oFilament of aSpools) {
    const sKey = `${oFilament.color}|${oFilament.colorHex ?? ''}`
    if (!mColors.has(sKey)) mColors.set(sKey, { name: oFilament.color, ...(oFilament.colorHex ? { hex: oFilament.colorHex } : {}) })
  }
  // Prints without spools: the colour tags of the print
  if (mColors.size === 0) {
    const aFilaments = [...mFilaments.values()]
    for (const sName of new Set(aPrints.flatMap((oPrint) => oPrint.colors ?? []))) {
      const sHex = colorSwatch(sName, aFilaments)
      mColors.set(sName, { name: sName, ...(sHex.startsWith('#') ? { hex: sHex } : {}) })
    }
  }
  return { aMaterials, aColors: [...mColors.values()] }
}

/** Public path of a photo: repo images are copied next to galeria.json, web addresses stay. */
export const publicPhotoPath = (sPhoto: string): string => (/^https?:/i.test(sPhoto) ? sPhoto : `fotos/${sPhoto.split('/').pop()}`)

export function publicEntry(oEntry: GalleryEntry, oData: Pick<DataSet, 'prints' | 'projects'>, mFilaments: Map<string, Filament>, sSlug: string): PublicGalleryEntry {
  const aPrints = entryPrints(oEntry, oData.prints)
  const { aMaterials, aColors } = entryFilaments(aPrints, mFilaments)
  const oProject = oEntry.projectId ? oData.projects.find((oCandidate) => oCandidate.id === oEntry.projectId) : undefined
  const iUnits = oProject ? Math.max(1, oProject.units || 1) : Math.max(1, aPrints[0]?.units || 1)
  const fMinutes = aPrints.reduce((fSum, oPrint) => fSum + oPrint.minutes, 0) / iUnits
  const sDate = aPrints.reduce<IsoDate>((sLatest, oPrint) => (oPrint.date > sLatest ? oPrint.date : sLatest), '') || oEntry.createdAt.slice(0, 10)

  const oPublic: PublicGalleryEntry = {
    slug: sSlug,
    title: oEntry.title.trim(),
    photos: oEntry.photos.filter(Boolean).map(publicPhotoPath),
    materials: aMaterials,
    colors: aColors,
    date: sDate,
  }
  const sDescription = oEntry.description?.trim()
  if (sDescription) oPublic.description = sDescription
  if (oEntry.designer?.trim()) oPublic.designer = oEntry.designer.trim()
  if (oEntry.creditUrl?.trim()) oPublic.creditUrl = oEntry.creditUrl.trim()
  if (oEntry.license?.trim()) oPublic.license = oEntry.license.trim()
  if (oEntry.showPrintTime && fMinutes > 0) oPublic.printMinutes = Math.round(fMinutes)
  return oPublic
}

/** Short fingerprint of what a card publishes. */
export const publicHash = (oPublic: PublicGalleryEntry): string => hashText(JSON.stringify(oPublic))

export type GalleryStatus = 'published' | 'changed' | 'draft' | 'withdrawing'

export const GALLERY_STATUS_TEXT: Record<GalleryStatus, string> = {
  published: 'Publicada',
  changed: 'Cambios sin publicar',
  draft: 'Borrador',
  withdrawing: 'Se retira al publicar',
}
/** Same states for a quote (masculine in Spanish) */
export const QUOTE_STATUS_TEXT: Record<GalleryStatus, string> = { ...GALLERY_STATUS_TEXT, published: 'Publicado' }
export const GALLERY_STATUS_COLOR: Record<GalleryStatus, string> = { published: 'success', changed: 'warning', draft: 'pending', withdrawing: 'error' }

export function galleryStatus(oEntry: Pick<GalleryEntry, 'published' | 'publishedHash'>, sCurrentHash: string): GalleryStatus {
  if (!oEntry.published) return oEntry.publishedHash ? 'withdrawing' : 'draft'
  // Fingerprints from before 12/12/2026 took in costs and stock: they are renewed at the next publish
  if (oEntry.publishedHash && !oEntry.publishedHash.startsWith('v2:')) return 'published'
  return oEntry.publishedHash === sCurrentHash ? 'published' : 'changed'
}

/** Licences offered in the editor; the ones that forbid selling are flagged. */
export const LICENSES: { sName: string; bCommercial: boolean }[] = [
  { sName: 'CC BY 4.0', bCommercial: true },
  { sName: 'CC BY-SA 4.0', bCommercial: true },
  { sName: 'CC BY-ND 4.0', bCommercial: true },
  { sName: 'CC BY-NC 4.0', bCommercial: false },
  { sName: 'CC BY-NC-SA 4.0', bCommercial: false },
  { sName: 'CC BY-NC-ND 4.0', bCommercial: false },
  { sName: 'CC0 (dominio público)', bCommercial: true },
  { sName: 'Standard Digital File License (MakerWorld)', bCommercial: false },
  { sName: 'Diseño propio', bCommercial: true },
]
/** Licence of a model designed here, and the author every one of them carries. */
export const OWN_LICENSE = 'Diseño propio'
export const OWN_DESIGNER = 'rgbarco99'
export const isOwnDesign = (sLicense: string | undefined): boolean => (sLicense ?? '').trim().toLowerCase() === OWN_LICENSE.toLowerCase()

/**
 * Licence as written in a .3mf (MakerWorld writes "BY-NC-SA",
 * "Standard Digital File License"…) → the name used in the app.
 */
export function normalizeLicense(sRaw: string | undefined): string | undefined {
  const sText = sRaw?.trim()
  if (!sText) return undefined
  if (/standard digital file/i.test(sText)) return 'Standard Digital File License (MakerWorld)'
  if (/^(cc\s*0|cc0|public domain|dominio p[uú]blico)/i.test(sText)) return 'CC0 (dominio público)'
  const oMatch = /^(?:cc[\s-]*)?(by(?:-nc)?(?:-sa|-nd)?)(?:\s*(\d\.\d))?$/i.exec(sText)
  if (oMatch) return `CC ${oMatch[1].toUpperCase()} ${oMatch[2] ?? '4.0'}`
  return sText
}

export const licenseAllowsSelling = (sLicense: string | undefined): boolean | undefined =>
  LICENSES.find((oLicense) => oLicense.sName === sLicense)?.bCommercial ?? (sLicense && /\bNC\b/.test(sLicense) ? false : undefined)

const escapeHtml = (sText: string) => sText.replace(/[&<>"']/g, (sChar) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[sChar]!)

export interface SharePageMeta {
  sTitle: string // page title
  sHeading: string // og:title
  sText: string
  sUrl: string // canonical address of the page
  sTarget: string // where browsers go (relative)
  sImageUrl?: string
}

/** Small static page: messaging apps read its preview (title, text, picture) and browsers go on to the app. */
export function buildSharePage(oMeta: SharePageMeta): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(oMeta.sTitle)}</title>
<meta name="description" content="${escapeHtml(oMeta.sText)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${escapeHtml(oMeta.sHeading)}">
<meta property="og:description" content="${escapeHtml(oMeta.sText)}">
<meta property="og:url" content="${escapeHtml(oMeta.sUrl)}">
${oMeta.sImageUrl ? `<meta property="og:image" content="${escapeHtml(oMeta.sImageUrl)}">\n<meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}
<meta http-equiv="refresh" content="0; url=${escapeHtml(oMeta.sTarget)}">
<link rel="canonical" href="${escapeHtml(oMeta.sUrl)}">
</head>
<body>
<script>location.replace(${JSON.stringify(oMeta.sTarget)})</script>
<a href="${escapeHtml(oMeta.sTarget)}">${escapeHtml(oMeta.sHeading)}</a>
</body>
</html>
`
}

/** Page per card at galeria/<slug>/, or the gallery page itself when oPublic is null. */
export function sharePage(oPublic: Pick<PublicGalleryEntry, 'slug' | 'title' | 'description' | 'materials'> | null, sSiteUrl: string, sImageUrl?: string): string {
  const sText = oPublic
    ? (oPublic.description ?? '').replace(/\s+/g, ' ').slice(0, 180) || (oPublic.materials.length ? `Impresa en ${oPublic.materials.join(', ')}.` : 'Impresión 3D.')
    : 'Piezas impresas en 3D con una Bambu Lab X2D.'
  return buildSharePage({
    sTitle: oPublic ? `${oPublic.title} · Galería de impresiones 3D` : 'Galería de impresiones 3D',
    sHeading: oPublic?.title ?? 'Galería de impresiones 3D',
    sText,
    sUrl: oPublic ? `${sSiteUrl}galeria/${oPublic.slug}/` : `${sSiteUrl}galeria/`,
    sTarget: oPublic ? `../../#/g/${oPublic.slug}` : '../#/g',
    sImageUrl,
  })
}

/** Page of a tier price list at galeria/precios/<key>/. */
/** Short fingerprint (FNV-1a) of any published content. */
export function hashText(sText: string): string {
  let iHash = 0x811c9dc5
  for (let iIndex = 0; iIndex < sText.length; iIndex++) {
    iHash ^= sText.charCodeAt(iIndex)
    iHash = Math.imul(iHash, 0x01000193)
  }
  return (iHash >>> 0).toString(16).padStart(8, '0')
}

/** Same model regardless of language prefix, query or #profile: makerworld.com/es/models/123-x#p → makerworld.com/models/123-x */
export function modelKey(sUrl: string | undefined): string {
  if (!sUrl) return ''
  return sUrl
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/[?#].*$/, '')
    .replace(/\/(es|en|de|fr|it|pt|ja|ko|zh)(-[a-z]+)?\//, '/')
    .replace(/\/+$/, '')
}

/**
 * Author and licence known for a model: the record itself first, then any
 * print, piece or gallery card with the same model link.
 */
export function knownCredits(
  oOwn: { designer?: string; license?: string; modelUrl?: string },
  oData: Pick<DataSet, 'prints' | 'projects' | 'gallery'>,
): { designer?: string; license?: string } {
  let sDesigner = oOwn.designer?.trim() || undefined
  let sLicense = oOwn.license?.trim() || undefined
  const sKey = modelKey(oOwn.modelUrl)
  if (sKey && (!sDesigner || !sLicense)) {
    const aOthers = [
      ...oData.projects.map((oProject) => ({ designer: oProject.designer, license: oProject.license, sUrl: oProject.modelUrl })),
      ...oData.prints.map((oPrint) => ({ designer: oPrint.designer, license: oPrint.license, sUrl: oPrint.modelUrl })),
      ...oData.gallery.map((oEntry) => ({ designer: oEntry.designer, license: oEntry.license, sUrl: oEntry.creditUrl })),
    ].filter((oOther) => modelKey(oOther.sUrl) === sKey)
    sDesigner ??= aOthers.find((oOther) => oOther.designer?.trim())?.designer?.trim()
    sLicense ??= aOthers.find((oOther) => oOther.license?.trim())?.license?.trim()
  }
  return { ...(sDesigner ? { designer: sDesigner } : {}), ...(sLicense ? { license: sLicense } : {}) }
}
