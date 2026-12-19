<script setup lang="ts">
/* Picture of a print or of a print in parts: a pasted image, a plate render from
   a .3mf, an uploaded image or a web address. Files can also be dropped on the
   picture, and Ctrl+V pastes a copied image while the field is on screen. */
import { mdiContentPaste, mdiCubeOutline, mdiDeleteOutline, mdiImageOutline, mdiUpload } from '@mdi/js'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import PlatePickerDialog from './PlatePickerDialog.vue'
import PrintThumb from './PrintThumb.vue'
import { isRepoPhoto, savePhoto } from '../lib/photos'
import type { ThreeMfFile, ThreeMfPlate } from '../lib/threemf'
import type { FilamentUsage } from '../domain/types'

const sPhoto = defineModel<string | undefined>({ required: true })
const oProps = defineProps<{ sTitle: string; aUsage: FilamentUsage[]; iSize: number; iHeight?: number; sFallback?: string; bNoModel?: boolean }>()
const emit = defineEmits<{ plate: [oPlate: ThreeMfPlate, oFile: ThreeMfFile] }>()

const bPicker = ref(false)
const oDroppedFile = ref<File | null>(null)
const bBusy = ref(false)
const sError = ref('')
const bDragging = ref(false)
const oImageInput = ref<HTMLInputElement | null>(null)
const oModelInput = ref<HTMLInputElement | null>(null)

const bRepo = computed(() => isRepoPhoto(sPhoto.value))
const oThumb = computed(() => ({ photo: sPhoto.value || oProps.sFallback, usage: oProps.aUsage, title: oProps.sTitle }))
const sUrl = computed({
  get: () => (bRepo.value ? '' : (sPhoto.value ?? '')),
  set: (sValue: string | null) => (sPhoto.value = sValue?.trim() || undefined),
})

async function useImage(oBlob: Blob) {
  bBusy.value = true
  sError.value = ''
  try {
    sPhoto.value = await savePhoto(oBlob)
  } catch (oError) {
    sError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bBusy.value = false
  }
}

const openPicker = (oFile: File | null = null) => {
  oDroppedFile.value = oFile
  bPicker.value = true
}

async function onPlate(aPlates: ThreeMfPlate[], oFile: ThreeMfFile) {
  const oPlate = aPlates[0]
  if (!oPlate?.oImage) return void (sError.value = 'La placa elegida no tiene imagen.')
  await useImage(oPlate.oImage)
  if (!sError.value) emit('plate', oPlate, oFile)
}

const onModelInput = (oEvent: Event) => {
  const oFile = (oEvent.target as HTMLInputElement).files?.[0]
  if (oFile) openPicker(oFile)
  ;(oEvent.target as HTMLInputElement).value = ''
}

const onImageInput = (oEvent: Event) => {
  const oFile = (oEvent.target as HTMLInputElement).files?.[0]
  if (oFile) void useImage(oFile)
  ;(oEvent.target as HTMLInputElement).value = ''
}

/** «Pegar imagen»: a copied picture first, otherwise a copied web address of an image. */
async function pasteFromClipboard() {
  sError.value = ''
  try {
    if (navigator.clipboard?.read) {
      for (const oItem of await navigator.clipboard.read()) {
        const sType = oItem.types.find((sCandidate) => sCandidate.startsWith('image/'))
        if (sType) return void (await useImage(await oItem.getType(sType)))
      }
    }
    const sText = ((await navigator.clipboard?.readText?.()) ?? '').trim()
    if (/^https?:\/\/(www\.)?makerworld\.com\//i.test(sText)) return void (sError.value = 'La dirección copiada es la de la página del modelo, no la de una imagen.')
    if (/^https?:\/\/\S+$/i.test(sText)) return void (sUrl.value = sText)
    sError.value = 'El portapapeles no contiene ninguna imagen.'
  } catch {
    sError.value = 'El navegador no permite leer el portapapeles desde el botón: Ctrl+V con el editor abierto pega la imagen.'
  }
}

/* Ctrl+V anywhere while this field is on screen (hidden editors stay mounted, so check) */
const oRoot = ref<HTMLElement | null>(null)
const onPaste = (oEvent: ClipboardEvent) => {
  const oElement = oRoot.value
  if (!oElement || !(oElement.checkVisibility?.() ?? oElement.offsetParent !== null)) return
  const oFile = [...(oEvent.clipboardData?.files ?? [])].find((oCandidate) => oCandidate.type.startsWith('image/'))
  if (!oFile) return
  oEvent.preventDefault()
  void useImage(oFile)
}
onMounted(() => document.addEventListener('paste', onPaste))
onBeforeUnmount(() => document.removeEventListener('paste', onPaste))

const onDrop = (oEvent: DragEvent) => {
  bDragging.value = false
  const oFile = oEvent.dataTransfer?.files?.[0]
  if (!oFile) return
  if (/\.3mf$/i.test(oFile.name)) openPicker(oFile)
  else if (oFile.type.startsWith('image/')) void useImage(oFile)
  else sError.value = 'Solo se admiten imágenes o ficheros .3mf.'
}
</script>

<template>
  <div ref="oRoot">
    <div
      class="photo-drop"
      :class="{ 'photo-drop--active': bDragging }"
      @dragover.prevent="bDragging = true"
      @dragleave="bDragging = false"
      @drop.prevent="onDrop"
    >
      <PrintThumb :o-print="oThumb" :i-size="iSize" :i-height="iHeight" class="mx-auto" />
      <v-progress-circular v-if="bBusy" indeterminate color="primary" class="photo-drop__busy" />
      <v-btn
        v-if="sPhoto"
        :icon="mdiDeleteOutline"
        size="small"
        variant="flat"
        class="photo-drop__remove"
        aria-label="Quitar imagen"
        title="Quitar imagen"
        @click="sPhoto = undefined"
      />
    </div>

    <div class="photo-actions mt-3">
      <v-btn class="photo-actions__paste" variant="tonal" color="primary" :prepend-icon="mdiContentPaste" :loading="bBusy" @click="pasteFromClipboard">Pegar imagen</v-btn>
      <v-btn size="small" variant="tonal" :class="{ 'photo-actions__paste': oProps.bNoModel }" :prepend-icon="mdiUpload" @click="oImageInput?.click()">Subir imagen</v-btn>
      <v-btn v-if="!oProps.bNoModel" size="small" variant="tonal" :prepend-icon="mdiCubeOutline" @click="oModelInput?.click()">Placa del .3mf</v-btn>
    </div>
    <input ref="oImageInput" type="file" accept="image/*" hidden @change="onImageInput" />
    <input ref="oModelInput" type="file" accept=".3mf" hidden @change="onModelInput" />

    <div v-if="bRepo" class="text-caption text-medium-emphasis mt-2">Imagen guardada junto a los datos.</div>
    <v-text-field
      v-else
      v-model="sUrl"
      :prepend-inner-icon="mdiImageOutline"
      label="O dirección web de la imagen"
      density="compact"
      class="mt-3"
      clearable
      hide-details
    />
    <v-alert v-if="sError" type="error" variant="tonal" density="compact" class="mt-2">{{ sError }}</v-alert>

    <PlatePickerDialog v-model="bPicker" :o-initial-file="oDroppedFile" @picked="onPlate" />
  </div>
</template>

<style scoped>
.photo-drop {
  position: relative;
  border-radius: 12px;
  outline: 2px dashed transparent;
  outline-offset: 4px;
  transition: outline-color 0.15s;
}
.photo-drop--active {
  outline-color: rgb(var(--v-theme-primary));
}
.photo-drop__remove {
  position: absolute;
  top: 8px;
  right: 8px;
  background: rgba(var(--v-theme-surface), 0.85) !important;
}
.photo-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.photo-actions__paste {
  grid-column: 1 / -1;
}
.photo-drop__busy {
  position: absolute;
  inset: 0;
  margin: auto;
}
</style>
