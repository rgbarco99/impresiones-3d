<script setup lang="ts">
/* Statistics. The period row scopes every activity figure below it (prints by
   date); the "Situación actual" block describes today and does not depend on it. */
import {
  mdiAlertOctagonOutline,
  mdiAlbum,
  mdiCart,
  mdiCashRegister,
  mdiChartBar,
  mdiCheckDecagramOutline,
  mdiPodium,
  mdiPuzzleOutline,
  mdiRecycle,
  mdiScaleBalance,
  mdiTrendingUp,
  mdiWrench,
} from '@mdi/js'
import { computed, ref } from 'vue'
import { useDisplay } from 'vuetify'
import ChartCard from '../components/charts/ChartCard.vue'
import ColumnChart, { type ColumnDatum, type ColumnSeries } from '../components/charts/ColumnChart.vue'
import RankedBars, { type RankedRow } from '../components/charts/RankedBars.vue'
import { pricingOf, tierLabel } from '../domain/pricing'
import { salesBreakdown, salesFigures } from '../domain/sales'
import { useLookups } from '../composables/useLookups'
import { amortizationSummary } from '../domain/amortization'
import { STOCK_LEVEL_COLOR, stockLevel, todayIso } from '../domain/calc'
import { DUE_LEVEL_COLOR } from '../domain/maintenance'
import { PRINT_STATUS_COLOR } from '../domain/options'
import { maintenanceStats, periodStats, shoppingStats, stockStats, type StatsPeriod } from '../domain/stats'
import type { PrintStatus } from '../domain/types'
import { formatDate, formatEur, formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const { mCosts, mFilaments, mStock } = useLookups()
const { xs } = useDisplay()
const sToday = todayIso()

/* ── Period ─────────────────────────────────────────────────────────── */
const sPeriod = ref<StatsPeriod>('all')
const PERIODS: { sValue: StatsPeriod; sLabel: string }[] = [
  { sValue: '30', sLabel: '30 días' },
  { sValue: '90', sLabel: '90 días' },
  { sValue: 'year', sLabel: 'Este año' },
  { sValue: 'all', sLabel: 'Todo' },
]
const oStats = computed(() => (oDataStore.oData ? periodStats(oDataStore.oData, mCosts.value, mFilaments.value, sPeriod.value, sToday) : null))
const sBucketWord = computed(() => (oStats.value?.oRange.sBucket === 'week' ? 'semana' : 'mes'))
const sPeriodText = computed(() => {
  const oRange = oStats.value?.oRange
  if (!oRange) return ''
  const sFrom = oRange.sFrom ?? oStats.value?.aBuckets[0]?.sFrom
  return sFrom ? `Del ${formatDate(sFrom)} al ${formatDate(oRange.sTo)}` : ''
})

/* ── Formatting ─────────────────────────────────────────────────────── */
const round = (fValue: number, iDigits = 1) => Math.round(fValue * 10 ** iDigits) / 10 ** iDigits
const sPct = (fShare: number, iDigits = 0) => `${formatNumber(round(fShare * 100, iDigits))} %`
const sHours = (fHours: number) => `${formatNumber(round(fHours, fHours < 10 ? 1 : 0))} h`
const sGrams = (fGrams: number) => (fGrams >= 1000 ? `${formatNumber(round(fGrams / 1000, 2))} kg` : `${formatNumber(Math.round(fGrams))} g`)
const sEurWhole = (fValue: number) => `${formatNumber(Math.round(fValue))} €`

/* ── Activity over time ─────────────────────────────────────────────── */
type Measure = 'cost' | 'hours' | 'grams'
const sMeasure = ref<Measure>('cost')
const bCumulative = ref(false)
const COST_SERIES: ColumnSeries[] = [
  { sName: 'Luz', sColor: 'var(--chart-electricity)' },
  { sName: 'Filamento', sColor: 'var(--chart-filament)' },
  { sName: 'Amortización', sColor: 'var(--chart-amortization)' },
]
const aSeries = computed<ColumnSeries[]>(() =>
  sMeasure.value === 'cost' && !bCumulative.value
    ? COST_SERIES
    : [{ sName: sMeasure.value === 'cost' ? 'Coste' : sMeasure.value === 'hours' ? 'Horas' : 'Filamento', sColor: 'var(--chart-filament)' }],
)
const aTimeData = computed<ColumnDatum[]>(() =>
  (oStats.value?.aBuckets ?? []).map((oBucket) => ({
    sKey: oBucket.sKey,
    sLabel: oBucket.sLabel,
    sTitle: oStats.value?.oRange.sBucket === 'week' ? `Semana del ${formatDate(oBucket.sFrom)}` : formatDate(`${oBucket.sKey}-15`).replace(/^\d+ /, ''),
    aValues:
      sMeasure.value === 'cost'
        ? bCumulative.value
          ? [oBucket.fTotal]
          : [oBucket.fElectricity, oBucket.fFilament, oBucket.fAmortization]
        : [sMeasure.value === 'hours' ? oBucket.fHours : oBucket.fGrams],
  })),
)
const fnTimeFormat = computed(() => (sMeasure.value === 'cost' ? formatEur : sMeasure.value === 'hours' ? sHours : sGrams))
const fnTimeTick = computed(() => (sMeasure.value === 'cost' ? (fValue: number) => `${formatNumber(fValue)} €` : sMeasure.value === 'hours' ? (fValue: number) => `${formatNumber(fValue)} h` : (fValue: number) => `${formatNumber(fValue)} g`))
const aTimeColumns = computed(() =>
  sMeasure.value === 'cost'
    ? [
        { sKey: 'sLabel', sTitle: sBucketWord.value === 'mes' ? 'Mes' : 'Semana' },
        { sKey: 'sFilament', sTitle: 'Filamento', bNumeric: true },
        { sKey: 'sElectricity', sTitle: 'Luz', bNumeric: true },
        { sKey: 'sAmortization', sTitle: 'Amortización', bNumeric: true },
        { sKey: 'sTotal', sTitle: 'Total', bNumeric: true },
        { sKey: 'sRunning', sTitle: 'Acumulado', bNumeric: true },
      ]
    : [
        { sKey: 'sLabel', sTitle: sBucketWord.value === 'mes' ? 'Mes' : 'Semana' },
        { sKey: 'sValue', sTitle: sMeasure.value === 'hours' ? 'Horas' : 'Filamento', bNumeric: true },
        { sKey: 'sRunning', sTitle: 'Acumulado', bNumeric: true },
        { sKey: 'iClosed', sTitle: 'Impresiones', bNumeric: true },
      ],
)
const aTimeRows = computed(() => {
  let fRunning = 0
  return (oStats.value?.aBuckets ?? []).map((oBucket) => {
    const fValue = sMeasure.value === 'cost' ? oBucket.fTotal : sMeasure.value === 'hours' ? oBucket.fHours : oBucket.fGrams
    fRunning += fValue
    return {
      sLabel: oBucket.sLabel,
      sFilament: formatEur(oBucket.fFilament),
      sElectricity: formatEur(oBucket.fElectricity),
      sAmortization: formatEur(oBucket.fAmortization),
      sTotal: formatEur(oBucket.fTotal),
      sValue: fnTimeFormat.value(fValue),
      sRunning: fnTimeFormat.value(fRunning),
      iClosed: oBucket.iClosed,
    }
  })
})

/* ── Status split ───────────────────────────────────────────────────── */
const iStatusTotal = computed(() => (oStats.value?.aByStatus ?? []).reduce((iSum, oRow) => iSum + oRow.iCount, 0))
const statusColor = (sStatus: string) => `rgb(var(--v-theme-${PRINT_STATUS_COLOR[sStatus as PrintStatus]}))`

/* ── Failures and success ───────────────────────────────────────────── */
const aFailureRows = computed<RankedRow[]>(() =>
  (oStats.value?.aFailures ?? []).map((oRow) => ({
    sKey: oRow.sCause,
    sLabel: oRow.sCause,
    fValue: oRow.iCount,
    sValue: String(oRow.iCount),
    aTip: [
      { sLabel: oRow.iCount === 1 ? 'impresión' : 'impresiones', sValue: String(oRow.iCount) },
      { sLabel: 'perdidos', sValue: formatEur(oRow.fLost) },
    ],
  })),
)
const aSuccessRows = computed<RankedRow[]>(() => [
  ...(oStats.value?.aByMaterial ?? [])
    .filter((oRow) => oRow.iClosed > 0)
    .map((oRow) => ({
      sKey: oRow.sMaterial,
      sLabel: oRow.sMaterial,
      fValue: oRow.iOk / oRow.iClosed,
      sValue: sPct(oRow.iOk / oRow.iClosed),
      aTip: [{ sLabel: `de ${oRow.iClosed} cerradas`, sValue: `${oRow.iOk} correctas` }],
    })),
])
const aKindRows = computed<RankedRow[]>(() =>
  (oStats.value?.aByKind ?? []).map((oRow) => ({
    sKey: oRow.sKind,
    sLabel: oRow.sKind,
    fValue: oRow.iOk / oRow.iClosed,
    sValue: sPct(oRow.iOk / oRow.iClosed),
    aTip: [{ sLabel: `de ${oRow.iClosed} cerradas`, sValue: `${oRow.iOk} correctas` }],
  })),
)

/* ── Consumption ────────────────────────────────────────────────────── */
type Consumption = 'material' | 'color' | 'spool'
const sConsumption = ref<Consumption>('material')
const aConsumptionRows = computed<RankedRow[]>(() => {
  const oValues = oStats.value
  if (!oValues) return []
  if (sConsumption.value === 'material')
    return oValues.aByMaterial.map((oRow) => ({
      sKey: oRow.sMaterial,
      sLabel: oRow.sMaterial,
      fValue: oRow.fGrams,
      sValue: sGrams(oRow.fGrams),
      aTip: [{ sLabel: 'de filamento', sValue: formatEur(oRow.fCost) }],
    }))
  if (sConsumption.value === 'color')
    return oValues.aByColor.map((oRow) => ({ sKey: `${oRow.sColor}${oRow.sHex}`, sLabel: oRow.sColor, sSwatch: oRow.sHex, fValue: oRow.fGrams, sValue: sGrams(oRow.fGrams) }))
  return oValues.aBySpool.map((oRow) => ({
    sKey: oRow.oFilament.id,
    sLabel: oRow.oFilament.name,
    sSwatch: oRow.oFilament.colorHex,
    fValue: oRow.fGrams,
    sValue: sGrams(oRow.fGrams),
    aTip: [{ sLabel: oRow.oFilament.status.toLowerCase(), sValue: oRow.oFilament.material }],
  }))
})

/* ── Purge, cost per unit, top ──────────────────────────────────────── */
const aPurgeRows = computed<RankedRow[]>(() =>
  (oStats.value?.aPurge ?? []).map((oRow) => ({
    sKey: oRow.oPrint.id,
    sLabel: oRow.oPrint.title,
    fValue: oRow.fPct,
    sValue: sPct(oRow.fPct),
    aTip: [
      { sLabel: 'de purga', sValue: `${formatNumber(round(oRow.fPurgeG))} g` },
      { sLabel: 'coste de la impresión', sValue: formatEur(mCosts.value.get(oRow.oPrint.id)?.fTotal ?? 0) },
    ],
  })),
)
const aProjectRows = computed<RankedRow[]>(() =>
  (oStats.value?.aProjects ?? []).map((oRow) => ({
    sKey: oRow.oProject.id,
    sLabel: oRow.oProject.name,
    fValue: oRow.fPerUnit,
    sValue: formatEur(oRow.fPerUnit),
    aTip: [
      { sLabel: 'en total', sValue: formatEur(oRow.fTotal) },
      { sLabel: oRow.oProject.units === 1 ? 'pieza completa' : 'piezas completas', sValue: String(oRow.oProject.units) },
      { sLabel: 'partes cerradas', sValue: String(oRow.iParts) },
    ],
  })),
)
type TopKind = 'time' | 'cost' | 'grams'
const sTop = ref<TopKind>('cost')
const aTopRows = computed<RankedRow[]>(() => {
  const oValues = oStats.value
  if (!oValues) return []
  const aSource = sTop.value === 'time' ? oValues.aTopTime : sTop.value === 'cost' ? oValues.aTopCost : oValues.aTopGrams
  const fnFormat = sTop.value === 'time' ? sHours : sTop.value === 'cost' ? formatEur : sGrams
  return aSource.slice(0, 10).map((oRow) => ({
    sKey: oRow.oPrint.id,
    sLabel: oRow.oPrint.title,
    fValue: oRow.fValue,
    sValue: fnFormat(oRow.fValue),
    aTip: [
      { sLabel: 'fecha', sValue: formatDate(oRow.oPrint.date) },
      { sLabel: 'estado', sValue: oRow.oPrint.status },
    ],
  }))
})
/* ── Sales ──────────────────────────────────────────────────────────── */
const bSales = computed(() => (oDataStore.oData?.sales.length ?? 0) > 0)
const oSalesBreakdown = computed(() => salesBreakdown(oDataStore.oData?.sales ?? [], oStats.value?.oRange.sFrom ?? undefined))
const oSalesFigures = computed(() => salesFigures(oDataStore.oData?.sales ?? [], oStats.value?.oRange.sFrom ?? undefined))
const aTierRows = computed<RankedRow[]>(() => {
  const oRules = pricingOf(oDataStore.oData?.settings ?? {})
  return oRules.circles
    .map((oCircle) => ({ oCircle, oRow: oSalesBreakdown.value.mByCircle.get(oCircle.key) }))
    .filter(({ oRow }) => oRow)
    .map(({ oCircle, oRow }) => ({
      sKey: oCircle.key,
      sLabel: tierLabel(oCircle),
      fValue: oRow!.fCharged,
      sValue: formatEur(oRow!.fCharged),
      aTip: [
        { sLabel: 'de beneficio', sValue: formatEur(oRow!.fProfit) },
        { sLabel: oRow!.iSales === 1 ? 'venta' : 'ventas', sValue: String(oRow!.iSales) },
      ],
      sTo: '/ventas',
    }))
})
const aProductRows = computed<RankedRow[]>(() =>
  oSalesBreakdown.value.aProducts.slice(0, 10).map((oRow, iIndex) => ({
    sKey: `${iIndex}-${oRow.sTitle}`,
    sLabel: oRow.sTitle,
    fValue: Math.max(0, oRow.fProfit),
    sValue: `${oRow.fProfit < -0.004 ? '−' : ''}${formatEur(Math.abs(oRow.fProfit))}`,
    aTip: [
      { sLabel: 'cobrado', sValue: formatEur(oRow.fCharged) },
      { sLabel: oRow.iUnits === 1 ? 'unidad' : 'unidades', sValue: String(oRow.iUnits) },
    ],
  })),
)

const rowsToTable = (aRows: RankedRow[], sName: string, sValue: string) => ({
  aColumns: [
    { sKey: 'sLabel', sTitle: sName },
    { sKey: 'sValue', sTitle: sValue, bNumeric: true },
    ...(aRows.some((oRow) => oRow.aTip?.length) ? [{ sKey: 'sMore', sTitle: 'Detalle' }] : []),
  ],
  aRows: aRows.map((oRow) => ({ sLabel: oRow.sLabel, sValue: oRow.sValue, sMore: (oRow.aTip ?? []).map((oLine) => `${oLine.sValue} ${oLine.sLabel}`).join(', ') })),
})

/* ── Today ──────────────────────────────────────────────────────────── */
const oStock = computed(() => (oDataStore.oData ? stockStats(oDataStore.oData, mStock.value, sToday) : null))
const aOpenSpools = computed(() => (oStock.value?.aRows ?? []).filter((oRow) => oRow.oFilament.status !== 'Sin abrir'))
const sDaysLeft = (iDays: number | null) => (iDays === null ? 'sin consumo reciente' : iDays > 365 ? 'más de un año' : iDays === 1 ? '1 día' : `${iDays} días`)
const levelColor = (oRow: (typeof aOpenSpools.value)[number]) => STOCK_LEVEL_COLOR[stockLevel(oRow.oFilament, oRow.oStock)]

const oAmortization = computed(() => (oDataStore.oData ? amortizationSummary(oDataStore.oData, sToday) : null))
const oActiveOutlook = computed(() => oAmortization.value?.aOutlook.find((oOutlook) => oOutlook.bActive) ?? null)
const oMaintenance = computed(() => (oDataStore.oData ? maintenanceStats(oDataStore.oData, sToday) : null))
const oShopping = computed(() => (oDataStore.oData ? shoppingStats(oDataStore.oData) : null))
const LEVEL_TEXT = { overdue: 'Vencida', soon: 'Próxima', ok: 'Al día', never: 'Sin registrar', none: '' } as const
function dueOf(oState: NonNullable<typeof oMaintenance.value>['aNext'][number]): string {
  if (oState.sLevel === 'never') return ''
  const aBits: string[] = []
  if (oState.iDaysLeft !== undefined) aBits.push(oState.iDaysLeft < 0 ? `venció hace ${-oState.iDaysLeft} días` : `en ${oState.iDaysLeft} días`)
  if (oState.fHoursLeft !== undefined) aBits.push(oState.fHoursLeft <= 0 ? 'horas cumplidas' : `en ${formatNumber(round(oState.fHoursLeft))} h`)
  return aBits.join(' o ')
}
</script>

<template>
  <div v-if="oStats">
    <!-- Period: scopes every activity figure below -->
    <div class="d-flex flex-wrap align-center ga-3 mb-4">
      <v-btn-toggle v-model="sPeriod" mandatory density="comfortable" variant="outlined" divided color="primary">
        <v-btn v-for="oPeriod in PERIODS" :key="oPeriod.sValue" :value="oPeriod.sValue">{{ oPeriod.sLabel }}</v-btn>
      </v-btn-toggle>
      <div class="text-body-2 text-medium-emphasis">{{ sPeriodText }}. Impresiones cerradas (correctas, fallidas y canceladas).</div>
    </div>

    <!-- Headline figures -->
    <v-sheet border rounded="lg" class="figures figures--six mb-4">
      <div class="figure">
        <div class="figure__label">Coste total</div>
        <div class="figure__value">{{ formatEur(oStats.fTotal) }}</div>
        <div class="figure__note">{{ formatEur(oStats.fFilament) }} de filamento</div>
      </div>
      <div class="figure">
        <div class="figure__label">Horas de máquina</div>
        <div class="figure__value">{{ sHours(oStats.fHours) }}</div>
        <div class="figure__note">{{ formatNumber(round(oStats.fWeeklyHours)) }} h por semana</div>
      </div>
      <div class="figure">
        <div class="figure__label">Impresiones</div>
        <div class="figure__value">{{ oStats.iClosed }}</div>
        <div class="figure__note">{{ oStats.iOk }} correctas</div>
      </div>
      <div class="figure" :class="{ 'figure--alert': oStats.iFailed > 0 && oStats.fSuccessRate < 0.85 }">
        <div class="figure__label">Tasa de éxito</div>
        <div class="figure__value">{{ oStats.iClosed ? sPct(oStats.fSuccessRate) : '—' }}</div>
        <div class="figure__note">{{ oStats.iFailed === 1 ? '1 fallida o cancelada' : `${oStats.iFailed} fallidas o canceladas` }}</div>
      </div>
      <div class="figure">
        <div class="figure__label">Filamento gastado</div>
        <div class="figure__value">{{ sGrams(oStats.fGrams) }}</div>
        <div class="figure__note">{{ oStats.aPurge.length ? `purga media en multicolor: ${sPct(oStats.fPurgeAvgPct)}` : 'sin multicolor con purga anotada' }}</div>
      </div>
      <div class="figure" :class="{ 'figure--alert': oStats.fLost > 0 }">
        <div class="figure__label">Perdido en fallos</div>
        <div class="figure__value" :class="{ 'text-error': oStats.fLost > 0 }">{{ formatEur(oStats.fLost) }}</div>
        <div class="figure__note">{{ oStats.fTotal > 0 ? `${sPct(oStats.fLost / oStats.fTotal, 1)} del coste` : 'sin coste en el periodo' }}</div>
      </div>
    </v-sheet>

    <v-row>
      <!-- Over time -->
      <v-col cols="12" lg="8">
        <ChartCard
          :s-icon="mdiChartBar"
          :s-title="`${sMeasure === 'cost' ? 'Coste' : sMeasure === 'hours' ? 'Horas de máquina' : 'Filamento gastado'} por ${sBucketWord}`"
          :s-subtitle="bCumulative ? 'Total acumulado desde el inicio del periodo' : sMeasure === 'cost' ? 'Filamento, luz y amortización de las impresiones cerradas' : undefined"
          :a-columns="aTimeColumns"
          :a-rows="aTimeRows"
        >
          <template #actions>
            <div class="d-flex flex-wrap justify-end ga-2">
              <v-btn-toggle v-model="sMeasure" mandatory density="compact" variant="outlined" divided color="primary">
                <v-btn value="cost" size="small">Coste</v-btn>
                <v-btn value="hours" size="small">Horas</v-btn>
                <v-btn value="grams" size="small">Gramos</v-btn>
              </v-btn-toggle>
              <v-btn-toggle v-model="bCumulative" mandatory density="compact" variant="outlined" divided color="primary">
                <v-btn :value="false" size="small">Por {{ sBucketWord }}</v-btn>
                <v-btn :value="true" size="small">Acumulado</v-btn>
              </v-btn-toggle>
            </div>
          </template>
          <div v-if="aSeries.length > 1" class="legend mb-2">
            <span v-for="oSeries in [...aSeries].reverse()" :key="oSeries.sName" class="legend__item">
              <span class="legend__swatch" :style="{ background: oSeries.sColor }" />{{ oSeries.sName }}
            </span>
          </div>
          <ColumnChart :a-series="aSeries" :a-data="aTimeData" :fn-format="fnTimeFormat" :fn-tick="fnTimeTick" :b-cumulative="bCumulative" :i-height="xs ? 200 : 250" />
        </ChartCard>
      </v-col>

      <!-- Status -->
      <v-col cols="12" lg="4">
        <ChartCard
          :s-icon="mdiCheckDecagramOutline"
          s-title="Impresiones por estado"
          s-subtitle="Todas las del periodo, también pendientes y en curso"
          :a-columns="[{ sKey: 'sLabel', sTitle: 'Estado' }, { sKey: 'iCount', sTitle: 'Impresiones', bNumeric: true }]"
          :a-rows="oStats.aByStatus.map((oRow) => ({ sLabel: oRow.sLabel, iCount: oRow.iCount }))"
        >
          <div v-if="iStatusTotal" class="split mb-3" role="img" :aria-label="oStats.aByStatus.map((oRow) => `${oRow.sLabel} ${oRow.iCount}`).join(', ')">
            <span v-for="oRow in oStats.aByStatus" :key="oRow.sLabel" :style="{ flexGrow: oRow.iCount, background: statusColor(oRow.sLabel) }" :title="`${oRow.sLabel}: ${oRow.iCount}`" />
          </div>
          <div v-for="oRow in oStats.aByStatus" :key="oRow.sLabel" class="status-line text-tabular">
            <span class="status-dot" :style="{ background: statusColor(oRow.sLabel) }" />
            <span class="flex-grow-1">{{ oRow.sLabel }}</span>
            <strong>{{ oRow.iCount }}</strong>
            <span class="status-line__share">{{ sPct(oRow.iCount / iStatusTotal) }}</span>
          </div>
          <div v-if="!iStatusTotal" class="text-body-2 text-medium-emphasis">Sin impresiones en el periodo.</div>
        </ChartCard>
      </v-col>

      <!-- Failures -->
      <v-col cols="12" md="6">
        <ChartCard
          :s-icon="mdiAlertOctagonOutline"
          s-title="Fallos por causa"
          :s-subtitle="oStats.iFailed ? `${formatEur(oStats.fLost)} perdidos en ${oStats.iFailed === 1 ? '1 impresión' : `${oStats.iFailed} impresiones`}` : undefined"
          v-bind="rowsToTable(aFailureRows, 'Causa', 'Impresiones')"
        >
          <RankedBars :a-rows="aFailureRows" s-color="rgb(var(--v-theme-error))" s-empty="Sin fallos ni cancelaciones en el periodo." />
        </ChartCard>
      </v-col>

      <!-- Success -->
      <v-col cols="12" md="6">
        <ChartCard :s-icon="mdiCheckDecagramOutline" s-title="Tasa de éxito" s-subtitle="Correctas entre cerradas, por material y por tipo" v-bind="rowsToTable([...aSuccessRows, ...aKindRows], 'Grupo', 'Éxito')">
          <RankedBars :a-rows="aSuccessRows" s-color="var(--chart-filament)" :f-max="1" />
          <v-divider v-if="aKindRows.length" class="my-2" />
          <RankedBars v-if="aKindRows.length" :a-rows="aKindRows" s-color="var(--chart-filament)" :f-max="1" />
        </ChartCard>
      </v-col>

      <!-- Consumption -->
      <v-col cols="12" md="6">
        <ChartCard :s-icon="mdiAlbum" s-title="Filamento gastado" s-subtitle="Fallidas y canceladas hasta el % alcanzado" v-bind="rowsToTable(aConsumptionRows, sConsumption === 'material' ? 'Material' : sConsumption === 'color' ? 'Color' : 'Bobina', 'Gramos')">
          <template #actions>
            <v-btn-toggle v-model="sConsumption" mandatory density="compact" variant="outlined" divided color="primary">
              <v-btn value="material" size="small">Material</v-btn>
              <v-btn value="color" size="small">Color</v-btn>
              <v-btn value="spool" size="small">Bobina</v-btn>
            </v-btn-toggle>
          </template>
          <RankedBars :a-rows="aConsumptionRows" s-color="var(--chart-filament)" />
        </ChartCard>
      </v-col>

      <!-- Purge -->
      <v-col cols="12" md="6">
        <ChartCard
          :s-icon="mdiRecycle"
          s-title="Purga en multicolor"
          :s-subtitle="aPurgeRows.length ? `Media: ${sPct(oStats.fPurgeAvgPct, 1)} del filamento laminado` : 'Expulsado + torre sobre el total laminado'"
          v-bind="rowsToTable(aPurgeRows, 'Impresión', '% de purga')"
        >
          <RankedBars :a-rows="aPurgeRows" s-color="var(--chart-filament)" :f-max="Math.max(0.0001, ...aPurgeRows.map((oRow) => oRow.fValue))" s-empty="Sin impresiones multicolor con purga anotada en el periodo." />
        </ChartCard>
      </v-col>

      <!-- Cost per unit -->
      <v-col cols="12" md="6">
        <ChartCard
          :s-icon="mdiPuzzleOutline"
          s-title="Coste por pieza"
          :s-subtitle="oStats.fAvgPerUnit > 0 ? `Impresiones sueltas correctas: ${formatEur(oStats.fAvgPerUnit)} por unidad de media` : 'Piezas por partes: total de sus partes entre piezas completas'"
          v-bind="rowsToTable(aProjectRows, 'Pieza', 'Por pieza')"
        >
          <RankedBars :a-rows="aProjectRows" s-color="var(--chart-filament)" s-empty="Sin piezas por partes con impresiones en el periodo." />
        </ChartCard>
      </v-col>

      <!-- Top -->
      <v-col cols="12" md="6">
        <ChartCard :s-icon="mdiPodium" s-title="Las que más" s-subtitle="Diez primeras del periodo" v-bind="rowsToTable(aTopRows, 'Impresión', sTop === 'time' ? 'Horas' : sTop === 'cost' ? 'Coste' : 'Gramos')">
          <template #actions>
            <v-btn-toggle v-model="sTop" mandatory density="compact" variant="outlined" divided color="primary">
              <v-btn value="cost" size="small">Coste</v-btn>
              <v-btn value="time" size="small">Tiempo</v-btn>
              <v-btn value="grams" size="small">Gramos</v-btn>
            </v-btn-toggle>
          </template>
          <RankedBars :a-rows="aTopRows" s-color="var(--chart-filament)" :i-limit="10" />
        </ChartCard>
      </v-col>

      <!-- Sales -->
      <template v-if="bSales">
        <v-col cols="12" md="6">
          <ChartCard
            :s-icon="mdiCashRegister"
            s-title="Ventas por tier"
            :s-subtitle="`${formatEur(oSalesFigures.fCharged)} cobrados, ${formatEur(oSalesFigures.fProfit)} de beneficio${oSalesFigures.fGifted > 0.004 ? `, ${formatEur(oSalesFigures.fGifted)} regalados` : ''}`"
            v-bind="rowsToTable(aTierRows, 'Tier', 'Cobrado')"
          >
            <RankedBars :a-rows="aTierRows" s-color="var(--chart-filament)" s-empty="Sin ventas en el periodo." />
          </ChartCard>
        </v-col>
        <v-col cols="12" md="6">
          <ChartCard :s-icon="mdiTrendingUp" s-title="Productos más rentables" s-subtitle="Beneficio del periodo; descuentos, extras y comisiones repartidos" v-bind="rowsToTable(aProductRows, 'Producto', 'Beneficio')">
            <RankedBars :a-rows="aProductRows" s-color="var(--chart-filament)" :i-limit="10" s-empty="Sin ventas en el periodo." />
          </ChartCard>
        </v-col>
      </template>
    </v-row>

    <!-- Today -->
    <div class="section-head mt-8 mb-3">
      <div class="text-h6">Situación actual</div>
      <div class="text-body-2 text-medium-emphasis">A fecha de hoy; no depende del periodo.</div>
    </div>
    <v-row>
      <v-col cols="12" lg="7">
        <ChartCard
          v-if="oStock"
          :s-icon="mdiAlbum"
          s-title="Stock de filamento"
          s-subtitle="Días estimados al ritmo de consumo de los últimos 90 días"
          :a-columns="[
            { sKey: 'sName', sTitle: 'Bobina' },
            { sKey: 'sStatus', sTitle: 'Estado' },
            { sKey: 'sLeft', sTitle: 'Restante', bNumeric: true },
            { sKey: 'sValue', sTitle: 'Valor', bNumeric: true },
            { sKey: 'sDays', sTitle: 'Le quedan', bNumeric: true },
          ]"
          :a-rows="
            oStock.aRows.map((oRow) => ({
              sName: oRow.oFilament.name,
              sStatus: oRow.oFilament.status,
              sLeft: `${formatNumber(Math.round(oRow.oStock.fRemainingG))} g`,
              sValue: formatEur(oRow.fValue),
              sDays: oRow.oFilament.status === 'Sin abrir' ? '—' : sDaysLeft(oRow.iDaysLeft),
            }))
          "
        >
          <div class="mini-figures mb-4 text-tabular">
            <div>
              <div class="figure__label">En almacén</div>
              <div class="mini-figures__value">{{ sGrams(oStock.fGrams) }}</div>
            </div>
            <div>
              <div class="figure__label">Valor</div>
              <div class="mini-figures__value">{{ formatEur(oStock.fValue) }}</div>
            </div>
            <div>
              <div class="figure__label">Bobinas</div>
              <div class="mini-figures__value">{{ oStock.iOpen }} abiertas</div>
              <div class="figure__note">{{ oStock.iUnopened }} sin abrir</div>
            </div>
          </div>
          <div v-for="oRow in aOpenSpools" :key="oRow.oFilament.id" class="meter-row">
            <div class="meter-row__name">
              <span class="ranked-swatch" :style="{ background: oRow.oFilament.colorHex ?? 'transparent' }" />
              <span class="text-truncate">{{ oRow.oFilament.name }}</span>
            </div>
            <div class="meter" :style="{ '--meter-color': `rgb(var(--v-theme-${levelColor(oRow)}))` }" role="img" :aria-label="`Quedan ${Math.round(oRow.oStock.fRemainingG)} g, ${sPct(oRow.oStock.fRemainingPct)}`">
              <span :style="{ width: `${Math.max(1.5, oRow.oStock.fRemainingPct * 100)}%` }" />
            </div>
            <div class="meter-row__figure text-tabular">
              <strong>{{ formatNumber(Math.round(oRow.oStock.fRemainingG)) }} g</strong>
              <span class="text-medium-emphasis">{{ sDaysLeft(oRow.iDaysLeft) }}</span>
            </div>
          </div>
          <div v-if="aOpenSpools.length === 0" class="text-body-2 text-medium-emphasis">Sin bobinas abiertas.</div>
        </ChartCard>
      </v-col>

      <v-col cols="12" lg="5" class="d-flex flex-column ga-4">
        <ChartCard :b-fill="false" v-if="oAmortization" :s-icon="mdiScaleBalance" s-title="Amortización" :s-subtitle="`Valor a amortizar: ${formatEur(oAmortization.fBase)}`">
          <div class="d-flex align-baseline ga-2 text-tabular">
            <span class="mini-figures__value">{{ formatEur(oAmortization.fCharged) }}</span>
            <span class="text-body-2 text-medium-emphasis">cubiertos ({{ sPct(oAmortization.fCoveredPct, 1) }}); faltan {{ formatEur(Math.max(0, oAmortization.fBase - oAmortization.fCharged)) }}</span>
          </div>
          <div class="meter meter--wide my-3" style="--meter-color: var(--chart-amortization)" role="img" :aria-label="`${sPct(oAmortization.fCoveredPct, 1)} amortizado`">
            <span :style="{ width: `${Math.max(1, Math.min(100, oAmortization.fCoveredPct * 100))}%` }" />
          </div>
          <div class="text-body-2">
            <template v-if="oActiveOutlook && !oActiveOutlook.oScenario.bActual">
              Escenario activo, {{ oActiveOutlook.oScenario.name }}:
              {{ oActiveOutlook.fHoursLeft === 0 ? 'cubierto.' : oActiveOutlook.sDate ? `se cubriría el ${formatDate(oActiveOutlook.sDate)} al ritmo de los últimos 90 días.` : 'sin ritmo reciente para estimar la fecha.' }}
            </template>
            <template v-else>Escenario activo: Actual (reparto sobre las horas reales).</template>
          </div>
        </ChartCard>

        <ChartCard :b-fill="false" v-if="oMaintenance" :s-icon="mdiWrench" s-title="Mantenimiento" :s-subtitle="oMaintenance.iScheduled ? `${oMaintenance.iOnTime} de ${oMaintenance.iScheduled} tareas periódicas al día` : 'Sin tareas periódicas'">
          <div v-if="oMaintenance.iScheduled" class="meter meter--wide mb-3" style="--meter-color: rgb(var(--v-theme-success))" role="img" :aria-label="`${sPct(oMaintenance.fCompliance)} de cumplimiento`">
            <span :style="{ width: `${Math.max(1, oMaintenance.fCompliance * 100)}%` }" />
          </div>
          <div v-for="oState in oMaintenance.aNext.slice(0, 4)" :key="oState.oTask.id" class="status-line" role="button" tabindex="0" @click="$router.push('/mantenimiento')" @keydown.enter="$router.push('/mantenimiento')">
            <span class="status-dot" :class="`bg-${DUE_LEVEL_COLOR[oState.sLevel]}`" />
            <span class="flex-grow-1 text-truncate">{{ oState.oTask.task }}</span>
            <span class="text-caption text-medium-emphasis text-no-wrap">{{ [LEVEL_TEXT[oState.sLevel], dueOf(oState)].filter(Boolean).join(', ') }}</span>
          </div>
        </ChartCard>

        <ChartCard
          v-if="oShopping"
          :b-fill="false"
          :s-icon="mdiCart"
          s-title="Compras"
          :s-subtitle="oShopping.fComparedMax > 0 ? `Lo comprado con precio previsto costó ${formatEur(oShopping.fComparedActual)} frente a un máximo de ${formatEur(oShopping.fComparedMax)}` : undefined"
          :a-columns="[
            { sKey: 'sBlock', sTitle: 'Bloque' },
            { sKey: 'sSpent', sTitle: 'Gastado', bNumeric: true },
            { sKey: 'iBought', sTitle: 'Comprados', bNumeric: true },
            { sKey: 'iPending', sTitle: 'Por comprar', bNumeric: true },
          ]"
          :a-rows="oShopping.aBlocks.map((oRow) => ({ sBlock: oRow.sBlock, sSpent: formatEur(oRow.fSpent), iBought: oRow.iBought, iPending: oRow.iPending }))"
        >
          <div class="mini-figures mb-3 text-tabular">
            <div>
              <div class="figure__label">Gastado</div>
              <div class="mini-figures__value">{{ formatEur(oShopping.fSpent) }}</div>
            </div>
            <div>
              <div class="figure__label">Por comprar</div>
              <div class="mini-figures__value">{{ sEurWhole(oShopping.fPendingMin) }}–{{ sEurWhole(oShopping.fPendingMax) }}</div>
            </div>
          </div>
          <RankedBars
            :a-rows="oShopping.aBlocks.filter((oRow) => oRow.fSpent > 0).map((oRow) => ({ sKey: oRow.sBlock, sLabel: oRow.sBlock, fValue: oRow.fSpent, sValue: formatEur(oRow.fSpent), aTip: [{ sLabel: 'comprados', sValue: String(oRow.iBought) }, { sLabel: 'por comprar', sValue: String(oRow.iPending) }] }))"
            s-color="var(--chart-filament)"
            :i-limit="6"
            s-empty="Sin compras con importe."
          />
        </ChartCard>
      </v-col>
    </v-row>
  </div>
  <v-skeleton-loader v-else type="card" />
</template>

<style scoped>
.figures--six {
  grid-template-columns: repeat(6, minmax(0, 1fr));
}
@media (max-width: 1279px) {
  .figures--six {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .figures--six .figure:nth-child(4) {
    border-left: none;
  }
  .figures--six .figure:nth-child(n + 4) {
    border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  }
}
@media (max-width: 959px) {
  .figures--six {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .figures--six .figure:nth-child(4) {
    border-left: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  }
  .figures--six .figure:last-child {
    grid-column: auto;
  }
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.legend__item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.legend__swatch {
  width: 10px;
  height: 10px;
  border-radius: 2px;
}
.split {
  display: flex;
  gap: 2px;
  height: 8px;
  border-radius: 4px;
  overflow: hidden;
}
.split span {
  min-width: 3px;
}
.status-line {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 0;
  font-size: 0.875rem;
}
.status-line[role='button'] {
  cursor: pointer;
}
.status-line__share {
  width: 48px;
  text-align: right;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
}
.mini-figures {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 32px;
}
.mini-figures__value {
  font-size: 1.25rem;
  font-weight: 600;
  line-height: 1.3;
}
.meter-row {
  display: grid;
  grid-template-columns: minmax(120px, 34%) minmax(0, 1fr) 150px;
  align-items: center;
  gap: 12px;
  padding: 5px 0;
  font-size: 0.875rem;
}
.meter-row__name {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.meter-row__figure {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.25;
  font-size: 0.8125rem;
}
.ranked-swatch {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  flex: none;
  box-shadow: inset 0 0 0 1px rgba(var(--v-theme-on-surface), 0.25);
}
/* Meter: the fill carries the level; the track is a lighter step of the same colour */
.meter {
  position: relative;
  height: 8px;
  border-radius: 4px;
  overflow: hidden;
  background: color-mix(in srgb, var(--meter-color) 18%, transparent);
}
.meter span {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--meter-color);
}
.meter--wide {
  height: 10px;
  border-radius: 5px;
}
@media (max-width: 599px) {
  .meter-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .meter-row .meter {
    grid-column: 1 / -1;
    grid-row: 2;
  }
}
</style>
