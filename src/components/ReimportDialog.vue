<script setup lang="ts">
/* Re-import of a piece's .3mf after slicing it again. Shows plate by plate
   what changes and updates only what has not been printed yet: pending parts
   take the new time, spools and split; new plates become pending parts;
   pending parts of plates no longer in the file can be removed. */
import { mdiClose, mdiFileUploadOutline, mdiFileSyncOutline } from '@mdi/js'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { todayIso } from '../domain/calc'
import { usageFromSlice } from '../domain/colors'
import { createRecord, touch } from '../domain/records'
import { mergedPlates, reimportPlan, type PlateAction, type ReimportRow } from '../domain/reimport'
import type { Plate, Print, Project } from '../domain/types'
import { formatNumber } from '../lib/format'
import { savePhoto } from '../lib/photos'
import { analyzePlates, OWN_PRINTER_MODEL, printerName, readThreeMf, toPlate, type ThreeMfFile } from '../lib/threemf'
import { useDataStore } from '../stores/data'
import { normalizeLicense } from '../domain/gallery'

const bOpen = defineModel<boolean>({ required: true })
const oProps = defineProps<{ oProject: Project | null; oInitialFile?: File | null }>()
const emit = defineEmits<{ done: [] }>()

const oDataStore = useDataStore()
const { smAndDown, xs } = useDisplay()

const oFile = ref<ThreeMfFile | null>(null)
const aNewPlates = ref<Plate[]>([])
const bLoading = ref(false)
const sStep = ref('')
const fProgress = ref(0)
const sError = ref('')
const bRemove = ref(true)
const bApplying = ref(false)
const bDragging = ref(false)
const oInput = ref<HTMLInputElement | null>(null)

/* Object URLs of the new plate renders */
const mUrls = new Map<number, string>()
const releaseUrls = () => {
  for (const sUrl of mUrls.values()) URL.revokeObjectURL(sUrl)
  mUrls.clear()
}
onBeforeUnmount(releaseUrls)
const imageOf = (iIndex: number) => {
  const oImage = oFile.value?.aPlates.find((oPlate) => oPlate.index === iIndex)?.oImage
  if (!oImage) return ''
  let sUrl = mUrls.get(iIndex)
  if (!sUrl) {
    sUrl = URL.createObjectURL(oImage)
    mUrls.set(iIndex, sUrl)
  }
  return sUrl
}

async function load(oSource: File) {
  if (!/\.3mf$/i.test(oSource.name)) return void (sError.value = 'Solo se admiten ficheros .3mf de Bambu Studio.')
  bLoading.value = true
  sError.value = ''
  sStep.value = 'Leyendo el fichero'
  fProgress.value = 0
  releaseUrls()
  try {
    const oRead = await readThreeMf(oSource)
    await analyzePlates(oRead, oRead.aPlates, (iDone, iTotal, fShare) => {
      sStep.value = `Leyendo el G-code: placa ${iDone + 1} de ${iTotal}`
      fProgress.value = ((iDone + fShare) / iTotal) * 100
    }).catch((oError) => console.warn('G-code analysis failed', oError))
    oFile.value = oRead
    aNewPlates.value = oRead.aPlates.map(toPlate)
  } catch (oError) {
    oFile.value = null
    aNewPlates.value = []
    sError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bLoading.value = false
  }
}

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  oFile.value = null
  aNewPlates.value = []
  sError.value = ''
  bRemove.value = true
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

/* ── The plan ───────────────────────────────────────────────────────── */
const aRows = computed<ReimportRow[]>(() =>
  oProps.oProject && oFile.value ? reimportPlan(oProps.oProject, oDataStore.oData?.prints ?? [], aNewPlates.value) : [],
)
const count = (sAction: PlateAction) => aRows.value.filter((oRow) => oRow.sAction === sAction).length
const iUpdate = computed(() => count('update'))
const iAdd = computed(() => count('add'))
const iRemoveParts = computed(() => aRows.value.filter((oRow) => oRow.sAction === 'remove').reduce((iSum, oRow) => iSum + oRow.aPending.length, 0))
const bNothing = computed(() => iUpdate.value + iAdd.value + (bRemove.value ? iRemoveParts.value + count('drop') : 0) === 0)

const sSummary = computed(() => {
  const aBits: string[] = []
  if (iUpdate.value) aBits.push(iUpdate.value === 1 ? '1 placa se actualiza' : `${iUpdate.value} placas se actualizan`)
  if (iAdd.value) aBits.push(iAdd.value === 1 ? '1 placa nueva' : `${iAdd.value} placas nuevas`)
  if (iRemoveParts.value && bRemove.value) aBits.push(iRemoveParts.value === 1 ? '1 parte pendiente se quita' : `${iRemoveParts.value} partes pendientes se quitan`)
  const iKeep = count('keep')
  if (iKeep) aBits.push(iKeep === 1 ? '1 placa impresa o en curso no cambia' : `${iKeep} placas impresas o en curso no cambian`)
  return aBits.length ? `${aBits.join(', ')}.` : 'Sin cambios en las placas pendientes.'
})

const ACTION_TEXT: Record<PlateAction, string> = {
  update: 'Se actualiza',
  same: 'Sin cambios',
  keep: 'No cambia',
  add: 'Nueva parte pendiente',
  remove: 'Ya no está en el fichero',
  drop: 'Ya no está en el fichero',
}
const ACTION_COLOR: Record<PlateAction, string> = { update: 'primary', same: 'pending', keep: 'success', add: 'info', remove: 'error', drop: 'pending' }
const STATE_TEXT: Record<ReimportRow['sState'], string> = {
  printed: 'Impresa',
  running: 'En curso',
  pending: 'Pendiente',
  failed: 'Solo intentos fallidos',
  none: 'Sin partes',
}

const sMinutes = (iMinutes?: number) => (iMinutes === undefined ? '—' : `${Math.floor(iMinutes / 60)} h ${String(iMinutes % 60).padStart(2, '0')} min`)
const sGrams = (oPlate?: Plate) => (oPlate?.predictedG === undefined ? '—' : `${formatNumber(Math.round(oPlate.predictedG * 10) / 10)} g`)
const sSigned = (fValue: number, sUnit: string) => (fValue === 0 ? '' : `${fValue > 0 ? '+' : '−'}${formatNumber(Math.abs(fValue))} ${sUnit}`)
const sDelta = (oRow: ReimportRow) => [sSigned(oRow.iDeltaMinutes, 'min'), sSigned(oRow.fDeltaG, 'g')].filter(Boolean).join(', ')
const sSplit = (oPlate?: Plate) =>
  oPlate?.modelG === undefined ? '' : `Modelo + soporte ${formatNumber(oPlate.modelG)} g, purga ${formatNumber(oPlate.purgeG ?? 0)} g`

/* ── Applying ───────────────────────────────────────────────────────── */
const plateTitle = (oPlate: Plate) => oPlate.name || `Placa ${oPlate.index}`
const sameObjects = (oLeft?: Plate, oRight?: Plate) => !!oLeft && !!oRight && [...oLeft.objects].sort().join('|') === [...oRight.objects].sort().join('|')

async function photoFor(iIndex: number): Promise<string | undefined> {
  const oImage = oFile.value?.aPlates.find((oPlate) => oPlate.index === iIndex)?.oImage
  return oImage ? savePhoto(oImage) : undefined
}

async function apply() {
  const oProject = oProps.oProject
  const oSource = oFile.value
  if (!oProject || !oSource) return
  bApplying.value = true
  sError.value = ''
  try {
    const aFilaments = oDataStore.oData?.filaments ?? []
    for (const oRow of aRows.value) {
      const oAfter = oRow.oAfter
      if (oRow.sAction === 'update' && oAfter) {
        for (const oPart of oRow.aPending) {
          const { modelG: _fModel, purgeG: _fPurge, ...oRest } = oPart
          const bDefaultTitle = !oRow.oBefore || oPart.title === plateTitle(oRow.oBefore) || oPart.title === `Placa ${oRow.iIndex}`
          const sPhoto = !oPart.photo || !sameObjects(oRow.oBefore, oAfter) ? await photoFor(oRow.iIndex) : oPart.photo
          await oDataStore.upsert(
            'prints',
            touch<Print>({
              ...oRest,
              title: bDefaultTitle ? plateTitle(oAfter) : oPart.title,
              minutes: oAfter.predictedMinutes ?? oPart.minutes,
              usage: usageFromSlice(oAfter.filaments, aFilaments),
              ...(oAfter.modelG !== undefined ? { modelG: oAfter.modelG, purgeG: oAfter.purgeG ?? 0 } : {}),
              ...(sPhoto ? { photo: sPhoto } : {}),
              // Only the generated object list is replaced; notes written by hand stay
              notes: !oPart.notes || oPart.notes.startsWith('Objetos: ') ? (oAfter.objects.length ? `Objetos: ${oAfter.objects.join(', ')}` : undefined) : oPart.notes,
            }),
          )
        }
      } else if (oRow.sAction === 'add' && oAfter) {
        const sPhoto = await photoFor(oRow.iIndex)
        await oDataStore.upsert(
          'prints',
          createRecord<Print>({
            title: plateTitle(oAfter),
            date: todayIso(),
            status: 'Pendiente',
            units: 1,
            minutes: oAfter.predictedMinutes ?? 0,
            usage: usageFromSlice(oAfter.filaments, aFilaments),
            ...(oAfter.modelG !== undefined ? { modelG: oAfter.modelG, purgeG: oAfter.purgeG ?? 0 } : {}),
            projectId: oProject.id,
            plateIndex: oRow.iIndex,
            ...(oProject.modelUrl ? { modelUrl: oProject.modelUrl } : {}),
            ...(sPhoto ? { photo: sPhoto } : {}),
            ...(oAfter.objects.length ? { notes: `Objetos: ${oAfter.objects.join(', ')}` } : {}),
          }),
        )
      } else if (oRow.sAction === 'remove' && bRemove.value) {
        for (const oPart of oRow.aPending) await oDataStore.remove('prints', oPart.id)
      }
    }
    await oDataStore.upsert(
      'projects',
      touch<Project>({
        ...oProject,
        plates: mergedPlates(aRows.value, bRemove.value),
        sourceFile: oSource.sFileName,
        ...(oSource.sSlicerVersion ? { slicerVersion: oSource.sSlicerVersion } : {}),
        ...(oSource.sPrinterModel ? { slicedForPrinter: printerName(oSource.sPrinterModel) } : {}),
        ...(!oProject.designer && oSource.sDesigner ? { designer: oSource.sDesigner } : {}),
        ...(!oProject.license && oSource.sLicense ? { license: normalizeLicense(oSource.sLicense) } : {}),
        ...(!oProject.modelUrl && oSource.sModelUrl ? { modelUrl: oSource.sModelUrl } : {}),
      }),
    )
    emit('done')
    bOpen.value = false
  } catch (oError) {
    sError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bApplying.value = false
  }
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="1100" :fullscreen="smAndDown" scrollable>
    <v-card class="editor">
      <div class="editor__head">
        <v-icon :icon="mdiFileSyncOutline" size="28" color="primary" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">{{ oProject?.name }}</div>
          <div class="text-h6">Actualizar desde .3mf</div>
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
            <div class="font-weight-medium">{{ oFile ? `${oFile.sFileName} · abrir otro` : 'Seleccionar o arrastrar el .3mf laminado de nuevo' }}</div>
            <div v-if="!oFile" class="text-body-2 text-medium-emphasis">
              Se comparan las placas por número. Las impresas o en curso no cambian; las pendientes toman el nuevo tiempo, bobinas y desglose.
            </div>
          </div>
        </div>

        <div v-if="bLoading" class="mt-4">
          <div class="text-body-2 mb-1">{{ sStep }}</div>
          <v-progress-linear :model-value="fProgress" :indeterminate="fProgress === 0" color="primary" height="6" rounded />
        </div>
        <v-alert v-if="sError" type="error" variant="tonal" density="compact" class="mt-4">{{ sError }}</v-alert>

        <template v-if="oFile && !bLoading">
          <div class="text-body-2 mt-4 mb-3">
            {{ sSummary }}
            <span v-if="oFile.sPrinterModel && oFile.sPrinterModel !== OWN_PRINTER_MODEL" class="text-warning">
              Laminado para la {{ printerName(oFile.sPrinterModel) }}, no para la X2D.
            </span>
          </div>

          <div class="rows" :class="{ 'rows--compact': xs }">
            <div v-if="!xs" class="row row--head text-caption text-medium-emphasis">
              <span />
              <span>Placa</span>
              <span>Antes</span>
              <span>Ahora</span>
              <span>Cambio</span>
              <span>Qué pasa</span>
            </div>
            <div v-for="oRow in aRows" :key="oRow.iIndex" class="row" :class="`row--${oRow.sAction}`">
              <div class="row__image">
                <img v-if="imageOf(oRow.iIndex)" :src="imageOf(oRow.iIndex)" alt="" />
              </div>
              <div class="row__name">
                <span class="row__index">{{ oRow.iIndex }}</span>{{ oRow.sName || `Placa ${oRow.iIndex}` }}
                <div class="text-caption text-medium-emphasis">{{ STATE_TEXT[oRow.sState] }}</div>
              </div>
              <div class="row__value text-tabular">
                <span v-if="xs" class="text-medium-emphasis">Antes: </span>{{ sMinutes(oRow.oBefore?.predictedMinutes) }}, {{ sGrams(oRow.oBefore) }}
              </div>
              <div class="row__value text-tabular">
                <span v-if="xs" class="text-medium-emphasis">Ahora: </span>{{ sMinutes(oRow.oAfter?.predictedMinutes) }}, {{ sGrams(oRow.oAfter) }}
                <div v-if="sSplit(oRow.oAfter)" class="text-caption text-medium-emphasis">{{ sSplit(oRow.oAfter) }}</div>
              </div>
              <div class="row__value text-tabular">{{ sDelta(oRow) }}</div>
              <div>
                <v-chip size="small" variant="tonal" :color="ACTION_COLOR[oRow.sAction]">{{ ACTION_TEXT[oRow.sAction] }}</v-chip>
                <div v-if="oRow.sAction === 'update' && oRow.aPending.length" class="text-caption text-medium-emphasis mt-1">
                  {{ oRow.aPending.length === 1 ? '1 parte pendiente' : `${oRow.aPending.length} partes pendientes` }}
                </div>
              </div>
            </div>
          </div>

          <v-checkbox
            v-if="iRemoveParts"
            v-model="bRemove"
            density="compact"
            hide-details
            class="mt-3"
            :label="iRemoveParts === 1 ? 'Quitar la parte pendiente de la placa que ya no está en el fichero' : `Quitar las ${iRemoveParts} partes pendientes de placas que ya no están en el fichero`"
          />
        </template>
      </v-card-text>

      <v-divider />
      <v-card-actions class="editor__actions ga-2">
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" :disabled="!oFile || bNothing" :loading="bApplying" @click="apply">Aplicar cambios</v-btn>
      </v-card-actions>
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
.rows {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
  overflow: hidden;
}
.row {
  display: grid;
  grid-template-columns: 52px minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 1.3fr) 140px 170px;
  gap: 12px;
  align-items: center;
  padding: 8px 12px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.row--head {
  border-top: none;
  padding-top: 10px;
  padding-bottom: 6px;
}
.row--update {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-primary));
}
.row--add {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-info));
}
.row--remove {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-error));
}
.row--keep .row__value,
.row--same .row__value {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.row__image {
  width: 52px;
  height: 52px;
  border-radius: 8px;
  background: rgb(var(--v-theme-surface-bright));
  overflow: hidden;
}
.row__image img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.row__name {
  font-weight: 600;
  line-height: 1.3;
}
.row__index {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  margin-right: 8px;
  border-radius: 6px;
  font-size: 0.75rem;
  background: rgba(var(--v-theme-primary), 0.16);
  color: rgb(var(--v-theme-primary));
}
.rows--compact .row {
  grid-template-columns: 52px minmax(0, 1fr);
  row-gap: 4px;
}
.rows--compact .row > :nth-child(n + 3) {
  grid-column: 2;
}
</style>
