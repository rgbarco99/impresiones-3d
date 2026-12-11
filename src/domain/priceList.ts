/* Shared price lists: one per tier (T1, T2…), each with only its own prices.
   A published quote appears in every list with the price of that tier; its
   picture and link come from the gallery card of the same print or piece. */

import { entryFilaments, entryPrints, hashText, publicPhotoPath, type PublicColor } from './gallery'
import { tierPrices, type CircleKey, type PricingSettings } from './pricing'
import type { DataSet, Filament, GalleryEntry, Quote } from './types'

/** One item of a tier list, as published. */
export interface PublicPriceItem {
  title: string
  price: number // per unit, for this tier
  photo?: string // "fotos/<id>.webp" or a web address
  slug?: string // gallery card of the same print or piece
  materials: string[]
  colors: PublicColor[]
}

export interface PublicPriceList {
  tier: string // T1, T2…
  generatedAt: string
  items: PublicPriceItem[]
}

/** Gallery card of the quote's print or piece, if it is published. */
export function quoteCard(oQuote: Pick<Quote, 'printId' | 'projectId'>, aGallery: GalleryEntry[]): GalleryEntry | undefined {
  return aGallery.find(
    (oEntry) => oEntry.published && ((oQuote.projectId && oEntry.projectId === oQuote.projectId) || (oQuote.printId && oEntry.printId === oQuote.printId)),
  )
}

/** Picture of a quote: cover of its gallery card, else the picture of the print or piece. */
export function quotePhoto(oQuote: Pick<Quote, 'printId' | 'projectId'>, oData: Pick<DataSet, 'gallery' | 'prints' | 'projects'>): string | undefined {
  const oCard = quoteCard(oQuote, oData.gallery)
  if (oCard?.photos[0]) return oCard.photos[0]
  if (oQuote.projectId) {
    const oProject = oData.projects.find((oCandidate) => oCandidate.id === oQuote.projectId)
    return oProject?.photo ?? oData.prints.find((oPrint) => oPrint.projectId === oQuote.projectId && oPrint.photo)?.photo
  }
  return oData.prints.find((oPrint) => oPrint.id === oQuote.printId)?.photo
}

/** The quote as it appears in each tier list. */
export function publicQuote(
  oQuote: Quote,
  oData: Pick<DataSet, 'gallery' | 'prints' | 'projects'>,
  mFilaments: Map<string, Filament>,
  oRules: PricingSettings,
  mSlugs: Map<string, string>, // gallery entry id → slug (as published now)
): Record<CircleKey, PublicPriceItem> {
  const oCard = quoteCard(oQuote, oData.gallery)
  const sPhoto = quotePhoto(oQuote, oData)
  const { aMaterials, aColors } = entryFilaments(entryPrints(oQuote, oData.prints), mFilaments)
  const sSlug = oCard ? (mSlugs.get(oCard.id) ?? oCard.slug) : undefined
  const oItems = {} as Record<CircleKey, PublicPriceItem>
  for (const oTier of tierPrices(oQuote, oRules)) {
    oItems[oTier.oCircle.key] = {
      title: oQuote.title.trim(),
      price: oTier.oQuote.fPrice,
      ...(sPhoto ? { photo: publicPhotoPath(sPhoto) } : {}),
      ...(sSlug ? { slug: sSlug } : {}),
      materials: aMaterials,
      colors: aColors,
    }
  }
  return oItems
}

/** Fingerprint of what a quote publishes in every tier. */
export const quoteHash = (oItems: Record<CircleKey, PublicPriceItem>): string => hashText(JSON.stringify(oItems))
