/* What is waiting to go online (gallery cards) and the single "Publicar" action. */

import { computed, ref } from 'vue'
import { useLookups } from './useLookups'
import { galleryStatus, publicEntry, publicHash, slugify, type GalleryStatus } from '../domain/gallery'
import { touch } from '../domain/records'
import type { GalleryEntry } from '../domain/types'
import { assignSlugs, publishGallery } from '../lib/galleryPublish'
import { useDataStore } from '../stores/data'

const bPublishing = ref(false)

export function usePublish() {
  const oDataStore = useDataStore()
  const { mFilaments } = useLookups()

  const mSlugs = computed(() => assignSlugs((oDataStore.oData?.gallery ?? []).filter((oEntry) => oEntry.published)))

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
  const isPending = (sStatus: GalleryStatus | undefined) => sStatus === 'changed' || sStatus === 'withdrawing'
  const iPending = computed(() => [...mEntryStatus.value.values()].filter(isPending).length)

  /** Saves what is queued, publishes, and records what went online. Returns a message for the user. */
  async function publish(): Promise<string> {
    if (!oDataStore.oData || bPublishing.value) return ''
    bPublishing.value = true
    try {
      await oDataStore.flush()
      const oResult = await publishGallery(oDataStore.oData!, mFilaments.value)
      for (const oEntry of oResult.aEntries) await oDataStore.upsert('gallery', touch<GalleryEntry>(oEntry))
      const sCards = oResult.iCards === 1 ? '1 ficha' : `${oResult.iCards} fichas`
      return `Publicado: ${sCards}. Visible en la web en uno o dos minutos, cuando termine el despliegue.`
    } finally {
      bPublishing.value = false
    }
  }

  return { bPublishing, mEntryStatus, iPending, publish }
}
