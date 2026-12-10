<script setup lang="ts">
import { mdiBellOutline, mdiContentCopy, mdiDelete, mdiScaleBalance } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { useLookups } from '../composables/useLookups'
import { DEFAULT_ALERT_THRESHOLD_G, hasSpare, todayIso } from '../domain/calc'
import { AMS_SLOTS, BRANDS, FILAMENT_STATUSES, MATERIALS } from '../domain/options'
import { cloneRecord, createRecord, touch } from '../domain/records'
import type { Filament, StockAdjustment } from '../domain/types'
import { formatDate, formatEur, formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const oProps = defineProps<{ oFilament: Filament | null }>()

const oDataStore = useDataStore()
const { mStock } = useLookups()
const { smAndDown } = useDisplay()

type FilamentDraft = Omit<Filament, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Filament, 'id' | 'createdAt' | 'updatedAt'>>

const emptyFilament = (): FilamentDraft => ({
  name: '',
  brand: 'Bambu Lab',
  material: 'PLA Basic',
  color: '',
  colorHex: '#9E9E9E',
  status: 'Sin abrir',
  amsSlot: 'Guardado',
  nominalWeightG: 1000,
  price: 0,
  purchaseDate: todayIso(),
  usedBeforeG: 0,
  notify: false,
})

const oDraft = ref<FilamentDraft>(emptyFilament())
const bNew = computed(() => !oDraft.value.id)
const sError = ref('')

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  oDraft.value = oProps.oFilament ? cloneRecord(oProps.oFilament) : emptyFilament()
  sError.value = ''
  oWeighing.value = { date: todayIso(), measuredG: null, tareG: 0 }
  bConfirmDelete.value = false
})

/* ── Stock info for existing spools ─────────────────────────────────── */
const oStock = computed(() => (oDraft.value.id ? mStock.value.get(oDraft.value.id) : undefined))
const aWeighings = computed(() =>
  (oDataStore.oData?.stock ?? [])
    .filter((oAdjustment) => oAdjustment.filamentId === oDraft.value.id)
    .sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date)),
)
const bHasSpare = computed(() =>
  oDraft.value.id && oDataStore.oData ? hasSpare(oDraft.value as Filament, oDataStore.oData.filaments) : false,
)

/* ── Save / duplicate / delete ──────────────────────────────────────── */
const validate = (): boolean => {
  const oFilament = oDraft.value
  if (!oFilament.name.trim()) sError.value = 'Falta el nombre.'
  else if (!(oFilament.nominalWeightG > 0)) sError.value = 'El peso nominal debe ser mayor que 0.'
  else if (!(oFilament.price >= 0)) sError.value = 'El precio no puede ser negativo.'
  else sError.value = ''
  return sError.value === ''
}

/** Empty number inputs come back as '' from v-model.number: store them as absent. */
const OPTIONAL_NUMBERS = ['kFactor', 'flowRatio', 'alertThresholdG'] as const
const sanitize = (oFilament: FilamentDraft): FilamentDraft => {
  const oClean = { ...oFilament, usedBeforeG: Number(oFilament.usedBeforeG) || 0 }
  for (const sKey of OPTIONAL_NUMBERS) {
    const vValue = oClean[sKey] as unknown
    if (vValue === '' || vValue === null || Number.isNaN(vValue)) delete oClean[sKey]
  }
  for (const sKey of ['purchaseDate', 'calibrationDate', 'amsSlot', 'notes'] as const) {
    if (!oClean[sKey]) delete oClean[sKey]
  }
  return oClean
}

const save = async () => {
  if (!validate()) return
  const oFilament = sanitize(oDraft.value)
  const oRecord = bNew.value ? createRecord<Filament>(oFilament) : touch(oFilament as Filament)
  await oDataStore.upsert('filaments', oRecord)
  bOpen.value = false
}

/** New identical spool (bought again): same product, unopened and stored. */
const duplicate = async () => {
  if (!validate()) return
  const { id: _sId, createdAt: _sCreated, updatedAt: _sUpdated, ...oFields } = sanitize(oDraft.value)
  await oDataStore.upsert(
    'filaments',
    createRecord<Filament>({
      ...oFields,
      status: 'Sin abrir',
      amsSlot: 'Guardado',
      usedBeforeG: 0,
      purchaseDate: todayIso(),
      kFactor: undefined,
      flowRatio: undefined,
      calibrationDate: undefined,
    }),
  )
  bOpen.value = false
}

const bConfirmDelete = ref(false)
const bCanDelete = computed(() => (oStock.value?.iPrintCount ?? 0) === 0)
const remove = async () => {
  if (!oDraft.value.id || !bCanDelete.value) return
  for (const oAdjustment of aWeighings.value) await oDataStore.remove('stock', oAdjustment.id)
  await oDataStore.remove('filaments', oDraft.value.id)
  bOpen.value = false
}

/* ── Weighing (stock adjustment) ────────────────────────────────────── */
const oWeighing = ref<{ date: string; measuredG: number | null; tareG: number }>({ date: todayIso(), measuredG: null, tareG: 0 })
const addWeighing = async () => {
  const oValues = oWeighing.value
  if (!oDraft.value.id || oValues.measuredG === null || !(oValues.measuredG >= 0)) return
  await oDataStore.upsert(
    'stock',
    createRecord<StockAdjustment>({
      filamentId: oDraft.value.id,
      date: oValues.date || todayIso(),
      measuredG: oValues.measuredG,
      tareG: oValues.tareG || 0,
    }),
  )
  oWeighing.value = { date: todayIso(), measuredG: null, tareG: oValues.tareG }
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="760" :fullscreen="smAndDown" scrollable>
    <v-card :title="bNew ? 'Nueva bobina' : oDraft.name || 'Bobina'">
      <v-card-text>
        <v-row dense>
          <v-col cols="12" sm="8"><v-text-field v-model="oDraft.name" label="Nombre" /></v-col>
          <v-col cols="12" sm="4"><v-combobox v-model="oDraft.brand" :items="BRANDS" label="Marca" /></v-col>
          <v-col cols="12" sm="4"><v-combobox v-model="oDraft.material" :items="MATERIALS" label="Material" /></v-col>
          <v-col cols="9" sm="5"><v-text-field v-model="oDraft.color" label="Color" /></v-col>
          <v-col cols="3" sm="3">
            <v-text-field v-model="oDraft.colorHex" type="color" label="Muestra" />
          </v-col>
          <v-col cols="6" sm="4"><v-select v-model="oDraft.status" :items="FILAMENT_STATUSES" label="Estado" /></v-col>
          <v-col cols="6" sm="4"><v-select v-model="oDraft.amsSlot" :items="AMS_SLOTS" label="Ranura AMS" clearable /></v-col>
          <v-col cols="12" sm="4"><v-text-field v-model="oDraft.purchaseDate" type="date" label="Fecha de compra" /></v-col>
          <v-col cols="6" sm="4"><v-text-field v-model.number="oDraft.nominalWeightG" type="number" min="0" label="Peso nominal (g)" /></v-col>
          <v-col cols="6" sm="4"><v-text-field v-model.number="oDraft.price" type="number" min="0" step="0.01" label="Precio (€)" /></v-col>
          <v-col cols="12" sm="4">
            <v-text-field v-model.number="oDraft.usedBeforeG" type="number" min="0" label="Gastado antes (g)" hint="Consumo previo no registrado" persistent-hint />
          </v-col>
        </v-row>

        <div class="text-subtitle-2 mt-5 mb-2">Calibración</div>
        <v-row dense>
          <v-col cols="6" sm="4"><v-text-field v-model.number="oDraft.kFactor" type="number" step="0.001" label="Factor K" /></v-col>
          <v-col cols="6" sm="4"><v-text-field v-model.number="oDraft.flowRatio" type="number" step="0.001" label="Ratio de flujo" hint="Vacío = por defecto" persistent-hint /></v-col>
          <v-col cols="12" sm="4"><v-text-field v-model="oDraft.calibrationDate" type="date" label="Fecha de calibración" /></v-col>
        </v-row>

        <div class="text-subtitle-2 mt-5 mb-1">Aviso de poco filamento</div>
        <v-row dense align="center">
          <v-col cols="12" sm="6">
            <v-switch v-model="oDraft.notify" color="primary" :prepend-icon="mdiBellOutline" label="Notificar" hide-details inset />
          </v-col>
          <v-col cols="12" sm="6">
            <v-text-field
              v-model.number="oDraft.alertThresholdG"
              type="number"
              min="0"
              :disabled="!oDraft.notify"
              label="Umbral (g)"
              :placeholder="String(DEFAULT_ALERT_THRESHOLD_G)"
              hint="Solo avisa si no hay bobina de recambio sin abrir"
              persistent-hint
            />
          </v-col>
        </v-row>

        <v-textarea v-model="oDraft.notes" label="Notas" rows="2" auto-grow class="mt-4" />

        <!-- Stock (existing spools only) -->
        <template v-if="oStock">
          <v-divider class="my-5" />
          <div class="d-flex align-center flex-wrap ga-2 mb-2">
            <div class="text-subtitle-2">Stock</div>
            <v-chip size="small" variant="tonal" :color="bHasSpare ? 'success' : undefined">
              {{ bHasSpare ? 'Con recambio' : 'Sin recambio' }}
            </v-chip>
          </div>
          <div class="text-body-2 mb-1 text-tabular">
            Restante: <strong>{{ formatNumber(Math.round(oStock.fRemainingG)) }} g</strong>
            ({{ Math.round(oStock.fRemainingPct * 100) }} %) · consumido {{ formatNumber(Math.round(oStock.fConsumedG)) }} g
            en {{ oStock.iPrintCount }} impresiones
            <template v-if="oStock.oLastWeighing"> desde el pesaje del {{ formatDate(oStock.oLastWeighing.date) }}</template>.
            Valor restante: {{ formatEur(oDraft.nominalWeightG > 0 ? (oStock.fRemainingG * oDraft.price) / oDraft.nominalWeightG : 0) }}.
          </div>
          <v-alert v-if="oStock.bEstimated" type="info" variant="tonal" density="compact" class="my-2">
            Parte del consumo procede de repartos estimados (impresiones migradas con varias bobinas). Un pesaje lo corrige.
          </v-alert>

          <v-row dense align="center" class="mt-2">
            <v-col cols="12" sm="4"><v-text-field v-model="oWeighing.date" type="date" label="Fecha del pesaje" /></v-col>
            <v-col cols="6" sm="3"><v-text-field v-model.number="oWeighing.measuredG" type="number" min="0" label="Peso medido (g)" /></v-col>
            <v-col cols="6" sm="3"><v-text-field v-model.number="oWeighing.tareG" type="number" min="0" label="Tara (g)" hint="Bobina vacía" persistent-hint /></v-col>
            <v-col cols="12" sm="2">
              <v-btn :prepend-icon="mdiScaleBalance" variant="tonal" block :disabled="oWeighing.measuredG === null" @click="addWeighing">Pesaje</v-btn>
            </v-col>
          </v-row>
          <v-list v-if="aWeighings.length" density="compact" class="mt-1">
            <v-list-item
              v-for="oAdjustment in aWeighings"
              :key="oAdjustment.id"
              :title="`${formatNumber(oAdjustment.measuredG - oAdjustment.tareG)} g netos`"
              :subtitle="`${formatDate(oAdjustment.date)} · medido ${formatNumber(oAdjustment.measuredG)} g, tara ${formatNumber(oAdjustment.tareG)} g`"
            >
              <template #append>
                <v-btn :icon="mdiDelete" size="small" variant="text" aria-label="Eliminar pesaje" @click="oDataStore.remove('stock', oAdjustment.id)" />
              </template>
            </v-list-item>
          </v-list>
        </template>

        <v-alert v-if="sError" type="error" variant="tonal" density="compact" class="mt-4">{{ sError }}</v-alert>
      </v-card-text>

      <v-divider />
      <v-card-actions class="flex-wrap ga-1">
        <template v-if="!bNew">
          <v-btn v-if="!bConfirmDelete" :prepend-icon="mdiDelete" color="error" variant="text" :disabled="!bCanDelete" @click="bConfirmDelete = true">
            Eliminar
          </v-btn>
          <v-btn v-else color="error" variant="tonal" @click="remove">Confirmar eliminación</v-btn>
          <v-btn :prepend-icon="mdiContentCopy" variant="text" @click="duplicate">Duplicar</v-btn>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" @click="save">Guardar</v-btn>
      </v-card-actions>
      <div v-if="!bNew && !bCanDelete" class="text-caption text-medium-emphasis px-4 pb-3">
        Bobina usada en impresiones: no se puede eliminar; puede marcarse como Agotado.
      </div>
    </v-card>
  </v-dialog>
</template>
