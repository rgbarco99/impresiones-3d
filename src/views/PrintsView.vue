<script setup lang="ts">
import { mdiMagnify, mdiPlus } from '@mdi/js'
import { computed, ref } from 'vue'
import { useDisplay } from 'vuetify'
import PrintDialog from '../components/PrintDialog.vue'
import PrintThumb from '../components/PrintThumb.vue'
import { useLookups } from '../composables/useLookups'
import { isClosed } from '../domain/calc'
import { PRINT_STATUSES, PRINT_STATUS_COLOR } from '../domain/options'
import type { Print, PrintStatus } from '../domain/types'
import { formatEur, formatNumber, formatShortDate } from '../lib/format'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const { mCosts } = useLookups()
const { width: iWidth, mdAndUp } = useDisplay()

const sSearch = ref('')
const aStatusFilter = ref<PrintStatus[]>([...PRINT_STATUSES])
const sMonth = ref<string | null>(null)

const oMonthFormat = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' })
const monthLabel = (sMonthKey: string) => {
  const sLabel = oMonthFormat.format(new Date(`${sMonthKey}-01T00:00:00`))
  return sLabel.charAt(0).toUpperCase() + sLabel.slice(1)
}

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
        title: oPrint.title,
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

/* Figures of the visible closed prints: pending and in-progress ones are not spent yet */
const oSummary = computed(() => {
  const aClosed = aRows.value.filter((oRow) => isClosed(oRow.oPrint))
  const aFailed = aClosed.filter((oRow) => oRow.status !== 'OK')
  const fTotal = aClosed.reduce((fSum, oRow) => fSum + oRow.fTotal, 0)
  const fHours = aClosed.reduce((fSum, oRow) => fSum + oRow.fHours, 0)
  const fGrams = aClosed.reduce((fSum, oRow) => fSum + oRow.fGrams, 0)
  const iOk = aClosed.length - aFailed.length
  return {
    fTotal,
    fAverage: aClosed.length ? fTotal / aClosed.length : 0,
    iOk,
    iSuccessPct: aClosed.length ? Math.round((iOk / aClosed.length) * 100) : 0,
    iFailed: aFailed.length,
    fLost: aFailed.reduce((fSum, oRow) => fSum + oRow.fTotal, 0),
    fHours,
    fGrams,
    iOpen: aRows.value.length - aClosed.length,
  }
})

/* Columns shown depend on the room available: costs first, as in the Notion view */
type Header = { title: string; key: string; align?: 'start' | 'end' | 'center'; width?: string; minWidth?: string }
const aHeaders = computed<Header[]>(() => {
  const aAll: (Header & { iMinWidth: number })[] = [
    { title: 'Impresión', key: 'title', minWidth: '280px', iMinWidth: 0 },
    { title: 'Estado', key: 'status', width: '120px', iMinWidth: 0 },
    { title: 'Coste total', key: 'fTotal', align: 'end', iMinWidth: 0 },
    { title: 'Filamento', key: 'fFilament', align: 'end', iMinWidth: 1200 },
    { title: 'Luz', key: 'fElectricity', align: 'end', iMinWidth: 1200 },
    { title: 'Amortización', key: 'fAmortization', align: 'end', iMinWidth: 1400 },
    { title: '€ / ud', key: 'fPerUnit', align: 'end', iMinWidth: 0 },
    { title: 'Uds', key: 'units', align: 'end', iMinWidth: 1500 },
    { title: 'Horas', key: 'fHours', align: 'end', iMinWidth: 1300 },
    { title: 'Gramos', key: 'fGrams', align: 'end', iMinWidth: 1500 },
    { title: 'Fecha', key: 'date', align: 'end', width: '100px', iMinWidth: 0 },
  ]
  return aAll.filter((oHeader) => iWidth.value >= oHeader.iMinWidth).map(({ iMinWidth: _iMin, ...oHeader }) => oHeader)
})

type PrintRow = (typeof aRows.value)[number]
const ROW_CLASS: Partial<Record<PrintStatus, string>> = { Fallida: 'row--failed', Cancelada: 'row--cancelled', Pendiente: 'row--pending' }
const rowProps = ({ item }: { item: PrintRow }) => ({ class: ROW_CLASS[item.status] ?? '' })

const bDialog = ref(false)
const oSelected = ref<Print | null>(null)
const openEditor = (oPrint: Print | null) => {
  oSelected.value = oPrint
  bDialog.value = true
}
const onRowClick = (_oEvent: unknown, oRow: { item: PrintRow }) => openEditor(oRow.item.oPrint)
const round1 = (fValue: number) => Math.round(fValue * 10) / 10
const toggleStatus = (sStatus: PrintStatus) => {
  aStatusFilter.value = aStatusFilter.value.includes(sStatus)
    ? aStatusFilter.value.filter((sCandidate) => sCandidate !== sStatus)
    : [...aStatusFilter.value, sStatus]
}
</script>

<template>
  <div>
    <!-- Filters -->
    <div class="toolbar mb-4">
      <v-text-field v-model="sSearch" :prepend-inner-icon="mdiMagnify" placeholder="Buscar por nombre o notas" density="compact" clearable class="toolbar__search" />
      <v-select v-model="sMonth" :items="aMonths" placeholder="Todos los meses" density="compact" clearable class="toolbar__month" />
      <div class="toolbar__chips d-flex flex-wrap ga-1">
        <v-chip
          v-for="sStatus in PRINT_STATUSES"
          :key="sStatus"
          :color="PRINT_STATUS_COLOR[sStatus]"
          :variant="aStatusFilter.includes(sStatus) ? 'tonal' : 'outlined'"
          :class="{ 'chip--off': !aStatusFilter.includes(sStatus) }"
          size="small"
          @click="toggleStatus(sStatus)"
        >
          <span class="status-dot mr-2" :class="`bg-${PRINT_STATUS_COLOR[sStatus]}`" />{{ sStatus }}
        </v-chip>
      </div>
      <v-spacer class="toolbar__spacer" />
      <v-btn color="primary" variant="flat" :prepend-icon="mdiPlus" class="toolbar__new" @click="openEditor(null)">Nueva impresión</v-btn>
    </div>

    <!-- Figures: one band, equal cells -->
    <v-sheet border rounded="lg" class="figures mb-4 text-tabular">
      <div class="figure">
        <div class="figure__label">Coste de lo impreso</div>
        <div class="figure__value text-primary">{{ formatEur(oSummary.fTotal) }}</div>
        <div class="figure__note">media {{ formatEur(oSummary.fAverage) }} por impresión</div>
      </div>
      <div class="figure">
        <div class="figure__label">Correctas</div>
        <div class="figure__value text-success">{{ oSummary.iOk }}</div>
        <div class="figure__note">{{ oSummary.iSuccessPct }} % de éxito</div>
      </div>
      <div class="figure" :class="{ 'figure--alert': oSummary.iFailed > 0 }">
        <div class="figure__label">Fallidas o canceladas</div>
        <div class="figure__value" :class="oSummary.iFailed > 0 ? 'text-error' : ''">{{ oSummary.iFailed }}</div>
        <div class="figure__note">{{ formatEur(oSummary.fLost) }} perdidos</div>
      </div>
      <div class="figure">
        <div class="figure__label">Horas de máquina</div>
        <div class="figure__value">{{ formatNumber(round1(oSummary.fHours)) }} h</div>
        <div class="figure__note">{{ oSummary.iOpen }} en curso o pendientes</div>
      </div>
      <div class="figure">
        <div class="figure__label">Filamento gastado</div>
        <div class="figure__value">{{ formatNumber(Math.round(oSummary.fGrams)) }} g</div>
        <div class="figure__note">{{ formatNumber(round1(oSummary.fGrams / 1000)) }} bobinas de 1 kg</div>
      </div>
    </v-sheet>

    <!-- Desktop: table -->
    <v-data-table
      v-if="mdAndUp"
      :headers="aHeaders"
      :items="aRows"
      :row-props="rowProps"
      item-value="oPrint.id"
      density="comfortable"
      :items-per-page="50"
      class="prints-table text-tabular"
      hover
      no-data-text="Ninguna impresión coincide con el filtro."
      items-per-page-text="Por página"
      @click:row="onRowClick"
    >
      <template #[`item.title`]="{ item }">
        <div class="d-flex align-center ga-3 py-1">
          <PrintThumb :o-print="item.oPrint" :i-size="40" />
          <div class="title-cell">{{ item.title }}</div>
        </div>
      </template>
      <template #[`item.status`]="{ value }">
        <v-chip size="small" variant="tonal" :color="PRINT_STATUS_COLOR[value as PrintStatus]">
          <span class="status-dot mr-2" :class="`bg-${PRINT_STATUS_COLOR[value as PrintStatus]}`" />{{ value }}
        </v-chip>
      </template>
      <template #[`item.fTotal`]="{ value }"><span class="font-weight-bold">{{ formatEur(value) }}</span></template>
      <template #[`item.fFilament`]="{ value }">{{ formatEur(value) }}</template>
      <template #[`item.fElectricity`]="{ value }">{{ formatEur(value) }}</template>
      <template #[`item.fAmortization`]="{ value }">{{ formatEur(value) }}</template>
      <template #[`item.fPerUnit`]="{ value }">{{ formatEur(value) }}</template>
      <template #[`item.fHours`]="{ value }">{{ formatNumber(round1(value)) }}</template>
      <template #[`item.fGrams`]="{ value }">{{ formatNumber(Math.round(value)) }}</template>
      <template #[`item.date`]="{ value }"><span class="text-no-wrap text-medium-emphasis">{{ formatShortDate(value) }}</span></template>
    </v-data-table>

    <!-- Mobile: list -->
    <template v-else>
      <v-card
        v-for="oRow in aRows"
        :key="oRow.oPrint.id"
        flat
        border
        class="mb-2"
        :class="`print-card--${PRINT_STATUS_COLOR[oRow.status]}`"
        @click="openEditor(oRow.oPrint)"
      >
        <div class="d-flex align-center ga-3 pa-3">
          <PrintThumb :o-print="oRow.oPrint" :i-size="52" />
          <div class="flex-grow-1 min-w-0">
            <div class="font-weight-medium title-cell">{{ oRow.title }}</div>
            <div class="text-caption text-medium-emphasis mt-1 text-tabular">
              {{ formatShortDate(oRow.date) }}, {{ formatNumber(round1(oRow.fHours)) }} h, {{ formatNumber(Math.round(oRow.fGrams)) }} g
            </div>
          </div>
          <div class="text-right text-tabular">
            <div class="font-weight-bold">{{ formatEur(oRow.fTotal) }}</div>
            <v-chip size="x-small" variant="tonal" class="mt-1" :color="PRINT_STATUS_COLOR[oRow.status]">{{ oRow.status }}</v-chip>
          </div>
        </div>
      </v-card>
      <v-empty-state v-if="aRows.length === 0" title="Sin impresiones" text="Ninguna impresión coincide con el filtro." />
    </template>

    <PrintDialog v-model="bDialog" :o-print="oSelected" />
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.toolbar__search {
  flex: 1 1 260px;
  max-width: 360px;
}
.toolbar__month {
  flex: 0 1 220px;
}
@media (max-width: 599px) {
  .toolbar {
    gap: 10px;
  }
  .toolbar__search {
    flex-basis: 100%;
    max-width: none;
  }
  .toolbar__month {
    flex: 1 1 0;
  }
  .toolbar__spacer {
    display: none;
  }
  .toolbar__chips {
    order: 3;
    flex-basis: 100%;
  }
}
.chip--off {
  opacity: 0.55;
}
.status-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

/* One band split in equal cells: every figure has label, value and note, so heights match */
.figures {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  overflow: hidden;
}
.figure {
  padding: 14px 18px;
  border-left: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.figure:first-child {
  border-left: none;
}
.figure--alert {
  background: rgba(var(--v-theme-error), 0.07);
}
.figure__label {
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.figure__value {
  font-size: 1.5rem;
  font-weight: 600;
  line-height: 1.3;
  margin: 2px 0;
}
.figure__note {
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
@media (max-width: 959px) {
  .figures {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .figure {
    border-left: none;
    border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  }
  .figure:nth-child(-n + 2) {
    border-top: none;
  }
  .figure:nth-child(even) {
    border-left: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  }
  .figure:last-child {
    grid-column: span 2;
  }
}

.prints-table {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
}
.prints-table :deep(th) {
  font-weight: 600 !important;
  white-space: nowrap;
}
.title-cell {
  line-height: 1.3;
  overflow-wrap: anywhere;
}
/* Failed and cancelled rows stand out; pending ones step back */
.prints-table :deep(tr.row--failed > td) {
  background: rgba(var(--v-theme-error), 0.08);
}
.prints-table :deep(tr.row--failed > td:first-child) {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-error));
}
.prints-table :deep(tr.row--cancelled > td:first-child) {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-warning));
}
.prints-table :deep(tr.row--pending > td) {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.print-card--error {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-error));
  background: rgba(var(--v-theme-error), 0.06);
}
.print-card--warning {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-warning));
}
.print-card--info {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-info));
}
.min-w-0 {
  min-width: 0;
}
</style>
