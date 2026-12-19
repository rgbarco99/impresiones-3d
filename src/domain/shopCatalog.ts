/* What the private shop shows and charges, built from the published gallery
   cards: each card is a piece with its photos, filaments, units ready now and
   one price per tier (from the quote linked to the card, or from the rules
   with the real cost of its print or piece). Costs never leave the app. */

import { privacyOwner, type PrivacyOwner } from './privacy'
import type { PrintCosts } from './calc'
import { entryFilaments, entryPrints, hashText, type PublicColor } from './gallery'
import { basisFromPrint, basisFromProject, orderFee, pricingOf, tierPrices, type CircleKey, type CostBasis, type PricingSettings } from './pricing'
import { quoteStock } from './sales'
import { MAX_CUSTOMER_ORDERS, type ShopSnapshot, type ShopTierTerms } from './shop'
import type { DataSet, Filament, GalleryEntry, IsoDate } from './types'

/** A photo in the shop: a web address, an encrypted file of the shop, or (preview only) a photo of the data repo. */
export type ShopPhoto = { url: string } | { file: string; key: string; iv: string } | { local: string }

export interface ShopItem {
  id: string // gallery entry
  title: string
  description?: string
  photos: ShopPhoto[]
  designer?: string
  creditUrl?: string
  license?: string
  materials: string[]
  colors: PublicColor[]
  printMinutes?: number
  available: number // ready now; the rest is printed to order
  request?: true // commission («Por encargo»): it is asked for, not added to the cart
  unavailable?: true // shown in grey, without a price: cannot be ordered now
  date: IsoDate
}

/** A piece of someone's order that is no longer in the catalogue: enough for its line in «Tus pedidos». */
export type ShopOrderedItem = Pick<ShopItem, 'id' | 'title' | 'photos' | 'colors'>

export interface ShopDiscount {
  h: string // salted hash of the code
  pct: number
  note?: string // shown to the customer when the code is applied
}

/** Sealed with the content key: the same for every visitor. */
export interface ShopContent {
  name: string
  welcome?: string
  privacy?: PrivacyOwner // who answers for the data and where: the shop shows the notice where details are given
  endpoint?: string
  generatedAt: string
  items: ShopItem[]
  salt: string
  discounts: ShopDiscount[] // codes for anyone
}

/** Sealed with a tier key: only that tier's prices. */
export interface ShopTier extends ShopTierTerms {
  prices: Record<string, number>
}

/** Sealed with the key of an invitation code. */
export interface ShopAccess {
  kc: string // content key
  tier: string // slot of the tier in the catalogue
  kt: string // tier key
  name: string // first name, for the greeting
  discounts: ShopDiscount[] // codes only for this person
  ordered?: ShopOrderedItem[] // pieces of this person's orders that left the catalogue
}

export interface ShopSealed {
  iv: string
  data: string
}

/** catalogo.json as published: nothing readable without an invitation. */
export interface ShopFile {
  v: 1
  generatedAt: string
  content: ShopSealed
  tiers: Record<string, ShopSealed>
  invites: Record<string, ShopSealed & { salt: string }>
  privates?: Record<string, ShopSealed & { salt: string }> // commissions («Por encargo»): a ShopItem sealed with its code
}

export const firstName = (sName: string): string => sName.trim().split(/\s+/)[0] ?? ''

/** A card selling a commission quote: it is asked for from the shop, not added to the cart. */
export const isCommission = (oEntry: Pick<GalleryEntry, 'quoteId'>, oData: Pick<DataSet, 'quotes'>): boolean =>
  !!oEntry.quoteId && oData.quotes.find((oCandidate) => oCandidate.id === oEntry.quoteId)?.source === 'commission'

/** Cost basis of a card: its quote, or its print or piece. */
function entryBasis(oEntry: GalleryEntry, oData: Pick<DataSet, 'prints' | 'projects' | 'quotes'>, mCosts: Map<string, PrintCosts>): CostBasis | null {
  if (oEntry.projectId) {
    const oProject = oData.projects.find((oCandidate) => oCandidate.id === oEntry.projectId)
    return oProject ? basisFromProject(oProject.id, oProject.units || 1, oData.prints, mCosts) : null
  }
  const oPrint = oEntry.printId ? oData.prints.find((oCandidate) => oCandidate.id === oEntry.printId) : undefined
  const oCosts = oPrint ? mCosts.get(oPrint.id) : undefined
  return oPrint && oCosts ? basisFromPrint(oPrint, oCosts) : null
}

/** Price per unit of a card for every tier, or null when it is not for sale or has no cost to start from. */
export function entryPrices(
  oEntry: GalleryEntry,
  oData: Pick<DataSet, 'prints' | 'projects' | 'quotes'>,
  mCosts: Map<string, PrintCosts>,
  oRules: PricingSettings,
  fFailureRate: number,
): Partial<Record<CircleKey, number>> | null {
  if (oEntry.forSale === false) return null
  const oQuote = oEntry.quoteId ? oData.quotes.find((oCandidate) => oCandidate.id === oEntry.quoteId) : undefined
  const oItem = oQuote
    ? { ...oQuote, units: 1 }
    : (() => {
        const oBasis = entryBasis(oEntry, oData, mCosts)
        return oBasis ? { basis: oBasis, units: 1, handMinutes: 0, failureRate: fFailureRate } : null
      })()
  if (!oItem) return null
  return Object.fromEntries(tierPrices(oItem, oRules).map((oTier) => [oTier.oCircle.key, oTier.oQuote.fPrice]))
}

/** Units of a card ready now: the ones set aside in its quote, less those sold since. Without a quote, printed to order. */
export function entryReady(oEntry: Pick<GalleryEntry, 'quoteId'>, oData: Pick<DataSet, 'quotes' | 'sales'> & Partial<Pick<DataSet, 'prints' | 'projects'>>): number {
  const oQuote = oEntry.quoteId ? oData.quotes.find((oCandidate) => oCandidate.id === oEntry.quoteId) : undefined
  return oQuote ? quoteStock(oQuote, oData.sales, { prints: oData.prints ?? [], projects: oData.projects ?? [] }) : 0
}

/** The card as a shop piece, its photos still as repo paths or web addresses. */
export function shopItem(oEntry: GalleryEntry, oData: Pick<DataSet, 'prints' | 'projects' | 'quotes' | 'sales'>, mFilaments: Map<string, Filament>): ShopItem {
  const aPrints = entryPrints(oEntry, oData.prints)
  const { aMaterials, aColors } = entryFilaments(aPrints, mFilaments)
  const oProject = oEntry.projectId ? oData.projects.find((oCandidate) => oCandidate.id === oEntry.projectId) : undefined
  const iUnits = oProject ? Math.max(1, oProject.units || 1) : Math.max(1, aPrints[0]?.units || 1)
  const fMinutes = aPrints.reduce((fSum, oPrint) => fSum + oPrint.minutes, 0) / iUnits
  const sDate = aPrints.reduce<IsoDate>((sLatest, oPrint) => (oPrint.date > sLatest ? oPrint.date : sLatest), '') || oEntry.createdAt.slice(0, 10)
  const iAvailable = entryReady(oEntry, oData)
  const oItem: ShopItem = {
    id: oEntry.id,
    title: oEntry.title.trim(),
    photos: oEntry.photos.filter(Boolean).map((sPhoto) => (/^https?:/i.test(sPhoto) ? { url: sPhoto } : { local: sPhoto })),
    materials: aMaterials,
    colors: aColors,
    available: iAvailable,
    date: sDate,
  }
  if (oEntry.description?.trim()) oItem.description = oEntry.description.trim()
  if (oEntry.designer?.trim()) oItem.designer = oEntry.designer.trim()
  if (oEntry.creditUrl?.trim()) oItem.creditUrl = oEntry.creditUrl.trim()
  if (oEntry.license?.trim()) oItem.license = oEntry.license.trim()
  if (oEntry.showPrintTime && fMinutes > 0) oItem.printMinutes = Math.round(fMinutes)
  if (isCommission(oEntry, oData)) oItem.request = true
  if (oEntry.unavailable) oItem.unavailable = true
  return oItem
}

/**
 * Cards of each person's recent orders («Tus pedidos») that are not published
 * any more, by customer id: their photo travels with that person's invitation.
 */
export function orderedOutside(oData: Pick<DataSet, 'customers' | 'orders' | 'gallery'>): Map<string, GalleryEntry[]> {
  const mResult = new Map<string, GalleryEntry[]>()
  for (const oCustomer of oData.customers) {
    if (!oCustomer.invite || oCustomer.invite.revoked) continue
    const aIds = oData.orders
      .filter((oOrder) => oOrder.customerId === oCustomer.id)
      .sort((oLeft, oRight) => oRight.createdAt.localeCompare(oLeft.createdAt))
      .slice(0, MAX_CUSTOMER_ORDERS)
      .flatMap((oOrder) => oOrder.items.map((oItem) => oItem.itemId))
    const aEntries = [...new Set(aIds)]
      .map((sId) => oData.gallery.find((oEntry) => oEntry.id === sId))
      .filter((oEntry): oEntry is GalleryEntry => !!oEntry && !oEntry.published)
    if (aEntries.length) mResult.set(oCustomer.id, aEntries)
  }
  return mResult
}

export interface CatalogueRow {
  oEntry: GalleryEntry
  oItem: ShopItem
  oPrices: Partial<Record<CircleKey, number>> | null
  sHash: string // what was decided for the card (its fields, its quote, the rules), to spot changes
}

export interface Catalogue {
  aRows: CatalogueRow[]
  aPrivate: CatalogueRow[] // commissions by code, published in the catalogue or not
  oTerms: Record<CircleKey, ShopTierTerms>
  oSnapshot: ShopSnapshot
}

/** Every published card with its prices, the order terms of each tier and the snapshot for the inbox. */
export function buildCatalogue(
  oData: Pick<DataSet, 'gallery' | 'prints' | 'projects' | 'quotes' | 'sales'>,
  mFilaments: Map<string, Filament>,
  mCosts: Map<string, PrintCosts>,
  oRules: PricingSettings,
  fFailureRate: number,
  sNow: string,
): Catalogue {
  const toRow = (oEntry: GalleryEntry): CatalogueRow => {
    const oItem = shopItem(oEntry, oData, mFilaments)
    const oPrices = oEntry.unavailable ? null : entryPrices(oEntry, oData, mCosts, oRules, fFailureRate)
    return { oEntry, oItem, oPrices, sHash: cardHash(oEntry, oData, oRules) }
  }
  const aRows = oData.gallery
    .filter((oEntry) => oEntry.published)
    .map(toRow)
    .sort((oLeft, oRight) => oRight.oItem.date.localeCompare(oLeft.oItem.date) || oLeft.oItem.title.localeCompare(oRight.oItem.title, 'es'))
  const aPrivate = oData.gallery.filter((oEntry) => oEntry.privateCode).map(toRow)
  const oTerms = Object.fromEntries(oRules.circles.map((oCircle) => [oCircle.key, { fee: orderFee(oCircle, oRules), minOrder: oCircle.minOrder }])) as Record<CircleKey, ShopTierTerms>
  const oSnapshot: ShopSnapshot = {
    generatedAt: sNow,
    items: Object.fromEntries(
      [...aRows, ...aPrivate]
        .filter((oRow) => oRow.oPrices)
        .map((oRow) => [oRow.oEntry.id, { title: oRow.oItem.title, prices: oRow.oPrices!, ...(oRow.oEntry.privateCode && oRow.oEntry.privateFor ? { only: oRow.oEntry.privateFor } : {}) }]),
    ),
    tiers: oTerms,
  }
  return { aRows, aPrivate, oTerms, oSnapshot }
}

/**
 * Fingerprint of what was decided for a card: its own fields, the quote its prices
 * come from and the price rules. What follows by itself (real costs as prints are
 * added, the failure rate of the last days, units sold, print dates) is left out:
 * it goes online with the next publish and never shows as «Cambios sin publicar».
 */
export const CARD_HASH_VERSION = 'v2:'
export function cardHash(oEntry: GalleryEntry, oData: Pick<DataSet, 'quotes'>, oRules: PricingSettings): string {
  const oQuote = oEntry.quoteId ? oData.quotes.find((oCandidate) => oCandidate.id === oEntry.quoteId) : undefined
  const oCard = {
    title: oEntry.title.trim(),
    description: oEntry.description?.trim() ?? '',
    photos: oEntry.photos.filter(Boolean),
    designer: oEntry.designer?.trim() ?? '',
    creditUrl: oEntry.creditUrl?.trim() ?? '',
    license: oEntry.license?.trim() ?? '',
    showPrintTime: oEntry.showPrintTime,
    forSale: oEntry.forSale !== false,
    printId: oEntry.printId ?? '',
    projectId: oEntry.projectId ?? '',
    // Only when set, so the fingerprints of the other cards stay as they were
    ...(oEntry.unavailable ? { unavailable: true } : {}),
  }
  const oPriceSource = oQuote
    ? { units: oQuote.units, handMinutes: oQuote.handMinutes, basis: oQuote.basis, failureRate: oQuote.failureRate, prices: oQuote.prices ?? {}, ...(oQuote.source === 'commission' ? { source: oQuote.source } : {}) }
    : null
  return CARD_HASH_VERSION + hashText(JSON.stringify({ oCard, oPriceSource, sQuote: oEntry.quoteId ?? '', oRules }))
}

/** Fingerprint of everything a publish depends on besides the cards: invitations, discount codes, terms and texts. */
/** What opens the shop and what it says to everyone: invitations (code, tier, name), discount codes and texts. */
function accessParts(oData: Pick<DataSet, 'customers' | 'discounts' | 'settings'>) {
  const aInvites = oData.customers
    .filter((oCustomer) => oCustomer.invite && !oCustomer.invite.revoked)
    .map((oCustomer) => [oCustomer.id, oCustomer.invite!.code, oCustomer.circle, firstName(oCustomer.name)])
    .sort()
  const aCodes = oData.discounts.map((oCode) => [oCode.code, oCode.pct, oCode.active, oCode.customerId ?? '', oCode.validUntil ?? '', oCode.note?.trim() ?? '']).sort()
  const oShop = oData.settings.shop
  return { aInvites, aCodes, sName: oShop?.name ?? '', sWelcome: oShop?.welcome ?? '', sEndpoint: oShop?.endpoint ?? '', oPrivacy: privacyOwner(oShop) }
}

/** Changes here go online by themselves (useShopLive); cards wait for «Publicar tienda». */
export const accessHash = (oData: Pick<DataSet, 'customers' | 'discounts' | 'settings'>): string => hashText(JSON.stringify(accessParts(oData)))

/**
 * What goes online by itself: access (invitations, codes, texts), the units ready
 * of each published card and the withdrawn pieces of each person's orders.
 */
export function liveHash(oData: Pick<DataSet, 'customers' | 'discounts' | 'settings' | 'gallery' | 'quotes' | 'sales' | 'orders'> & Partial<Pick<DataSet, 'prints' | 'projects'>>): string {
  const aReady = oData.gallery
    .filter((oEntry) => oEntry.published)
    .map((oEntry) => [oEntry.id, entryReady(oEntry, oData)])
    .sort()
  const aOrdered = [...orderedOutside(oData)].map(([sCustomerId, aEntries]) => [sCustomerId, aEntries.map((oEntry) => oEntry.id).sort()]).sort()
  // Commissions go online by themselves: their code, who may order them and what was decided for their card
  const oRules = pricingOf(oData.settings)
  const aPrivate = oData.gallery
    .filter((oEntry) => oEntry.privateCode)
    .map((oEntry) => [oEntry.id, oEntry.privateCode, oEntry.privateFor ?? '', cardHash(oEntry, oData, oRules)])
    .sort()
  // Only when there is something, so the fingerprint of a shop without them stays as it was
  return hashText(JSON.stringify({ ...accessParts(oData), aReady, ...(aOrdered.length ? { aOrdered } : {}), ...(aPrivate.length ? { aPrivate } : {}) }))
}

export function shopHash(oCatalogue: Catalogue, oData: Pick<DataSet, 'customers' | 'discounts' | 'settings'>): string {
  return hashText(JSON.stringify({ aRows: oCatalogue.aRows.map((oRow) => oRow.sHash), oTerms: oCatalogue.oTerms, ...accessParts(oData) }))
}
