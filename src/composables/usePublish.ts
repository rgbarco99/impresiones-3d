/* What is waiting to go online in the private shop and the single "Publicar" action. */

import { computed, ref } from 'vue'
import { useLookups } from './useLookups'
import { todayIso } from '../domain/calc'
import { galleryStatus, type GalleryStatus } from '../domain/gallery'
import { failureRate, pricingOf } from '../domain/pricing'
import { cardForQuote, cardOfQuote } from '../domain/quoteShop'
import { createRecord, touch } from '../domain/records'
import { buildCatalogue, shopHash } from '../domain/shopCatalog'
import type { GalleryEntry, Quote } from '../domain/types'
import { publishShop } from '../lib/shopPublish'
import { markPublishError, markPublishing, watchDeploy } from './shopLive'
import { useDataStore } from '../stores/data'

const bPublishing = ref(false)

export function usePublish() {
  const oDataStore = useDataStore()
  const { mFilaments, mCosts } = useLookups()

  const oCatalogue = computed(() => {
    const oData = oDataStore.oData
    if (!oData) return null
    const oRules = pricingOf(oData.settings)
    return buildCatalogue(oData, mFilaments.value, mCosts.value, oRules, failureRate(oData.prints, mCosts.value, todayIso(), oRules.failureWindowDays).fRate, '')
  })

  const mEntryStatus = computed(() => {
    const oData = oDataStore.oData
    const mStatus = new Map<string, GalleryStatus>()
    if (!oData || !oCatalogue.value) return mStatus
    for (const oEntry of oData.gallery) {
      const oRow = oCatalogue.value.aRows.find((oCandidate) => oCandidate.oEntry.id === oEntry.id)
      mStatus.set(oEntry.id, galleryStatus(oEntry, oRow?.sHash ?? ''))
    }
    return mStatus
  })
  const isPending = (sStatus: GalleryStatus | undefined) => sStatus === 'changed' || sStatus === 'withdrawing'
  const iPendingCards = computed(() => [...mEntryStatus.value.values()].filter(isPending).length)
  /** Invitations, discount codes, rules or texts changed since the last publish. */
  const bShopChanged = computed(() => {
    const oData = oDataStore.oData
    if (!oData || !oCatalogue.value) return false
    if (!oData.settings.shop?.publishedHash) return oCatalogue.value.aRows.length > 0 || oData.customers.some((oCustomer) => oCustomer.invite)
    return shopHash(oCatalogue.value, oData) !== oData.settings.shop.publishedHash
  })
  const iPending = computed(() => iPendingCards.value + (bShopChanged.value && iPendingCards.value === 0 ? 1 : 0))

  /** Saves what is queued, publishes, and records what went online. Returns a message for the user. */
  async function publish(): Promise<string> {
    if (!oDataStore.oData || bPublishing.value) return ''
    bPublishing.value = true
    markPublishing()
    try {
      await oDataStore.flush()
      const oResult = await publishShop(oDataStore.oData!, mFilaments.value, mCosts.value, todayIso())
      for (const oEntry of oResult.aEntries) await oDataStore.upsert('gallery', touch<GalleryEntry>(oEntry))
      await oDataStore.saveSettings({ ...oDataStore.oData!.settings, shop: oResult.oShop })
      await oDataStore.flush()
      watchDeploy(oResult.oShop.publishedAt)
      const sItems = oResult.iItems === 1 ? '1 pieza' : `${oResult.iItems} piezas`
      const sInvites = oResult.iInvites === 1 ? '1 invitación' : `${oResult.iInvites} invitaciones`
      return `Tienda publicada: ${sItems} y ${sInvites}. Visible en uno o dos minutos, cuando termine el despliegue.`
    } catch (oError) {
      markPublishError(oError instanceof Error ? oError.message : String(oError))
      throw oError
    } finally {
      bPublishing.value = false
    }
  }

  /** Puts the pieces of these quotes on sale at their prices and publishes the shop. */
  async function publishQuotes(aQuotes: Quote[]): Promise<string> {
    if (!oDataStore.oData || bPublishing.value) return ''
    for (const oQuote of aQuotes) {
      const oCard = cardForQuote(oQuote, oDataStore.oData)
      await oDataStore.upsert('gallery', oCard.id ? touch(oCard as GalleryEntry) : createRecord<GalleryEntry>(oCard))
    }
    return publish()
  }

  /** Takes the piece of a quote out of the shop and publishes it. */
  async function withdrawQuote(oQuote: Quote): Promise<string> {
    if (!oDataStore.oData || bPublishing.value) return ''
    const oCard = cardOfQuote(oQuote, oDataStore.oData.gallery)
    if (oCard) await oDataStore.upsert('gallery', touch<GalleryEntry>({ ...oCard, published: false }))
    return publish()
  }

  /** Marks the piece of a quote as not available now (or available again) and publishes it. */
  async function setQuoteUnavailable(oQuote: Quote, bUnavailable: boolean): Promise<string> {
    if (!oDataStore.oData || bPublishing.value) return ''
    const oCard = cardOfQuote(oQuote, oDataStore.oData.gallery)
    if (!oCard) return ''
    const { unavailable: _bOld, ...oRest } = oCard
    await oDataStore.upsert('gallery', touch<GalleryEntry>(bUnavailable ? { ...oRest, unavailable: true } : oRest))
    return publish()
  }

  return { bPublishing, mEntryStatus, iPending, iPendingCards, bShopChanged, publish, publishQuotes, withdrawQuote, setQuoteUnavailable, oCatalogue }
}
