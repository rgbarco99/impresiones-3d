<script setup lang="ts">
/* Publishes the shop by itself when what opens it changes (invitations with
   their tier and name, discount codes, the shop texts) or the units ready of a
   published piece (set aside in its quote, less the ones sold). Only after a sync with GitHub
   (never from an old local copy), only if the shop is in use, and a failed
   publish is not retried until something changes again. Cards still wait for
   «Publicar tienda» in Galería. Also checks once what is online. */
import { computed, watch } from 'vue'
import { oShopLive, watchDeploy } from '../composables/shopLive'
import { usePublish } from '../composables/usePublish'
import { liveHash } from '../domain/shopCatalog'
import { useDataStore } from '../stores/data'

const PUBLISH_DELAY_MS = 2500

const oDataStore = useDataStore()
const { publish, bPublishing } = usePublish()
const sCurrent = computed(() => (oDataStore.oData ? liveHash(oDataStore.oData) : ''))
const sPublished = computed(() => oDataStore.oData?.settings.shop?.liveHash ?? '')
const bInUse = computed(() => {
  const oData = oDataStore.oData
  return !!oData && (!!oData.settings.shop?.publishedAt || oData.customers.some((oCustomer) => oCustomer.invite && !oCustomer.invite.revoked))
})

let iTimer: ReturnType<typeof setTimeout> | undefined
let sFailedFor = ''
watch(
  [sCurrent, sPublished, bInUse, () => oDataStore.sLastSync],
  () => {
    clearTimeout(iTimer)
    if (!sCurrent.value || !oDataStore.sLastSync || !bInUse.value) return
    if (sCurrent.value === sPublished.value || sCurrent.value === sFailedFor) return
    iTimer = setTimeout(async () => {
      if (bPublishing.value || sCurrent.value === sPublished.value) return
      const sTrying = sCurrent.value
      try {
        await publish()
      } catch {
        sFailedFor = sTrying
      }
    }, PUBLISH_DELAY_MS)
  },
  { immediate: true },
)

/* What is online when the app opens */
watch(
  () => oDataStore.oData?.settings.shop?.publishedAt,
  (sPublishedAt) => {
    if (sPublishedAt && oShopLive.sState === 'none') watchDeploy(sPublishedAt)
  },
  { immediate: true },
)
</script>

<template>
  <span hidden />
</template>
