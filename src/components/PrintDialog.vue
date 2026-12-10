<script setup lang="ts">
import { mdiContentCopy, mdiDelete, mdiDivision, mdiOpenInNew, mdiPlus, mdiRefresh } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import ColorSwatch from './ColorSwatch.vue'
import { useLookups } from '../composables/useLookups'
import { isClosed, printCosts, todayIso, withFrozenRates } from '../domain/calc'
import { FAILURE_CAUSES, PRINT_STATUSES } from '../domain/options'
import { cloneRecord, createRecord, touch } from '../domain/records'
import type { Print } from '../domain/types'
import { formatDate, formatEur, formatNumber, formatRate } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const oProps = defineProps<{ oPrint: Print | null }>()

const oDataStore = useDataStore()
const { mFilaments, mStock, filamentLabel } = useLookups()
const { smAndDown } = useDisplay()

type PrintDraft = Omit<Print, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Print, 'id' | 'createdAt' | 'updatedAt'>>

const emptyPrint = (): PrintDraft => ({
  icon: '',
  title: '',
  date: todayIso(),
  status: 'En curso',
  units: 1,
  minutes: 0,
  usage: [],
  colors: [],
})

const oDraft = ref<PrintDraft>(emptyPrint())
const bNew = computed(() => !oDraft.value.id)
const sError = ref('')
const bConfirmDelete = ref(false)

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  oDraft.value = oProps.oPrint ? cloneRecord(oProps.oPrint) : emptyPrint()
  oDraft.value.colors ??= []
  sError.value = ''
  bConfirmDelete.value = false
})

const bFailed = computed(() => oDraft.value.status === 'Fallida' || oDraft.value.status === 'Cancelada')
const fSlicedGrams = computed(() => (Number(oDraft.value.modelG) || 0) + (Number(oDraft.value.purgeG) || 0))
const fUsageGrams = computed(() => oDraft.value.usage.reduce((fSum, oUsage) => fSum + (Number(oUsage.grams) || 0), 0))
const bUsageMismatch = computed(
  () => oDraft.value.usage.length > 0 && fSlicedGrams.value > 0 && Math.abs(fUsageGrams.value - fSlicedGrams.value) > 0.05,
)
const sDuration = computed(() => {
  const iMinutes = Math.round(Number(oDraft.value.minutes) || 0)
  return `${Math.floor(iMinutes / 60)} h ${String(iMinutes % 60).padStart(2, '0')} min`
})

/* Spools offered in the picker: usable ones first, exhausted ones last */
const aFilamentItems = computed(() =>
  [...(oDataStore.oData?.filaments ?? [])]
    .sort((oLeft, oRight) => Number(oLeft.status === 'Agotado') - Number(oRight.status === 'Agotado') || oLeft.name.localeCompare(oRight.name, 'es'))
    .map((oFilament) => ({
      value: oFilament.id,
      title: filamentLabel(oFilament),
      sColor: oFilament.colorHex,
      sSubtitle: `${oFilament.material} · ${oFilament.status} · ${formatNumber(Math.round(mStock.value.get(oFilament.id)?.fRemainingG ?? 0))} g`,
    })),
)

const aColorItems = computed(() => [...new Set((oDataStore.oData?.prints ?? []).flatMap((oPrint) => oPrint.colors ?? []))].sort())

const addUsage = () => oDraft.value.usage.push({ filamentId: '', grams: oDraft.value.usage.length === 0 ? fSlicedGrams.value : 0 })
const removeUsage = (iIndex: number) => oDraft.value.usage.splice(iIndex, 1)

/** Splits model + purge equally among the chosen spools (what Notion assumed); marks it as estimated. */
const splitEqually = () => {
  const aUsage = oDraft.value.usage
  if (aUsage.length === 0 || fSlicedGrams.value <= 0) return
  const fShare = Math.round((fSlicedGrams.value / aUsage.length) * 100) / 100
  aUsage.forEach((oUsage) => (oUsage.grams = fShare))
  oDraft.value.usageEstimated = aUsage.length > 1
}

/* Live costs with the draft as it is */
const oCosts = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return null
  return printCosts(sanitize(oDraft.value) as Print, oData, mFilaments.value)
})

const recalculate = () => {
  delete oDraft.value.rates
}

/** Normalizes form values: '' from empty number inputs → absent, rows without spool dropped. */
function sanitize(oPrint: PrintDraft): PrintDraft {
  const oClean: PrintDraft = {
    ...oPrint,
    units: Math.max(1, Math.round(Number(oPrint.units) || 1)),
    minutes: Number(oPrint.minutes) || 0,
    usage: oPrint.usage.filter((oUsage) => oUsage.filamentId).map((oUsage) => ({ ...oUsage, grams: Number(oUsage.grams) || 0 })),
  }
  for (const sKey of ['modelG', 'purgeG', 'completedPct'] as const) {
    const vValue = oClean[sKey] as unknown
    if (vValue === '' || vValue === null || vValue === undefined || Number.isNaN(Number(vValue))) delete oClean[sKey]
    else oClean[sKey] = Number(vValue)
  }
  if (oClean.status !== 'Fallida' && oClean.status !== 'Cancelada') {
    delete oClean.completedPct
    delete oClean.failureCause
  }
  for (const sKey of ['icon', 'modelUrl', 'notes', 'failureCause'] as const) if (!oClean[sKey]) delete oClean[sKey]
  if (!oClean.usageEstimated) delete oClean.usageEstimated
  // Re-opened prints lose their frozen rates; they are frozen again when closed
  if (!isClosed(oClean)) delete oClean.rates
  return oClean
}

const save = async () => {
  const oData = oDataStore.oData
  if (!oData) return
  const oClean = sanitize(oDraft.value)
  if (!oClean.title.trim()) return void (sError.value = 'Falta el nombre de la impresión.')
  if (!oClean.date) return void (sError.value = 'Falta la fecha.')
  if (oClean.completedPct !== undefined && (oClean.completedPct < 0 || oClean.completedPct > 100))
    return void (sError.value = 'El % completado debe estar entre 0 y 100.')
  const oRecord = bNew.value ? createRecord<Print>(oClean) : touch(oClean as Print)
  await oDataStore.upsert('prints', withFrozenRates(oRecord, oData))
  bOpen.value = false
}

/** Same job again: new record, in progress today, current rates. */
const repeat = () => {
  const { id: _sId, createdAt: _sCreated, updatedAt: _sUpdated, rates: _oRates, ...oFields } = sanitize(oDraft.value)
  oDraft.value = { ...oFields, status: 'En curso', date: todayIso(), failureCause: undefined, completedPct: undefined }
}

const remove = async () => {
  if (!oDraft.value.id) return
  await oDataStore.remove('prints', oDraft.value.id)
  bOpen.value = false
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="880" :fullscreen="smAndDown" scrollable>
    <v-card :title="bNew ? 'Nueva impresión' : `${oDraft.icon ? oDraft.icon + ' ' : ''}${oDraft.title}`">
      <v-card-text>
        <v-row dense>
          <v-col cols="3" sm="2"><v-text-field v-model="oDraft.icon" label="Icono" maxlength="4" /></v-col>
          <v-col cols="9" sm="10"><v-text-field v-model="oDraft.title" label="Impresión" /></v-col>
          <v-col cols="6" sm="4"><v-text-field v-model="oDraft.date" type="date" label="Fecha" /></v-col>
          <v-col cols="6" sm="4"><v-select v-model="oDraft.status" :items="PRINT_STATUSES" label="Estado" /></v-col>
          <v-col cols="6" sm="2"><v-text-field v-model.number="oDraft.units" type="number" min="1" label="Uds" /></v-col>
          <v-col cols="6" sm="2">
            <v-text-field v-model.number="oDraft.minutes" type="number" min="0" label="Minutos" :hint="sDuration" persistent-hint />
          </v-col>
          <template v-if="bFailed">
            <v-col cols="12" sm="8"><v-select v-model="oDraft.failureCause" :items="FAILURE_CAUSES" label="Causa del fallo" clearable /></v-col>
            <v-col cols="12" sm="4">
              <v-text-field
                v-model.number="oDraft.completedPct"
                type="number"
                min="0"
                max="100"
                label="% completado"
                hint="Vacío = 100 %: cuenta el corte completo"
                persistent-hint
              />
            </v-col>
          </template>
        </v-row>

        <div class="text-subtitle-2 mt-5 mb-2">Resultado del corte</div>
        <v-row dense>
          <v-col cols="6" sm="4"><v-text-field v-model.number="oDraft.modelG" type="number" min="0" step="0.01" label="Modelo + soporte (g)" /></v-col>
          <v-col cols="6" sm="4"><v-text-field v-model.number="oDraft.purgeG" type="number" min="0" step="0.01" label="Expulsado + torre (g)" /></v-col>
          <v-col cols="12" sm="4" class="d-flex align-center text-body-2 text-tabular">
            Total: {{ formatNumber(fSlicedGrams) }} g
            <template v-if="oCosts && fSlicedGrams > 0"> · purga {{ Math.round(oCosts.fPurgePct * 100) }} %</template>
          </v-col>
        </v-row>

        <div class="d-flex align-center flex-wrap ga-2 mt-5 mb-2">
          <div class="text-subtitle-2">Bobinas usadas</div>
          <v-chip v-if="oDraft.usageEstimated" size="x-small" variant="tonal" color="info">Reparto estimado</v-chip>
          <v-spacer />
          <v-btn size="small" variant="text" :prepend-icon="mdiDivision" :disabled="oDraft.usage.length === 0 || fSlicedGrams <= 0" @click="splitEqually">
            Repartir a partes iguales
          </v-btn>
          <v-btn size="small" variant="tonal" :prepend-icon="mdiPlus" @click="addUsage">Bobina</v-btn>
        </div>
        <v-row v-for="(oUsage, iIndex) in oDraft.usage" :key="iIndex" dense align="center">
          <v-col cols="12" sm="8">
            <v-autocomplete v-model="oUsage.filamentId" :items="aFilamentItems" label="Bobina" density="comfortable">
              <template #selection="{ item }">
                <ColorSwatch :s-color="item.sColor" :i-size="14" class="mr-2" />{{ item.title }}
              </template>
              <template #item="{ props: oItemProps, item }">
                <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle">
                  <template #prepend><ColorSwatch :s-color="item.sColor" :i-size="18" class="mr-3" /></template>
                </v-list-item>
              </template>
            </v-autocomplete>
          </v-col>
          <v-col cols="9" sm="3">
            <v-text-field v-model.number="oUsage.grams" type="number" min="0" step="0.01" label="Gramos" @update:model-value="oDraft.usageEstimated = false" />
          </v-col>
          <v-col cols="3" sm="1" class="text-right">
            <v-btn :icon="mdiDelete" variant="text" size="small" aria-label="Quitar bobina" @click="removeUsage(iIndex)" />
          </v-col>
        </v-row>
        <div v-if="oDraft.usage.length === 0" class="text-body-2 text-medium-emphasis">
          Sin bobinas asignadas: el coste de filamento será 0.
        </div>
        <div v-if="bUsageMismatch" class="text-caption text-warning mt-1">
          Las bobinas suman {{ formatNumber(fUsageGrams) }} g y el corte {{ formatNumber(fSlicedGrams) }} g.
        </div>

        <div class="text-subtitle-2 mt-5 mb-2">Más datos</div>
        <v-row dense>
          <v-col cols="12" sm="7">
            <v-text-field v-model="oDraft.modelUrl" label="Enlace del modelo" type="url">
              <template v-if="oDraft.modelUrl" #append-inner>
                <v-btn :icon="mdiOpenInNew" size="x-small" variant="text" :href="oDraft.modelUrl" target="_blank" aria-label="Abrir enlace" />
              </template>
            </v-text-field>
          </v-col>
          <v-col cols="12" sm="5">
            <v-combobox v-model="oDraft.colors" :items="aColorItems" label="Colores" multiple chips closable-chips />
          </v-col>
        </v-row>
        <v-textarea v-model="oDraft.notes" label="Notas" rows="3" auto-grow class="mt-2" />

        <!-- Costs -->
        <v-sheet v-if="oCosts" border rounded="lg" class="pa-4 mt-4">
          <v-row dense class="text-tabular">
            <v-col cols="6" sm="3">
              <div class="text-caption text-medium-emphasis">Coste total</div>
              <div class="text-h6">{{ formatEur(oCosts.fTotal) }}</div>
              <div class="text-caption">{{ formatEur(oCosts.fPerUnit) }} por ud</div>
            </v-col>
            <v-col cols="6" sm="3">
              <div class="text-caption text-medium-emphasis">Filamento</div>
              <div class="text-subtitle-1">{{ formatEur(oCosts.fFilament) }}</div>
              <div class="text-caption">{{ formatNumber(Math.round(oCosts.fGrams * 100) / 100) }} g</div>
            </v-col>
            <v-col cols="6" sm="3">
              <div class="text-caption text-medium-emphasis">Luz</div>
              <div class="text-subtitle-1">{{ formatEur(oCosts.fElectricity) }}</div>
              <div class="text-caption">{{ formatNumber(Math.round(oCosts.fHours * 100) / 100) }} h</div>
            </v-col>
            <v-col cols="6" sm="3">
              <div class="text-caption text-medium-emphasis">Amortización</div>
              <div class="text-subtitle-1">{{ formatEur(oCosts.fAmortization) }}</div>
              <div class="text-caption">{{ formatRate(oCosts.oRates.amortEurPerHour) }}/h</div>
            </v-col>
          </v-row>
          <div class="d-flex align-center flex-wrap ga-2 mt-3 text-caption text-medium-emphasis">
            <span v-if="oCosts.bFrozen">
              Tarifas congeladas: {{ formatRate(oCosts.oRates.eurPerKwh) }}/kWh · {{ formatRate(oCosts.oRates.amortEurPerHour) }}/h.
            </span>
            <span v-else>Tarifas vigentes; se congelan al cerrar la impresión (OK, Fallida o Cancelada).</span>
            <v-btn v-if="oCosts.bFrozen" size="x-small" variant="text" :prepend-icon="mdiRefresh" @click="recalculate">
              Recalcular con los ajustes actuales
            </v-btn>
          </div>
          <div v-if="oCosts.aMissingFilamentIds.length" class="text-caption text-warning mt-1">
            Alguna bobina asignada ya no existe: su coste no se incluye.
          </div>
        </v-sheet>

        <div v-if="!bNew && oDraft.createdAt" class="text-caption text-medium-emphasis mt-3">
          Creada el {{ formatDate(oDraft.createdAt) }}<template v-if="oDraft.updatedAt"> · modificada el {{ formatDate(oDraft.updatedAt) }}</template>
        </div>
        <v-alert v-if="sError" type="error" variant="tonal" density="compact" class="mt-4">{{ sError }}</v-alert>
      </v-card-text>

      <v-divider />
      <v-card-actions class="flex-wrap ga-1">
        <template v-if="!bNew">
          <v-btn v-if="!bConfirmDelete" :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirmDelete = true">Eliminar</v-btn>
          <v-btn v-else color="error" variant="tonal" @click="remove">Confirmar eliminación</v-btn>
          <v-btn :prepend-icon="mdiContentCopy" variant="text" @click="repeat">Repetir</v-btn>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
