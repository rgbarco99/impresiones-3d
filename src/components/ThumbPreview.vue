<script setup lang="ts">
/* Larger picture next to the thumbnail under the pointer. Never takes clicks. */
import { computed } from 'vue'
import { oPreview } from '../composables/useLightbox'
import { sizedPhotoUrl, usePhotoSrc } from '../lib/photos'

const SIZE = 260
const GAP = 12

const sSrc = usePhotoSrc(() => (oPreview.bOpen ? oPreview.sPhoto : undefined))
const sImage = computed(() => (sSrc.value ? sizedPhotoUrl(sSrc.value, 640) : ''))

/* Right of the thumbnail when it fits, otherwise left; always inside the window */
const oStyle = computed(() => {
  const iWidth = window.innerWidth
  const iHeight = window.innerHeight
  const fLeft = oPreview.fRight + GAP + SIZE <= iWidth ? oPreview.fRight + GAP : Math.max(GAP, oPreview.fLeft - GAP - SIZE)
  const fCentre = (oPreview.fTop + oPreview.fBottom) / 2
  const fTop = Math.min(Math.max(GAP, fCentre - SIZE / 2), iHeight - SIZE - GAP)
  return { left: `${fLeft}px`, top: `${fTop}px`, width: `${SIZE}px`, height: `${SIZE}px` }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="preview">
      <div v-if="oPreview.bOpen && sImage" class="thumb-preview" :style="oStyle" aria-hidden="true">
        <img :src="sImage" :alt="oPreview.sTitle" referrerpolicy="no-referrer" />
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.thumb-preview {
  position: fixed;
  z-index: 3000;
  pointer-events: none;
  border-radius: 12px;
  overflow: hidden;
  background: rgb(var(--v-theme-surface-bright));
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
}
.thumb-preview img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.preview-enter-active,
.preview-leave-active {
  transition: opacity 0.12s, transform 0.12s;
}
.preview-enter-from,
.preview-leave-to {
  opacity: 0;
  transform: scale(0.96);
}
@media (prefers-reduced-motion: reduce) {
  .preview-enter-active,
  .preview-leave-active {
    transition: none;
  }
}
</style>
