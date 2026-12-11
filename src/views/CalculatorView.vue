<script setup lang="ts">
/* Sale price calculator. The cost of one unit comes from a finished print or
   piece (real cost), from a sliced .3mf (estimate at today's rates) or from
   typed values; each customer circle turns it into a price. A result can be
   saved as a quote with its cost frozen. */
import { mdiCalculatorVariantOutline, mdiCubeOutline, mdiFileUploadOutline, mdiPencilOutline, mdiPrinter3dNozzleOutline, mdiRadioboxBlank, mdiRadioboxMarked, mdiTune } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useDisplay } from 'vuetify'
import PricingRulesDialog from '../components/PricingRulesDialog.vue'
import QuoteDialog from '../components/QuoteDialog.vue'
import { useLookups } from '../composables/useLookups'
import { todayIso } from '../domain/calc'
import { repeatedUnits } from '../domain/finish'
import { knownCredits, licenseAllowsSelling, normalizeLicense } from '../domain/gallery'
import {
  averagePricePerGram,
  basisFromManual,
  basisFromPlates,
  basisFromPrint,
  basisFromProject,
  failureRate,
  pricingOf,
  quoteAll,
  type CircleKey,
  type CostBasis,
} from '../domain/pricing'
import { createRecord, touch } from '../domain/records'
import type { Quote, QuoteSource, QuoteStatus } from '../domain/types'
import { formatDate, formatEur, formatNumber } from '../lib/format'
import { OWN_PRINTER_MODEL, plateLabel, printerName, readThreeMf, type ThreeMfFile } from '../lib/threemf'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const { mCosts } = useLookups()
const { xs, smAndDown } = useDisplay()
const oRoute = useRoute()
const sToday = todayIso()

type SourceTab = 'print' | 'file' | 'manual'
const sTab = ref<SourceTab>('print')
const iUnits = ref(1)
const fFinishingHours = ref(0)
const bRules = ref(false)

/* ── Source: print or piece ─────────────────────────────────────────── */
const sItemId = ref<string | null>(null)
const aItems = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  const aProjects = oData.projects
    .filter((oProject) => oData.prints.some((oPrint) => oPrint.projectId === oProject.id && oPrint.status === 'OK'))
    .map((oProject) => ({ value: oProject.id, title: oProject.name, sSubtitle: `Pieza por partes · ${oProject.units === 1 ? '1 pieza' : `${oProject.units} piezas`}` }))
  const aPrints = oData.prints
    .filter((oPrint) => !oPrint.projectId && oPrint.status === 'OK')
    .sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date))
    .map((oPrint) => ({ value: oPrint.id, title: oPrint.title, sSubtitle: `${formatDate(oPrint.date)} · ${oPrint.units === 1 ? '1 ud' : `${oPrint.units} uds`}` }))
  return [...aProjects, ...aPrints]
})
const oProject = computed(() => oDataStore.oData?.projects.find((oCandidate) => oCandidate.id === sItemId.value) ?? null)
const oPrint = computed(() => (oProject.value ? null : (oDataStore.oData?.prints.find((oCandidate) => oCandidate.id === sItemId.value) ?? null)))
watch(sItemId, () => (iUnits.value = 1))
// ?impresion=<id> opens the calculator on a print or piece
watch(
  () => [oRoute.query.impresion, oDataStore.oData] as const,
  ([sId, oData]) => {
    if (typeof sId === 'string' && oData) {
      sTab.value = 'print'
      sItemId.value = sId
    }
  },
  { immediate: true },
)

/* ── Source: sliced .3mf ────────────────────────────────────────────── */
const oFile = ref<ThreeMfFile | null>(null)
const aPlateIndexes = ref<number[]>([])
const bReading = ref(false)
const sFileError = ref('')
const bDragging = ref(false)
const oFileInput = ref<HTMLInputElement | null>(null)
async function loadFile(oSource: File) {
  if (!/\.3mf$/i.test(oSource.name)) return void (sFileError.value = 'Solo se admiten ficheros .3mf de Bambu Studio.')
  bReading.value = true
  sFileError.value = ''
  try {
    const oRead = await readThreeMf(oSource)
    const aSliced = oRead.aPlates.filter((oPlate) => oPlate.iPredictedMinutes && oPlate.aFilaments.length)
    if (aSliced.length === 0) throw new Error('El fichero no está laminado: sin tiempo ni gramos por placa. En Bambu Studio, laminar y guardar el proyecto (o exportar el .gcode.3mf).')
    oFile.value = oRead
    aPlateIndexes.value = aSliced.map((oPlate) => oPlate.index)
    iUnits.value = aSliced.length === 1 ? repeatedUnits(aSliced[0].objects) : 1
  } catch (oError) {
    oFile.value = null
    sFileError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bReading.value = false
  }
}
const onFileInput = (oEvent: Event) => {
  const oSource = (oEvent.target as HTMLInputElement).files?.[0]
  ;(oEvent.target as HTMLInputElement).value = ''
  if (oSource) void loadFile(oSource)
}
const onDrop = (oEvent: DragEvent) => {
  bDragging.value = false
  const oSource = oEvent.dataTransfer?.files?.[0]
  if (oSource) {
    sTab.value = 'file'
    void loadFile(oSource)
  }
}
const aSlicedPlates = computed(() => (oFile.value?.aPlates ?? []).filter((oPlate) => oPlate.iPredictedMinutes && oPlate.aFilaments.length))
const aChosenPlates = computed(() => aSlicedPlates.value.filter((oPlate) => aPlateIndexes.value.includes(oPlate.index)))
const togglePlate = (iIndex: number) =>
  (aPlateIndexes.value = aPlateIndexes.value.includes(iIndex) ? aPlateIndexes.value.filter((iCandidate) => iCandidate !== iIndex) : [...aPlateIndexes.value, iIndex])
const sDuration = (iMinutes: number) => `${Math.floor(iMinutes / 60)} h ${String(Math.round(iMinutes % 60)).padStart(2, '0')} min`

/* ── Source: typed ──────────────────────────────────────────────────── */
const fAveragePla = computed(() => Math.round(averagePricePerGram(oDataStore.oData?.filaments ?? [], 'PLA') * 1000 * 100) / 100)
const oManual = ref({ fGrams: 50, fPricePerKg: 0, iHours: 2, iMinutes: 0, iPlates: 1 })
watch(fAveragePla, (fValue) => (oManual.value.fPricePerKg ||= fValue), { immediate: true })

/* ── Cost basis per unit ────────────────────────────────────────────── */
const oBasis = computed<CostBasis | null>(() => {
  const oData = oDataStore.oData
  if (!oData) return null
  if (sTab.value === 'print') {
    if (oProject.value) return basisFromProject(oProject.value.id, oProject.value.units || 1, oData.prints, mCosts.value)
    const oCosts = oPrint.value ? mCosts.value.get(oPrint.value.id) : undefined
    return oPrint.value && oCosts ? basisFromPrint(oPrint.value, oCosts) : null
  }
  if (sTab.value === 'file') {
    if (aChosenPlates.value.length === 0) return null
    const aPlates = aChosenPlates.value.map((oPlate) => ({ minutes: oPlate.iPredictedMinutes ?? 0, filaments: oPlate.aFilaments }))
    return basisFromPlates(aPlates, iUnits.value, oData, sToday)
  }
  const oValues = oManual.value
  return basisFromManual(
    { fGrams: Number(oValues.fGrams) || 0, fPricePerKg: Number(oValues.fPricePerKg) || 0, fMinutes: (Number(oValues.iHours) || 0) * 60 + (Number(oValues.iMinutes) || 0), iPlates: Number(oValues.iPlates) || 1 },
    iUnits.value,
    oData,
    sToday,
  )
})
const fMachine = computed(() => (oBasis.value ? oBasis.value.fFilament + oBasis.value.fElectricity + oBasis.value.fAmortization : 0))
const aCostBar = computed(() =>
  oBasis.value
    ? [
        { sLabel: 'Filamento', fValue: oBasis.value.fFilament, sColor: 'var(--chart-filament)' },
        { sLabel: 'Luz', fValue: oBasis.value.fElectricity, sColor: 'var(--chart-electricity)' },
        { sLabel: 'Amortización', fValue: oBasis.value.fAmortization, sColor: 'var(--chart-amortization)' },
      ]
    : [],
)

/* ── Prices per circle ──────────────────────────────────────────────── */
const oRules = computed(() => pricingOf(oDataStore.oData?.settings ?? {}))
const oFailures = computed(() => failureRate(oDataStore.oData?.prints ?? [], mCosts.value, sToday, oRules.value.failureWindowDays))
const aQuotes = computed(() =>
  oBasis.value ? quoteAll(oRules.value, { oBasis: oBasis.value, iUnits: Math.max(1, iUnits.value || 1), fFinishingHours: Math.max(0, Number(fFinishingHours.value) || 0), fFailureRate: oFailures.value.fRate }) : [],
)
const sCircle = ref<CircleKey>('friendOfFriend')
const LINE_SHORT: Record<string, string> = { filament: 'Filamento', electricity: 'Luz', amortization: 'Amort.', failures: 'Fallos', finishing: 'Acabado', packaging: 'Embalaje' }
const sSigned = (fValue: number) => `${fValue < -0.004 ? '−' : fValue > 0.004 ? '+' : ''}${formatEur(Math.abs(fValue))}`

/* ── Licence of the model ───────────────────────────────────────────── */
const oLicense = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return null
  let sLicense: string | undefined
  if (sTab.value === 'print' && (oProject.value || oPrint.value)) sLicense = knownCredits(oProject.value ?? oPrint.value!, oData).license
  else if (sTab.value === 'file') sLicense = normalizeLicense(oFile.value?.sLicense)
  if (!sLicense) return null
  return { sLicense, bAllowed: licenseAllowsSelling(sLicense) }
})

/* ── Saving a quote ─────────────────────────────────────────────────── */
const sSourceTitle = computed(() => {
  if (sTab.value === 'print') return oProject.value?.name ?? oPrint.value?.title ?? ''
  if (sTab.value === 'file') return oFile.value?.sTitle || oFile.value?.sFileName.replace(/(\.gcode)?\.3mf$/i, '').replace(/[_-]+/g, ' ').trim() || ''
  return 'Presupuesto'
})
const bQuote = ref(false)
const oQuoteToEdit = ref<Quote | null>(null)
function newQuote() {
  const oSelected = aQuotes.value.find((oQuote) => oQuote.oCircle.key === sCircle.value)
  if (!oBasis.value || !oSelected) return
  const sSource: QuoteSource = sTab.value === 'print' ? (oProject.value ? 'project' : 'print') : sTab.value
  oQuoteToEdit.value = createRecord<Quote>({
    title: sSourceTitle.value,
    date: sToday,
    source: sSource,
    ...(oProject.value && sTab.value === 'print' ? { projectId: oProject.value.id } : {}),
    ...(oPrint.value && sTab.value === 'print' ? { printId: oPrint.value.id } : {}),
    ...(sTab.value === 'file' && oFile.value
      ? {
          sourceFile: oFile.value.sFileName,
          plates: aChosenPlates.value.map((oPlate) => ({ index: oPlate.index, name: oPlate.name, minutes: oPlate.iPredictedMinutes ?? 0, grams: oPlate.aFilaments.reduce((fSum, oFilament) => fSum + oFilament.grams, 0) })),
        }
      : {}),
    ...(sTab.value === 'manual'
      ? { manual: { grams: Number(oManual.value.fGrams) || 0, pricePerKg: Number(oManual.value.fPricePerKg) || 0, minutes: (Number(oManual.value.iHours) || 0) * 60 + (Number(oManual.value.iMinutes) || 0), plates: Number(oManual.value.iPlates) || 1 } }
      : {}),
    units: Math.max(1, iUnits.value || 1),
    finishingHours: Math.max(0, Number(fFinishingHours.value) || 0),
    basis: { ...oBasis.value },
    failureRate: oFailures.value.fRate,
    circle: sCircle.value,
    suggestedPrice: oSelected.fPrice,
    price: oSelected.fPrice,
    status: 'Pendiente',
  })
  bQuote.value = true
}
const openQuote = (oQuote: Quote) => {
  oQuoteToEdit.value = oQuote
  bQuote.value = true
}

/* ── Saved quotes ───────────────────────────────────────────────────── */
const aSaved = computed(() => [...(oDataStore.oData?.quotes ?? [])].sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date) || oRight.createdAt.localeCompare(oLeft.createdAt)))
const STATUS_COLOR: Record<QuoteStatus, string> = { Pendiente: 'info', Aceptado: 'success', Rechazado: 'pending' }
const circleName = (sKey: CircleKey) => oRules.value.circles.find((oCircle) => oCircle.key === sKey)?.name ?? sKey
const setStatus = (oQuote: Quote, sStatus: QuoteStatus) => oDataStore.upsert('quotes', touch<Quote>({ ...oQuote, status: sStatus }))
</script>

<template>
  <div v-if="oDataStore.oData" @dragover.prevent="bDragging = true" @dragleave.self="bDragging = false" @drop.prevent="onDrop">
    <div class="d-flex flex-wrap align-center ga-3 mb-4">
      <v-btn-toggle v-model="sTab" mandatory density="comfortable" variant="outlined" divided color="primary">
        <v-btn value="print" :prepend-icon="xs ? undefined : mdiPrinter3dNozzleOutline">{{ xs ? 'Impresión' : 'Impresión o pieza' }}</v-btn>
        <v-btn value="file" :prepend-icon="xs ? undefined : mdiCubeOutline">{{ xs ? '.3mf' : 'Fichero .3mf' }}</v-btn>
        <v-btn value="manual" :prepend-icon="xs ? undefined : mdiPencilOutline">A mano</v-btn>
      </v-btn-toggle>
      <v-spacer />
      <v-btn variant="text" :prepend-icon="mdiTune" @click="bRules = true">Reglas de precio</v-btn>
    </div>

    <v-row>
      <!-- Inputs -->
      <v-col cols="12" lg="5">
        <v-card border flat class="pa-4">
          <template v-if="sTab === 'print'">
            <v-autocomplete v-model="sItemId" :items="aItems" label="Impresión correcta o pieza por partes" clearable auto-select-first>
              <template #item="{ props: oItemProps, item }">
                <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle" />
              </template>
            </v-autocomplete>
            <div class="text-body-2 text-medium-emphasis mb-3">
              Coste real ya registrado.<template v-if="oProject"> Una pieza por partes incluye sus intentos fallidos.</template>
            </div>
          </template>

          <template v-else-if="sTab === 'file'">
            <input ref="oFileInput" type="file" accept=".3mf" hidden @change="onFileInput" />
            <div class="dropzone mb-3" :class="{ 'dropzone--active': bDragging, 'dropzone--compact': !!oFile }" role="button" tabindex="0" @click="oFileInput?.click()" @keydown.enter="oFileInput?.click()">
              <v-progress-circular v-if="bReading" indeterminate color="primary" size="24" />
              <v-icon v-else :icon="mdiFileUploadOutline" :size="oFile ? 22 : 32" color="primary" />
              <div>
                <div class="font-weight-medium">{{ oFile ? `${oFile.sFileName} · abrir otro` : 'Seleccionar o arrastrar un .3mf laminado' }}</div>
                <div v-if="!oFile" class="text-body-2 text-medium-emphasis">Presupuesto con el tiempo y los gramos del laminado, a las tarifas de hoy.</div>
              </div>
            </div>
            <v-alert v-if="sFileError" type="warning" variant="tonal" density="compact" class="mb-3">{{ sFileError }}</v-alert>
            <template v-if="oFile">
              <div v-if="oFile.sPrinterModel && oFile.sPrinterModel !== OWN_PRINTER_MODEL" class="text-body-2 text-warning mb-2">
                Laminado para la {{ printerName(oFile.sPrinterModel) }}: los tiempos de la X2D serán distintos.
              </div>
              <div class="plates mb-3">
                <label v-for="oPlate in aSlicedPlates" :key="oPlate.index" class="plates__row">
                  <v-checkbox-btn :model-value="aPlateIndexes.includes(oPlate.index)" density="compact" color="primary" @update:model-value="togglePlate(oPlate.index)" />
                  <span class="flex-grow-1 text-truncate">{{ plateLabel(oPlate) }}</span>
                  <span class="text-caption text-medium-emphasis text-tabular text-no-wrap">{{ sDuration(oPlate.iPredictedMinutes ?? 0) }} · {{ formatNumber(Math.round((oPlate.fWeightG ?? 0) * 10) / 10) }} g</span>
                </label>
              </div>
            </template>
          </template>

          <template v-else>
            <v-row dense>
              <v-col cols="6"><v-text-field v-model.number="oManual.fGrams" type="number" min="0" label="Filamento" suffix="g" /></v-col>
              <v-col cols="6"><v-text-field v-model.number="oManual.fPricePerKg" type="number" min="0" step="0.5" label="Precio" suffix="€/kg" :hint="`Media de PLA en las bobinas: ${formatNumber(fAveragePla)} €/kg`" persistent-hint /></v-col>
              <v-col cols="4"><v-text-field v-model.number="oManual.iHours" type="number" min="0" label="Horas" /></v-col>
              <v-col cols="4"><v-text-field v-model.number="oManual.iMinutes" type="number" min="0" max="59" label="Minutos" /></v-col>
              <v-col cols="4"><v-text-field v-model.number="oManual.iPlates" type="number" min="1" label="Placas" /></v-col>
            </v-row>
          </template>

          <v-row dense class="mt-1">
            <v-col cols="6">
              <v-text-field
                v-model.number="iUnits"
                type="number"
                min="1"
                :label="sTab === 'print' ? 'Unidades' : 'Piezas que salen'"
                :hint="sTab === 'print' ? 'Para el total del pedido' : 'El coste se reparte entre ellas'"
                persistent-hint
              />
            </v-col>
            <v-col cols="6">
              <v-text-field v-model.number="fFinishingHours" type="number" min="0" step="0.25" label="Acabado o pintura" suffix="h/ud" :hint="`A ${formatNumber(oRules.finishingRate)} €/h, según el círculo`" persistent-hint />
            </v-col>
          </v-row>
          <div class="text-caption text-medium-emphasis mt-3">
            Recargo por fallos: {{ formatNumber(Math.round(oFailures.fRate * 1000) / 10) }} % ({{ oFailures.iFailed === 1 ? '1 fallida o cancelada' : `${oFailures.iFailed} fallidas o canceladas` }} frente a {{ oFailures.iOk }} correctas en los últimos {{ oRules.failureWindowDays }} días).
          </div>
        </v-card>
      </v-col>

      <!-- Result -->
      <v-col cols="12" lg="7">
        <v-card v-if="oBasis" border flat class="pa-4">
          <div class="d-flex flex-wrap align-baseline ga-2">
            <div class="text-body-2 text-medium-emphasis">{{ oBasis.bEstimated ? 'Coste estimado por unidad' : 'Coste real por unidad' }}</div>
            <div class="cost__value text-tabular">{{ formatEur(fMachine) }}</div>
            <div class="text-body-2 text-medium-emphasis text-tabular">{{ formatNumber(Math.round(oBasis.fGrams * 10) / 10) }} g · {{ sDuration(oBasis.fMinutes) }}</div>
          </div>
          <div class="cost__bar my-2" role="img" :aria-label="aCostBar.map((oPart) => `${oPart.sLabel} ${formatEur(oPart.fValue)}`).join(', ')">
            <span v-for="oPart in aCostBar" :key="oPart.sLabel" :style="{ flexGrow: Math.max(oPart.fValue, 0.0001), background: oPart.sColor }" />
          </div>
          <div class="cost__legend text-tabular">
            <span v-for="oPart in aCostBar" :key="oPart.sLabel"><span class="cost__key" :style="{ background: oPart.sColor }" />{{ oPart.sLabel }} {{ formatEur(oPart.fValue) }}</span>
          </div>

          <v-alert
            v-if="oLicense && oLicense.bAllowed === false"
            type="warning"
            variant="tonal"
            density="compact"
            class="mt-4"
            :title="`Licencia: ${oLicense.sLicense}`"
            text="No permite vender las impresiones del modelo. Los precios valen como referencia de coste."
          />

          <div class="text-subtitle-2 mt-5 mb-2">Precio por círculo</div>
          <div class="circles" role="radiogroup" aria-label="Círculo del cliente">
            <div v-if="!smAndDown" class="circle circle--head text-caption text-medium-emphasis">
              <span />
              <span>Círculo</span>
              <span class="text-right">Por unidad</span>
              <span class="text-right">Total</span>
              <span class="text-right">Beneficio/ud</span>
              <span class="text-right">Margen</span>
            </div>
            <div
              v-for="oQuote in aQuotes"
              :key="oQuote.oCircle.key"
              class="circle"
              :class="{ 'circle--active': sCircle === oQuote.oCircle.key }"
              role="radio"
              :aria-checked="sCircle === oQuote.oCircle.key"
              tabindex="0"
              @click="sCircle = oQuote.oCircle.key"
              @keydown.enter.prevent="sCircle = oQuote.oCircle.key"
              @keydown.space.prevent="sCircle = oQuote.oCircle.key"
            >
              <v-icon :icon="sCircle === oQuote.oCircle.key ? mdiRadioboxMarked : mdiRadioboxBlank" :color="sCircle === oQuote.oCircle.key ? 'primary' : undefined" size="22" class="justify-self-center" />
              <span class="circle__name">
                <span class="font-weight-medium">{{ oQuote.oCircle.name }}</span>
                <span class="circle__parts">{{ oQuote.aLines.map((oLine) => LINE_SHORT[oLine.sKey]).join(' · ') }}<template v-if="oQuote.oCircle.marginPct"> · +{{ oQuote.oCircle.marginPct }} %</template><template v-if="oQuote.oCircle.commissionPct"> · comisión {{ oQuote.oCircle.commissionPct }} %</template><template v-if="oQuote.bAtMinimum"> · mínimo</template></span>
                <span v-if="smAndDown" class="circle__parts text-tabular">
                  Total {{ formatEur(oQuote.fTotal) }} · beneficio <span :class="{ 'text-error': oQuote.fProfit < -0.004 }">{{ sSigned(oQuote.fProfit) }}</span>/ud
                </span>
              </span>
              <span class="circle__price text-tabular">{{ formatEur(oQuote.fPrice) }}</span>
              <template v-if="!smAndDown">
                <span class="text-right text-tabular">{{ formatEur(oQuote.fTotal) }}</span>
                <span class="text-right text-tabular" :class="{ 'text-error': oQuote.fProfit < -0.004 }">{{ sSigned(oQuote.fProfit) }}</span>
                <span class="text-right text-tabular text-medium-emphasis">{{ oQuote.fPrice > 0 ? `${formatNumber(Math.round(oQuote.fMarginPct * 100))} %` : '—' }}</span>
              </template>
            </div>
          </div>
          <div class="text-caption text-medium-emphasis mt-2">
            El beneficio descuenta filamento, luz, amortización, fallos esperados, embalaje y comisión; el acabado cuenta como paga del trabajo.
          </div>
          <div class="d-flex justify-end mt-4">
            <v-btn color="primary" variant="flat" :prepend-icon="mdiCalculatorVariantOutline" @click="newQuote">Guardar presupuesto</v-btn>
          </div>
        </v-card>
        <v-card v-else border flat class="pa-8 text-center text-medium-emphasis">
          {{ sTab === 'print' ? 'Elegir una impresión correcta o una pieza por partes.' : sTab === 'file' ? 'Abrir un .3mf laminado y marcar sus placas.' : 'Indicar gramos y tiempo.' }}
        </v-card>
      </v-col>
    </v-row>

    <!-- Saved quotes -->
    <div class="text-h6 mt-8 mb-3">Presupuestos</div>
    <v-card v-if="aSaved.length" border flat>
      <div v-for="oQuote in aSaved" :key="oQuote.id" class="saved" role="button" tabindex="0" @click="openQuote(oQuote)" @keydown.enter="openQuote(oQuote)">
        <div class="saved__main">
          <div class="font-weight-medium text-truncate">{{ oQuote.title }}</div>
          <div class="text-caption text-medium-emphasis text-truncate">
            {{ formatDate(oQuote.date) }} · {{ circleName(oQuote.circle) }}<template v-if="oQuote.customer"> · {{ oQuote.customer }}</template>
          </div>
        </div>
        <div class="saved__price text-tabular">
          <strong>{{ formatEur(oQuote.price * oQuote.units) }}</strong>
          <span class="text-caption text-medium-emphasis text-no-wrap">{{ oQuote.units === 1 ? 'una unidad' : `${oQuote.units} × ${formatEur(oQuote.price)}` }}</span>
        </div>
        <v-menu>
          <template #activator="{ props: oMenuProps }">
            <v-chip v-bind="oMenuProps" size="small" variant="tonal" :color="STATUS_COLOR[oQuote.status]" @click.stop>{{ oQuote.status }}</v-chip>
          </template>
          <v-list density="compact">
            <v-list-item v-for="sStatus in ['Pendiente', 'Aceptado', 'Rechazado'] as QuoteStatus[]" :key="sStatus" :title="sStatus" @click="setStatus(oQuote, sStatus)" />
          </v-list>
        </v-menu>
      </div>
    </v-card>
    <v-card v-else border flat class="pa-6 text-center text-medium-emphasis">Sin presupuestos guardados.</v-card>

    <PricingRulesDialog v-model="bRules" />
    <QuoteDialog v-model="bQuote" :o-quote="oQuoteToEdit" />
  </div>
  <v-skeleton-loader v-else type="card" />
</template>

<style scoped>
.dropzone {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 20px;
  border: 2px dashed rgba(var(--v-border-color), 0.3);
  border-radius: 12px;
  cursor: pointer;
}
.dropzone--compact {
  padding: 10px 14px;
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
  max-height: 260px;
  overflow-y: auto;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 10px;
}
.plates__row {
  display: flex;
  text-align: left;
  align-items: center;
  gap: 8px;
  padding: 2px 12px 2px 4px;
  cursor: pointer;
  font-size: 0.875rem;
}
.plates__row + .plates__row {
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.cost__value {
  font-size: 1.75rem;
  font-weight: 700;
  line-height: 1.2;
}
.cost__bar {
  display: flex;
  gap: 2px;
  height: 10px;
  border-radius: 5px;
  overflow: hidden;
}
.cost__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.cost__key {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  margin-right: 6px;
}
.circle {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 96px 96px 104px 64px;
  align-items: center;
  gap: 8px;
  padding: 6px 10px 6px 2px;
  border-radius: 10px;
  cursor: pointer;
}
.circle--head {
  cursor: default;
  padding-top: 0;
  padding-bottom: 2px;
}
.circle + .circle:not(.circle--head) {
  margin-top: 2px;
}
.circle:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: 1px;
}
.circle--active {
  background: rgba(var(--v-theme-primary), 0.1);
  box-shadow: inset 0 0 0 1px rgba(var(--v-theme-primary), 0.45);
}
.circle__name {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.circle__parts {
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.circle__price {
  text-align: right;
  font-weight: 700;
  font-size: 1.0625rem;
}
.saved {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 16px;
  cursor: pointer;
}
.saved + .saved {
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.saved:hover,
.saved:focus-visible {
  background: rgba(var(--v-theme-on-surface), 0.04);
  outline: none;
}
.saved__main {
  flex: 1 1 auto;
  min-width: 0;
}
.saved__price {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.3;
}
@media (max-width: 959px) {
  .circle {
    grid-template-columns: 36px minmax(0, 1fr) auto;
  }
}
</style>
