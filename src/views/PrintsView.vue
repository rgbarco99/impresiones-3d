<script setup lang="ts">
import { mdiMagnify, mdiPlus } from '@mdi/js'
import { computed, ref } from 'vue'
import { useDisplay } from 'vuetify'
import PrintDialog from '../components/PrintDialog.vue'
import { useLookups } from '../composables/useLookups'
import { isClosed } from '../domain/calc'
import { PRINT_STATUSES, PRINT_STATUS_COLOR } from '../domain/options'
import type { Print, PrintStatus } from '../domain/types'
import { formatDate, formatEur, formatNumber, formatShortDate } from '../lib/format'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const { mCosts } = useLookups()
const { mdAndUp } = useDisplay()

const sSearch = ref('')
const aStatusFilter = ref<PrintStatus[]>([...PRINT_STATUSES])
const sMonth = ref<string | null>(null)

const oMonthFormat = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' })
const monthLabel = (sMonthKey: string) => oMonthFormat.format(new Date(`${sMonthKey}-01T00:00:00`))

const aMonths = computed(() =>
  [...new Set((oDataStore.oData?.prints ?? []).map((oPrint) => oPrint.date.slice(0, 7)))]
    .sort()
    .reverse()
    .map((sKey) => ({ value: sKey, title: monthLabel(sKey) })),
)

const aRows = computed(() => {
  const sQuery = sSearch.value.trim().toLocaleLowerCase('es')
  return (oDataStore.oData?.prints ?? [])
    .filter((oPrint) => aStatusFilter.value.includes(oPrint.status))
    .filter((oPrint) => !sMonth.value || oPrint.date.startsWith(sMonth.value))
    .filter((oPrint) => !sQuery || `${oPrint.title} ${oPrint.notes ?? ''}`.toLocaleLowerCase('es').includes(sQuery))
    .map((oPrint) => {
      const oCosts = mCosts.value.get(oPrint.id)
      return {
        oPrint,
        sTitle: `${oPrint.icon ? oPrint.icon + ' ' : ''}${oPrint.title}`,
        date: oPrint.date,
        status: oPrint.status,
        fTotal: oCosts?.fTotal ?? 0,
        fFilament: oCosts?.fFilament ?? 0,
        fElectricity: oCosts?.fElectricity ?? 0,
        fAmortization: oCosts?.fAmortization ?? 0,
        fPerUnit: oCosts?.fPerUnit ?? 0,
        fHours: oCosts?.fHours ?? 0,
        fGrams: oCosts?.fGrams ?? 0,
        units: oPrint.units,
      }
    })
    .sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date) || oRight.oPrint.createdAt.localeCompare(oLeft.oPrint.createdAt))
})

/* Totals of the visible closed prints (pending and in-progress do not count as spent yet) */
const oSummary = computed(() => {
  const aClosed = aRows.value.filter((oRow) => isClosed(oRow.oPrint))
  return {
    iCount: aClosed.length,
    fTotal: aClosed.reduce((fSum, oRow) => fSum + oRow.fTotal, 0),
    fHours: aClosed.reduce((fSum, oRow) => fSum + oRow.fHours, 0),
    fGrams: aClosed.reduce((fSum, oRow) => fSum + oRow.fGrams, 0),
    iFailed: aClosed.filter((oRow) => oRow.status !== 'OK').length,
  }
})

/* Cost columns first, as in the Notion view */
const aHeaders = [
  { title: 'Impresión', key: 'sTitle', minWidth: '240px' },
  { title: 'Coste total', key: 'fTotal', align: 'end' as const },
  { title: 'Filamento', key: 'fFilament', align: 'end' as const },
  { title: 'Luz', key: 'fElectricity', align: 'end' as const },
  { title: 'Amort.', key: 'fAmortization', align: 'end' as const },
  { title: '€/ud', key: 'fPerUnit', align: 'end' as const },
  { title: 'Uds', key: 'units', align: 'end' as const },
  { title: 'Horas', key: 'fHours', align: 'end' as const },
  { title: 'Gramos', key: 'fGrams', align: 'end' as const },
  { title: 'Estado', key: 'status' },
  { title: 'Fecha', key: 'date' },
]

const bDialog = ref(false)
const oSelected = ref<Print | null>(null)
const openEditor = (oPrint: Print | null) => {
  oSelected.value = oPrint
  bDialog.value = true
}
const round2 = (fValue: number) => Math.round(fValue * 100) / 100

type PrintRow = (typeof aRows.value)[number]
const onRowClick = (_oEvent: unknown, oRow: { item: PrintRow }) => openEditor(oRow.item.oPrint)
</script>

<template>
  <div>
    <div class="d-flex flex-wrap align-center ga-3 mb-3">
      <v-text-field v-model="sSearch" :prepend-inner-icon="mdiMagnify" label="Buscar" density="compact" clearable style="max-width: 300px; min-width: 180px" />
      <v-select v-model="sMonth" :items="aMonths" label="Mes" density="compact" clearable style="max-width: 220px; min-width: 160px" />
      <v-spacer />
      <v-btn color="primary" :prepend-icon="mdiPlus" @click="openEditor(null)">Nueva impresión</v-btn>
    </div>
    <v-chip-group v-model="aStatusFilter" multiple column selected-class="text-primary" class="mb-2">
      <v-chip v-for="sStatus in PRINT_STATUSES" :key="sStatus" :value="sStatus" filter variant="outlined" size="small">{{ sStatus }}</v-chip>
    </v-chip-group>

    <v-row dense class="mb-3 text-tabular">
      <v-col cols="6" md="3">
        <v-sheet border rounded="lg" class="pa-3">
          <div class="text-caption text-medium-emphasis">Coste (cerradas)</div>
          <div class="text-h6">{{ formatEur(oSummary.fTotal) }}</div>
        </v-sheet>
      </v-col>
      <v-col cols="6" md="3">
        <v-sheet border rounded="lg" class="pa-3">
          <div class="text-caption text-medium-emphasis">Impresiones</div>
          <div class="text-h6">{{ oSummary.iCount }}</div>
          <div class="text-caption">{{ oSummary.iFailed === 1 ? '1 fallida o cancelada' : `${oSummary.iFailed} fallidas o canceladas` }}</div>
        </v-sheet>
      </v-col>
      <v-col cols="6" md="3">
        <v-sheet border rounded="lg" class="pa-3">
          <div class="text-caption text-medium-emphasis">Horas</div>
          <div class="text-h6">{{ formatNumber(Math.round(oSummary.fHours * 10) / 10) }} h</div>
        </v-sheet>
      </v-col>
      <v-col cols="6" md="3">
        <v-sheet border rounded="lg" class="pa-3">
          <div class="text-caption text-medium-emphasis">Filamento</div>
          <div class="text-h6">{{ formatNumber(Math.round(oSummary.fGrams)) }} g</div>
        </v-sheet>
      </v-col>
    </v-row>

    <!-- Desktop: sortable table -->
    <v-data-table
      v-if="mdAndUp"
      :headers="aHeaders"
      :items="aRows"
      item-value="oPrint.id"
      density="comfortable"
      :items-per-page="50"
      class="border rounded-lg text-tabular"
      hover
      no-data-text="Sin impresiones con este filtro."
      @click:row="onRowClick"
    >
      <template #[`item.fTotal`]="{ value }"><strong>{{ formatEur(value) }}</strong></template>
      <template #[`item.fFilament`]="{ value }">{{ formatEur(value) }}</template>
      <template #[`item.fElectricity`]="{ value }">{{ formatEur(value) }}</template>
      <template #[`item.fAmortization`]="{ value }">{{ formatEur(value) }}</template>
      <template #[`item.fPerUnit`]="{ value }">{{ formatEur(value) }}</template>
      <template #[`item.fHours`]="{ value }">{{ formatNumber(round2(value)) }}</template>
      <template #[`item.fGrams`]="{ value }">{{ formatNumber(round2(value)) }}</template>
      <template #[`item.status`]="{ value }">
        <v-chip size="x-small" variant="tonal" :color="PRINT_STATUS_COLOR[value as PrintStatus]">{{ value }}</v-chip>
      </template>
      <template #[`item.date`]="{ value }"><span class="text-no-wrap">{{ formatShortDate(value) }}</span></template>
    </v-data-table>

    <!-- Mobile: cards -->
    <template v-else>
      <v-card v-for="oRow in aRows" :key="oRow.oPrint.id" border flat class="mb-2" @click="openEditor(oRow.oPrint)">
        <v-card-item :title="oRow.sTitle" :subtitle="`${formatDate(oRow.date)} · ${formatNumber(round2(oRow.fHours))} h · ${formatNumber(round2(oRow.fGrams))} g`">
          <template #append>
            <div class="text-right text-tabular">
              <div class="text-subtitle-1 font-weight-medium">{{ formatEur(oRow.fTotal) }}</div>
              <v-chip size="x-small" variant="tonal" :color="PRINT_STATUS_COLOR[oRow.status]">{{ oRow.status }}</v-chip>
            </div>
          </template>
        </v-card-item>
      </v-card>
      <v-empty-state v-if="aRows.length === 0" title="Sin impresiones" text="Ninguna impresión coincide con el filtro." />
    </template>

    <PrintDialog v-model="bDialog" :o-print="oSelected" />
  </div>
</template>
