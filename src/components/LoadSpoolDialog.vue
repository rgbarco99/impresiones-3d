<script setup lang="ts">
/* Loading a spool into an AMS slot (or the auxiliary feed): the spool that was
   there goes back to storage, the new one takes the slot and an unopened
   spool becomes "En uso". Loading purges the nozzle, so those grams are taken
   off the spool that goes in: this is the only place where a slot changes.
   The slot can also be left empty: the spool comes out and nothing goes in. */
import { mdiClose, mdiTrayArrowDown } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import ColorSwatch from './ColorSwatch.vue'
import { useLookups } from '../composables/useLookups'
import { purgeOnLoadG, todayIso } from '../domain/calc'
import { FILAMENT_STATUS_ORDER } from '../domain/options'
import { createRecord, touch } from '../domain/records'
import type { AmsSlot, Filament, StockAdjustment } from '../domain/types'
import { formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const oProps = defineProps<{ sSlot?: AmsSlot }>()
const oDataStore = useDataStore()
const { mStock } = useLookups()

const SLOTS: AmsSlot[] = ['A1', 'A2', 'A3', 'A4', 'Auxiliar']
/** Chosen instead of a spool: the slot is left with none. */
const EMPTY_SLOT = 'vacia'
const sSlot = ref<AmsSlot>('A1')
const sFilamentId = ref('')
const fPurge = ref(0)
const bSaving = ref(false)

const aFilaments = computed(() => oDataStore.oData?.filaments ?? [])
const occupantOf = (sCandidate: AmsSlot) => aFilaments.value.find((oFilament) => oFilament.amsSlot === sCandidate && oFilament.status !== 'Agotado')
const oOccupant = computed(() => occupantOf(sSlot.value))

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  // The slot asked for, otherwise the first empty one, otherwise A1
  sSlot.value = oProps.sSlot ?? SLOTS.find((sCandidate) => !occupantOf(sCandidate)) ?? 'A1'
  sFilamentId.value = ''
  fPurge.value = purgeOnLoadG(oDataStore.oData?.settings)
})

const aItems = computed(() => [
  // Taking the spool out is a choice of its own, only where there is one to take out
  ...(oOccupant.value ? [{ value: EMPTY_SLOT, title: 'Dejar la ranura vacía', sColor: undefined, sSubtitle: `${oOccupant.value.name} vuelve a «Guardado»` }] : []),
  ...[...aFilaments.value]
    .filter((oFilament) => oFilament.status !== 'Agotado' && oFilament.amsSlot !== sSlot.value)
    .sort((oLeft, oRight) => FILAMENT_STATUS_ORDER[oLeft.status] - FILAMENT_STATUS_ORDER[oRight.status] || oLeft.name.localeCompare(oRight.name, 'es'))
    .map((oFilament) => ({
      value: oFilament.id,
      title: oFilament.name,
      sColor: oFilament.colorHex,
      sSubtitle: `${oFilament.status}${oFilament.amsSlot && oFilament.amsSlot !== 'Guardado' ? `, ahora en ${oFilament.amsSlot}` : ''}, quedan ${formatNumber(Math.round(mStock.value.get(oFilament.id)?.fRemainingG ?? 0))} g`,
    })),
])
const bEmptying = computed(() => sFilamentId.value === EMPTY_SLOT)
const oChosen = computed(() => aFilaments.value.find((oFilament) => oFilament.id === sFilamentId.value))
const fPurgeG = computed(() => Math.max(0, Number(fPurge.value) || 0))
const sSummary = computed(() => {
  if (bEmptying.value) return oOccupant.value ? `${oOccupant.value.name} sale de ${sSlot.value} y vuelve a «Guardado»; la ranura queda vacía.` : ''
  if (!oChosen.value) return ''
  let sText = `${oChosen.value.name} pasa a ${sSlot.value}`
  if (oChosen.value.status === 'Sin abrir') sText += ' y queda «En uso»'
  if (oOccupant.value) sText += `; ${oOccupant.value.name} vuelve a «Guardado»`
  if (fPurgeG.value > 0) sText += `. Se descuentan ${formatNumber(fPurgeG.value)} g de purga`
  return `${sText}.`
})

async function save() {
  const oNew = oChosen.value
  if (!oNew && !(bEmptying.value && oOccupant.value)) return
  bSaving.value = true
  try {
    if (oOccupant.value) await oDataStore.upsert('filaments', touch<Filament>({ ...oOccupant.value, amsSlot: 'Guardado' }))
    if (!oNew) {
      bOpen.value = false
      return
    }
    await oDataStore.upsert('filaments', touch<Filament>({ ...oNew, amsSlot: sSlot.value, status: oNew.status === 'Sin abrir' ? 'En uso' : oNew.status }))
    // The purge goes against the spool that goes in: it is what the nozzle pushes out
    if (fPurgeG.value > 0) {
      await oDataStore.upsert(
        'stock',
        createRecord<StockAdjustment>({
          filamentId: oNew.id,
          date: todayIso(),
          measuredG: 0,
          tareG: 0,
          spentG: fPurgeG.value,
          reason: 'Purga',
          notes: `Carga en ${sSlot.value}`,
        }),
      )
    }
    bOpen.value = false
  } finally {
    bSaving.value = false
  }
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="520">
    <v-card>
      <v-card-item :prepend-icon="mdiTrayArrowDown" title="Cargar bobina en el AMS">
        <template #append><v-btn :icon="mdiClose" variant="text" size="small" aria-label="Cerrar" @click="bOpen = false" /></template>
      </v-card-item>
      <v-card-text>
        <div class="text-body-2 text-medium-emphasis mb-2">Ranura</div>
        <div class="slots mb-4">
          <button v-for="sCandidate in SLOTS" :key="sCandidate" type="button" class="slot" :class="{ 'slot--active': sSlot === sCandidate }" @click="sSlot = sCandidate">
            <ColorSwatch :s-color="occupantOf(sCandidate)?.colorHex" :i-size="22" />
            <span class="slot__name">{{ sCandidate === 'Auxiliar' ? 'Aux.' : sCandidate }}</span>
            <span class="slot__spool">{{ occupantOf(sCandidate)?.color ?? 'Vacía' }}</span>
          </button>
        </div>
        <v-autocomplete v-model="sFilamentId" :items="aItems" label="Bobina que se carga" auto-select-first>
          <template #item="{ props: oItemProps, item }">
            <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle">
              <template #prepend><ColorSwatch :s-color="item.sColor" class="mr-3" /></template>
            </v-list-item>
          </template>
        </v-autocomplete>
        <v-text-field
          v-if="!bEmptying"
          v-model.number="fPurge"
          type="number"
          min="0"
          step="0.5"
          label="Purga de la carga (g)"
          density="compact"
          hint="Lo que sale por la boquilla al cambiar de filamento"
          persistent-hint
          class="mt-2"
          style="max-width: 240px"
        />
        <div v-if="sSummary" class="text-body-2 mt-3">{{ sSummary }}</div>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" :disabled="bEmptying ? !oOccupant : !oChosen" :loading="bSaving" @click="save">{{ bEmptying ? 'Vaciar' : 'Cargar' }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.slots {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}
.slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 4px 8px;
  border-radius: 10px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface-light));
  color: inherit;
  font: inherit;
  cursor: pointer;
  min-width: 0;
}
.slot:focus-visible,
.slot:hover {
  border-color: rgba(var(--v-theme-primary), 0.7);
  outline: none;
}
.slot--active {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: inset 0 0 0 1px rgb(var(--v-theme-primary));
}
.slot__name {
  font-weight: 600;
  font-size: 0.875rem;
}
.slot__spool {
  font-size: 0.6875rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
