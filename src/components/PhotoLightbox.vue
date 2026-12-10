<script setup lang="ts">
/* Shows one photo as large as the screen allows, and nothing else. */
import { mdiClose } from '@mdi/js'
import { computed } from 'vue'
import { oLightbox } from '../composables/useLightbox'
import { sizedPhotoUrl, usePhotoSrc } from '../lib/photos'

const sSrc = usePhotoSrc(() => (oLightbox.bOpen ? oLightbox.sPhoto : undefined))
const sLarge = computed(() => sizedPhotoUrl(sSrc.value, 1600))
</script>

<template>
  <v-dialog v-model="oLightbox.bOpen" max-width="min(1200px, 94vw)" content-class="lightbox" scrim="black">
    <div class="lightbox__frame" @click="oLightbox.bOpen = false">
      <img v-if="sLarge" :src="sLarge" :alt="oLightbox.sTitle" class="lightbox__image" @click.stop />
      <v-progress-circular v-else indeterminate color="primary" />
      <div class="lightbox__caption" @click.stop>{{ oLightbox.sTitle }}</div>
      <v-btn :icon="mdiClose" variant="flat" class="lightbox__close" aria-label="Cerrar" @click.stop="oLightbox.bOpen = false" />
    </div>
  </v-dialog>
</template>

<style scoped>
.lightbox__frame {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  cursor: zoom-out;
}
.lightbox__image {
  max-width: 100%;
  max-height: 84vh;
  object-fit: contain;
  border-radius: 12px;
  background: rgb(var(--v-theme-surface-bright));
  cursor: default;
}
.lightbox__caption {
  color: #fff;
  font-weight: 500;
  text-align: center;
  cursor: default;
}
.lightbox__close {
  position: absolute;
  top: 8px;
  right: 8px;
  background: rgba(0, 0, 0, 0.55) !important;
  color: #fff !important;
}
</style>
