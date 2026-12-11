<script setup lang="ts">
/* One photo of a gallery card, from the data repo or a web address, filling its box. */
import { computed } from 'vue'
import { sizedPhotoUrl, usePhotoSrc } from '../lib/photos'

const oProps = withDefaults(defineProps<{ sPhoto: string; sAlt: string; iWidth?: number; bContain?: boolean }>(), { iWidth: 400, bContain: false })
const sSrc = usePhotoSrc(() => oProps.sPhoto)
const sImage = computed(() => (sSrc.value ? sizedPhotoUrl(sSrc.value, oProps.iWidth) : ''))
</script>

<template>
  <img v-if="sImage" :src="sImage" :alt="sAlt" class="gallery-photo" :class="{ 'gallery-photo--contain': bContain }" loading="lazy" />
  <div v-else class="gallery-photo gallery-photo--empty" />
</template>

<style scoped>
.gallery-photo {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.gallery-photo--contain {
  object-fit: contain;
}
.gallery-photo--empty {
  background: rgb(var(--v-theme-surface-bright));
}
</style>
