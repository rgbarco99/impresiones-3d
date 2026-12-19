/* A quote in the shop. «Publicar» puts its piece on sale at the quote's prices:
   the card of the piece (the one already selling the quote, or the first card of
   the same print or piece) takes the quote, or a new card is made from the piece.
   One piece is sold with one quote at a time. */

import { knownCredits, licenseAllowsSelling, type GalleryStatus } from './gallery'
import type { DataSet, GalleryEntry, Quote } from './types'

export type QuoteShopState = 'published' | 'changed' | 'unpublished'

export const QUOTE_SHOP_TEXT: Record<QuoteShopState, string> = {
  published: 'Publicado en la tienda',
  changed: 'Cambios sin publicar',
  unpublished: 'Sin publicar',
}

type ShopData = Pick<DataSet, 'gallery' | 'prints' | 'projects'>
export type CardDraft = Omit<GalleryEntry, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<GalleryEntry, 'id' | 'createdAt' | 'updatedAt'>>

/** Card selling a quote: the one that takes its prices. */
export const cardOfQuote = (oQuote: Pick<Quote, 'id'>, aGallery: GalleryEntry[]): GalleryEntry | undefined =>
  aGallery.find((oEntry) => oEntry.quoteId === oQuote.id)

export function quoteShopState(oQuote: Pick<Quote, 'id'>, aGallery: GalleryEntry[], mEntryStatus: Map<string, GalleryStatus>): QuoteShopState {
  const oCard = cardOfQuote(oQuote, aGallery)
  if (!oCard?.published) return 'unpublished'
  return mEntryStatus.get(oCard.id) === 'published' ? 'published' : 'changed'
}

/** Card of the same print or piece, whatever quote it uses now. */
function cardOfPiece(oQuote: Quote, aGallery: GalleryEntry[]): GalleryEntry | undefined {
  if (oQuote.projectId) return aGallery.find((oEntry) => oEntry.projectId === oQuote.projectId)
  if (oQuote.printId) return aGallery.find((oEntry) => oEntry.printId === oQuote.printId && !oEntry.projectId)
  return undefined
}

/** What to save so the quote goes on sale (not saved, not stamped). */
export function cardForQuote(oQuote: Quote, oData: ShopData): CardDraft {
  const oExisting = cardOfQuote(oQuote, oData.gallery) ?? cardOfPiece(oQuote, oData.gallery)
  if (oExisting) return { ...oExisting, quoteId: oQuote.id, forSale: true, published: true }

  // Commission: nothing is printed yet, so its card is its own picture and its title
  if (oQuote.source === 'commission') {
    return {
      title: oQuote.title.trim() || 'Encargo',
      photos: oQuote.photo ? [oQuote.photo] : [],
      ...(oQuote.notes?.trim() ? { description: oQuote.notes.trim() } : {}),
      showPrintTime: false,
      published: true,
      forSale: true,
      quoteId: oQuote.id,
    }
  }

  const oProject = oQuote.projectId ? oData.projects.find((oCandidate) => oCandidate.id === oQuote.projectId) : undefined
  const oPrint = !oProject && oQuote.printId ? oData.prints.find((oCandidate) => oCandidate.id === oQuote.printId) : undefined
  const oSource = oProject ?? oPrint
  const sPhoto = oProject ? (oProject.photo ?? oData.prints.find((oPart) => oPart.projectId === oProject.id && oPart.photo)?.photo) : oPrint?.photo
  const oCredits = oSource ? knownCredits(oSource, { ...oData }) : {}
  const sUrl = oSource?.modelUrl?.split('#')[0]
  const bSelling = licenseAllowsSelling(oCredits.license)
  return {
    title: oQuote.title.trim() || (oProject?.name ?? oPrint?.title ?? 'Pieza'),
    photos: sPhoto ? [sPhoto] : [],
    ...(oProject ? { projectId: oProject.id } : oPrint ? { printId: oPrint.id } : {}),
    ...(sUrl ? { creditUrl: sUrl } : {}),
    ...oCredits,
    ...(bSelling !== undefined ? { commercialUse: bSelling } : {}),
    showPrintTime: true,
    published: true,
    forSale: true,
    quoteId: oQuote.id,
  }
}

/**
 * Card of a commission by code («Por encargo»): the quote's own card, or a new one
 * made from its piece that stays out of the catalogue (a card of the same piece
 * that sells another quote is left alone). Not saved, not stamped.
 */
export function privateCardForQuote(oQuote: Quote, oData: ShopData): CardDraft {
  const oOwn = cardOfQuote(oQuote, oData.gallery)
  if (oOwn) return { ...oOwn }
  return { ...cardForQuote(oQuote, { ...oData, gallery: [] }), published: false }
}

/** Address of a commission: the shop's share page, which opens «Por encargo» with the code. */
export const privateLink = (sSiteUrl: string, sFormattedCode: string): string => `${sSiteUrl}tienda/#encargo-${sFormattedCode}`

/** «Publicar todo»: one quote per piece, the newest; quotes without a piece each go on their own. */
export function quotesToPublish(aQuotes: Quote[]): Quote[] {
  const mByPiece = new Map<string, Quote>()
  const aLoose: Quote[] = []
  for (const oQuote of aQuotes) {
    const sPiece = oQuote.projectId ? `project:${oQuote.projectId}` : oQuote.printId ? `print:${oQuote.printId}` : ''
    if (!sPiece) {
      aLoose.push(oQuote)
      continue
    }
    const oKept = mByPiece.get(sPiece)
    if (!oKept || `${oQuote.date}${oQuote.createdAt}` > `${oKept.date}${oKept.createdAt}`) mByPiece.set(sPiece, oQuote)
  }
  return [...mByPiece.values(), ...aLoose]
}
