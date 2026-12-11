/* What is waiting to go online (gallery cards and quotes) and the single
   "Publicar" action shared by Galería and Calculadora. */

import { computed, ref } from 'vue'
import { useLookups } from './useLookups'
import { galleryStatus, publicEntry, publicHash, slugify, type GalleryStatus } from '../domain/gallery'
import { publicQuote, quoteHash } from '../domain/priceList'
import { pricingOf } from '../domain/pricing'
import { touch } from '../domain/records'
import type { GalleryEntry, Quote } from '../domain/types'
import { assignSlugs, publishGallery } from '../lib/galleryPublish'
import { useDataStore } from '../stores/data'

const bPublishing = ref(false)

export function usePublish() {
  const oDataStore = useDataStore()
  const { mFilaments } = useLookups()

  const mSlugs = computed(() => assignSlugs((oDataStore.oData?.gallery ?? []).filter((oEntry) => oEntry.published)))
  const oRules = computed(() => pricingOf(oDataStore.oData?.settings ?? {}))

  const mEntryStatus = computed(() => {
    const oData = oDataStore.oData
    const mStatus = new Map<string, GalleryStatus>()
    if (!oData) return mStatus
    for (const oEntry of oData.gallery) {
      const oPublic = publicEntry(oEntry, oData, mFilaments.value, mSlugs.value.get(oEntry.id) ?? oEntry.slug ?? slugify(oEntry.title))
      mStatus.set(oEntry.id, galleryStatus(oEntry, publicHash(oPublic)))
    }
    return mStatus
  })
  const mQuoteStatus = computed(() => {
    const oData = oDataStore.oData
    const mStatus = new Map<string, GalleryStatus>()
    if (!oData) return mStatus
    for (const oQuote of oData.quotes) mStatus.set(oQuote.id, galleryStatus(oQuote, quoteHash(publicQuote(oQuote, oData, mFilaments.value, oRules.value, mSlugs.value))))
    return mStatus
  })
  const isPending = (sStatus: GalleryStatus | undefined) => sStatus === 'changed' || sStatus === 'withdrawing'
  const iPendingCards = computed(() => [...mEntryStatus.value.values()].filter(isPending).length)
  const iPendingQuotes = computed(() => [...mQuoteStatus.value.values()].filter(isPending).length)
  const iPending = computed(() => iPendingCards.value + iPendingQuotes.value)

  /** Saves what is queued, publishes, and records what went online. Returns a message for the user. */
  async function publish(): Promise<string> {
    if (!oDataStore.oData || bPublishing.value) return ''
    bPublishing.value = true
    try {
      await oDataStore.flush()
      const oData = oDataStore.oData!
      const oResult = await publishGallery(oData, mFilaments.value)
      for (const oEntry of oResult.aEntries) await oDataStore.upsert('gallery', touch<GalleryEntry>(oEntry))
      for (const oQuote of oResult.aQuotes) await oDataStore.upsert('quotes', touch<Quote>(oQuote))
      if (oResult.oPricing) await oDataStore.saveSettings({ ...oDataStore.oData!.settings, pricing: oResult.oPricing })
      const sCards = oResult.iCards === 1 ? '1 ficha' : `${oResult.iCards} fichas`
      const sPrices = oResult.iPriceItems === 1 ? '1 presupuesto' : `${oResult.iPriceItems} presupuestos`
      return `Publicado: ${sCards} y ${sPrices}. Visible en la web en uno o dos minutos, cuando termine el despliegue.`
    } finally {
      bPublishing.value = false
    }
  }

  return { bPublishing, mEntryStatus, mQuoteStatus, iPending, iPendingCards, iPendingQuotes, publish, oRules }
}
