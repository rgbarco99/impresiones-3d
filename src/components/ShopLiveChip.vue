<script setup lang="ts">
/* State of the shop online: publishing, deploying (GitHub Pages), online or a problem. */
import { mdiAlertCircleOutline, mdiCheckCircleOutline, mdiCloudUploadOutline, mdiStorefrontOutline } from '@mdi/js'
import { computed } from 'vue'
import { oShopLive, shopLiveText } from '../composables/shopLive'

const oLook = computed(() => {
  switch (oShopLive.sState) {
    case 'publishing':
    case 'deploying':
      return { sColor: 'info', sIcon: mdiCloudUploadOutline, bBusy: true }
    case 'live':
      return { sColor: 'success', sIcon: mdiCheckCircleOutline, bBusy: false }
    case 'slow':
      return { sColor: 'warning', sIcon: mdiAlertCircleOutline, bBusy: true }
    case 'error':
      return { sColor: 'error', sIcon: mdiAlertCircleOutline, bBusy: false }
    default:
      return { sColor: undefined, sIcon: mdiStorefrontOutline, bBusy: false }
  }
})
</script>

<template>
  <v-chip size="small" variant="tonal" :color="oLook.sColor" class="shop-live" role="status" :title="oShopLive.sError || undefined">
    <v-progress-circular v-if="oLook.bBusy" indeterminate size="12" width="2" class="mr-2" />
    <v-icon v-else :icon="oLook.sIcon" size="16" class="mr-1" />
    {{ shopLiveText() }}
  </v-chip>
</template>

<style scoped>
.shop-live {
  max-width: 100%;
}
</style>
