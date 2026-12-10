<script setup lang="ts">
/* Picture of a print: its photo when there is one; otherwise a small piece on the
   build plate, drawn in layers with the colours of the spools used. */
import { mdiPrinter3dNozzleOutline } from '@mdi/js'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useLookups } from '../composables/useLookups'
import { hidePreview, openLightbox, showPreview } from '../composables/useLightbox'
import { sizedPhotoUrl, usePhotoSrc } from '../lib/photos'
import type { Print } from '../domain/types'

const oProps = withDefaults(defineProps<{
    oPrint: Pick<Print, 'photo' | 'usage' | 'title'>
    iSize?: number
    iHeight?: number
    bRounded?: boolean
    bZoom?: boolean // bigger preview on hover, full photo on click
  }>(), {
  iSize: 40,
  bRounded: true,
})

const { mFilaments } = useLookups()
const bBroken = ref(false)
watch(
  () => oProps.oPrint.photo,
  () => (bBroken.value = false),
)
const sSrc = usePhotoSrc(() => oProps.oPrint.photo?.trim())

/** MakerWorld's CDN resizes on request: ask for a small version for list thumbnails. */
const sImage = computed(() => (!sSrc.value || bBroken.value ? '' : sizedPhotoUrl(sSrc.value, oProps.iSize * 3)))
const bCanZoom = computed(() => oProps.bZoom && !!sImage.value)

/** With a photo, a click shows it full size instead of reaching the row behind. */
const onClick = (oEvent: MouseEvent) => {
  if (!bCanZoom.value) return
  oEvent.stopPropagation()
  hidePreview()
  openLightbox(oProps.oPrint.photo ?? '', oProps.oPrint.title)
}
const onEnter = (oEvent: MouseEvent) => {
  if (bCanZoom.value) showPreview(oProps.oPrint.photo ?? '', oProps.oPrint.title, (oEvent.currentTarget as HTMLElement).getBoundingClientRect())
}
onBeforeUnmount(() => bCanZoom.value && hidePreview())

const aColors = computed(() =>
  oProps.oPrint.usage
    .map((oUsage) => mFilaments.value.get(oUsage.filamentId)?.colorHex)
    .filter((sColor): sColor is string => !!sColor),
)

const sBands = computed(() => {
  const aColorList = aColors.value
  if (aColorList.length === 0) return ''
  const fStep = 100 / aColorList.length
  return `linear-gradient(to bottom, ${aColorList.map((sColor, iIndex) => `${sColor} ${iIndex * fStep}% ${(iIndex + 1) * fStep}%`).join(', ')})`
})
</script>

<template>
  <div
    class="thumb"
    :class="{ 'thumb--round': bRounded, 'thumb--large': iSize >= 120, 'thumb--zoom': bCanZoom }"
    :style="{ width: `${iSize}px`, height: `${sImage ? iSize : (iHeight ?? iSize)}px` }"
    :title="bCanZoom ? undefined : oPrint.title"
    @click="onClick"
    @mouseenter="onEnter"
    @mouseleave="hidePreview"
  >
    <img v-if="sImage" :src="sImage" :alt="oPrint.title" loading="lazy" referrerpolicy="no-referrer" @error="bBroken = true" />
    <template v-else-if="sBands">
      <div class="thumb__scene">
        <div class="thumb__piece" :style="{ background: sBands }" />
        <div class="thumb__plate" />
      </div>
      <div v-if="iSize >= 120" class="thumb__caption">Sin foto</div>
    </template>
    <v-icon v-else :icon="mdiPrinter3dNozzleOutline" :size="Math.round(iSize * (iSize >= 120 ? 0.25 : 0.5))" class="text-medium-emphasis" />
  </div>
</template>

<style scoped>
.thumb {
  flex: none;
  display: grid;
  place-items: center;
  overflow: hidden;
  background: rgb(var(--v-theme-surface-bright));
  border: 1px solid rgba(var(--v-border-color), 0.18);
}
.thumb--round {
  border-radius: 8px;
}
.thumb--large {
  border-radius: 12px;
  grid-template-rows: 1fr auto;
  padding-bottom: 12px;
}
.thumb__scene {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  width: 70%;
  height: 72%;
}
.thumb--large .thumb__scene {
  width: 34%;
  height: 46%;
  align-self: end;
}
/* The piece: rounded top like a printed figure, layers bottom to top */
.thumb__piece {
  width: 74%;
  flex: 1 1 auto;
  border-radius: 45% 45% 10% 10% / 38% 38% 8% 8%;
  box-shadow: inset 0 0 0 1px rgba(var(--v-border-color), 0.28);
}
.thumb__plate {
  width: 100%;
  height: 9%;
  min-height: 2px;
  margin-top: 1px;
  border-radius: 2px;
  background: rgba(var(--v-border-color), 0.28);
}
.thumb__caption {
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.thumb--zoom {
  cursor: zoom-in;
}
.thumb--zoom:hover {
  outline: 2px solid rgba(var(--v-theme-primary), 0.7);
  outline-offset: 1px;
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>

