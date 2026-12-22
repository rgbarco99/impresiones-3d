<script setup lang="ts">
/* Opens a Bambu Studio .3mf and shows its plates as Bambu Studio renders them.
   One plate (picture for a print) or several (parts of a print in several parts). */
import { mdiCheckCircle, mdiClose, mdiCubeOutline, mdiFileUploadOutline } from '@mdi/js'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { analyzePlates, isUnsliced, OWN_PRINTER_MODEL, plateLabel, printerName, readThreeMf, UNSLICED_NOTICE, type ThreeMfFile, type ThreeMfPlate } from '../lib/threemf'
import { formatNumber } from '../lib/format'

const bOpen = defineModel<boolean>({ required: true })
// sPurpose, with one plate: the picture of a print, or the plate that replaces a part
// A part already in the piece: which plate it came from and what it is called
interface TakenPlate {
  iIndex: number
  sTitle: string
}
const oProps = withDefaults(defineProps<{ bMultiple?: boolean; oInitialFile?: File | null; aTakenPlates?: TakenPlate[]; sPurpose?: 'image' | 'swap'; sSubject?: string }>(), {
  bMultiple: false,
  oInitialFile: null,
  aTakenPlates: () => [],
  sPurpose: 'image',
  sSubject: '',
})
const emit = defineEmits<{ picked: [aPlates: ThreeMfPlate[], oFile: ThreeMfFile] }>()
const { smAndDown } = useDisplay()

const oFile = ref<ThreeMfFile | null>(null)
const bLoading = ref(false)
const sError = ref('')
const aSelected = ref<number[]>([])
const bDragging = ref(false)
const oInput = ref<HTMLInputElement | null>(null)

/* Object URLs for the plate renders, released when the dialog closes */
const mUrls = new Map<number, string>()
const releaseUrls = () => {
  for (const sUrl of mUrls.values()) URL.revokeObjectURL(sUrl)
  mUrls.clear()
}
onBeforeUnmount(releaseUrls)
const imageOf = (oPlate: ThreeMfPlate) => {
  if (!oPlate.oImage) return ''
  let sUrl = mUrls.get(oPlate.index)
  if (!sUrl) {
    sUrl = URL.createObjectURL(oPlate.oImage)
    mUrls.set(oPlate.index, sUrl)
  }
  return sUrl
}

async function load(oSource: File) {
  if (!/\.3mf$/i.test(oSource.name)) return void (sError.value = 'Solo se admiten ficheros .3mf de Bambu Studio.')
  bLoading.value = true
  sError.value = ''
  releaseUrls()
  try {
    oFile.value = await readThreeMf(oSource)
    aSelected.value = oProps.bMultiple ? oFile.value.aPlates.filter((oPlate) => !takenBy(oPlate)).map((oPlate) => oPlate.index) : []
  } catch (oError) {
    oFile.value = null
    sError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bLoading.value = false
  }
}

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  sError.value = ''
  if (oProps.oInitialFile) void load(oProps.oInitialFile)
})

const onInput = (oEvent: Event) => {
  const oSource = (oEvent.target as HTMLInputElement).files?.[0]
  if (oSource) void load(oSource)
  ;(oEvent.target as HTMLInputElement).value = ''
}
const onDrop = (oEvent: DragEvent) => {
  bDragging.value = false
  const oSource = oEvent.dataTransfer?.files?.[0]
  if (oSource) void load(oSource)
}

/* Sliced files: the G-code of the chosen plates is read before handing them over */
const bAnalyzing = ref(false)
const fAnalyzed = ref(0)
const sAnalyzing = ref('')
const bSliced = computed(() => !!oFile.value?.aPlates.some((oPlate) => oPlate.bGcode))
/* Project saved instead of exported: the figures would have to be typed by hand */
const bUnsliced = computed(() => !!oFile.value && isUnsliced(oFile.value))

async function hand(aPlates: ThreeMfPlate[]) {
  const oSource = oFile.value
  if (!oSource) return
  if (aPlates.some((oPlate) => oPlate.bGcode && !oPlate.oBreakdown)) {
    bAnalyzing.value = true
    fAnalyzed.value = 0
    try {
      await analyzePlates(oSource, aPlates, (iDone, iTotal, fShare) => {
        fAnalyzed.value = ((iDone + fShare) / iTotal) * 100
        sAnalyzing.value = iTotal === 1 ? 'Leyendo el G-code de la placa' : `Leyendo el G-code: placa ${iDone + 1} de ${iTotal}`
      })
    } catch (oError) {
      // The split is a bonus: the plates still go through with the sliced totals
      console.warn('G-code analysis failed', oError)
    } finally {
      bAnalyzing.value = false
    }
  }
  emit('picked', aPlates, oSource)
  bOpen.value = false
}

const toggle = (oPlate: ThreeMfPlate) => {
  if (!oFile.value || bAnalyzing.value) return
  if (!oProps.bMultiple) return void hand([oPlate])
  aSelected.value = aSelected.value.includes(oPlate.index)
    ? aSelected.value.filter((iIndex) => iIndex !== oPlate.index)
    : [...aSelected.value, oPlate.index]
}
const confirm = () => {
  if (!oFile.value) return
  void hand(oFile.value.aPlates.filter((oPlate) => aSelected.value.includes(oPlate.index)))
}

/**
 * The part that already holds this plate. By number, as the piece stores it;
 * and by name, because a .3mf exported again can move its plates about and
 * leave the numbers saying one thing and the names another.
 */
function takenBy(oPlate: ThreeMfPlate): string {
  const oByIndex = oProps.aTakenPlates.find((oTaken) => oTaken.iIndex === oPlate.index)
  if (oByIndex) return `Ya es una parte: «${oByIndex.sTitle}»`
  const sName = oPlate.name.trim().toLowerCase()
  const oByName = sName ? oProps.aTakenPlates.find((oTaken) => oTaken.sTitle.trim().toLowerCase() === sName) : undefined
  return oByName ? `Hay una parte «${oByName.sTitle}»` : ''
}
const mTaken = computed(() => new Map((oFile.value?.aPlates ?? []).map((oPlate) => [oPlate.index, takenBy(oPlate)])))

const sDuration = (iMinutes: number) => `${Math.floor(iMinutes / 60)} h ${String(iMinutes % 60).padStart(2, '0')} min`
const sMeta = (oPlate: ThreeMfPlate) => {
  const aParts: string[] = []
  if (oPlate.iPredictedMinutes) aParts.push(sDuration(oPlate.iPredictedMinutes))
  if (oPlate.fWeightG) aParts.push(`${formatNumber(Math.round(oPlate.fWeightG * 10) / 10)} g`)
  if (oPlate.objects.length) aParts.push(oPlate.objects.length === 1 ? '1 objeto' : `${oPlate.objects.length} objetos`)
  return aParts.join(', ')
}
const sTitle = computed(() => (oProps.bMultiple ? 'Partes desde un .3mf' : oProps.sPurpose === 'swap' ? 'Placa que sustituye a la parte' : 'Imagen de una placa'))
/* Which part is being replaced, and the file once it is open */
const sCaption = computed(() => [oProps.sSubject && `Sustituye a «${oProps.sSubject}»`, oFile.value?.sFileName].filter(Boolean).join(' · ') || 'Bambu Studio')
const sPickHint = computed(() =>
  oProps.bMultiple
    ? 'Cada placa marcada se añade como parte pendiente, con su imagen y su tiempo previsto.'
    : oProps.sPurpose === 'swap'
      ? 'La placa elegida pasa a ser la parte: imagen, tiempo previsto y gramos.'
      : 'La placa elegida pasa a ser la imagen.',
)
</script>

<template>
  <v-dialog v-model="bOpen" max-width="1100" :fullscreen="smAndDown" scrollable>
    <v-card class="editor">
      <div class="editor__head">
        <v-icon :icon="mdiCubeOutline" size="28" color="primary" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">{{ sCaption }}</div>
          <div class="text-h6">{{ sTitle }}</div>
        </div>
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" class="editor__close" @click="bOpen = false" />
      </div>
      <v-divider />

      <v-card-text>
        <input ref="oInput" type="file" accept=".3mf" hidden @change="onInput" />

        <div
          class="dropzone"
          :class="{ 'dropzone--active': bDragging, 'dropzone--compact': !!oFile }"
          role="button"
          tabindex="0"
          @click="oInput?.click()"
          @keydown.enter="oInput?.click()"
          @dragover.prevent="bDragging = true"
          @dragleave="bDragging = false"
          @drop.prevent="onDrop"
        >
          <v-icon :icon="mdiFileUploadOutline" :size="oFile ? 22 : 36" color="primary" />
          <div>
            <div class="font-weight-medium">{{ oFile ? 'Abrir otro .3mf' : 'Seleccionar o arrastrar un .3mf' }}</div>
            <div v-if="!oFile" class="text-body-2 text-medium-emphasis">
              Proyecto guardado en Bambu Studio o fichero laminado (.gcode.3mf). Cada placa trae su imagen renderizada.
            </div>
          </div>
        </div>

        <v-progress-linear v-if="bLoading" indeterminate color="primary" class="mt-4" />
        <div v-if="bAnalyzing" class="mt-4">
          <div class="text-body-2 mb-1">{{ sAnalyzing }}</div>
          <v-progress-linear :model-value="fAnalyzed" color="primary" height="6" rounded />
        </div>
        <v-alert v-if="sError" type="error" variant="tonal" density="compact" class="mt-4">{{ sError }}</v-alert>

        <template v-if="oFile && !bLoading">
          <div class="text-body-2 text-medium-emphasis mt-4 mb-3">
            {{ oFile.aPlates.length === 1 ? '1 placa' : `${oFile.aPlates.length} placas` }}.
            {{ sPickHint }}
            <template v-if="bSliced">Fichero laminado: del G-code se separan modelo, soporte, expulsado y torre.</template>
            <span v-else-if="bUnsliced" class="text-warning">{{ UNSLICED_NOTICE }}</span>
            <template v-if="oFile.sPrinterModel && oFile.sPrinterModel !== OWN_PRINTER_MODEL">
              Laminado para la {{ printerName(oFile.sPrinterModel) }}: el tiempo previsto puede no coincidir con la X2D.
            </template>
          </div>
          <div class="plates">
            <button
              v-for="oPlate in oFile.aPlates"
              :key="oPlate.index"
              type="button"
              class="plate"
              :class="{ 'plate--selected': aSelected.includes(oPlate.index), 'plate--taken': !!mTaken.get(oPlate.index) }"
              @click="toggle(oPlate)"
            >
              <div class="plate__image">
                <img v-if="oPlate.oImage" :src="imageOf(oPlate)" :alt="plateLabel(oPlate)" />
                <v-icon v-else :icon="mdiCubeOutline" size="40" class="text-medium-emphasis" />
                <v-icon v-if="bMultiple && aSelected.includes(oPlate.index)" :icon="mdiCheckCircle" color="primary" class="plate__check" />
              </div>
              <div class="plate__name">{{ plateLabel(oPlate) }}</div>
              <div class="plate__meta text-tabular">{{ sMeta(oPlate) }}</div>
              <div v-if="mTaken.get(oPlate.index)" class="plate__meta text-info">{{ mTaken.get(oPlate.index) }}</div>
            </button>
          </div>
        </template>
      </v-card-text>

      <template v-if="bMultiple">
        <v-divider />
        <v-card-actions class="editor__actions ga-2">
          <span class="text-body-2 text-medium-emphasis">{{ aSelected.length }} seleccionadas</span>
          <v-spacer />
          <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
          <v-btn color="primary" variant="flat" :disabled="aSelected.length === 0" :loading="bAnalyzing" @click="confirm">
            {{ aSelected.length === 1 ? 'Añadir 1 parte' : `Añadir ${aSelected.length} partes` }}
          </v-btn>
        </v-card-actions>
      </template>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.dropzone {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 24px;
  border: 2px dashed rgba(var(--v-border-color), 0.3);
  border-radius: 12px;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}
.dropzone--compact {
  padding: 10px 16px;
  border-width: 1px;
}
.dropzone:hover,
.dropzone:focus-visible,
.dropzone--active {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.06);
  outline: none;
}
.plates {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 12px;
}
.plate {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  padding: 8px 8px 10px;
  border-radius: 12px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface-light));
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.plate:hover,
.plate:focus-visible {
  border-color: rgb(var(--v-theme-primary));
  outline: none;
}
.plate--selected {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: inset 0 0 0 1px rgb(var(--v-theme-primary));
}
.plate--taken {
  opacity: 0.6;
}
.plate__image {
  position: relative;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  border-radius: 8px;
  background: rgb(var(--v-theme-surface-bright));
  overflow: hidden;
}
.plate__image img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.plate__check {
  position: absolute;
  top: 6px;
  right: 6px;
}
.plate__name {
  font-weight: 600;
  font-size: 0.875rem;
  line-height: 1.3;
  margin-top: 4px;
}
.plate__meta {
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
</style>
