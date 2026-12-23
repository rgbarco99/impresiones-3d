<script setup lang="ts">
/* Pieces printed in parts, plate by plate: what is done, what is running and
   what is left. Each plate can be started, marked as printed or as failed from
   here; marking opens the print editor with the proposal filled in. */
import {
  mdiCheck,
  mdiCheckCircle,
  mdiCloseCircleOutline,
  mdiCubeOutline,
  mdiFolderRemoveOutline,
  mdiLinkVariantPlus,
  mdiMagnify,
  mdiPencilOutline,
  mdiCalculatorVariantOutline,
  mdiCashRegister,
  mdiPlay,
  mdiPuzzleOutline,
  mdiReceiptTextOutline,
  mdiReplay,
} from '@mdi/js'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useDisplay } from 'vuetify'
import GroupPrintsDialog from '../components/GroupPrintsDialog.vue'
import PrintDialog from '../components/PrintDialog.vue'
import PrintThumb from '../components/PrintThumb.vue'
import ProjectDialog from '../components/ProjectDialog.vue'
import { useLookups } from '../composables/useLookups'
import { sell } from '../composables/useQuickActions'
import { itemStock } from '../domain/sales'
import { isClosed, projectSummary, remainingMinutes, todayIso } from '../domain/calc'
import { finishPatch, plateOf, proposedUsage } from '../domain/finish'
import { PRINT_STATUS_COLOR } from '../domain/options'
import { isTracked, lineWork, saleTags } from '../domain/orderLines'
import { cloneRecord, createRecord, touch } from '../domain/records'
import { formatMinutes } from '../domain/running'
import type { Print, PrintStatus, Project } from '../domain/types'
import { formatEur, formatNumber, formatShortDate } from '../lib/format'
import { useDataStore } from '../stores/data'
import { searchQuery, useSearchText } from '../composables/useSearch'
import { useRunning } from '../composables/useRunning'

const oDataStore = useDataStore()
const { mCosts } = useLookups()
const { xs } = useDisplay()
// Only for the clock: what is left of a part on the printer ticks down with it
const { dNow } = useRunning()

type Filter = 'open' | 'done' | 'all'
const sFilter = ref<Filter>('open')
const sSearch = useSearchText()

/* ── Which parts are shown: the three buttons next to the piece filter ── */
type PartGroup = 'done' | 'open' | 'failed'
const PART_GROUP: Record<PrintStatus, PartGroup> = { OK: 'done', Pendiente: 'open', 'En curso': 'open', Fallida: 'failed', Cancelada: 'failed' }
const PART_GROUP_LABEL: Record<PartGroup, string> = { done: 'hechas', open: 'pendientes o en curso', failed: 'fallidas' }
const aPartFilter = ref<PartGroup[]>(['done', 'open', 'failed'])
const aPartButtons: { sValue: PartGroup; sIcon: string; sColor: string }[] = [
  { sValue: 'done', sIcon: mdiCheckCircle, sColor: 'success' },
  { sValue: 'open', sIcon: mdiPlay, sColor: 'info' },
  { sValue: 'failed', sIcon: mdiCloseCircleOutline, sColor: 'error' },
]
const bAllParts = computed(() => aPartFilter.value.length === 3)
/* With all three on, a click shows only that group; otherwise each click adds or removes its own group */
const setPartFilter = (aNext: PartGroup[]) => {
  const aClicked = bAllParts.value ? aPartButtons.map((oGroup) => oGroup.sValue).filter((sGroup) => !aNext.includes(sGroup)) : []
  aPartFilter.value = aClicked.length === 1 ? aClicked : aNext
}

/* Only projects: pieces from Impresiones join with «Crear proyecto» or when an order takes them */
const aProjects = computed(() => {
  const oData = oDataStore.oData
  return oData ? oData.projects.filter((oProject) => isTracked(oProject, oData.prints)) : []
})

/* Pieces that pass the search and the piece filter; the part filter comes after,
   so its counters do not change as the buttons are pressed. */
const aMatched = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  const sQuery = searchQuery(sSearch.value)
  return aProjects.value
    .map((oProject) => ({ oProject, oSummary: projectSummary(oProject, oData.prints, mCosts.value) }))
    .filter(({ oProject, oSummary }) => {
      if (sQuery && !`${oProject.name} ${oSummary.aParts.map((oPart) => oPart.title).join(' ')}`.toLocaleLowerCase('es').includes(sQuery)) return false
      const bOpen = oSummary.iOpen > 0 || oSummary.aParts.length === 0
      return sFilter.value === 'all' || (sFilter.value === 'open' ? bOpen : !bOpen)
    })
    .sort(
      (oLeft, oRight) =>
        Number(oRight.oSummary.sStatus === 'En curso') - Number(oLeft.oSummary.sStatus === 'En curso') ||
        (oRight.oSummary.sDate ?? oRight.oProject.createdAt).localeCompare(oLeft.oSummary.sDate ?? oLeft.oProject.createdAt),
    )
})

/** Parts of each group among the pieces on screen, for the number on each button. */
const mPartCounts = computed(() => {
  const mCounts: Record<PartGroup, number> = { done: 0, open: 0, failed: 0 }
  for (const { oSummary } of aMatched.value) for (const oPart of oSummary.aParts) mCounts[PART_GROUP[oPart.status]]++
  return mCounts
})

/* A piece with no part left to show goes away with them: only what is filtered stays.
   Its figures (progress, cost, «2 de 5 hechas») keep counting every part. */
const aCards = computed(() =>
  aMatched.value
    .map((oCard) => ({ ...oCard, aVisible: oCard.oSummary.aParts.filter((oPart) => aPartFilter.value.includes(PART_GROUP[oPart.status])) }))
    .filter((oCard) => oCard.aVisible.length > 0 || oCard.oSummary.aParts.length === 0),
)
const iOpenCount = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return 0
  return aProjects.value.filter((oProject) => {
    const oSummary = projectSummary(oProject, oData.prints, mCosts.value)
    return oSummary.iOpen > 0 || oSummary.aParts.length === 0
  }).length
})

/* ── The order the piece is made for (the piece holds it, never its parts) ── */
const mSaleTags = computed(() => (oDataStore.oData ? saleTags(oDataStore.oData) : new Map<string, string>()))
function orderOf(oProject: Project): { sTag: string; sSaleId: string; sNote?: string; sSurplus?: string } | null {
  const oData = oDataStore.oData
  const oSale = oProject.saleId ? oData?.sales.find((oCandidate) => oCandidate.id === oProject.saleId) : undefined
  if (!oData || !oSale) return null
  const oLine = oSale.lines.find((oCandidate) => oCandidate.id === oProject.saleLine) ?? (oSale.lines.length === 1 ? oSale.lines[0] : undefined)
  const oWork = oLine ? lineWork(oSale, oLine, oData) : null
  return {
    sTag: mSaleTags.value.get(oSale.id) ?? 'Venta',
    sSaleId: oSale.id,
    // One unit ordered: the piece itself is the order, its plates already say how it goes
    ...(oWork && oWork.iUnits > 1 ? { sNote: `${oWork.iUnits} pedidas, ${oWork.iReady} ${oWork.iReady === 1 ? 'lista' : 'listas'}` } : {}),
    ...(oWork?.iSurplus ? { sSurplus: `Esta pieza hace ${oProject.units}: ${oWork.iSurplus} más de lo pedido, que pasan a listas para vender al terminar.` } : {}),
  }
}

/** Back to Impresiones only: never while it is made for an order. */
const bOrderWork = (oProject: Project) => !!oProject.saleId
const untrack = async (oProject: Project) => {
  await oDataStore.upsert('projects', touch<Project>({ ...oProject, tracked: false }))
}

/* «Ir al proyecto» from Impresiones or Ventas: shown and brought into view */
const oRoute = useRoute()
const sFocus = ref('')
watch(
  () => oRoute.query.pieza,
  async (sValue) => {
    if (typeof sValue !== 'string' || !sValue) return
    sFocus.value = sValue
    sFilter.value = 'all'
    await nextTick()
    document.getElementById(`pieza-${sValue}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  },
  { immediate: true },
)

/* ── Print time still ahead: pending plates, what is left of the running one
      and the failed plates nobody has queued again ── */
const iLeftOf = (aParts: Print[]) => remainingMinutes(aParts, dNow.value)
const iLeftAll = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return 0
  return aProjects.value.reduce((iSum, oProject) => iSum + iLeftOf(oData.prints.filter((oPrint) => oPrint.projectId === oProject.id)), 0)
})

const stockOf = (sProjectId: string) => itemStock(oDataStore.oData!, 'project', sProjectId, mCosts.value)
const progressOf = (iDone: number, iOpen: number) => (iDone + iOpen === 0 ? 0 : (iDone / (iDone + iOpen)) * 100)
const sDuration = (fHours: number) => `${formatNumber(Math.round(fHours * 10) / 10)} h`
const thumbOf = (oProject: Project, aParts: Print[]) => ({
  photo: oProject.photo || aParts.find((oPart) => oPart.photo)?.photo,
  usage: aParts.flatMap((oPart) => oPart.usage),
  title: oProject.name,
})

/* ── Editors ────────────────────────────────────────────────────────── */
const bProjectDialog = ref(false)
const oSelectedProject = ref<Project | null>(null)
const openProject = (oProject: Project | null) => {
  oSelectedProject.value = oProject
  bProjectDialog.value = true
}
const bGroup = ref(false)

const bPrintDialog = ref(false)
const oSelectedPart = ref<Print | null>(null)
const oPatch = ref<Partial<Print> | undefined>(undefined)
const openPart = (oPart: Print, oChanges?: Partial<Print>) => {
  oSelectedPart.value = oPart
  oPatch.value = oChanges
  bPrintDialog.value = true
}

/* ── Plate actions ──────────────────────────────────────────────────── */

const start = async (oProject: Project, oPart: Print) => {
  await oDataStore.upsert('prints', touch({ ...oPart, status: 'En curso', date: todayIso(), usage: proposedUsage(oPart, plateOf(oPart, [oProject]), oDataStore.oData?.filaments ?? []) }))
}

/** Opens the editor with the result proposed: date of today, spools and split from the .3mf. */
const finish = (oProject: Project, oPart: Print, sStatus: PrintStatus) =>
  openPart(oPart, finishPatch(oPart, [oProject], oDataStore.oData?.filaments ?? [], sStatus, todayIso()))

/** New pending attempt of a failed plate: same plate, picture and spools. */
const retry = async (oPart: Print) => {
  const { id: _sId, createdAt: _sCreated, updatedAt: _sUpdated, rates: _oRates, failureCause: _sCause, completedPct: _iPct, ...oFields } = cloneRecord(oPart)
  await oDataStore.upsert('prints', createRecord<Print>({ ...oFields, status: 'Pendiente', date: todayIso() }))
}

const sLostOf = (aParts: Print[]) =>
  aParts.filter((oPart) => isClosed(oPart) && oPart.status !== 'OK').reduce((fSum, oPart) => fSum + (mCosts.value.get(oPart.id)?.fTotal ?? 0), 0)
</script>

<template>
  <div>
    <!-- Tools -->
    <div class="toolbar mb-5">
      <v-text-field v-model="sSearch" :prepend-inner-icon="mdiMagnify" placeholder="Buscar pieza o placa" density="compact" clearable class="toolbar__search" />
      <v-btn-toggle v-model="sFilter" mandatory density="comfortable" variant="outlined" divided color="primary" class="toolbar__filter">
        <v-btn value="open">En marcha<span class="ml-1 text-medium-emphasis">({{ iOpenCount }})</span></v-btn>
        <v-btn value="done">Terminadas</v-btn>
        <v-btn value="all">Todas</v-btn>
      </v-btn-toggle>
      <!-- Which plates are shown inside each piece -->
      <v-btn-toggle :model-value="aPartFilter" @update:model-value="setPartFilter" multiple mandatory density="comfortable" variant="outlined" divided class="toolbar__parts">
        <v-btn
          v-for="oGroup in aPartButtons"
          :key="oGroup.sValue"
          :value="oGroup.sValue"
          :title="`Partes ${PART_GROUP_LABEL[oGroup.sValue]}`"
          :aria-label="`Mostrar las partes ${PART_GROUP_LABEL[oGroup.sValue]}`"
        >
          <v-icon :icon="oGroup.sIcon" :color="aPartFilter.includes(oGroup.sValue) ? oGroup.sColor : undefined" />
          <span class="ml-1 text-tabular">{{ mPartCounts[oGroup.sValue] }}</span>
        </v-btn>
      </v-btn-toggle>
      <span v-if="iLeftAll > 0" class="toolbar__left text-body-2 text-medium-emphasis text-tabular" title="Suma de las placas pendientes y de las fallidas por repetir">
        Quedan {{ formatMinutes(iLeftAll) }} de impresión
      </span>
      <v-spacer class="toolbar__spacer" />
      <div class="toolbar__new d-flex ga-2">
        <v-btn variant="tonal" color="primary" :prepend-icon="mdiLinkVariantPlus" @click="bGroup = true">{{ xs ? 'Agrupar' : 'Agrupar ya hechas' }}</v-btn>
        <v-btn variant="flat" color="primary" :prepend-icon="mdiCubeOutline" @click="openProject(null)">{{ xs ? 'Nueva' : 'Nueva por partes' }}</v-btn>
      </div>
    </div>

    <!-- One card per piece -->
    <v-card
      v-for="{ oProject, oSummary, aVisible } in aCards"
      :id="`pieza-${oProject.id}`"
      :key="oProject.id"
      border
      flat
      class="piece mb-5"
      :class="{ 'piece--done': oSummary.sStatus === 'OK', 'piece--focus': sFocus === oProject.id }"
    >
      <div class="piece__head">
        <PrintThumb :o-print="thumbOf(oProject, oSummary.aParts)" :i-size="xs ? 56 : 72" b-zoom />
        <div class="piece__title-block">
          <div class="d-flex align-center flex-wrap ga-2">
            <h2 class="piece__name">{{ oProject.name }}</h2>
            <!-- Every plate printed: a solid badge, readable from afar -->
            <v-chip v-if="oSummary.sStatus === 'OK'" size="small" variant="flat" color="success" :prepend-icon="mdiCheckCircle" class="done-chip">Hecha</v-chip>
            <v-chip v-else size="small" variant="tonal" :color="PRINT_STATUS_COLOR[oSummary.sStatus]">
              <span class="status-dot mr-2" :class="`bg-${PRINT_STATUS_COLOR[oSummary.sStatus]}`" />{{ oSummary.sStatus }}
            </v-chip>
          </div>
          <div class="text-body-2 text-medium-emphasis text-tabular mt-1">
            <template v-if="oSummary.aParts.length">
              {{ oSummary.iDone }} de {{ oSummary.iDone + oSummary.iOpen }} placas hechas<template v-if="oSummary.iFailed">, {{ oSummary.iFailed }} {{ oSummary.iFailed === 1 ? 'fallida' : 'fallidas' }}</template>,
              {{ sDuration(oSummary.fHours) }}, {{ formatNumber(Math.round(oSummary.fGrams)) }} g
            </template>
            <template v-else>Sin placas todavía</template>
          </div>
          <!-- The order this piece is made for -->
          <div v-if="orderOf(oProject)" class="piece__order">
            <span class="order-tag">Para {{ orderOf(oProject)!.sTag }}</span>
            <span v-if="orderOf(oProject)!.sNote" class="text-body-2 text-medium-emphasis">{{ orderOf(oProject)!.sNote }}</span>
            <v-btn size="x-small" variant="text" color="primary" :prepend-icon="mdiReceiptTextOutline" @click="$router.push({ path: '/ventas', query: { venta: orderOf(oProject)!.sSaleId } })">
              Ver venta
            </v-btn>
          </div>
          <div v-if="orderOf(oProject)?.sSurplus" class="text-caption text-medium-emphasis">{{ orderOf(oProject)!.sSurplus }}</div>
          <div class="piece__progress-row">
            <v-progress-linear
              :model-value="progressOf(oSummary.iDone, oSummary.iOpen)"
              color="success"
              bg-color="pending"
              bg-opacity="0.25"
              height="6"
              rounded
              class="piece__progress"
            />
            <span v-if="iLeftOf(oSummary.aParts) > 0" class="text-caption text-medium-emphasis text-tabular">
              Quedan {{ formatMinutes(iLeftOf(oSummary.aParts)) }}
            </span>
          </div>
        </div>
        <div class="piece__cost text-tabular">
          <div class="piece__total">{{ formatEur(oSummary.fTotal) }}</div>
          <div class="text-caption text-medium-emphasis">{{ formatEur(oSummary.fPerUnit) }} por pieza<template v-if="oProject.units > 1"> ({{ oProject.units }})</template></div>
          <div v-if="sLostOf(oSummary.aParts) > 0" class="text-caption text-error">{{ formatEur(sLostOf(oSummary.aParts)) }} en fallos</div>
        </div>
        <v-btn
          v-if="oSummary.iDone + oSummary.iOpen > 0"
          :icon="mdiCalculatorVariantOutline"
          variant="text"
          aria-label="Calcular precio de venta"
          title="Calcular precio de venta"
          @click="$router.push({ path: '/presupuestos', query: { impresion: oProject.id } })"
        />
        <v-btn
          v-if="stockOf(oProject.id).iMade > 0"
          :icon="mdiCashRegister"
          variant="text"
          :disabled="stockOf(oProject.id).iAvailable === 0"
          :aria-label="`Vender ${oProject.name}: ${stockOf(oProject.id).iSold} de ${stockOf(oProject.id).iMade} vendidas`"
          :title="`Vender · ${stockOf(oProject.id).iSold} de ${stockOf(oProject.id).iMade} vendidas`"
          @click="sell({ projectId: oProject.id })"
        />
        <v-btn :icon="mdiPencilOutline" variant="text" aria-label="Editar pieza" title="Editar pieza" @click="openProject(oProject)" />
        <v-btn
          v-if="!bOrderWork(oProject)"
          :icon="mdiFolderRemoveOutline"
          variant="text"
          aria-label="Quitar de Proyectos"
          title="Quitar de Proyectos (sigue en Impresiones)"
          @click="untrack(oProject)"
        />
      </div>

      <!-- Plates -->
      <div class="plates">
        <div
          v-for="oPart in aVisible"
          :key="oPart.id"
          class="plate"
          :class="`plate--${PRINT_STATUS_COLOR[oPart.status]}`"
          role="button"
          tabindex="0"
          @click="openPart(oPart)"
          @keydown.enter="openPart(oPart)"
        >
          <div class="plate__image">
            <PrintThumb :o-print="oPart" :i-size="xs ? 104 : 128" :b-rounded="true" b-zoom />
            <span v-if="oPart.plateIndex" class="plate__badge">{{ oPart.plateIndex }}</span>
            <!-- Several pieces printed at once on this plate -->
            <span v-if="oPart.units > 1" class="plate__units" :title="`${oPart.units} copias de esta parte en la placa`" :aria-label="`${oPart.units} copias de esta parte en la placa`" role="img">{{ oPart.units }}</span>
          </div>
          <div class="plate__name">{{ oPart.title }}</div>
          <div class="d-flex align-center justify-space-between ga-1">
            <v-chip v-if="oPart.status === 'OK'" size="x-small" variant="flat" color="success" :prepend-icon="mdiCheck" class="done-chip">Hecha</v-chip>
            <v-chip v-else size="x-small" variant="tonal" :color="PRINT_STATUS_COLOR[oPart.status]">{{ oPart.status }}</v-chip>
            <span class="text-caption text-medium-emphasis text-tabular">
              {{ oPart.status === 'Pendiente' ? sDuration((mCosts.get(oPart.id)?.fHours ?? 0)) : formatShortDate(oPart.date) }}
            </span>
          </div>
          <!-- Quick actions; the click never reaches the tile -->
          <div class="plate__actions" @click.stop @keydown.enter.stop>
            <template v-if="oPart.status === 'Pendiente'">
              <v-btn size="small" variant="tonal" color="info" :prepend-icon="mdiPlay" @click="start(oProject, oPart)">Empezar</v-btn>
              <v-btn size="small" variant="tonal" color="success" :icon="mdiCheck" aria-label="Marcar como impresa" title="Marcar como impresa" @click="finish(oProject, oPart, 'OK')" />
            </template>
            <template v-else-if="oPart.status === 'En curso'">
              <v-btn size="small" variant="tonal" color="success" :prepend-icon="mdiCheck" @click="finish(oProject, oPart, 'OK')">Hecha</v-btn>
              <v-btn size="small" variant="tonal" color="error" :icon="mdiCloseCircleOutline" aria-label="Marcar como fallida" title="Marcar como fallida" @click="finish(oProject, oPart, 'Fallida')" />
            </template>
            <v-btn v-else-if="oPart.status === 'Fallida' || oPart.status === 'Cancelada'" size="small" variant="text" :prepend-icon="mdiReplay" @click="retry(oPart)">
              Repetir
            </v-btn>
          </div>
        </div>
        <div v-if="oSummary.aParts.length === 0" class="plates__empty text-body-2 text-medium-emphasis">
          Sin placas. Desde «Editar pieza» se añaden placas de un .3mf o impresiones ya hechas.
        </div>
        <div v-else-if="!bAllParts" class="plates__filtered text-caption text-medium-emphasis">
          {{ aVisible.length }} de {{ oSummary.aParts.length }} partes
        </div>
      </div>
    </v-card>

    <v-empty-state
      v-if="aCards.length === 0"
      :icon="mdiPuzzleOutline"
      :title="bAllParts ? (sFilter === 'open' ? 'Ninguna pieza en marcha' : 'Ninguna pieza') : 'Ninguna pieza con esas partes'"
      :text="
        bAllParts
          ? 'Las piezas por partes reúnen las placas de un mismo modelo: «Nueva por partes» las crea desde un .3mf y «Agrupar ya hechas» junta impresiones registradas.'
          : `Ninguna pieza tiene partes ${aPartFilter.map((sGroup) => PART_GROUP_LABEL[sGroup]).join(' ni ')}.`
      "
    />

    <ProjectDialog v-model="bProjectDialog" :o-project="oSelectedProject" b-project />
    <GroupPrintsDialog v-model="bGroup" b-project />
    <PrintDialog v-model="bPrintDialog" :o-print="oSelectedPart" :o-patch="oPatch" />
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
  flex: 1 1 240px;
  max-width: 340px;
}
.toolbar__parts .v-btn {
  padding-inline: 10px;
}
.plates__filtered {
  grid-column: 1 / -1;
}
.piece {
  padding: 18px 20px 20px;
}
/* The order the piece is made for */
.piece__order {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  margin-top: 4px;
}
.order-tag {
  font-size: 0.8125rem;
  padding: 1px 8px;
  border-radius: 6px;
  white-space: nowrap;
  color: rgb(var(--v-theme-info));
  background: rgba(var(--v-theme-info), 0.12);
}
/* Arrived with «Ir al proyecto» */
.piece--focus.v-card--border {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: 0 0 0 1px rgb(var(--v-theme-primary));
}
/* A finished piece keeps a green frame, so it stands out in «Todas» */
.piece--done.v-card--border {
  border-color: rgba(var(--v-theme-success), 0.75);
}
.done-chip {
  font-weight: 700;
}
.piece__head {
  display: flex;
  align-items: center;
  gap: 16px;
}
.piece__title-block {
  flex: 1 1 auto;
  min-width: 0;
}
.piece__name {
  font-size: 1.25rem;
  font-weight: 600;
  line-height: 1.3;
}
.piece__progress-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
}
.piece__progress {
  flex: 0 1 420px;
}
.piece__cost {
  text-align: right;
}
.piece__total {
  font-size: 1.375rem;
  font-weight: 600;
  color: rgb(var(--v-theme-primary));
}
.plates {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
  gap: 12px;
  margin-top: 18px;
}
.plates__empty {
  grid-column: 1 / -1;
  padding: 16px;
  border: 1px dashed rgba(var(--v-border-color), 0.3);
  border-radius: 12px;
}
.plate {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border-radius: 12px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface-light));
  cursor: pointer;
}
.plate:hover,
.plate:focus-visible {
  border-color: rgba(var(--v-theme-primary), 0.7);
  outline: none;
}
.plate--success {
  border-color: rgb(var(--v-theme-success));
  box-shadow: inset 0 0 0 1px rgb(var(--v-theme-success));
  background: rgba(var(--v-theme-success), 0.1);
}
.plate--info {
  border-color: rgba(var(--v-theme-info), 0.7);
  box-shadow: inset 0 0 0 1px rgba(var(--v-theme-info), 0.4);
}
.plate--error {
  border-color: rgba(var(--v-theme-error), 0.6);
  background: rgba(var(--v-theme-error), 0.06);
}
.plate--pending .plate__image {
  opacity: 0.75;
}
.plate__image {
  position: relative;
  display: grid;
  place-items: center;
  padding: 4px 0;
}
.plate__badge {
  position: absolute;
  top: 2px;
  left: 2px;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 600;
  background: rgba(var(--v-theme-primary), 0.18);
  color: rgb(var(--v-theme-primary));
}
/* Pieces on the plate: a solid circle, opposite the plate number */
.plate__units {
  position: absolute;
  top: 2px;
  right: 2px;
  min-width: 26px;
  height: 26px;
  padding: 0 6px;
  display: grid;
  place-items: center;
  border-radius: 13px;
  font-size: 0.8125rem;
  font-weight: 700;
  line-height: 1;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
  box-shadow: 0 0 0 2px rgb(var(--v-theme-surface-light));
}
.plate__name {
  font-weight: 600;
  font-size: 0.875rem;
  line-height: 1.3;
  min-height: 2.6em;
}
.plate__actions {
  display: flex;
  gap: 6px;
  min-height: 32px;
}
.plate__actions .v-btn:first-child:not(.v-btn--icon) {
  flex: 1 1 auto;
}
.status-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
@media (max-width: 599px) {
  .toolbar__search {
    flex-basis: 100%;
    max-width: none;
  }
  .toolbar__spacer {
    display: none;
  }
  .toolbar__new {
    flex: 1 1 100%;
  }
  .toolbar__new .v-btn {
    flex: 1 1 0;
  }
  .piece {
    padding: 14px;
  }
  .piece__head {
    flex-wrap: wrap;
    gap: 12px;
  }
  .piece__title-block {
    flex-basis: calc(100% - 140px);
  }
  .piece__cost {
    text-align: left;
    margin-left: 68px;
  }
  .plates {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
}
</style>
