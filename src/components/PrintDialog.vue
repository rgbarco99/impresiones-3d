<script setup lang="ts">
import { useOpenGuard } from '../composables/useOpenGuard'
import {
  mdiAlertOctagonOutline,
  mdiCalendarClock,
  mdiClose,
  mdiContentCopy,
  mdiReplay,
  mdiDelete,
  mdiAutoFix,
  mdiDivision,
  mdiLayersTripleOutline,
  mdiNoteTextOutline,
  mdiOpenInNew,
  mdiPlus,
  mdiRefresh,
  mdiStar,
  mdiAlbum,
  mdiTextRecognition,
} from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useDisplay } from 'vuetify'
import ColorSwatch from './ColorSwatch.vue'
import PhotoField from './PhotoField.vue'
import PrintThumb from './PrintThumb.vue'
import { useLookups } from '../composables/useLookups'
import { sell } from '../composables/useQuickActions'
import { itemStock } from '../domain/sales'
import { spoolsForShot, usageFromShot, type ShotSpool } from '../domain/shotUsage'
import { formatMinutes } from '../domain/running'
import { clipboardImage, readShot } from '../lib/ocr'
import type { SliceShot } from '../lib/sliceShot'
import { actualScenario, amortizationBase, eurPerHour, isClosed, pricePerGram, printCosts, resolveActiveScenario, todayIso, withFrozenRates } from '../domain/calc'
import { FAILURE_CAUSES, PRINT_STATUSES, PRINT_STATUS_COLOR } from '../domain/options'
import { cloneRecord, createRecord, touch } from '../domain/records'
import { duplicatePrint } from '../domain/duplicate'
import type { Print, PrintStatus } from '../domain/types'
import { plateSplit, type ThreeMfFile, type ThreeMfPlate } from '../lib/threemf'
import { knownCredits, LICENSES, normalizeLicense } from '../domain/gallery'
import { useOwnDesign } from '../composables/useOwnDesign'
import { usageFromSlice } from '../domain/colors'
import { formatDate, formatEur, formatNumber, formatRate } from '../lib/format'
import { useDataStore } from '../stores/data'
import { orderFields, orderValue } from '../domain/orderLines'
import OrderSelect from './OrderSelect.vue'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
/* oPatch: changes proposed on opening (e.g. "mark as printed"); nothing is saved until Guardar */
const oProps = defineProps<{ oPrint: Print | null; oDefaults?: Partial<Print>; oPatch?: Partial<Print> }>()

const oDataStore = useDataStore()
const { mFilaments, mStock, mCosts: mAllCosts, filamentLabel } = useLookups()
const { smAndDown, xs } = useDisplay()

type PrintDraft = Omit<Print, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Print, 'id' | 'createdAt' | 'updatedAt'>>

const emptyPrint = (): PrintDraft => ({
  title: '',
  date: todayIso(),
  status: 'En curso',
  units: 1,
  minutes: 0,
  usage: [],
  colors: [],
  ...oProps.oDefaults,
})

const oDraft = ref<PrintDraft>(emptyPrint())
const bNew = computed(() => !oDraft.value.id)
const sError = ref('')
const bConfirmDelete = ref(false)
const sDuplicated = ref('') // notice after «Duplicar»: the editor now shows the copy
/* A saved failure is copied to be printed again: the same button reads «Repetir» */
const bRetry = computed(() => {
  const sStatus = oDataStore.oData?.prints.find((oPrint) => oPrint.id === oDraft.value.id)?.status
  return sStatus === 'Fallida' || sStatus === 'Cancelada'
})

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  oDraft.value = oProps.oPrint ? cloneRecord(oProps.oPrint) : emptyPrint()
  if (oProps.oPatch) Object.assign(oDraft.value, cloneRecord(oProps.oPatch))
  oDraft.value.colors ??= []
  sError.value = ''
  bConfirmDelete.value = false
  oShotResult.value = null
  sShotError.value = ''
  sDuplicated.value = ''
})

/* ── Reading a screenshot of the slice result (Bambu Studio or Bambu Handy) ── */
const oShotInput = ref<HTMLInputElement | null>(null)
const bReadingShot = ref(false)
const oShotResult = ref<{ oShot: SliceShot; aMatches: ShotSpool[] } | null>(null)
const sShotError = ref('')

/** «Leer captura»: the image in the clipboard, otherwise a file to pick. */
async function readShotFromClipboard() {
  sShotError.value = ''
  const oBlob = await clipboardImage()
  if (oBlob) return applyShot(oBlob)
  oShotInput.value?.click()
}
const onShotFile = (oEvent: Event) => {
  const oFile = (oEvent.target as HTMLInputElement).files?.[0]
  if (oFile) void applyShot(oFile)
  ;(oEvent.target as HTMLInputElement).value = ''
}

/** Time, grams and spools from the screenshot go straight into the draft; saving stays a click away. */
async function applyShot(oBlob: Blob) {
  bReadingShot.value = true
  sShotError.value = ''
  oShotResult.value = null
  try {
    const oShot = await readShot(oBlob)
    if (!oShot) {
      sShotError.value = 'No se reconoce la captura: debe verse el panel «Resultado del corte» de Bambu Studio o «Detalles de impresión» de Bambu Handy.'
      return
    }
    const aMatches = spoolsForShot(oShot.filaments, oDataStore.oData?.filaments ?? [])
    const oDraftValue = oDraft.value
    if (oShot.minutes) oDraftValue.minutes = oShot.minutes
    if (oShot.kind === 'studio') {
      oDraftValue.modelG = oShot.modelG
      oDraftValue.purgeG = oShot.purgeG
    } else {
      // Handy gives one figure per filament: no split between model and purge
      oDraftValue.modelG = Math.round(oShot.filaments.reduce((fSum, oFilament) => fSum + oFilament.grams, 0) * 100) / 100
      oDraftValue.purgeG = 0
      if (oShot.startedAt) {
        oDraftValue.date = oShot.startedAt.slice(0, 10)
        oDraftValue.startedAt = new Date(oShot.startedAt).toISOString()
      }
      if (oShot.status && (oDraftValue.status === 'En curso' || oDraftValue.status === 'Pendiente')) oDraftValue.status = oShot.status
      if (oShot.title && !oDraftValue.title.trim()) oDraftValue.title = oShot.title
    }
    oDraftValue.usage = usageFromShot(aMatches)
    oDraftValue.usageEstimated = false
    oShotResult.value = { oShot, aMatches }
  } catch (oError) {
    sShotError.value = `No se ha podido leer la captura: ${oError instanceof Error ? oError.message : String(oError)}`
  } finally {
    bReadingShot.value = false
  }
}
const sShotSummary = computed(() => {
  const oShot = oShotResult.value?.oShot
  if (!oShot) return ''
  const sTime = oShot.minutes ? formatMinutes(oShot.minutes) : 'sin tiempo'
  if (oShot.kind === 'studio')
    return `Bambu Studio: ${sTime}; modelo + soporte ${formatNumber(oShot.modelG ?? 0)} g, expulsado + torre ${formatNumber(oShot.purgeG ?? 0)} g.`
  const fGrams = oShot.filaments.reduce((fSum, oFilament) => fSum + oFilament.grams, 0)
  const sWhen = oShot.startedAt ? ` del ${oShot.startedAt.slice(8, 10)}/${oShot.startedAt.slice(5, 7)} a las ${oShot.startedAt.slice(11, 16)}` : ''
  return `Bambu Handy: impresión${sWhen}, ${sTime}, ${formatNumber(fGrams)} g${oShot.status ? ` (${oShot.status})` : ''}. Handy no separa la purga.`
})

const bFailed = computed(() => oDraft.value.status === 'Fallida' || oDraft.value.status === 'Cancelada')
const fModelGrams = computed(() => Number(oDraft.value.modelG) || 0)
const fPurgeGrams = computed(() => Number(oDraft.value.purgeG) || 0)
const fSlicedGrams = computed(() => fModelGrams.value + fPurgeGrams.value)
const fUsageGrams = computed(() => oDraft.value.usage.reduce((fSum, oUsage) => fSum + (Number(oUsage.grams) || 0), 0))
const bUsageMismatch = computed(
  () => oDraft.value.usage.length > 0 && fSlicedGrams.value > 0 && Math.abs(fUsageGrams.value - fSlicedGrams.value) > 0.05,
)
/** Model + support that makes the slice add up to the spools; null when the purge alone is already more. */
const fModelFromUsage = computed(() => {
  const fModel = Math.round((fUsageGrams.value - fPurgeGrams.value) * 100) / 100
  return fModel >= 0 ? fModel : null
})
const useModelFromUsage = () => {
  if (fModelFromUsage.value !== null) oDraft.value.modelG = fModelFromUsage.value
}
const sDuration = computed(() => {
  const iMinutes = Math.round(Number(oDraft.value.minutes) || 0)
  return `${Math.floor(iMinutes / 60)} h ${String(iMinutes % 60).padStart(2, '0')} min`
})

/* Spools offered in the picker: usable ones first, exhausted ones last */
const aFilamentItems = computed(() =>
  [...(oDataStore.oData?.filaments ?? [])]
    .sort((oLeft, oRight) => Number(oLeft.status === 'Agotado') - Number(oRight.status === 'Agotado') || oLeft.name.localeCompare(oRight.name, 'es'))
    .map((oFilament) => ({
      value: oFilament.id,
      title: filamentLabel(oFilament),
      sColor: oFilament.colorHex,
      sSubtitle: `${oFilament.material}, ${oFilament.status.toLowerCase()}, quedan ${formatNumber(Math.round(mStock.value.get(oFilament.id)?.fRemainingG ?? 0))} g`,
      sPrice: `${formatEur(pricePerGram(oFilament) * 1000)}/kg`,
    })),
)

const addUsage = () => oDraft.value.usage.push({ filamentId: '', grams: oDraft.value.usage.length === 0 ? fSlicedGrams.value : 0 })
const removeUsage = (iIndex: number) => oDraft.value.usage.splice(iIndex, 1)

/** Splits model + purge equally among the chosen spools (what Notion assumed); marks it as estimated. */
const splitEqually = () => {
  const aUsage = oDraft.value.usage
  if (aUsage.length === 0 || fSlicedGrams.value <= 0) return
  const fShare = Math.round((fSlicedGrams.value / aUsage.length) * 100) / 100
  aUsage.forEach((oUsage) => (oUsage.grams = fShare))
  oDraft.value.usageEstimated = aUsage.length > 1
}

/* A link already used by another print, piece or card brings its photo, author and licence along */
watch(
  () => oDraft.value.modelUrl,
  (sUrl) => {
    const oData = oDataStore.oData
    if (!sUrl || !oData) return
    if (oDraft.value.projectId) return
    const oCredits = knownCredits({ modelUrl: sUrl }, oData)
    if (oCredits.designer && !oDraft.value.designer?.trim()) oDraft.value.designer = oCredits.designer
    if (oCredits.license && !oDraft.value.license?.trim()) oDraft.value.license = oCredits.license
    if (oDraft.value.photo || oDraft.value.projectId) return
    const sKey = sUrl.split('#')[0]
    const oMatch = oData.prints.find((oPrint) => oPrint.photo && oPrint.modelUrl?.split('#')[0] === sKey)
    if (oMatch) oDraft.value.photo = oMatch.photo
  },
)
/** MakerWorld pages cannot be read from here: say where author and licence come from. */
const bCreditsHint = computed(
  () => /makerworld\.com/i.test(oDraft.value.modelUrl ?? '') && (!oDraft.value.designer?.trim() || !oDraft.value.license?.trim()),
)

/* Live costs with the draft as it is */
const oCosts = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return null
  return printCosts(sanitize(oDraft.value) as Print, oData, mFilaments.value)
})
const aCostParts = computed(() => {
  const oValues = oCosts.value
  if (!oValues || oValues.fTotal <= 0) return []
  return [
    { sLabel: 'Filamento', fValue: oValues.fFilament, sColor: 'primary' },
    { sLabel: 'Luz', fValue: oValues.fElectricity, sColor: 'info' },
    { sLabel: 'Amortización', fValue: oValues.fAmortization, sColor: 'tertiary' },
  ].map((oPart) => ({ ...oPart, fShare: (oPart.fValue / oValues.fTotal) * 100 }))
})

/* A link button inside the field never navigates: the field takes the click to focus its input */
const openModel = () => {
  const sUrl = oDraft.value.modelUrl?.trim()
  if (sUrl) window.open(sUrl, '_blank', 'noopener')
}

/* The same print under every amortization scenario: only the amortization part changes */
const bCompare = ref(false)
const aScenarioCosts = computed(() => {
  const oData = oDataStore.oData
  const oValues = oCosts.value
  if (!oData || !oValues) return []
  const fBase = amortizationBase(oData)
  const sActive = resolveActiveScenario(oData)?.id
  const iUnits = Math.max(1, Number(oDraft.value.units) || 1)
  return [...oData.settings.amortization.scenarios.map((oScenario) => ({ ...oScenario, bActual: false })), actualScenario(oData)].map((oScenario) => {
    const fTotal = oValues.fTotal - oValues.fAmortization + oValues.fHours * eurPerHour(fBase, oScenario.lifeHours)
    return { sId: oScenario.id, sName: oScenario.bActual ? 'Actual' : oScenario.name, fTotal, fPerUnit: fTotal / iUnits, bActive: oScenario.id === sActive }
  })
})

const recalculate = () => {
  delete oDraft.value.rates
}

/** Normalizes form values: '' from empty number inputs → absent, rows without spool dropped. */
function sanitize(oPrint: PrintDraft): PrintDraft {
  const oClean: PrintDraft = {
    ...oPrint,
    units: Math.max(1, Math.round(Number(oPrint.units) || 1)),
    minutes: Number(oPrint.minutes) || 0,
    usage: oPrint.usage.filter((oUsage) => oUsage.filamentId).map((oUsage) => ({ ...oUsage, grams: Number(oUsage.grams) || 0 })),
  }
  for (const sKey of ['modelG', 'purgeG', 'completedPct'] as const) {
    const vValue = oClean[sKey] as unknown
    if (vValue === '' || vValue === null || vValue === undefined || Number.isNaN(Number(vValue))) delete oClean[sKey]
    else oClean[sKey] = Number(vValue)
  }
  if (oClean.status !== 'Fallida' && oClean.status !== 'Cancelada') {
    delete oClean.completedPct
    delete oClean.failureCause
  }
  for (const sKey of ['icon', 'photo', 'modelUrl', 'designer', 'license', 'notes', 'failureCause', 'projectId'] as const) if (!oClean[sKey]?.toString().trim()) delete oClean[sKey]
  // A part takes author and licence from its piece
  if (oClean.projectId) {
    delete oClean.designer
    delete oClean.license
  }
  if (!(Number(oClean.plateIndex) > 0)) delete oClean.plateIndex
  if (!oClean.usageEstimated) delete oClean.usageEstimated
  // Re-opened prints lose their frozen rates; they are frozen again when closed
  if (!isClosed(oClean)) delete oClean.rates
  return oClean
}

const save = async () => {
  const oData = oDataStore.oData
  if (!oData) return
  const oClean = sanitize(oDraft.value)
  if (!oClean.title.trim()) return void (sError.value = 'Falta el nombre de la impresión.')
  if (!oClean.date) return void (sError.value = 'Falta la fecha.')
  if (oClean.completedPct !== undefined && (oClean.completedPct < 0 || oClean.completedPct > 100))
    return void (sError.value = 'El % completado debe estar entre 0 y 100.')
  const oRecord = bNew.value ? createRecord<Print>(oClean) : touch(oClean as Print)
  await oDataStore.upsert('prints', withFrozenRates(oRecord, oData))
  bOpen.value = false
}

/** Same job again: a pending copy of today, saved at once and opened in place of the original.
 *  It has no frozen rates, so electricity and amortization are the ones in force. */
const duplicate = async () => {
  const oData = oDataStore.oData
  const oSource = oDataStore.oData?.prints.find((oPrint) => oPrint.id === oDraft.value.id)
  if (!oData || !oSource) return
  const bRetried = bRetry.value
  const oCopy = duplicatePrint(oSource, todayIso())
  await oDataStore.upsert('prints', oCopy)
  oDraft.value = cloneRecord(oCopy)
  oDraft.value.colors ??= []
  sError.value = ''
  bConfirmDelete.value = false
  sDuplicated.value = bRetried ? `Repetición creada como pendiente con fecha de hoy${oSource.projectId ? ', en la misma pieza' : ''}; esta es la nueva.` : `Copia creada como pendiente con fecha de hoy y las tarifas actuales; esta es la copia${oSource.projectId ? ', en la misma pieza' : ''}.`
}

const remove = async () => {
  if (!oDraft.value.id) return
  await oDataStore.remove('prints', oDraft.value.id)
  bOpen.value = false
}

const statusColor = (sStatus: PrintStatus) => PRINT_STATUS_COLOR[sStatus]
/* Printed for a shop order: its number (the customer sees the progress) */
/* A single print holds the order it is made for (a part follows its piece, so it has none) */
const sOrder = computed({
  get: () => (oDataStore.oData ? orderValue(oDraft.value, oDataStore.oData.sales) : ''),
  set: (sValue: string) => {
    const { saleId: _sSale, saleLine: _sLine, ...oRest } = oDraft.value
    oDraft.value = { ...oRest, ...orderFields(sValue) } as typeof oDraft.value
  },
})

/* ── Prints in several parts ────────────────────────────────────────── */
const oProject = computed(() => oDataStore.oData?.projects.find((oCandidate) => oCandidate.id === oDraft.value.projectId))

/** A plate picked from a .3mf: its image is already set; fill what is still empty. */
const aLicenseNames = LICENSES.map((oLicense) => oLicense.sName)
const { bOwnDesign } = useOwnDesign(() => oDraft.value)

const oRouter = useRouter()
const goToPrice = () => {
  const sId = oDraft.value.id
  bOpen.value = false
  if (sId) void oRouter.push({ path: '/presupuestos', query: { impresion: sId } })
}
/* Sold units of a saved correct print, and selling it from here */
const oStock = computed(() => {
  const oData = oDataStore.oData
  const oSaved = oData?.prints.find((oPrint) => oPrint.id === oDraft.value.id)
  return oData && oSaved?.status === 'OK' && !oSaved.projectId ? itemStock(oData, 'print', oSaved.id, mAllCosts.value) : null
})
const sellThis = () => {
  const sId = oDraft.value.id
  bOpen.value = false
  if (sId) sell({ printId: sId })
}

const onPlate = (oPlate: ThreeMfPlate, oFile?: ThreeMfFile) => {
  // Author and licence of the model, when the file has them
  if (oFile?.sDesigner && !oDraft.value.designer) oDraft.value.designer = oFile.sDesigner
  if (oFile?.sLicense && !oDraft.value.license) oDraft.value.license = normalizeLicense(oFile.sLicense)
  if (oFile?.sModelUrl && !oDraft.value.modelUrl?.trim()) oDraft.value.modelUrl = oFile.sModelUrl
  oDraft.value.plateIndex = oPlate.index
  // A .3mf with no plate names (a plain one) still says what the model is
  if (!oDraft.value.title.trim()) oDraft.value.title = oPlate.name || oFile?.sTitle || `Placa ${oPlate.index}`
  if (!Number(oDraft.value.minutes) && oPlate.iPredictedMinutes) oDraft.value.minutes = oPlate.iPredictedMinutes
  if (oDraft.value.usage.length === 0 && oPlate.aFilaments.length) {
    oDraft.value.usage = usageFromSlice(oPlate.aFilaments, oDataStore.oData?.filaments ?? [])
  }
  // Sliced file: model + support and flushed + tower from its G-code
  const oSplit = plateSplit(oPlate)
  if (oSplit && !Number(oDraft.value.modelG) && !Number(oDraft.value.purgeG)) Object.assign(oDraft.value, oSplit)
}
</script>

<template>
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="1240" :fullscreen="smAndDown" scrollable>
    <v-card class="editor">
      <!-- Header: picture, name and status -->
      <div class="editor__head">
        <PrintThumb :o-print="oDraft" :i-size="56" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">
            <template v-if="oProject">Parte de «{{ oProject.name }}»{{ oDraft.plateIndex ? `, placa ${oDraft.plateIndex}` : '' }}</template>
            <template v-else>{{ bNew ? 'Nueva impresión' : `Creada el ${formatDate(oDraft.createdAt ?? oDraft.date)}` }}</template>
          </div>
          <input v-model="oDraft.title" class="editor__title" placeholder="Nombre de la impresión" aria-label="Nombre de la impresión" />
        </div>
        <v-select
          v-model="oDraft.status"
          :items="PRINT_STATUSES"
          label="Estado"
          density="compact"
          class="editor__status"
          :base-color="statusColor(oDraft.status)"
          :color="statusColor(oDraft.status)"
        >
          <template #selection="{ item }">
            <span class="status-dot mr-2" :class="`bg-${statusColor(item)}`" />{{ item }}
          </template>
          <template #item="{ props: oItemProps, item }">
            <v-list-item v-bind="oItemProps">
              <template #prepend><span class="status-dot mr-3" :class="`bg-${statusColor(item)}`" /></template>
            </v-list-item>
          </template>
        </v-select>
        <OrderSelect v-if="!oDraft.projectId" v-model="sOrder" :o-current="oDraft" />
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" class="editor__close" @click="bOpen = false" />
      </div>
      <v-divider />

      <v-card-text class="pa-0">
        <div class="editor__grid">
          <!-- Main column -->
          <div class="editor__main">
            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiCalendarClock" size="20" color="primary" />Cuándo y cuánto</div>
              <v-row dense>
                <v-col cols="12" sm="4"><v-text-field v-model="oDraft.date" type="date" label="Fecha" /></v-col>
                <v-col cols="6" sm="4">
                  <v-text-field
                    v-model.number="oDraft.units"
                    type="number"
                    min="1"
                    :label="oDraft.projectId ? 'Copias de la parte en la placa' : 'Unidades en la placa'"
                    :hint="oDraft.projectId ? 'Copias de esta parte, no piezas completas' : undefined"
                    :persistent-hint="!!oDraft.projectId"
                  />
                </v-col>
                <v-col cols="6" sm="4">
                  <v-text-field v-model.number="oDraft.minutes" type="number" min="0" label="Tiempo total (min)" :hint="sDuration" persistent-hint />
                </v-col>
              </v-row>
            </section>

            <section v-if="bFailed" class="form-section form-section--danger">
              <div class="form-section__title text-error"><v-icon :icon="mdiAlertOctagonOutline" size="20" />{{ oDraft.status === 'Fallida' ? 'Fallo' : 'Cancelación' }}</div>
              <v-row dense>
                <v-col cols="12" sm="8"><v-select v-model="oDraft.failureCause" :items="FAILURE_CAUSES" label="Causa" clearable /></v-col>
                <v-col cols="12" sm="4">
                  <v-text-field
                    v-model.number="oDraft.completedPct"
                    type="number"
                    min="0"
                    max="100"
                    label="% impreso al parar"
                    hint="Vacío cuenta el corte completo"
                    persistent-hint
                  />
                </v-col>
              </v-row>
            </section>

            <section class="form-section">
              <div class="form-section__title flex-wrap">
                <v-icon :icon="mdiLayersTripleOutline" size="20" color="primary" />Resultado del corte
                <v-btn
                  class="ms-auto"
                  size="small"
                  variant="tonal"
                  color="primary"
                  :prepend-icon="mdiTextRecognition"
                  :loading="bReadingShot"
                  title="Lee la captura copiada (o pide un archivo): «Resultado del corte» de Bambu Studio o «Detalles de impresión» de Bambu Handy"
                  @click="readShotFromClipboard"
                >
                  Leer captura
                </v-btn>
              </div>
              <input ref="oShotInput" type="file" accept="image/*" hidden @change="onShotFile" />
              <div v-if="bReadingShot" class="text-caption text-medium-emphasis mb-2">Leyendo la captura. La primera vez se descarga el lector (unos 7 MB).</div>
              <v-alert v-if="sShotError" type="warning" variant="tonal" density="compact" class="mb-3" closable @click:close="sShotError = ''">{{ sShotError }}</v-alert>
              <v-alert v-if="oShotResult" type="success" variant="tonal" density="compact" class="mb-3 shot" closable @click:close="oShotResult = null">
                <div>{{ sShotSummary }}</div>
                <div v-for="(oMatch, iIndex) in oShotResult.aMatches" :key="iIndex" class="shot__row text-tabular">
                  <span class="shot__swatch" :style="{ background: oMatch.oShot.colorHex ?? 'transparent' }" />
                  {{ formatNumber(oMatch.oShot.grams) }} g{{ oMatch.oShot.slot ? ` en ${oMatch.oShot.slot}` : '' }} →
                  <template v-if="oMatch.oSpool">{{ filamentLabel(oMatch.oSpool) }}{{ oMatch.sBy === 'color' ? ' (por color)' : '' }}</template>
                  <template v-else>sin bobina: elegirla en «Bobinas usadas»</template>
                </div>
                <div v-for="sWarning in oShotResult.oShot.warnings" :key="sWarning" class="text-caption mt-1">{{ sWarning }}</div>
              </v-alert>
              <v-row dense align="center">
                <!-- The mismatch with the spools lives in the field: warning colour, message below, wand to fix it -->
                <v-col cols="6" sm="4">
                  <v-text-field
                    v-model.number="oDraft.modelG"
                    type="number"
                    min="0"
                    step="0.01"
                    label="Modelo + soporte (g)"
                    :hint="bUsageMismatch ? `Las bobinas suman ${formatNumber(Math.round(fUsageGrams * 100) / 100)} g` : undefined"
                    :persistent-hint="bUsageMismatch"
                    :color="bUsageMismatch ? 'warning' : undefined"
                    :base-color="bUsageMismatch ? 'warning' : undefined"
                    :class="{ 'grams-field--warn': bUsageMismatch }"
                  >
                    <template v-if="bUsageMismatch && fModelFromUsage !== null" #append-inner>
                      <v-btn
                        :icon="mdiAutoFix"
                        size="small"
                        variant="text"
                        color="warning"
                        :aria-label="`Poner ${formatNumber(fModelFromUsage)} g`"
                        @mousedown.stop
                        @click.stop="useModelFromUsage"
                      >
                        <v-icon :icon="mdiAutoFix" />
                        <v-tooltip activator="parent" location="top">Poner {{ formatNumber(fModelFromUsage) }} g: lo que suman las bobinas menos la purga</v-tooltip>
                      </v-btn>
                    </template>
                  </v-text-field>
                </v-col>
                <v-col cols="6" sm="4"><v-text-field v-model.number="oDraft.purgeG" type="number" min="0" step="0.01" label="Expulsado + torre (g)" /></v-col>
                <v-col cols="12" sm="4" class="text-tabular">
                  <div class="text-body-2">Total <strong>{{ formatNumber(Math.round(fSlicedGrams * 100) / 100) }} g</strong></div>
                  <div class="purge-bar mt-1" :title="`Purga ${Math.round((oCosts?.fPurgePct ?? 0) * 100)} %`">
                    <div class="purge-bar__model" :style="{ flexGrow: fModelGrams || (fSlicedGrams ? 0 : 1) }" />
                    <div class="purge-bar__purge" :style="{ flexGrow: fPurgeGrams }" />
                  </div>
                  <div class="text-caption text-medium-emphasis mt-1">Purga {{ Math.round((oCosts?.fPurgePct ?? 0) * 100) }} %</div>
                </v-col>
              </v-row>
            </section>

            <section class="form-section">
              <div class="form-section__title flex-wrap">
                <v-icon :icon="mdiAlbum" size="20" color="primary" />Bobinas usadas
                <v-chip v-if="oDraft.usageEstimated" size="x-small" variant="tonal" color="info">Reparto estimado</v-chip>
                <div class="d-flex flex-wrap ga-2 ms-auto">
                  <v-btn size="small" variant="text" :prepend-icon="mdiDivision" :disabled="oDraft.usage.length === 0 || fSlicedGrams <= 0" @click="splitEqually">
                    Repartir a partes iguales
                  </v-btn>
                  <v-btn size="small" variant="tonal" color="primary" :prepend-icon="mdiPlus" @click="addUsage">Añadir bobina</v-btn>
                </div>
              </div>
              <div v-for="(oUsage, iIndex) in oDraft.usage" :key="iIndex" class="usage-row">
                <v-autocomplete v-model="oUsage.filamentId" :items="aFilamentItems" label="Bobina" class="usage-row__spool">
                  <template #selection="{ item }">
                    <ColorSwatch :s-color="item.sColor" :i-size="16" class="mr-2" />{{ item.title }}
                  </template>
                  <template #item="{ props: oItemProps, item }">
                    <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle">
                      <template #prepend><ColorSwatch :s-color="item.sColor" :i-size="20" class="mr-3" /></template>
                      <template #append><span class="text-caption text-medium-emphasis text-tabular">{{ item.sPrice }}</span></template>
                    </v-list-item>
                  </template>
                </v-autocomplete>
                <v-text-field
                  v-model.number="oUsage.grams"
                  type="number"
                  min="0"
                  step="0.01"
                  label="Gramos"
                  class="usage-row__grams"
                  @update:model-value="oDraft.usageEstimated = false"
                />
                <v-btn :icon="mdiDelete" variant="text" size="small" aria-label="Quitar bobina" @click="removeUsage(iIndex)" />
              </div>
              <div v-if="oDraft.usage.length === 0" class="text-body-2 text-medium-emphasis">
                Sin bobinas: el coste de filamento queda a 0 y no se descuenta stock.
              </div>
            </section>

            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiNoteTextOutline" size="20" color="primary" />Modelo y notas</div>
              <v-row dense>
                <v-col cols="12" md="7">
                  <v-text-field v-model="oDraft.modelUrl" label="Enlace del modelo" type="url">
                    <template v-if="oDraft.modelUrl" #append-inner>
                      <v-btn :icon="mdiOpenInNew" size="small" variant="text" aria-label="Abrir enlace" @mousedown.stop @click.stop="openModel" />
                    </template>
                  </v-text-field>
                </v-col>
                <template v-if="oProject">
                  <v-col cols="12" md="5" class="text-body-2 text-medium-emphasis credits-note">
                    Autor y licencia: los de la pieza «{{ oProject.name }}»<template v-if="oProject.designer || oProject.license"> ({{ [oProject.designer, oProject.license].filter(Boolean).join(', ') }})</template>. Se cambian en la pieza.
                  </v-col>
                </template>
                <template v-else>
                  <v-col cols="12" sm="6" md="5">
                    <v-text-field v-model="oDraft.designer" label="Diseño de" :readonly="bOwnDesign">
                      <template v-if="bOwnDesign" #prepend-inner>
                        <v-icon :icon="mdiStar" color="primary" size="20" role="img" aria-label="Diseño propio" title="Diseño propio" />
                      </template>
                    </v-text-field>
                  </v-col>
                  <v-col cols="12" sm="6" md="7">
                    <v-combobox v-model="oDraft.license" :items="aLicenseNames" label="Licencia" clearable />
                  </v-col>
                </template>
                <v-col v-if="bCreditsHint && !oProject" cols="12" class="text-caption text-medium-emphasis mt-n2 mb-2">
                  MakerWorld no permite leer la ficha del modelo desde la app: autor y licencia se rellenan con «Placa del .3mf» o desde otra impresión con el mismo enlace.
                </v-col>
                <v-col cols="12"><v-textarea v-model="oDraft.notes" label="Notas" rows="4" auto-grow /></v-col>
              </v-row>
            </section>
            <v-alert v-if="sError" type="error" variant="tonal" density="compact">{{ sError }}</v-alert>
          </div>

          <!-- Side panel: picture and costs, always in view -->
          <aside class="editor__side">
            <div class="editor__sticky">
              <PhotoField
                v-model="oDraft.photo"
                :s-title="oDraft.title"
                :a-usage="oDraft.usage"
                :i-size="smAndDown ? 180 : 300"
                :i-height="smAndDown ? 120 : 170"
                @plate="onPlate"
              />

              <div v-if="oCosts" class="cost mt-5 text-tabular">
                <div class="text-body-2 text-medium-emphasis">Coste total</div>
                <div class="cost__total">{{ formatEur(oCosts.fTotal) }}</div>
                <div class="text-body-2">{{ formatEur(oCosts.fPerUnit) }} {{ oDraft.projectId ? 'por copia de la parte' : 'por unidad' }}</div>

                <div v-if="aCostParts.length" class="cost__bar mt-4">
                  <div v-for="oPart in aCostParts" :key="oPart.sLabel" :class="`bg-${oPart.sColor}`" :style="{ width: `${oPart.fShare}%` }" />
                </div>
                <div class="mt-3">
                  <div v-for="oPart in aCostParts" :key="oPart.sLabel" class="cost__line">
                    <span class="status-dot mr-2" :class="`bg-${oPart.sColor}`" />
                    <span class="flex-grow-1">{{ oPart.sLabel }}</span>
                    <span>{{ formatEur(oPart.fValue) }}</span>
                  </div>
                </div>

                <v-divider class="my-3" />
                <div class="cost__line"><span class="flex-grow-1 text-medium-emphasis">Horas de máquina</span><span>{{ formatNumber(Math.round(oCosts.fHours * 100) / 100) }} h</span></div>
                <div class="cost__line"><span class="flex-grow-1 text-medium-emphasis">Filamento gastado</span><span>{{ formatNumber(Math.round(oCosts.fGrams * 100) / 100) }} g</span></div>

                <v-btn
                  v-if="oDraft.id && !oDraft.projectId && (oDraft.status === 'Pendiente' || oDraft.status === 'En curso')"
                  size="small"
                  variant="text"
                  class="mt-2 px-0 d-block"
                  @click="goToPrice"
                >
                  Calcular precio de venta
                </v-btn>
                <template v-if="oDraft.id && oDraft.status === 'OK' && !oDraft.projectId">
                  <v-btn size="small" variant="text" class="mt-2 px-0 d-block" @click="goToPrice">Calcular precio de venta</v-btn>
                  <div v-if="oStock" class="d-flex align-center ga-2">
                    <v-btn size="small" variant="text" class="px-0" :disabled="oStock.iAvailable === 0" @click="sellThis">Vender</v-btn>
                    <span class="text-caption text-medium-emphasis">{{ oStock.iSold }} de {{ oStock.iMade }} {{ oStock.iMade === 1 ? 'vendida' : 'vendidas' }}</span>
                  </div>
                </template>
                <v-btn size="small" variant="text" class="mt-1 px-0" @click="bCompare = !bCompare">
                  {{ bCompare ? 'Ocultar escenarios' : 'Comparar escenarios de amortización' }}
                </v-btn>
                <div v-if="bCompare" class="mt-1">
                  <div v-for="oScenario in aScenarioCosts" :key="oScenario.sId" class="cost__line" :class="{ 'text-primary font-weight-medium': oScenario.bActive }">
                    <span class="flex-grow-1">{{ oScenario.sName }}</span>
                    <span class="mr-3 text-medium-emphasis">{{ formatEur(oScenario.fPerUnit) }}/ud</span>
                    <span>{{ formatEur(oScenario.fTotal) }}</span>
                  </div>
                  <div class="text-caption text-medium-emphasis mt-1">Solo cambia la amortización, con el valor a amortizar de hoy.</div>
                </div>

                <div class="text-caption text-medium-emphasis mt-3">
                  <template v-if="oCosts.bFrozen">
                    Tarifas guardadas al cerrar: {{ formatRate(oCosts.oRates.eurPerKwh) }}/kWh y {{ formatRate(oCosts.oRates.amortEurPerHour) }}/h.
                  </template>
                  <template v-else>Tarifas actuales; se guardan al cerrar la impresión (OK, Fallida o Cancelada).</template>
                </div>
                <v-btn v-if="oCosts.bFrozen" size="small" variant="text" class="mt-1 px-0" :prepend-icon="mdiRefresh" @click="recalculate">
                  Recalcular con los ajustes actuales
                </v-btn>
                <div v-if="oCosts.aMissingFilamentIds.length" class="text-caption text-warning mt-1">
                  Alguna bobina asignada ya no existe: su coste no se incluye.
                </div>
              </div>
            </div>
          </aside>
        </div>
      </v-card-text>

      <v-divider />
      <v-alert v-if="sDuplicated" type="success" variant="tonal" density="compact" class="mx-4 mt-3 mb-0" role="status">{{ sDuplicated }}</v-alert>
      <v-card-actions class="editor__actions ga-2">
        <template v-if="!bNew">
          <template v-if="!bConfirmDelete">
            <v-btn v-if="xs" :icon="mdiDelete" color="error" variant="text" aria-label="Eliminar" @click="bConfirmDelete = true" />
            <v-btn v-else :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirmDelete = true">Eliminar</v-btn>
          </template>
          <v-btn v-else color="error" variant="flat" @click="remove">{{ xs ? 'Confirmar' : 'Confirmar eliminación' }}</v-btn>
          <v-btn v-if="xs" :icon="bRetry ? mdiReplay : mdiContentCopy" variant="text" :aria-label="bRetry ? 'Repetir' : 'Duplicar'" :title="bRetry ? 'Repetir como pendiente' : 'Duplicar como pendiente'" @click="duplicate" />
          <v-btn v-else :prepend-icon="bRetry ? mdiReplay : mdiContentCopy" variant="text" :title="bRetry ? 'Repetir como pendiente' : 'Duplicar como pendiente'" @click="duplicate">{{ bRetry ? 'Repetir' : 'Duplicar' }}</v-btn>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" min-width="120" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.usage-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.usage-row__spool {
  flex: 1 1 auto;
  min-width: 0;
}
.usage-row__grams {
  flex: 0 0 130px;
}
@media (max-width: 599px) {
  .usage-row {
    flex-wrap: wrap;
    padding-bottom: 8px;
    border-bottom: 1px solid rgba(var(--v-border-color), 0.08);
  }
  .usage-row__spool {
    flex-basis: 100%;
  }
  .usage-row__grams {
    flex: 1 1 auto;
  }
}

.purge-bar {
  display: flex;
  height: 8px;
  border-radius: 4px;
  overflow: hidden;
  background: rgba(var(--v-border-color), 0.12);
}
.purge-bar__model {
  background: rgb(var(--v-theme-success));
}
.purge-bar__purge {
  background: rgb(var(--v-theme-warning));
}

.min-w-0 {
  min-width: 0;
}
.shot__row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
}
.shot__swatch {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  border: 1px solid rgba(var(--v-border-color), 0.4);
  flex: none;
}
.credits-note {
  align-self: center;
}
.grams-field--warn :deep(.v-messages) {
  color: rgb(var(--v-theme-warning));
  opacity: 1;
}
</style>
