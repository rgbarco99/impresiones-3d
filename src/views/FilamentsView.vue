<script setup lang="ts">
import { mdiBellOutline, mdiMagnify, mdiPlus } from '@mdi/js'
import { computed, ref } from 'vue'
import { useDisplay } from 'vuetify'
import ColorSwatch from '../components/ColorSwatch.vue'
import FilamentDialog from '../components/FilamentDialog.vue'
import SpoolRing from '../components/SpoolRing.vue'
import SpoolSlotDialog from '../components/SpoolSlotDialog.vue'
import { useLookups } from '../composables/useLookups'
import { hasSpare, pricePerGram, STOCK_LEVEL_COLOR, stockLevel, type StockLevel } from '../domain/calc'
import { FILAMENT_STATUS_COLOR } from '../domain/options'
import type { AmsSlot, Filament, FilamentStatus } from '../domain/types'
import { formatEur, formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'
import { searchQuery, useSearchText } from '../composables/useSearch'

const oDataStore = useDataStore()
const { mStock } = useLookups()
const { xs } = useDisplay()

const sSearch = useSearchText()
const bShowExhausted = ref(false)

const aFilaments = computed(() => oDataStore.oData?.filaments ?? [])

/* ── Loaded in the printer: AMS A1–A4 and the auxiliary nozzle ───────── */
const AMS_POSITIONS: AmsSlot[] = ['A1', 'A2', 'A3', 'A4', 'Auxiliar']
const aSlots = computed(() =>
  AMS_POSITIONS.map((sSlot) => {
    const oFilament = aFilaments.value.find((oCandidate) => oCandidate.amsSlot === sSlot && oCandidate.status !== 'Agotado')
    const oStock = oFilament ? mStock.value.get(oFilament.id) : undefined
    const sLevel = levelOf(oFilament)
    return { sSlot, oFilament, oStock, sLevel, bLow: sLevel === 'low' }
  }),
)

function levelOf(oFilament: Filament | undefined): StockLevel | undefined {
  if (!oFilament || oFilament.status === 'Agotado') return undefined
  const oStock = mStock.value.get(oFilament.id)
  return oStock ? stockLevel(oFilament, oStock) : undefined
}
const levelColor = (sLevel: StockLevel | undefined) => (sLevel ? STOCK_LEVEL_COLOR[sLevel] : 'pending')
/** Text only turns orange or red: a page of green figures would say nothing */
const levelText = (sLevel: StockLevel | undefined) => (sLevel === 'mid' || sLevel === 'low' ? `text-${STOCK_LEVEL_COLOR[sLevel]}` : '')

/* ── Everything else, grouped by status ─────────────────────────────── */
const GROUPS: { sStatus: FilamentStatus; sTitle: string }[] = [
  { sStatus: 'En uso', sTitle: 'En uso' },
  { sStatus: 'Húmedo', sTitle: 'Húmedas, para secar' },
  { sStatus: 'Sin abrir', sTitle: 'Sin abrir' },
  { sStatus: 'Agotado', sTitle: 'Agotadas' },
]

const aGroups = computed(() => {
  const sQuery = searchQuery(sSearch.value)
  return GROUPS.filter((oGroup) => bShowExhausted.value || oGroup.sStatus !== 'Agotado')
    .map((oGroup) => {
      const aRows = aFilaments.value
        .filter((oFilament) => oFilament.status === oGroup.sStatus)
        .filter((oFilament) => !sQuery || `${oFilament.name} ${oFilament.material} ${oFilament.color}`.toLocaleLowerCase('es').includes(sQuery))
        .sort((oLeft, oRight) => oLeft.material.localeCompare(oRight.material, 'es') || oLeft.name.localeCompare(oRight.name, 'es'))
        .map((oFilament) => ({
          oFilament,
          oStock: mStock.value.get(oFilament.id),
          bSpare: hasSpare(oFilament, aFilaments.value),
          sLevel: levelOf(oFilament),
          bLow: levelOf(oFilament) === 'low',
        }))
      return { ...oGroup, aRows, fGrams: aRows.reduce((fSum, oRow) => fSum + (oRow.oStock?.fRemainingG ?? 0), 0) }
    })
    .filter((oGroup) => oGroup.aRows.length > 0)
})

const oSummary = computed(() => {
  let fGrams = 0
  let fValue = 0
  const aWithFilament = aFilaments.value.filter((oFilament) => oFilament.status !== 'Agotado')
  for (const oFilament of aWithFilament) {
    const fRemaining = mStock.value.get(oFilament.id)?.fRemainingG ?? 0
    fGrams += fRemaining
    fValue += fRemaining * pricePerGram(oFilament)
  }
  return { iSpools: aWithFilament.length, fGrams, fValue }
})

const bDialog = ref(false)
const oSelected = ref<Filament | null>(null)
const openEditor = (oFilament: Filament | null) => {
  oSelected.value = oFilament
  bDialog.value = true
}

/* The AMS panel only shows: what a slot holds opens as a viewer, and the spool
   that is loaded changes from «Cargar bobina», never by editing a record. */
const bSlotDialog = ref(false)
const sSlotShown = ref<AmsSlot>('A1')
const oSlotFilament = ref<Filament | null>(null)
const openSlot = (sSlot: AmsSlot, oFilament: Filament | undefined) => {
  sSlotShown.value = sSlot
  oSlotFilament.value = oFilament ?? null
  bSlotDialog.value = true
}
</script>

<template>
  <div>
    <!-- Loaded right now -->
    <v-sheet border rounded="lg" class="ams mb-6">
      <div class="ams__head">
        <div>
          <div class="text-subtitle-1 font-weight-bold">Cargado en la impresora</div>
          <div class="text-body-2 text-medium-emphasis">AMS 2 Pro (A1–A4) y boquilla auxiliar</div>
        </div>
        <div class="text-body-2 text-medium-emphasis text-right text-tabular">
          {{ oSummary.iSpools }} bobinas con filamento<br />
          {{ formatNumber(Math.round(oSummary.fGrams / 100) / 10) }} kg, {{ formatEur(oSummary.fValue) }} en stock
        </div>
      </div>
      <div class="ams__slots">
        <button
          v-for="oSlot in aSlots"
          :key="oSlot.sSlot"
          type="button"
          class="ams-slot"
          :class="{ 'ams-slot--empty': !oSlot.oFilament, 'ams-slot--low': oSlot.bLow }"
          :aria-label="oSlot.oFilament ? `${oSlot.sSlot}: ${oSlot.oFilament.name}` : `${oSlot.sSlot}: vacía`"
          @click="openSlot(oSlot.sSlot, oSlot.oFilament)"
        >
          <div class="ams-slot__label">{{ oSlot.sSlot === 'Auxiliar' ? 'Aux.' : oSlot.sSlot }}</div>
          <template v-if="oSlot.oFilament">
            <SpoolRing :s-color="oSlot.oFilament.colorHex" :f-ratio="oSlot.oStock?.fRemainingPct ?? 0" :i-size="xs ? 46 : 76" />
            <div class="ams-slot__name">{{ oSlot.oFilament.name }}</div>
            <div class="ams-slot__grams text-tabular" :class="levelText(oSlot.sLevel)">
              {{ formatNumber(Math.round(oSlot.oStock?.fRemainingG ?? 0)) }} g
              <span v-if="!xs" class="text-medium-emphasis">({{ Math.round((oSlot.oStock?.fRemainingPct ?? 0) * 100) }} %)</span>
            </div>
          </template>
          <template v-else>
            <div class="ams-slot__hole" />
            <div class="ams-slot__name text-medium-emphasis">Vacía</div>
          </template>
        </button>
      </div>
    </v-sheet>

    <!-- Tools -->
    <div class="d-flex flex-wrap align-center ga-3 mb-4">
      <v-text-field v-model="sSearch" :prepend-inner-icon="mdiMagnify" placeholder="Buscar bobina, material o color" density="compact" clearable style="flex: 1 1 260px; max-width: 380px" />
      <v-switch v-model="bShowExhausted" label="Mostrar agotadas" color="primary" density="compact" hide-details inset />
      <v-spacer />
      <v-btn color="primary" variant="flat" :prepend-icon="mdiPlus" @click="openEditor(null)">Nueva bobina</v-btn>
    </div>

    <!-- Groups -->
    <section v-for="oGroup in aGroups" :key="oGroup.sStatus" class="mb-6">
      <div class="group-head">
        <span class="status-dot" :class="`bg-${FILAMENT_STATUS_COLOR[oGroup.sStatus]}`" />
        <span class="text-subtitle-1 font-weight-bold">{{ oGroup.sTitle }}</span>
        <span class="text-body-2 text-medium-emphasis text-tabular">{{ oGroup.aRows.length }} bobinas, {{ formatNumber(Math.round(oGroup.fGrams)) }} g</span>
      </div>
      <div class="spool-grid">
        <v-card v-for="oRow in oGroup.aRows" :key="oRow.oFilament.id" border flat class="spool-card" @click="openEditor(oRow.oFilament)">
          <div class="d-flex align-center ga-3">
            <ColorSwatch :s-color="oRow.oFilament.colorHex" :i-size="34" />
            <div class="flex-grow-1 min-w-0">
              <div class="font-weight-bold spool-card__name">{{ oRow.oFilament.name }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ oRow.oFilament.material }}, {{ oRow.oFilament.brand }}</div>
            </div>
            <v-icon v-if="oRow.oFilament.notify" :icon="mdiBellOutline" size="18" :color="oRow.bLow && !oRow.bSpare ? 'error' : 'primary'" aria-label="Avisar si queda poco" />
          </div>

          <div class="d-flex flex-wrap ga-1 my-3">
            <v-chip v-if="oRow.oFilament.amsSlot && oRow.oFilament.amsSlot !== 'Guardado'" size="x-small" color="primary" variant="flat">
              {{ oRow.oFilament.amsSlot }}
            </v-chip>
            <v-chip v-if="oRow.bSpare" size="x-small" variant="tonal" color="info">Con recambio</v-chip>
            <v-chip v-if="oRow.bLow" size="x-small" variant="tonal" color="error">Queda poco</v-chip>
            <v-chip v-if="oRow.oStock?.bEstimated" size="x-small" variant="outlined">Estimado</v-chip>
          </div>

          <div class="stock-bar" :title="`${Math.round((oRow.oStock?.fRemainingPct ?? 0) * 100)} %`">
            <div class="stock-bar__fill" :class="`bg-${levelColor(oRow.sLevel)}`" :style="{ width: `${(oRow.oStock?.fRemainingPct ?? 0) * 100}%` }" />
          </div>
          <div class="d-flex justify-space-between text-body-2 mt-2 text-tabular">
            <span :class="levelText(oRow.sLevel)">{{ formatNumber(Math.round(oRow.oStock?.fRemainingG ?? 0)) }} g de {{ formatNumber(oRow.oFilament.nominalWeightG) }}</span>
            <span class="text-medium-emphasis">{{ formatEur(pricePerGram(oRow.oFilament) * 1000) }}/kg</span>
          </div>
        </v-card>
      </div>
    </section>
    <v-empty-state v-if="aGroups.length === 0" title="Sin bobinas" text="Ninguna bobina coincide con la búsqueda." />

    <SpoolSlotDialog v-model="bSlotDialog" :s-slot="sSlotShown" :o-filament="oSlotFilament" @open="openEditor" />
    <FilamentDialog v-model="bDialog" :o-filament="oSelected" />
  </div>
</template>

<style scoped>
.ams {
  padding: 16px 20px 20px;
}
.ams__head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 16px;
}
.ams__slots {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}
.ams-slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 14px 8px 12px;
  border-radius: 12px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface-light));
  color: inherit;
  font: inherit;
  cursor: pointer;
  text-align: center;
  transition: border-color 0.15s;
}
.ams-slot:hover,
.ams-slot:focus-visible {
  border-color: rgb(var(--v-theme-primary));
  outline: none;
}
.ams-slot--empty {
  border-style: dashed;
  background: transparent;
}
.ams-slot--low {
  border-color: rgba(var(--v-theme-error), 0.65);
}
.ams-slot__label {
  align-self: flex-start;
  font-size: 0.75rem;
  font-weight: 700;
  padding: 1px 8px;
  border-radius: 6px;
  background: rgba(var(--v-theme-primary), 0.16);
  color: rgb(var(--v-theme-primary));
}
.ams-slot__hole {
  width: 76px;
  height: 76px;
  border-radius: 50%;
  border: 2px dashed rgba(var(--v-border-color), 0.3);
}
.ams-slot__name {
  font-weight: 600;
  font-size: 0.875rem;
  line-height: 1.25;
  min-height: 2.5em;
}
.ams-slot__grams {
  font-size: 0.8125rem;
}
@media (max-width: 599px) {
  .ams {
    padding: 14px 12px 14px;
  }
  .ams__head {
    flex-direction: column;
    gap: 4px;
    padding: 0 4px;
  }
  .ams__head > div:last-child {
    text-align: left !important;
  }
  /* All five slots stay in one row: ring, short name, grams */
  .ams__slots {
    gap: 6px;
  }
  .ams-slot {
    padding: 8px 2px 8px;
    gap: 6px;
    border-radius: 10px;
  }
  .ams-slot__label {
    align-self: center;
    font-size: 0.6875rem;
    padding: 0 6px;
  }
  .ams-slot__hole {
    width: 46px;
    height: 46px;
  }
  .ams-slot__name {
    font-size: 0.6875rem;
    min-height: 0;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .ams-slot__grams {
    font-size: 0.75rem;
  }
}

.group-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 10px;
}
.status-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  align-self: center;
}
.spool-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 12px;
}
.spool-card {
  padding: 14px 16px;
}
.spool-card__name {
  line-height: 1.3;
}
.stock-bar {
  height: 10px;
  border-radius: 5px;
  overflow: hidden;
  background: rgba(var(--v-border-color), 0.12);
  box-shadow: inset 0 0 0 1px rgba(var(--v-border-color), 0.12);
}
.stock-bar__fill {
  height: 100%;
  border-radius: 5px;
}
.min-w-0 {
  min-width: 0;
}
</style>
