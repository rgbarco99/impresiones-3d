<script setup lang="ts">
import {
  mdiChevronDown,
  mdiCubeOutline,
  mdiFolderArrowRightOutline,
  mdiFolderPlusOutline,
  mdiImageMultipleOutline,
  mdiImagePlusOutline,
  mdiLinkVariantPlus,
  mdiMagnify,
  mdiPlus,
  mdiPuzzleOutline,
} from '@mdi/js'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useDisplay } from 'vuetify'
import PrintDialog from '../components/PrintDialog.vue'
import PrintThumb from '../components/PrintThumb.vue'
import GroupPrintsDialog from '../components/GroupPrintsDialog.vue'
import ProjectDialog from '../components/ProjectDialog.vue'
import { useLookups } from '../composables/useLookups'
import { isClosed, projectSummary, type ProjectSummary } from '../domain/calc'
import { PRINT_STATUSES, PRINT_STATUS_COLOR } from '../domain/options'
import { isTracked, saleTags } from '../domain/orderLines'
import { touch } from '../domain/records'
import type { GalleryEntry, Print, PrintStatus, Project } from '../domain/types'
import { formatEur, formatNumber, formatShortDate } from '../lib/format'
import { useDataStore } from '../stores/data'
import { searchQuery, useSearchText } from '../composables/useSearch'

const oDataStore = useDataStore()
const { mCosts } = useLookups()
const { width: iWidth, mdAndUp, xs } = useDisplay()

const oRouter = useRouter()

/* Gallery entries by print or piece: rows that have one get a button to it */
const mGallery = computed(() => {
  const mResult = new Map<string, GalleryEntry>()
  for (const oEntry of oDataStore.oData?.gallery ?? []) {
    if (oEntry.printId) mResult.set(oEntry.printId, oEntry)
    if (oEntry.projectId) mResult.set(oEntry.projectId, oEntry)
  }
  return mResult
})
const openGallery = (oEntry: GalleryEntry) => void oRouter.push({ path: '/galeria', query: { ficha: oEntry.id } })

const sSearch = useSearchText()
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

/* ── Rows: independent prints and prints in parts (one row that unfolds) ── */
interface RowFigures {
  fTotal: number
  fFilament: number
  fElectricity: number
  fAmortization: number
  fPerUnit: number
  fHours: number
  fGrams: number
}
interface PrintRow extends RowFigures {
  sKey: string
  bProject: false
  oPrint: Print
  title: string
  date: string
  status: PrintStatus
  units: number
}
interface ProjectRow extends RowFigures {
  sKey: string
  bProject: true
  oProject: Project
  oSummary: ProjectSummary
  aParts: PrintRow[]
  oThumb: Pick<Print, 'photo' | 'usage' | 'title'>
  title: string
  date: string
  status: PrintStatus
  units: number
}
type Row = PrintRow | ProjectRow

const sQuery = computed(() => searchQuery(sSearch.value))
const matchesText = (sText: string) => !sQuery.value || sText.toLocaleLowerCase('es').includes(sQuery.value)
const passes = (oPrint: Print) =>
  aStatusFilter.value.includes(oPrint.status) && (!sMonth.value || oPrint.date.startsWith(sMonth.value)) && matchesText(`${oPrint.title} ${oPrint.notes ?? ''}`)

function printRow(oPrint: Print): PrintRow {
  const oCosts = mCosts.value.get(oPrint.id)
  return {
    sKey: oPrint.id,
    bProject: false,
    oPrint,
    title: oPrint.title,
    date: oPrint.date,
    status: oPrint.status,
    units: oPrint.units,
    fTotal: oCosts?.fTotal ?? 0,
    fFilament: oCosts?.fFilament ?? 0,
    fElectricity: oCosts?.fElectricity ?? 0,
    fAmortization: oCosts?.fAmortization ?? 0,
    fPerUnit: oCosts?.fPerUnit ?? 0,
    fHours: oCosts?.fHours ?? 0,
    fGrams: oCosts?.fGrams ?? 0,
  }
}

/* Prints that pass the filters (parts included): the figures band counts these */
const aVisiblePrints = computed(() => (oDataStore.oData?.prints ?? []).filter(passes))

const aRows = computed<Row[]>(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  const mProjects = new Map(oData.projects.map((oProject) => [oProject.id, oProject]))
  const aRowsOut: Row[] = []
  // Independent prints (a part whose piece no longer exists is shown on its own)
  for (const oPrint of aVisiblePrints.value) if (!oPrint.projectId || !mProjects.has(oPrint.projectId)) aRowsOut.push(printRow(oPrint))
  // Pieces in parts: shown when the piece or any of its parts matches
  for (const oProject of oData.projects) {
    const oSummary = projectSummary(oProject, oData.prints, mCosts.value)
    const bAnyPart = oSummary.aParts.some(passes)
    const bItself =
      aStatusFilter.value.includes(oSummary.sStatus) &&
      matchesText(`${oProject.name} ${oProject.notes ?? ''}`) &&
      (!sMonth.value || (oSummary.sDate ?? oProject.createdAt).startsWith(sMonth.value))
    if (!bAnyPart && !bItself) continue
    aRowsOut.push({
      sKey: oProject.id,
      bProject: true,
      oProject,
      oSummary,
      aParts: oSummary.aParts.map(printRow),
      oThumb: {
        photo: oProject.photo || oSummary.aParts.find((oPart) => oPart.photo)?.photo,
        usage: oSummary.aParts.flatMap((oPart) => oPart.usage),
        title: oProject.name,
      },
      title: oProject.name,
      date: oSummary.sDate ?? oProject.createdAt.slice(0, 10),
      status: oSummary.sStatus,
      units: oProject.units,
      fTotal: oSummary.fTotal,
      fFilament: oSummary.fFilament,
      fElectricity: oSummary.fElectricity,
      fAmortization: oSummary.fAmortization,
      fPerUnit: oSummary.fPerUnit,
      fHours: oSummary.fHours,
      fGrams: oSummary.fGrams,
    })
  }
  const sCreated = (oRow: Row) => (oRow.bProject ? oRow.oProject.createdAt : oRow.oPrint.createdAt)
  return aRowsOut.sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date) || sCreated(oRight).localeCompare(sCreated(oLeft)))
})

/* Figures of the visible closed prints: pending and in-progress ones are not spent yet */
const oSummary = computed(() => {
  const aPrintRows = aVisiblePrints.value.map(printRow)
  const aClosed = aPrintRows.filter((oRow) => isClosed(oRow.oPrint))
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
    iOpen: aPrintRows.length - aClosed.length,
  }
})

/* Columns shown depend on the room available: costs first, as in the Notion view */
type Header = { title: string; key: string; align?: 'start' | 'end' | 'center'; width?: string; minWidth?: string; sortable?: boolean }
const aHeaders = computed<Header[]>(() => {
  const aAll: (Header & { iMinWidth: number })[] = [
    { title: '', key: 'data-table-expand', width: '44px', iMinWidth: 0, sortable: false },
    { title: 'Impresión', key: 'title', minWidth: '280px', iMinWidth: 0 },
    { title: 'Estado', key: 'status', width: '120px', iMinWidth: 0 },
    { title: 'Coste total', key: 'fTotal', align: 'end', iMinWidth: 0 },
    { title: 'Filamento', key: 'fFilament', align: 'end', iMinWidth: 1200 },
    { title: 'Luz', key: 'fElectricity', align: 'end', iMinWidth: 1700 },
    { title: 'Amortización', key: 'fAmortization', align: 'end', iMinWidth: 1400 },
    { title: '€ / ud', key: 'fPerUnit', align: 'end', iMinWidth: 0 },
    { title: 'Uds', key: 'units', align: 'end', iMinWidth: 1700 },
    { title: 'Horas', key: 'fHours', align: 'end', iMinWidth: 1450 },
    { title: 'Gramos', key: 'fGrams', align: 'end', iMinWidth: 1700 },
    { title: 'Fecha', key: 'date', align: 'end', width: '100px', iMinWidth: 0 },
    { title: '', key: 'gallery', align: 'end', width: '56px', iMinWidth: 0, sortable: false },
  ]
  return aAll.filter((oHeader) => iWidth.value >= oHeader.iMinWidth).map(({ iMinWidth: _iMin, ...oHeader }) => oHeader)
})

const ROW_CLASS: Partial<Record<PrintStatus, string>> = { Fallida: 'row--failed', Cancelada: 'row--cancelled', Pendiente: 'row--pending' }
const rowProps = ({ item }: { item: Row }) => ({
  class: [ROW_CLASS[item.status] ?? '', item.bProject ? 'row--project' : '', item.bProject && aExpanded.value.includes(item.sKey) ? 'row--open' : ''].join(' '),
})

const aExpanded = ref<string[]>([])
const toggleExpanded = (sKey: string) => {
  aExpanded.value = aExpanded.value.includes(sKey) ? aExpanded.value.filter((sCandidate) => sCandidate !== sKey) : [...aExpanded.value, sKey]
}

/* Editors */
const bDialog = ref(false)
const oSelected = ref<Print | null>(null)
const openEditor = (oPrint: Print | null) => {
  oSelected.value = oPrint
  bDialog.value = true
}
const bProjectDialog = ref(false)
const oSelectedProject = ref<Project | null>(null)
const openProject = (oProject: Project | null) => {
  oSelectedProject.value = oProject
  bProjectDialog.value = true
}
const bGroup = ref(false)
/** A piece just grouped is shown unfolded */
const onGrouped = (sProjectId: string) => {
  if (!aExpanded.value.includes(sProjectId)) aExpanded.value = [...aExpanded.value, sProjectId]
}
/* ── Project of a piece: only once created as one ──────────────────── */
const bTrackedRow = (oRow: ProjectRow) => isTracked(oRow.oProject, oDataStore.oData?.prints ?? [])
const goToProject = (oProject: Project) => oRouter.push({ path: '/proyectos', query: { pieza: oProject.id } })
const makeProject = async (oProject: Project) => {
  await oDataStore.upsert('projects', touch<Project>({ ...oProject, tracked: true }))
  await goToProject(oProject)
}

/* What each print is made for: «P-C9HNN · Ivan» */
const mSaleTags = computed(() => (oDataStore.oData ? saleTags(oDataStore.oData) : new Map<string, string>()))
const tagsOf = (oRow: Row): string[] => {
  const aSaleIds = oRow.bProject ? oRow.aParts.map((oPart) => oPart.oPrint.saleId) : [oRow.oPrint.saleId]
  return [...new Set(aSaleIds.filter((sId): sId is string => !!sId))].map((sId) => mSaleTags.value.get(sId) ?? 'Venta')
}

const openRow = (oRow: Row) => (oRow.bProject ? openProject(oRow.oProject) : openEditor(oRow.oPrint))
const onRowClick = (_oEvent: unknown, oRow: { item: Row }) => openRow(oRow.item)

const round1 = (fValue: number) => Math.round(fValue * 10) / 10
const toggleStatus = (sStatus: PrintStatus) => {
  aStatusFilter.value = aStatusFilter.value.includes(sStatus)
    ? aStatusFilter.value.filter((sCandidate) => sCandidate !== sStatus)
    : [...aStatusFilter.value, sStatus]
}
const partsLabel = (oRow: ProjectRow) => {
  const { iDone, iOpen } = oRow.oSummary
  const iTotal = oRow.aParts.length
  if (iTotal === 0) return 'Sin partes'
  return iOpen === 0 ? `${iTotal} partes` : `${iDone} de ${iDone + iOpen} partes hechas`
}

/** Cell value of a part row, by column key (same formats as the main rows). */
function partCell(oPart: PrintRow, sKey: string): string {
  switch (sKey) {
    case 'fTotal':
    case 'fFilament':
    case 'fElectricity':
    case 'fAmortization':
    case 'fPerUnit':
      return formatEur(oPart[sKey])
    case 'fHours':
      return formatNumber(round1(oPart.fHours))
    case 'fGrams':
      return formatNumber(Math.round(oPart.fGrams))
    case 'units':
      return String(oPart.units)
    case 'date':
      return formatShortDate(oPart.date)
    default:
      return ''
  }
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
      <div class="toolbar__new d-flex ga-2">
        <v-menu location="bottom end">
          <template #activator="{ props: oMenuProps }">
            <v-btn v-if="xs" v-bind="oMenuProps" variant="tonal" color="primary" :icon="mdiPuzzleOutline" aria-label="Impresión por partes" />
            <v-btn v-else v-bind="oMenuProps" variant="tonal" color="primary" :prepend-icon="mdiPuzzleOutline">Por partes</v-btn>
          </template>
          <v-list density="comfortable" max-width="360">
            <v-list-item :prepend-icon="mdiLinkVariantPlus" title="Agrupar impresiones ya hechas" subtitle="Nombre de la pieza y las impresiones que la forman" @click="bGroup = true" />
            <v-list-item :prepend-icon="mdiCubeOutline" title="Nueva pieza por partes" subtitle="Vacía o con las placas de un .3mf" @click="openProject(null)" />
          </v-list>
        </v-menu>
        <v-btn color="primary" variant="flat" :prepend-icon="mdiPlus" @click="openEditor(null)">{{ xs ? 'Nueva' : 'Nueva impresión' }}</v-btn>
      </div>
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
      v-model:expanded="aExpanded"
      :headers="aHeaders"
      :items="aRows"
      :row-props="rowProps"
      item-value="sKey"
      density="comfortable"
      :items-per-page="50"
      class="prints-table text-tabular"
      hover
      no-data-text="Ninguna impresión coincide con el filtro."
      items-per-page-text="Por página"
      @click:row="onRowClick"
    >
      <template #[`item.data-table-expand`]="{ item }">
        <v-btn
          v-if="item.bProject"
          :icon="mdiChevronDown"
          size="small"
          variant="text"
          class="expand-btn"
          :class="{ 'expand-btn--open': aExpanded.includes(item.sKey) }"
          :aria-label="aExpanded.includes(item.sKey) ? 'Plegar partes' : 'Desplegar partes'"
          @click.stop="toggleExpanded(item.sKey)"
        />
      </template>
      <template #[`item.title`]="{ item }">
        <div class="d-flex align-center ga-3 py-1">
          <PrintThumb :o-print="item.bProject ? item.oThumb : item.oPrint" :i-size="40" b-zoom />
          <div class="min-w-0">
            <div class="title-cell">{{ item.title }}</div>
            <div v-if="item.bProject" class="parts-label">
              <v-icon :icon="mdiPuzzleOutline" size="14" class="mr-1" />{{ partsLabel(item) }}
            </div>
            <div v-if="tagsOf(item).length" class="order-tags">
              <span v-for="sTag in tagsOf(item)" :key="sTag" class="order-tag">Para {{ sTag }}</span>
            </div>
          </div>
          <!-- The piece's project, at the right of its name: only once created as one -->
          <template v-if="item.bProject">
            <v-btn
              v-if="bTrackedRow(item)"
              size="x-small"
              variant="tonal"
              color="primary"
              class="project-btn"
              :prepend-icon="mdiFolderArrowRightOutline"
              @click.stop="goToProject(item.oProject)"
            >
              Ir al proyecto
            </v-btn>
            <v-btn v-else size="x-small" variant="outlined" class="project-btn" :prepend-icon="mdiFolderPlusOutline" @click.stop="makeProject(item.oProject)">Crear proyecto</v-btn>
          </template>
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
      <template #[`item.gallery`]="{ item }">
        <v-btn
          v-if="mGallery.get(item.sKey)"
          :icon="mdiImageMultipleOutline"
          size="small"
          variant="tonal"
          color="primary"
          aria-label="Ver en la galería"
          title="Ver en la galería"
          @click.stop="openGallery(mGallery.get(item.sKey)!)"
        />
        <v-btn
          v-else-if="item.status === 'OK'"
          :icon="mdiImagePlusOutline"
          size="small"
          variant="text"
          class="gallery-add"
          aria-label="Crear ficha de galería"
          title="Crear ficha de galería"
          @click.stop="oRouter.push({ path: '/galeria', query: { nueva: item.sKey } })"
        />
      </template>

      <!-- Parts of a print in parts, aligned with the main columns -->
      <template #expanded-row="{ columns, item }">
        <template v-if="item.bProject">
          <tr
            v-for="oPart in item.aParts"
            :key="oPart.sKey"
            class="part-row"
            :class="ROW_CLASS[oPart.status] ?? ''"
            @click="openEditor(oPart.oPrint)"
          >
            <td v-for="oColumn in columns" :key="oColumn.key ?? ''" :class="oColumn.align === 'end' ? 'text-end' : ''">
              <div v-if="oColumn.key === 'title'" class="d-flex align-center ga-3 py-1 part-row__title">
                <PrintThumb :o-print="oPart.oPrint" :i-size="34" b-zoom />
                <div class="title-cell">
                  <span v-if="oPart.oPrint.plateIndex" class="plate-badge">{{ oPart.oPrint.plateIndex }}</span>{{ oPart.title }}
                </div>
              </div>
              <v-chip v-else-if="oColumn.key === 'status'" size="x-small" variant="tonal" :color="PRINT_STATUS_COLOR[oPart.status]">
                <span class="status-dot mr-2" :class="`bg-${PRINT_STATUS_COLOR[oPart.status]}`" />{{ oPart.status }}
              </v-chip>
              <span v-else-if="oColumn.key === 'date'" class="text-no-wrap text-medium-emphasis">{{ partCell(oPart, 'date') }}</span>
              <v-btn
                v-else-if="oColumn.key === 'gallery' && mGallery.get(oPart.sKey)"
                :icon="mdiImageMultipleOutline"
                size="x-small"
                variant="tonal"
                color="primary"
                aria-label="Ver en la galería"
                title="Ver en la galería"
                @click.stop="openGallery(mGallery.get(oPart.sKey)!)"
              />
              <template v-else-if="oColumn.key">{{ partCell(oPart, oColumn.key) }}</template>
            </td>
          </tr>
          <tr v-if="item.aParts.length === 0" class="part-row part-row--empty" @click="openProject(item.oProject)">
            <td :colspan="columns.length" class="text-medium-emphasis">Sin partes todavía. Se añaden desde la propia impresión.</td>
          </tr>
        </template>
      </template>
    </v-data-table>

    <!-- Mobile: list -->
    <template v-else>
      <v-card
        v-for="oRow in aRows"
        :key="oRow.sKey"
        flat
        border
        class="mb-2"
        :class="`print-card--${PRINT_STATUS_COLOR[oRow.status]}`"
      >
        <div class="d-flex align-center">
          <div class="d-flex align-center ga-3 pa-3 flex-grow-1 min-w-0" role="button" tabindex="0" @click="openRow(oRow)" @keydown.enter="openRow(oRow)">
            <PrintThumb :o-print="oRow.bProject ? oRow.oThumb : oRow.oPrint" :i-size="52" b-zoom />
            <div class="flex-grow-1 min-w-0">
              <div class="font-weight-medium title-cell">{{ oRow.title }}</div>
              <div v-if="oRow.bProject" class="parts-label"><v-icon :icon="mdiPuzzleOutline" size="14" class="mr-1" />{{ partsLabel(oRow) }}</div>
              <div v-if="tagsOf(oRow).length" class="order-tags">
                <span v-for="sTag in tagsOf(oRow)" :key="sTag" class="order-tag">Para {{ sTag }}</span>
              </div>
              <div class="text-caption text-medium-emphasis mt-1 text-tabular">
                {{ formatShortDate(oRow.date) }}, {{ formatNumber(round1(oRow.fHours)) }} h, {{ formatNumber(Math.round(oRow.fGrams)) }} g
              </div>
            </div>
            <div class="text-right text-tabular">
              <div class="font-weight-bold">{{ formatEur(oRow.fTotal) }}</div>
              <v-chip size="x-small" variant="tonal" class="mt-1" :color="PRINT_STATUS_COLOR[oRow.status]">{{ oRow.status }}</v-chip>
            </div>
          </div>
          <v-btn
            v-if="mGallery.get(oRow.sKey)"
            :icon="mdiImageMultipleOutline"
            size="small"
            variant="tonal"
            color="primary"
            class="mr-2"
            aria-label="Ver en la galería"
            @click="openGallery(mGallery.get(oRow.sKey)!)"
          />
          <v-btn
            v-if="oRow.bProject"
            :icon="mdiChevronDown"
            size="small"
            variant="text"
            class="expand-btn mr-2"
            :class="{ 'expand-btn--open': aExpanded.includes(oRow.sKey) }"
            :aria-label="aExpanded.includes(oRow.sKey) ? 'Plegar partes' : 'Desplegar partes'"
            @click="toggleExpanded(oRow.sKey)"
          />
        </div>
        <div v-if="oRow.bProject" class="card-project">
          <v-btn v-if="bTrackedRow(oRow)" size="small" variant="tonal" color="primary" :prepend-icon="mdiFolderArrowRightOutline" @click="goToProject(oRow.oProject)">Ir al proyecto</v-btn>
          <v-btn v-else size="small" variant="outlined" :prepend-icon="mdiFolderPlusOutline" @click="makeProject(oRow.oProject)">Crear proyecto</v-btn>
        </div>
        <div v-if="oRow.bProject && aExpanded.includes(oRow.sKey)" class="card-parts">
          <div
            v-for="oPart in oRow.aParts"
            :key="oPart.sKey"
            class="card-part"
            :class="`card-part--${PRINT_STATUS_COLOR[oPart.status]}`"
            role="button"
            tabindex="0"
            @click="openEditor(oPart.oPrint)"
            @keydown.enter="openEditor(oPart.oPrint)"
          >
            <PrintThumb :o-print="oPart.oPrint" :i-size="40" b-zoom />
            <div class="flex-grow-1 min-w-0">
              <div class="text-body-2 font-weight-medium title-cell">
                <span v-if="oPart.oPrint.plateIndex" class="plate-badge">{{ oPart.oPrint.plateIndex }}</span>{{ oPart.title }}
              </div>
              <div class="text-caption text-medium-emphasis text-tabular">{{ formatShortDate(oPart.date) }}, {{ formatNumber(round1(oPart.fHours)) }} h</div>
            </div>
            <div class="text-right text-tabular">
              <div class="text-body-2 font-weight-bold">{{ formatEur(oPart.fTotal) }}</div>
              <v-chip size="x-small" variant="tonal" :color="PRINT_STATUS_COLOR[oPart.status]">{{ oPart.status }}</v-chip>
            </div>
          </div>
          <div v-if="oRow.aParts.length === 0" class="text-caption text-medium-emphasis pa-2">Sin partes todavía.</div>
        </div>
      </v-card>
      <v-empty-state v-if="aRows.length === 0" title="Sin impresiones" text="Ninguna impresión coincide con el filtro." />
    </template>

    <PrintDialog v-model="bDialog" :o-print="oSelected" />
    <ProjectDialog v-model="bProjectDialog" :o-project="oSelectedProject" />
    <GroupPrintsDialog v-model="bGroup" @done="onGrouped" />
  </div>
</template>

<style scoped>
.order-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 2px;
}
.order-tag {
  font-size: 0.75rem;
  line-height: 1.4;
  padding: 0 6px;
  border-radius: 6px;
  white-space: nowrap;
  color: rgb(var(--v-theme-info));
  background: rgba(var(--v-theme-info), 0.12);
}
.project-btn {
  margin-left: auto;
  flex: none;
}
.card-project {
  display: flex;
  justify-content: flex-end;
  padding: 0 12px 10px;
}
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

/* Prints in parts */
.parts-label {
  display: flex;
  align-items: center;
  font-size: 0.75rem;
  color: rgb(var(--v-theme-primary));
  margin-top: 2px;
}
.expand-btn :deep(.v-icon) {
  transition: transform 0.15s;
}
.expand-btn--open :deep(.v-icon) {
  transform: rotate(180deg);
}
.prints-table :deep(tr.row--open > td) {
  border-bottom: none !important;
}
.prints-table :deep(tr.part-row > td) {
  background: rgba(var(--v-theme-on-surface), 0.03);
  height: 48px !important;
  font-size: 0.875rem;
  cursor: pointer;
}
.prints-table :deep(tr.part-row:hover > td) {
  background: rgba(var(--v-theme-on-surface), 0.07);
}
.prints-table :deep(tr.part-row > td:nth-child(2)) {
  box-shadow: inset 2px 0 0 rgba(var(--v-theme-primary), 0.5);
}
.prints-table :deep(tr.part-row.row--failed > td) {
  background: rgba(var(--v-theme-error), 0.08);
}
.part-row__title {
  padding-left: 14px;
}
.plate-badge {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  margin-right: 8px;
  border-radius: 6px;
  font-size: 0.6875rem;
  font-weight: 600;
  background: rgba(var(--v-theme-primary), 0.16);
  color: rgb(var(--v-theme-primary));
}
.card-parts {
  padding: 0 10px 10px 18px;
}
.card-part {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  margin-top: 6px;
  border-radius: 10px;
  background: rgba(var(--v-theme-on-surface), 0.04);
  box-shadow: inset 2px 0 0 rgba(var(--v-theme-primary), 0.5);
}
.card-part--error {
  box-shadow: inset 2px 0 0 rgb(var(--v-theme-error));
  background: rgba(var(--v-theme-error), 0.06);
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
.gallery-add {
  opacity: 0.35;
}
tr:hover .gallery-add,
.gallery-add:focus-visible {
  opacity: 1;
}
</style>
