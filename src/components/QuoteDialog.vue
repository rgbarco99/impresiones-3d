<script setup lang="ts">
/* A quote: price offered for a cost frozen when it was made. Changing the
   circle proposes its price again with the rules in force; the profit follows
   the price typed. */
import { mdiClose, mdiDelete } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { pricingOf, quoteCircle, type CircleKey } from '../domain/pricing'
import { cloneRecord, touch } from '../domain/records'
import type { Quote, QuoteStatus } from '../domain/types'
import { formatDate, formatEur, formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const oProps = defineProps<{ oQuote: Quote | null }>()
const oDataStore = useDataStore()
const { xs } = useDisplay()

const oDraft = ref<Quote | null>(null)
const bConfirm = ref(false)
const bExisting = computed(() => !!oDataStore.oData?.quotes.some((oQuote) => oQuote.id === oDraft.value?.id))
watch(
  bOpen,
  (bIsOpen) => {
    if (!bIsOpen || !oProps.oQuote) return
    oDraft.value = cloneRecord(oProps.oQuote)
    bConfirm.value = false
  },
  { immediate: true },
)

const oRules = computed(() => pricingOf(oDataStore.oData?.settings ?? {}))
const aCircles = computed(() => oRules.value.circles.map((oCircle) => ({ value: oCircle.key, title: oCircle.name })))
const oCircleQuote = computed(() => {
  const oQuote = oDraft.value
  const oCircle = oRules.value.circles.find((oCandidate) => oCandidate.key === oQuote?.circle)
  if (!oQuote || !oCircle) return null
  return quoteCircle(oCircle, { oBasis: oQuote.basis, iUnits: oQuote.units, fFinishingHours: oQuote.finishingHours, fFailureRate: oQuote.failureRate }, oRules.value)
})
const changeCircle = (sKey: CircleKey) => {
  if (!oDraft.value) return
  oDraft.value.circle = sKey
  if (oCircleQuote.value) {
    oDraft.value.suggestedPrice = oCircleQuote.value.fPrice
    oDraft.value.price = oCircleQuote.value.fPrice
  }
}
/* Profit of the price typed: commission of the circle and the same real cost */
const oResult = computed(() => {
  const oQuote = oDraft.value
  const oCircle = oCircleQuote.value
  if (!oQuote || !oCircle) return null
  const fPrice = Math.max(0, Number(oQuote.price) || 0)
  const fCommission = (fPrice * oCircle.oCircle.commissionPct) / 100
  const fProfit = fPrice - fCommission - oCircle.fRealCost
  return { fPrice, fTotal: fPrice * oQuote.units, fProfit, fProfitTotal: fProfit * oQuote.units, fMarginPct: fPrice > 0 ? fProfit / fPrice : 0 }
})
const fMachine = computed(() => (oDraft.value ? oDraft.value.basis.fFilament + oDraft.value.basis.fElectricity + oDraft.value.basis.fAmortization : 0))
const sSource = computed(() => {
  const oQuote = oDraft.value
  if (!oQuote) return ''
  if (oQuote.source === 'file') return `${oQuote.sourceFile ?? 'Fichero'}${oQuote.plates?.length ? `, ${oQuote.plates.length === 1 ? '1 placa' : `${oQuote.plates.length} placas`}` : ''}`
  if (oQuote.source === 'manual') return 'Valores a mano'
  if (oQuote.source === 'project') return 'Pieza por partes (coste real con sus fallos)'
  return 'Impresión (coste real)'
})
const STATUSES: QuoteStatus[] = ['Pendiente', 'Aceptado', 'Rechazado']

async function save() {
  const oQuote = oDraft.value
  if (!oQuote) return
  const oClean: Quote = {
    ...oQuote,
    title: oQuote.title.trim() || 'Presupuesto',
    units: Math.max(1, Math.round(Number(oQuote.units) || 1)),
    price: Math.max(0, Math.round((Number(oQuote.price) || 0) * 100) / 100),
  }
  for (const sKey of ['customer', 'notes'] as const) {
    const sValue = oClean[sKey]?.trim()
    if (sValue) oClean[sKey] = sValue
    else delete oClean[sKey]
  }
  await oDataStore.upsert('quotes', bExisting.value ? touch(oClean) : oClean)
  bOpen.value = false
}
async function remove() {
  if (!oDraft.value) return
  await oDataStore.remove('quotes', oDraft.value.id)
  bOpen.value = false
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="640" :fullscreen="xs" scrollable>
    <v-card v-if="oDraft">
      <v-card-item :title="bExisting ? 'Presupuesto' : 'Guardar presupuesto'" :subtitle="`${formatDate(oDraft.date)} · ${sSource}`">
        <template #append><v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" @click="bOpen = false" /></template>
      </v-card-item>
      <v-divider />
      <v-card-text>
        <v-row dense>
          <v-col cols="12"><v-text-field v-model="oDraft.title" label="Título" /></v-col>
          <v-col cols="12" sm="7"><v-text-field v-model="oDraft.customer" label="Para" hint="Nombre de quien lo pide" persistent-hint /></v-col>
          <v-col cols="12" sm="5"><v-select :model-value="oDraft.circle" :items="aCircles" label="Círculo" @update:model-value="changeCircle" /></v-col>
          <v-col cols="4"><v-text-field v-model.number="oDraft.units" type="number" min="1" label="Unidades" /></v-col>
          <v-col cols="8">
            <v-text-field v-model.number="oDraft.price" type="number" min="0" step="0.5" label="Precio por unidad" suffix="€" :hint="`Sugerido para el círculo: ${formatEur(oDraft.suggestedPrice)}`" persistent-hint />
          </v-col>
          <v-col cols="12" sm="5"><v-select v-model="oDraft.status" :items="STATUSES" label="Estado" /></v-col>
          <v-col cols="12"><v-textarea v-model="oDraft.notes" label="Notas" rows="2" auto-grow /></v-col>
        </v-row>

        <div v-if="oResult" class="summary text-tabular">
          <div>
            <div class="summary__label">Total</div>
            <div class="summary__value">{{ formatEur(oResult.fTotal) }}</div>
          </div>
          <div>
            <div class="summary__label">Beneficio</div>
            <div class="summary__value" :class="{ 'text-error': oResult.fProfitTotal < -0.004 }">{{ formatEur(oResult.fProfitTotal) }}</div>
            <div class="text-caption text-medium-emphasis">{{ formatEur(oResult.fProfit) }} por unidad, {{ formatNumber(Math.round(oResult.fMarginPct * 100)) }} %</div>
          </div>
          <div>
            <div class="summary__label">Coste por unidad</div>
            <div class="summary__value">{{ formatEur(fMachine) }}</div>
            <div class="text-caption text-medium-emphasis">congelado el {{ formatDate(oDraft.date) }}</div>
          </div>
        </div>
      </v-card-text>
      <v-divider />
      <v-card-actions class="ga-2">
        <template v-if="bExisting">
          <v-btn v-if="!bConfirm" :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirm = true">Eliminar</v-btn>
          <v-btn v-else color="error" variant="flat" @click="remove">Confirmar eliminación</v-btn>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-top: 16px;
  padding: 14px 16px;
  border-radius: 12px;
  background: rgba(var(--v-theme-on-surface), 0.04);
}
.summary__label {
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.summary__value {
  font-size: 1.25rem;
  font-weight: 700;
}
@media (max-width: 599px) {
  .summary {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
