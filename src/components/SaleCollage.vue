<script setup lang="ts">
/* Square thumbnail of what a sale or an order holds: one picture, or a collage
   of up to four (two halves, a half and two quarters, or four quarters). A piece
   without a photo shows the colours of its spools. */
import { mdiReceiptTextOutline } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import type { SalePicture } from '../domain/salePictures'
import { isRepoPhoto, resolvePhoto, sizedPhotoUrl } from '../lib/photos'

const oProps = withDefaults(defineProps<{ aPictures: SalePicture[]; iSize?: number }>(), { iSize: 48 })

const aSources = ref<string[]>([]) // what each cell shows ('' = colours)
const aTried = ref<number[]>([]) // candidate photo each cell is on
const sPhotoKey = computed(() => oProps.aPictures.map((oPicture) => oPicture.aPhotos.join('\t')).join('\n'))

const sourceOf = async (sPhoto: string) => (isRepoPhoto(sPhoto) ? ((await resolvePhoto(sPhoto)) ?? '') : sizedPhotoUrl(sPhoto, oProps.iSize * 3))

/** Shows the first candidate from iFrom on that can be fetched. */
async function loadCell(iIndex: number, iFrom: number, sKey: string) {
  const aPhotos = oProps.aPictures[iIndex]?.aPhotos ?? []
  for (let iTry = iFrom; iTry < aPhotos.length; iTry++) {
    const sSource = await sourceOf(aPhotos[iTry])
    if (sPhotoKey.value !== sKey) return
    if (sSource) {
      aSources.value[iIndex] = sSource
      aTried.value[iIndex] = iTry
      return
    }
  }
  aSources.value[iIndex] = ''
  aTried.value[iIndex] = aPhotos.length
}
watch(
  sPhotoKey,
  (sKey) => {
    aSources.value = oProps.aPictures.map(() => '')
    aTried.value = oProps.aPictures.map(() => 0)
    oProps.aPictures.forEach((_oPicture, iIndex) => void loadCell(iIndex, 0, sKey))
  },
  { immediate: true },
)
/* A web photo that does not load (gone, offline) gives way to the next one */
const onError = (iIndex: number) => void loadCell(iIndex, (aTried.value[iIndex] ?? 0) + 1, sPhotoKey.value)

const sTitle = computed(() => oProps.aPictures.map((oPicture) => oPicture.sTitle).join(', '))
const bands = (aColors: string[]) => {
  if (!aColors.length) return undefined
  const fStep = 100 / aColors.length
  return `linear-gradient(to right, ${aColors.map((sColor, iIndex) => `${sColor} ${iIndex * fStep}% ${(iIndex + 1) * fStep}%`).join(', ')})`
}
</script>

<template>
  <div class="collage" :class="`collage--${aPictures.length}`" :style="{ width: `${iSize}px`, height: `${iSize}px` }" :title="sTitle || undefined">
    <v-icon v-if="!aPictures.length" :icon="mdiReceiptTextOutline" :size="Math.round(iSize * 0.45)" class="collage__empty text-medium-emphasis" />
    <div v-for="(oPicture, iIndex) in aPictures" :key="oPicture.sKey" class="collage__cell" :style="{ background: aSources[iIndex] ? undefined : bands(oPicture.aColors) }">
      <img v-if="aSources[iIndex]" :src="aSources[iIndex]" :alt="oPicture.sTitle" loading="lazy" referrerpolicy="no-referrer" @error="onError(iIndex)" />
    </div>
  </div>
</template>

<style scoped>
.collage {
  flex: none;
  display: grid;
  gap: 1px;
  overflow: hidden;
  border-radius: 8px;
  background: rgba(var(--v-border-color), 0.18);
  border: 1px solid rgba(var(--v-border-color), 0.18);
}
.collage--0 {
  place-items: center;
  background: rgb(var(--v-theme-surface-bright));
}
.collage--2 {
  grid-template-columns: 1fr 1fr;
}
.collage--3,
.collage--4 {
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr 1fr;
}
.collage--3 > .collage__cell:first-child {
  grid-row: span 2;
}
.collage__cell {
  min-width: 0;
  min-height: 0;
  background: rgb(var(--v-theme-surface-bright));
}
.collage__cell img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
