<script setup lang="ts">
import { mdiBellOutline, mdiMagnify, mdiPlus } from '@mdi/js'
import { computed, ref } from 'vue'
import ColorSwatch from '../components/ColorSwatch.vue'
import FilamentDialog from '../components/FilamentDialog.vue'
import { useLookups } from '../composables/useLookups'
import { DEFAULT_ALERT_THRESHOLD_G, hasSpare, pricePerGram } from '../domain/calc'
import { FILAMENT_STATUSES, FILAMENT_STATUS_COLOR, FILAMENT_STATUS_ORDER } from '../domain/options'
import type { Filament, FilamentStatus } from '../domain/types'
import { formatEur, formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const { mStock } = useLookups()

const sSearch = ref('')
const aStatusFilter = ref<FilamentStatus[]>(['En uso', 'Húmedo', 'Sin abrir'])

const aRows = computed(() => {
  const aFilaments = oDataStore.oData?.filaments ?? []
  const sQuery = sSearch.value.trim().toLocaleLowerCase('es')
  return aFilaments
    .filter((oFilament) => aStatusFilter.value.includes(oFilament.status))
    .filter((oFilament) => !sQuery || `${oFilament.name} ${oFilament.material} ${oFilament.color}`.toLocaleLowerCase('es').includes(sQuery))
    .map((oFilament) => {
      const oStock = mStock.value.get(oFilament.id)
      const fThreshold = oFilament.alertThresholdG ?? DEFAULT_ALERT_THRESHOLD_G
      return {
        oFilament,
        oStock,
        bSpare: hasSpare(oFilament, aFilaments),
        bLow: !!oStock && oFilament.status !== 'Agotado' && oStock.fRemainingG < fThreshold,
      }
    })
    .sort(
      (oLeft, oRight) =>
        FILAMENT_STATUS_ORDER[oLeft.oFilament.status] - FILAMENT_STATUS_ORDER[oRight.oFilament.status] ||
        (oLeft.oFilament.amsSlot ?? 'Z').localeCompare(oRight.oFilament.amsSlot ?? 'Z') ||
        oLeft.oFilament.name.localeCompare(oRight.oFilament.name, 'es'),
    )
})

/* Totals over every spool that still holds filament */
const oSummary = computed(() => {
  const aFilaments = (oDataStore.oData?.filaments ?? []).filter((oFilament) => oFilament.status !== 'Agotado')
  let fGrams = 0
  let fValue = 0
  for (const oFilament of aFilaments) {
    const fRemaining = mStock.value.get(oFilament.id)?.fRemainingG ?? 0
    fGrams += fRemaining
    fValue += fRemaining * pricePerGram(oFilament)
  }
  return { iSpools: aFilaments.length, fGrams, fValue }
})

const bDialog = ref(false)
const oSelected = ref<Filament | null>(null)
const openEditor = (oFilament: Filament | null) => {
  oSelected.value = oFilament
  bDialog.value = true
}
</script>

<template>
  <div>
    <div class="d-flex flex-wrap align-center ga-3 mb-4">
      <v-text-field
        v-model="sSearch"
        :prepend-inner-icon="mdiMagnify"
        label="Buscar"
        density="compact"
        clearable
        style="max-width: 320px; min-width: 200px"
      />
      <v-chip-group v-model="aStatusFilter" multiple column selected-class="text-primary">
        <v-chip v-for="sStatus in FILAMENT_STATUSES" :key="sStatus" :value="sStatus" filter variant="outlined" size="small">
          {{ sStatus }}
        </v-chip>
      </v-chip-group>
      <v-spacer />
      <v-btn color="primary" :prepend-icon="mdiPlus" @click="openEditor(null)">Nueva bobina</v-btn>
    </div>

    <div class="text-body-2 text-medium-emphasis mb-3 text-tabular">
      {{ oSummary.iSpools }} bobinas con filamento · {{ formatNumber(Math.round(oSummary.fGrams)) }} g · {{ formatEur(oSummary.fValue) }} en stock
    </div>

    <v-row v-if="aRows.length">
      <v-col v-for="oRow in aRows" :key="oRow.oFilament.id" cols="12" sm="6" lg="4">
        <v-card border flat class="h-100" @click="openEditor(oRow.oFilament)">
          <v-card-item>
            <template #prepend>
              <ColorSwatch :s-color="oRow.oFilament.colorHex" :i-size="28" class="mr-1" />
            </template>
            <v-card-title class="text-body-1 font-weight-medium">{{ oRow.oFilament.name }}</v-card-title>
            <v-card-subtitle>{{ oRow.oFilament.material }} · {{ oRow.oFilament.brand }}</v-card-subtitle>
            <template v-if="oRow.oFilament.notify" #append>
              <v-icon :icon="mdiBellOutline" size="small" :color="oRow.bLow && !oRow.bSpare ? 'warning' : undefined" aria-label="Notificar" />
            </template>
          </v-card-item>
          <v-card-text class="pt-0">
            <div class="d-flex flex-wrap ga-1 mb-3">
              <v-chip size="x-small" variant="tonal" :color="FILAMENT_STATUS_COLOR[oRow.oFilament.status]">{{ oRow.oFilament.status }}</v-chip>
              <v-chip v-if="oRow.oFilament.amsSlot && oRow.oFilament.amsSlot !== 'Guardado'" size="x-small" variant="tonal" color="primary">
                {{ oRow.oFilament.amsSlot }}
              </v-chip>
              <v-chip v-if="oRow.bSpare" size="x-small" variant="tonal">Con recambio</v-chip>
              <v-chip v-if="oRow.bLow" size="x-small" variant="tonal" color="warning">Poco filamento</v-chip>
            </div>
            <template v-if="oRow.oStock">
              <v-progress-linear
                :model-value="oRow.oStock.fRemainingPct * 100"
                :color="oRow.bLow ? 'warning' : 'primary'"
                height="8"
                rounded
                bg-opacity="0.15"
              />
              <div class="d-flex justify-space-between text-caption text-medium-emphasis mt-1 text-tabular">
                <span>
                  {{ formatNumber(Math.round(oRow.oStock.fRemainingG)) }} g restantes
                  <template v-if="oRow.oStock.bEstimated"> (estimado)</template>
                </span>
                <span>{{ formatEur(pricePerGram(oRow.oFilament) * 1000) }}/kg</span>
              </div>
            </template>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
    <v-empty-state v-else title="Sin bobinas" text="Ninguna bobina coincide con el filtro." />

    <FilamentDialog v-model="bDialog" :o-filament="oSelected" />
  </div>
</template>
