<script setup lang="ts">
/* What one AMS slot holds right now: a viewer, never an editor. Nothing here
   changes the spool; loading another one and weighing go through their own
   dialogs, and the full record opens on request. */
import { mdiClose, mdiPencilOutline, mdiScaleBalance, mdiTrayArrowDown } from '@mdi/js'
import { computed } from 'vue'
import ColorSwatch from './ColorSwatch.vue'
import SpoolRing from './SpoolRing.vue'
import { useLookups } from '../composables/useLookups'
import { loadSpool, runQuick } from '../composables/useQuickActions'
import { hasSpare, pricePerGram, STOCK_LEVEL_COLOR, stockLevel } from '../domain/calc'
import { FILAMENT_STATUS_COLOR } from '../domain/options'
import type { AmsSlot, Filament } from '../domain/types'
import { formatDate, formatEur, formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const oProps = defineProps<{ sSlot: AmsSlot; oFilament: Filament | null }>()
const oEmit = defineEmits<{ open: [Filament] }>()

const oDataStore = useDataStore()
const { mStock } = useLookups()

const sTitle = computed(() => (oProps.sSlot === 'Auxiliar' ? 'Boquilla auxiliar' : `Ranura ${oProps.sSlot}`))
const oStock = computed(() => (oProps.oFilament ? mStock.value.get(oProps.oFilament.id) : undefined))
const sLevelColor = computed(() => {
  const oFilament = oProps.oFilament
  return oFilament && oStock.value ? STOCK_LEVEL_COLOR[stockLevel(oFilament, oStock.value)] : 'pending'
})
const fValue = computed(() => (oProps.oFilament && oStock.value ? oStock.value.fRemainingG * pricePerGram(oProps.oFilament) : 0))
const bSpare = computed(() =>
  oProps.oFilament && oDataStore.oData ? hasSpare(oProps.oFilament, oDataStore.oData.filaments) : false,
)

const load = () => {
  bOpen.value = false
  loadSpool(oProps.sSlot)
}
const weigh = () => {
  if (!oProps.oFilament) return
  bOpen.value = false
  runQuick('weigh', oProps.oFilament.id)
}
const openRecord = () => {
  if (!oProps.oFilament) return
  bOpen.value = false
  oEmit('open', oProps.oFilament)
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="440">
    <v-card>
      <v-card-item :title="sTitle">
        <template #subtitle>{{ oFilament ? `${oFilament.material}, ${oFilament.brand}` : 'Sin bobina cargada' }}</template>
        <template #append><v-btn :icon="mdiClose" variant="text" size="small" aria-label="Cerrar" @click="bOpen = false" /></template>
      </v-card-item>

      <v-card-text v-if="oFilament" class="pt-0">
        <div class="spool">
          <SpoolRing :s-color="oFilament.colorHex" :f-ratio="oStock?.fRemainingPct ?? 0" :i-size="96" />
          <div class="min-w-0">
            <div class="text-subtitle-1 font-weight-bold">{{ oFilament.name }}</div>
            <div class="d-flex align-center ga-2 mt-1">
              <ColorSwatch :s-color="oFilament.colorHex" :i-size="18" />
              <span class="text-body-2 text-medium-emphasis">{{ oFilament.color }}</span>
            </div>
            <div class="d-flex flex-wrap ga-1 mt-2">
              <v-chip size="x-small" variant="tonal" :color="FILAMENT_STATUS_COLOR[oFilament.status]">{{ oFilament.status }}</v-chip>
              <v-chip v-if="bSpare" size="x-small" variant="tonal" color="info">Con recambio</v-chip>
              <v-chip v-if="oStock?.bEstimated" size="x-small" variant="outlined">Estimado</v-chip>
            </div>
          </div>
        </div>

        <div class="mt-4 text-tabular">
          <div class="cost__line">
            <span class="flex-grow-1 text-medium-emphasis">Queda</span>
            <span :class="`text-${sLevelColor}`">
              {{ formatNumber(Math.round(oStock?.fRemainingG ?? 0)) }} g
              <span class="text-medium-emphasis">({{ Math.round((oStock?.fRemainingPct ?? 0) * 100) }} %)</span>
            </span>
          </div>
          <div class="cost__line"><span class="flex-grow-1 text-medium-emphasis">Valor restante</span><span>{{ formatEur(fValue) }}</span></div>
          <div class="cost__line"><span class="flex-grow-1 text-medium-emphasis">Consumido</span><span>{{ formatNumber(Math.round(oStock?.fConsumedG ?? 0)) }} g</span></div>
          <div v-if="(oStock?.fSpentG ?? 0) > 0" class="cost__line">
            <span class="flex-grow-1 text-medium-emphasis">Purgas de carga</span><span>{{ formatNumber(Math.round(oStock?.fSpentG ?? 0)) }} g</span>
          </div>
          <div v-if="oStock?.oLastWeighing" class="cost__line">
            <span class="flex-grow-1 text-medium-emphasis">Último pesaje</span><span>{{ formatDate(oStock.oLastWeighing.date) }}</span>
          </div>
        </div>
      </v-card-text>

      <v-card-text v-else class="text-body-2 text-medium-emphasis pt-0">
        La ranura está vacía. «Cargar bobina» registra cuál entra y descuenta la purga del cambio.
      </v-card-text>

      <v-card-actions class="ga-2">
        <v-btn v-if="oFilament" :prepend-icon="mdiScaleBalance" variant="text" @click="weigh">Pesar</v-btn>
        <v-btn v-if="oFilament" :prepend-icon="mdiPencilOutline" variant="text" @click="openRecord">Ficha</v-btn>
        <v-spacer />
        <v-btn :prepend-icon="mdiTrayArrowDown" color="primary" variant="flat" @click="load">
          {{ oFilament ? 'Cambiar bobina' : 'Cargar bobina' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.spool {
  display: flex;
  align-items: center;
  gap: 16px;
}
</style>
