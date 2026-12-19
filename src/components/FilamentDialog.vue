<script setup lang="ts">
import { useOpenGuard } from '../composables/useOpenGuard'
import {
  mdiBellOutline,
  mdiCartOutline,
  mdiClose,
  mdiContentCopy,
  mdiDelete,
  mdiNoteTextOutline,
  mdiScaleBalance,
  mdiTagOutline,
  mdiTune,
} from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import ColorSwatch from './ColorSwatch.vue'
import SpoolRing from './SpoolRing.vue'
import { useLookups } from '../composables/useLookups'
import { DEFAULT_ALERT_THRESHOLD_G, hasSpare, isWeighing, STOCK_LEVEL_COLOR, stockLevel, todayIso } from '../domain/calc'
import { lineColorOptions, normalizeName, type ColorOption } from '../domain/colors'
import { BRANDS, FILAMENT_STATUS_COLOR, FILAMENT_STATUSES, MATERIALS } from '../domain/options'
import { cloneRecord, createRecord, touch } from '../domain/records'
import type { Filament, FilamentStatus, StockAdjustment } from '../domain/types'
import { formatDate, formatEur, formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
const oProps = defineProps<{ oFilament: Filament | null }>()

const oDataStore = useDataStore()
const { mStock } = useLookups()
const { smAndDown, xs } = useDisplay()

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
/** Weighings and purges of this spool, newest first. */
const aMovements = computed(() =>
  (oDataStore.oData?.stock ?? [])
    .filter((oAdjustment) => oAdjustment.filamentId === oDraft.value.id)
    .sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date) || oRight.createdAt.localeCompare(oLeft.createdAt)),
)
const bLoaded = computed(() => !!oDraft.value.amsSlot && oDraft.value.amsSlot !== 'Guardado')
const fPricePerKg = computed(() => (oDraft.value.nominalWeightG > 0 ? (Number(oDraft.value.price) / oDraft.value.nominalWeightG) * 1000 : 0))
const fRemainingValue = computed(() =>
  oStock.value && oDraft.value.nominalWeightG > 0 ? (oStock.value.fRemainingG * Number(oDraft.value.price)) / oDraft.value.nominalWeightG : 0,
)
const statusColor = (sStatus: FilamentStatus) => FILAMENT_STATUS_COLOR[sStatus]
const sLevelColor = computed(() => {
  const oValues = oStock.value
  return oValues ? `rgb(var(--v-theme-${STOCK_LEVEL_COLOR[stockLevel(oDraft.value, oValues)]}))` : 'rgb(var(--v-theme-success))'
})

/* Bambu Lab colours of the chosen line; picking one fills the swatch */
const aColorOptions = computed<ColorOption[]>(() => lineColorOptions(oDraft.value.material))
const onColorPicked = (vValue: string | ColorOption | null) => {
  const sName = typeof vValue === 'string' ? vValue : (vValue?.title ?? '')
  oDraft.value.color = sName
  const oMatch = aColorOptions.value.find((oOption) => normalizeName(oOption.title) === normalizeName(sName))
  if (oMatch?.aHex[0]) oDraft.value.colorHex = oMatch.aHex[0].slice(0, 7)
}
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
  // An exhausted spool comes off the printer: the slot it held is free
  if (oFilament.status === 'Agotado') delete oFilament.amsSlot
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
  for (const oAdjustment of aMovements.value) await oDataStore.remove('stock', oAdjustment.id)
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
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="1180" :fullscreen="smAndDown" scrollable>
    <v-card class="editor">
      <!-- Header: spool, name and status -->
      <div class="editor__head">
        <SpoolRing :s-color="oDraft.colorHex" :f-ratio="oStock?.fRemainingPct ?? 1" :i-size="52" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">{{ bNew ? 'Nueva bobina' : `${oDraft.material}, ${oDraft.brand}` }}</div>
          <input v-model="oDraft.name" class="editor__title" placeholder="Nombre de la bobina" aria-label="Nombre de la bobina" />
        </div>
        <v-select
          v-model="oDraft.status"
          :items="FILAMENT_STATUSES"
          label="Estado"
          density="compact"
          class="editor__status"
          :base-color="statusColor(oDraft.status)"
          :color="statusColor(oDraft.status)"
        >
          <template #selection="{ item }"><span class="status-dot mr-2" :class="`bg-${statusColor(item)}`" />{{ item }}</template>
          <template #item="{ props: oItemProps, item }">
            <v-list-item v-bind="oItemProps">
              <template #prepend><span class="status-dot mr-3" :class="`bg-${statusColor(item)}`" /></template>
            </v-list-item>
          </template>
        </v-select>
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" class="editor__close" @click="bOpen = false" />
      </div>
      <v-divider />

      <v-card-text class="pa-0">
        <div class="editor__grid">
          <div class="editor__main">
            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiTagOutline" size="20" color="primary" />Producto</div>
              <v-row dense>
                <v-col cols="12" sm="3"><v-combobox v-model="oDraft.brand" :items="BRANDS" label="Marca" /></v-col>
                <v-col cols="12" sm="4"><v-combobox v-model="oDraft.material" :items="MATERIALS" label="Material" /></v-col>
                <v-col cols="8" sm="3">
                  <v-combobox
                    :model-value="oDraft.color"
                    :items="aColorOptions"
                    item-title="title"
                    item-value="title"
                    :return-object="false"
                    label="Color"
                    @update:model-value="onColorPicked"
                  >
                    <template #item="{ props: oItemProps, item }">
                      <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle">
                        <template #prepend><ColorSwatch :s-color="item.sSwatch" :i-size="20" class="mr-3" /></template>
                      </v-list-item>
                    </template>
                  </v-combobox>
                </v-col>
                <v-col cols="4" sm="2"><v-text-field v-model="oDraft.colorHex" type="color" label="Muestra" class="color-input" /></v-col>
              </v-row>
            </section>

            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiCartOutline" size="20" color="primary" />Compra</div>
              <v-row dense>
                <v-col cols="6" sm="3"><v-text-field v-model.number="oDraft.nominalWeightG" type="number" min="0" label="Peso nominal (g)" /></v-col>
                <v-col cols="6" sm="3">
                  <v-text-field
                    v-model.number="oDraft.price"
                    type="number"
                    min="0"
                    step="0.01"
                    label="Precio (€)"
                    :hint="`${formatEur(fPricePerKg)}/kg`"
                    persistent-hint
                  />
                </v-col>
                <v-col cols="6" sm="3"><v-text-field v-model="oDraft.purchaseDate" type="date" label="Fecha de compra" /></v-col>
                <v-col cols="6" sm="3">
                  <v-text-field v-model.number="oDraft.usedBeforeG" type="number" min="0" label="Gastado antes (g)" hint="Consumo sin registrar" persistent-hint />
                </v-col>
              </v-row>
            </section>

            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiBellOutline" size="20" color="primary" />Impresora y aviso</div>
              <v-row dense align="center">
                <v-col cols="12" sm="4">
                  <div class="slot-chip">
                    <v-chip size="small" :color="bLoaded ? 'primary' : 'pending'" :variant="bLoaded ? 'flat' : 'tonal'">
                      {{ bLoaded ? `En la impresora · ${oDraft.amsSlot}` : 'Guardada' }}
                    </v-chip>
                    <span class="text-caption text-medium-emphasis">La ranura se cambia al cargar la bobina</span>
                  </div>
                </v-col>
                <v-col cols="5" sm="3">
                  <v-switch v-model="oDraft.notify" color="primary" label="Notificar" hide-details inset />
                </v-col>
                <v-col cols="7" sm="5">
                  <v-text-field
                    v-model.number="oDraft.alertThresholdG"
                    type="number"
                    min="0"
                    :disabled="!oDraft.notify"
                    label="Avisar por debajo de (g)"
                    :placeholder="String(DEFAULT_ALERT_THRESHOLD_G)"
                  />
                </v-col>
              </v-row>
              <div class="text-caption text-medium-emphasis mt-2">El aviso solo aparece si no queda otra bobina igual sin abrir.</div>
            </section>

            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiTune" size="20" color="primary" />Calibración</div>
              <v-row dense>
                <v-col cols="6" sm="4"><v-text-field v-model.number="oDraft.kFactor" type="number" step="0.001" label="Factor K" /></v-col>
                <v-col cols="6" sm="4">
                  <v-text-field v-model.number="oDraft.flowRatio" type="number" step="0.001" label="Ratio de flujo" hint="Vacío = por defecto" persistent-hint />
                </v-col>
                <v-col cols="12" sm="4"><v-text-field v-model="oDraft.calibrationDate" type="date" label="Fecha de calibración" /></v-col>
              </v-row>
            </section>

            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiNoteTextOutline" size="20" color="primary" />Notas</div>
              <v-textarea v-model="oDraft.notes" label="Notas" rows="2" auto-grow />
            </section>
            <v-alert v-if="sError" type="error" variant="tonal" density="compact">{{ sError }}</v-alert>
          </div>

          <!-- Side panel: what is left and the scale -->
          <aside class="editor__side">
            <div class="editor__sticky">
              <div class="stock-dial">
                <SpoolRing :s-color="sLevelColor" :f-ratio="oStock?.fRemainingPct ?? 1" :i-size="xs ? 150 : 184" :b-hub="false" />
                <div class="stock-dial__text text-tabular">
                  <div class="stock-dial__grams">{{ formatNumber(Math.round(oStock?.fRemainingG ?? Number(oDraft.nominalWeightG) ?? 0)) }} g</div>
                  <div class="text-body-2 text-medium-emphasis">{{ Math.round((oStock?.fRemainingPct ?? 1) * 100) }} % restante</div>
                </div>
              </div>

              <template v-if="oStock">
                <div class="d-flex flex-wrap justify-center ga-1 mt-3">
                  <v-chip size="small" variant="tonal" :color="bHasSpare ? 'info' : 'pending'">{{ bHasSpare ? 'Con recambio' : 'Sin recambio' }}</v-chip>
                  <v-chip v-if="oStock.bEstimated" size="small" variant="outlined">Estimado</v-chip>
                </div>
                <div class="mt-4 text-tabular">
                  <div class="cost__line"><span class="flex-grow-1 text-medium-emphasis">Consumido</span><span>{{ formatNumber(Math.round(oStock.fConsumedG)) }} g</span></div>
                  <div class="cost__line"><span class="flex-grow-1 text-medium-emphasis">Impresiones</span><span>{{ oStock.iPrintCount }}</span></div>
                  <div v-if="oStock.fSpentG > 0" class="cost__line">
                    <span class="flex-grow-1 text-medium-emphasis">Purgas de carga</span><span>{{ formatNumber(Math.round(oStock.fSpentG)) }} g</span>
                  </div>
                  <div class="cost__line"><span class="flex-grow-1 text-medium-emphasis">Valor restante</span><span>{{ formatEur(fRemainingValue) }}</span></div>
                  <div v-if="oStock.oLastWeighing" class="cost__line">
                    <span class="flex-grow-1 text-medium-emphasis">Último pesaje</span><span>{{ formatDate(oStock.oLastWeighing.date) }}</span>
                  </div>
                </div>
                <div v-if="oStock.bEstimated" class="text-caption text-medium-emphasis mt-2">
                  Parte del consumo viene de repartos estimados entre varias bobinas. Un pesaje lo corrige.
                </div>

                <div class="form-section mt-4">
                  <div class="form-section__title"><v-icon :icon="mdiScaleBalance" size="20" color="primary" />Pesaje</div>
                  <v-row dense>
                    <v-col cols="12"><v-text-field v-model="oWeighing.date" type="date" label="Fecha del pesaje" density="compact" /></v-col>
                    <v-col cols="6"><v-text-field v-model.number="oWeighing.measuredG" type="number" min="0" label="Medido (g)" density="compact" /></v-col>
                    <v-col cols="6">
                      <v-text-field v-model.number="oWeighing.tareG" type="number" min="0" label="Tara (g)" density="compact" hint="Bobina vacía" persistent-hint />
                    </v-col>
                  </v-row>
                  <v-btn class="mt-3" :prepend-icon="mdiScaleBalance" color="primary" variant="tonal" block :disabled="oWeighing.measuredG === null" @click="addWeighing">
                    Guardar pesaje
                  </v-btn>
                  <div v-for="oAdjustment in aMovements" :key="oAdjustment.id" class="weighing">
                    <div class="flex-grow-1">
                      <template v-if="isWeighing(oAdjustment)">
                        <div class="text-body-2 font-weight-medium">{{ formatNumber(oAdjustment.measuredG - oAdjustment.tareG) }} g netos</div>
                        <div class="text-caption text-medium-emphasis">
                          {{ formatDate(oAdjustment.date) }}, medido {{ formatNumber(oAdjustment.measuredG) }} g y tara {{ formatNumber(oAdjustment.tareG) }} g
                        </div>
                      </template>
                      <template v-else>
                        <div class="text-body-2 font-weight-medium">−{{ formatNumber(oAdjustment.spentG ?? 0) }} g de purga</div>
                        <div class="text-caption text-medium-emphasis">{{ formatDate(oAdjustment.date) }}{{ oAdjustment.notes ? `, ${oAdjustment.notes}` : '' }}</div>
                      </template>
                    </div>
                    <v-btn
                      :icon="mdiDelete"
                      size="small"
                      variant="text"
                      :aria-label="isWeighing(oAdjustment) ? 'Eliminar pesaje' : 'Eliminar purga'"
                      @click="oDataStore.remove('stock', oAdjustment.id)"
                    />
                  </div>
                </div>
              </template>
              <div v-else class="text-body-2 text-medium-emphasis text-center mt-3">
                {{ formatEur(fPricePerKg) }}/kg. El stock se calcula al guardar la bobina.
              </div>
            </div>
          </aside>
        </div>
      </v-card-text>

      <v-divider />
      <v-card-actions class="editor__actions ga-2">
        <template v-if="!bNew">
          <template v-if="!bConfirmDelete">
            <v-tooltip :disabled="bCanDelete" text="Usada en impresiones: puede marcarse como Agotado" location="top">
              <template #activator="{ props: oTipProps }">
                <span v-bind="oTipProps">
                  <v-btn v-if="xs" :icon="mdiDelete" color="error" variant="text" aria-label="Eliminar" :disabled="!bCanDelete" @click="bConfirmDelete = true" />
                  <v-btn v-else :prepend-icon="mdiDelete" color="error" variant="text" :disabled="!bCanDelete" @click="bConfirmDelete = true">Eliminar</v-btn>
                </span>
              </template>
            </v-tooltip>
          </template>
          <v-btn v-else color="error" variant="flat" @click="remove">{{ xs ? 'Confirmar' : 'Confirmar eliminación' }}</v-btn>
          <v-btn v-if="xs" :icon="mdiContentCopy" variant="text" aria-label="Duplicar" @click="duplicate" />
          <v-btn v-else :prepend-icon="mdiContentCopy" variant="text" @click="duplicate">Duplicar</v-btn>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" min-width="120" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.stock-dial {
  position: relative;
  display: grid;
  place-items: center;
}
.stock-dial__text {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  text-align: center;
}
.stock-dial__grams {
  font-size: 1.75rem;
  font-weight: 600;
  line-height: 1.1;
}
.slot-chip {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 4px 0 8px;
}
.weighing {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 0 0;
  margin-top: 10px;
  border-top: 1px solid rgba(var(--v-border-color), 0.1);
}
.color-input :deep(input[type='color']) {
  padding: 4px 0;
  min-height: 0;
  height: 32px;
  cursor: pointer;
}
</style>
