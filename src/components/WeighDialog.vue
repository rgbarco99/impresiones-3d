<script setup lang="ts">
/* Quick weighing of a spool on the scale: from this date the remaining grams
   are the net weight minus later consumption. */
import { mdiClose, mdiScaleBalance } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import ColorSwatch from './ColorSwatch.vue'
import { useLookups } from '../composables/useLookups'
import { todayIso } from '../domain/calc'
import { FILAMENT_STATUS_ORDER } from '../domain/options'
import { createRecord } from '../domain/records'
import type { StockAdjustment } from '../domain/types'
import { formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const oProps = defineProps<{ sFilamentId?: string }>()

const oDataStore = useDataStore()
const { mStock, filamentLabel } = useLookups()

const sFilamentId = ref('')
const sDate = ref(todayIso())
const fMeasured = ref<number | null>(null)
const fTare = ref(0)
const bSaving = ref(false)

/* Last tare used on any spool: the same scale and spool type are the usual case */
const fLastTare = computed(() => [...(oDataStore.oData?.stock ?? [])].sort((oLeft, oRight) => oRight.createdAt.localeCompare(oLeft.createdAt))[0]?.tareG ?? 0)

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  sFilamentId.value = oProps.sFilamentId ?? ''
  sDate.value = todayIso()
  fMeasured.value = null
  fTare.value = fLastTare.value
})

const aItems = computed(() =>
  [...(oDataStore.oData?.filaments ?? [])]
    .filter((oFilament) => oFilament.status !== 'Agotado')
    .sort((oLeft, oRight) => FILAMENT_STATUS_ORDER[oLeft.status] - FILAMENT_STATUS_ORDER[oRight.status] || oLeft.name.localeCompare(oRight.name, 'es'))
    .map((oFilament) => ({
      value: oFilament.id,
      title: filamentLabel(oFilament),
      sColor: oFilament.colorHex,
      sSubtitle: `${oFilament.status}, calculado: ${formatNumber(Math.round(mStock.value.get(oFilament.id)?.fRemainingG ?? 0))} g`,
    })),
)
const fCalculated = computed(() => mStock.value.get(sFilamentId.value)?.fRemainingG ?? null)
const fNet = computed(() => (fMeasured.value === null || !(fMeasured.value >= 0) ? null : Math.max(0, fMeasured.value - (fTare.value || 0))))
const sDifference = computed(() => {
  if (fNet.value === null || fCalculated.value === null) return ''
  const fDelta = Math.round(fNet.value - fCalculated.value)
  if (fDelta === 0) return 'Coincide con lo calculado.'
  return `${formatNumber(Math.abs(fDelta))} g ${fDelta > 0 ? 'más' : 'menos'} de lo calculado (${formatNumber(Math.round(fCalculated.value))} g).`
})

async function save() {
  if (!sFilamentId.value || fMeasured.value === null || !(fMeasured.value >= 0)) return
  bSaving.value = true
  try {
    await oDataStore.upsert(
      'stock',
      createRecord<StockAdjustment>({ filamentId: sFilamentId.value, date: sDate.value, measuredG: fMeasured.value, tareG: fTare.value || 0 }),
    )
    bOpen.value = false
  } finally {
    bSaving.value = false
  }
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="480">
    <v-card>
      <v-card-item :prepend-icon="mdiScaleBalance" title="Pesar bobina">
        <template #append><v-btn :icon="mdiClose" variant="text" size="small" aria-label="Cerrar" @click="bOpen = false" /></template>
      </v-card-item>
      <v-card-text>
        <v-autocomplete v-model="sFilamentId" :items="aItems" label="Bobina" class="mb-3" auto-select-first>
          <template #item="{ props: oItemProps, item }">
            <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle">
              <template #prepend><ColorSwatch :s-color="item.sColor" class="mr-3" /></template>
            </v-list-item>
          </template>
        </v-autocomplete>
        <v-row dense>
          <v-col cols="12"><v-text-field v-model="sDate" type="date" label="Fecha del pesaje" /></v-col>
          <v-col cols="6"><v-text-field v-model.number="fMeasured" type="number" min="0" label="Medido (g)" autofocus /></v-col>
          <v-col cols="6"><v-text-field v-model.number="fTare" type="number" min="0" label="Tara (g)" hint="Bobina vacía" persistent-hint /></v-col>
        </v-row>
        <div v-if="fNet !== null" class="text-body-2 mt-3 text-tabular">
          <strong>{{ formatNumber(Math.round(fNet)) }} g netos.</strong> {{ sDifference }}
        </div>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" :disabled="!sFilamentId || fNet === null" :loading="bSaving" @click="save">Guardar pesaje</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
