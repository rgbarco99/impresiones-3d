<script setup lang="ts">
/* A saved quote: its cost is frozen; each tier takes the price of its rule
   unless one is typed. Selling it opens a sale with its prices. */
import { mdiCashRegister, mdiClose, mdiDelete } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import PhotoField from './PhotoField.vue'
import { useOpenGuard } from '../composables/useOpenGuard'
import { pricingOf, tierLabel, tierPrices, type CircleKey } from '../domain/pricing'
import { cloneRecord, touch } from '../domain/records'
import { quoteStock } from '../domain/sales'
import type { Quote } from '../domain/types'
import { formatDate, formatEur, formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
const oProps = defineProps<{ oQuote: Quote | null }>()
const emit = defineEmits<{ sell: [oQuote: Quote] }>()
const oDataStore = useDataStore()
const { smAndDown } = useDisplay()
const oRules = computed(() => pricingOf(oDataStore.oData?.settings ?? {}))

const oDraft = ref<Quote | null>(null)
const bConfirm = ref(false)
const mTyped = ref<Partial<Record<CircleKey, string>>>({})
watch(
  bOpen,
  (bIsOpen) => {
    if (!bIsOpen || !oProps.oQuote) return
    oDraft.value = cloneRecord(oProps.oQuote)
    mTyped.value = Object.fromEntries(Object.entries(oProps.oQuote.prices ?? {}).map(([sKey, fValue]) => [sKey, String(fValue).replace('.', ',')]))
    bConfirm.value = false
  },
  { immediate: true },
)

/* Prices typed by hand (empty = the rule of the tier) */
const parsePrice = (sValue: string | undefined) => {
  if (sValue === undefined || sValue.trim() === '') return undefined
  const fValue = Number(sValue.replace(',', '.'))
  return Number.isFinite(fValue) && fValue >= 0 ? Math.round(fValue * 100) / 100 : undefined
}
const oPrices = computed(() => {
  const oResult: Partial<Record<CircleKey, number>> = {}
  for (const [sKey, sValue] of Object.entries(mTyped.value)) {
    const fValue = parsePrice(sValue)
    if (fValue !== undefined) oResult[sKey as CircleKey] = fValue
  }
  return oResult
})
const aTiers = computed(() =>
  oDraft.value
    ? tierPrices(
        { ...oDraft.value, units: Math.max(1, Number(oDraft.value.units) || 1), handMinutes: Math.max(0, Number(oDraft.value.handMinutes) || 0), prices: oPrices.value },
        oRules.value,
      )
    : [],
)
const fMachine = computed(() => (oDraft.value ? oDraft.value.basis.fFilament + oDraft.value.basis.fElectricity + oDraft.value.basis.fAmortization : 0))
const sSource = computed(() => {
  const oQuote = oDraft.value
  if (!oQuote) return ''
  if (oQuote.source === 'file') return `${oQuote.sourceFile ?? 'Fichero'}${oQuote.plates?.length ? `, ${oQuote.plates.length === 1 ? '1 placa' : `${oQuote.plates.length} placas`}` : ''}`
  if (oQuote.source === 'manual') return 'valores a mano'
  if (oQuote.source === 'commission') return 'encargo con precio fijo'
  if (oQuote.source === 'project') return 'pieza por partes, coste real con sus fallos'
  return 'impresión, coste real'
})
const bCommission = computed(() => oDraft.value?.source === 'commission')
const bExisting = computed(() => !!oDataStore.oData?.quotes.some((oQuote) => oQuote.id === oDraft.value?.id))
const sSigned = (fValue: number) => `${fValue < -0.004 ? '−' : fValue > 0.004 ? '+' : ''}${formatEur(Math.abs(fValue))}`

/* Units set aside for sale: only for something already printed; a new figure counts sales from now */
const bMade = computed(() => !!oDraft.value && ((oDraft.value.source === 'print' && !!oDraft.value.printId) || (oDraft.value.source === 'project' && !!oDraft.value.projectId)))
const sReadyHint = computed(() => {
  const oQuote = oDraft.value
  if (!oQuote) return ''
  const iSaved = Math.max(0, Math.round(oProps.oQuote?.forSale ?? 0))
  if (!iSaved || Math.round(Number(oQuote.forSale) || 0) !== iSaved) return 'En la tienda: «Lista ya»'
  const iLeft = quoteStock(oProps.oQuote!, oDataStore.oData?.sales ?? [], oDataStore.oData ?? undefined)
  return iLeft === iSaved ? 'Ninguna vendida todavía' : `Quedan ${iLeft}: ${iSaved - iLeft} vendidas desde entonces`
})

function clean(): Quote | null {
  const oQuote = oDraft.value
  if (!oQuote) return null
  const oClean: Quote = {
    ...oQuote,
    title: oQuote.title.trim() || 'Presupuesto',
    units: Math.max(1, Math.round(Number(oQuote.units) || 1)),
    handMinutes: Math.max(0, Number(oQuote.handMinutes) || 0),
  }
  const iForSale = Math.max(0, Math.round(Number(oQuote.forSale) || 0))
  if (bMade.value && iForSale > 0) {
    oClean.forSale = iForSale
    if (iForSale !== (oProps.oQuote?.forSale ?? 0) || !oClean.forSaleAt) oClean.forSaleAt = new Date().toISOString()
  } else {
    delete oClean.forSale
    delete oClean.forSaleAt
  }
  if (Object.keys(oPrices.value).length) oClean.prices = oPrices.value
  else delete oClean.prices
  const sNotes = oClean.notes?.trim()
  if (sNotes) oClean.notes = sNotes
  else delete oClean.notes
  return oClean
}
async function save() {
  const oClean = clean()
  if (!oClean) return
  await oDataStore.upsert('quotes', bExisting.value ? touch(oClean) : oClean)
  bOpen.value = false
}
async function sell() {
  const oClean = clean()
  if (!oClean) return
  await oDataStore.upsert('quotes', bExisting.value ? touch(oClean) : oClean)
  bOpen.value = false
  emit('sell', oClean)
}
async function remove() {
  if (!oDraft.value) return
  await oDataStore.remove('quotes', oDraft.value.id)
  bOpen.value = false
}
</script>

<template>
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="860" :fullscreen="smAndDown" scrollable>
    <v-card v-if="oDraft">
      <div class="head">
        <div class="flex-grow-1 min-w-0">
          <div class="text-caption text-medium-emphasis">Presupuesto del {{ formatDate(oDraft.date) }} · {{ sSource }}</div>
          <input v-model="oDraft.title" class="head__title" aria-label="Título del presupuesto" placeholder="Título" />
        </div>
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" @click="bOpen = false" />
      </div>
      <v-divider />
      <v-card-text>
        <v-row dense>
          <v-col cols="6" sm="3"><v-text-field v-model.number="oDraft.units" type="number" min="1" label="Unidades por pedido" /></v-col>
          <v-col cols="6" sm="3"><v-text-field v-model.number="oDraft.handMinutes" type="number" min="0" label="Trabajo extra" suffix="min/ud" /></v-col>
          <v-col v-if="bMade" cols="12" sm="3">
            <v-text-field v-model.number="oDraft.forSale" type="number" min="0" label="Listas para vender" placeholder="0" :hint="sReadyHint" persistent-hint />
          </v-col>
          <v-col cols="12" :sm="bMade ? 3 : 6" class="d-flex align-center text-body-2 text-medium-emphasis">
            <template v-if="bCommission">Encargo: sin filamento ni luz todavía. El precio es el escrito y solo cuenta tu tiempo.</template>
            <template v-else>Coste por unidad {{ formatEur(fMachine) }} (filamento, luz y amortización), congelado al guardar. Tu tiempo y los precios siguen las reglas de hoy.</template>
          </v-col>
        </v-row>

        <div v-if="bCommission" class="d-flex align-start ga-3 mt-2">
          <PhotoField v-model="oDraft.photo" :s-title="oDraft.title || 'Encargo'" :a-usage="[]" :i-size="96" />
          <div class="text-body-2 text-medium-emphasis">Foto del encargo: es la que sale en la tienda.</div>
        </div>

        <div class="text-subtitle-2 mt-2 mb-1">Precio por tier</div>
        <div class="text-caption text-medium-emphasis mb-2">En blanco, el precio sigue la regla de su tier; escrito, queda fijo.</div>
        <div class="tiers">
          <div v-if="!smAndDown" class="tier tier--head text-caption text-medium-emphasis">
            <span>Tier</span>
            <span>Precio por unidad</span>
            <span class="text-right">Total</span>
            <span class="text-right">Beneficio</span>
            <span class="text-right">Tu hora</span>
          </div>
          <div v-for="oTier in aTiers" :key="oTier.oCircle.key" class="tier" :class="{ 'tier--fixed': oTier.bFixed }">
            <span class="font-weight-medium">{{ tierLabel(oTier.oCircle) }}</span>
            <v-text-field
              v-model="mTyped[oTier.oCircle.key]"
              :placeholder="formatNumber(oTier.fSuggested)"
              persistent-placeholder
              suffix="€"
              density="compact"
              hide-details
              inputmode="decimal"
              :aria-label="`Precio ${oTier.oCircle.publicName}`"
            />
            <span class="text-right text-tabular">{{ formatEur(oTier.oQuote.fTotal) }}<span v-if="oTier.oQuote.fFee" class="d-block text-caption text-medium-emphasis text-no-wrap">con {{ formatEur(oTier.oQuote.fFee) }} de preparación</span></span>
            <span class="text-right text-tabular" :class="{ 'text-error': oTier.oQuote.fProfit < -0.004 }">{{ sSigned(oTier.oQuote.fProfit) }}</span>
            <span class="text-right text-tabular text-medium-emphasis text-no-wrap">{{ oTier.oQuote.fHandHours > 0 && oTier.oQuote.fProfit > 0 ? `${formatEur(oTier.oQuote.fHourly)}/h` : '—' }}</span>
          </div>
        </div>

        <v-textarea v-model="oDraft.notes" label="Notas" rows="2" auto-grow class="mt-4" />
      </v-card-text>
      <v-divider />
      <v-card-actions class="ga-2 flex-wrap">
        <template v-if="bExisting">
          <v-btn v-if="!bConfirm" :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirm = true">Eliminar</v-btn>
          <v-btn v-else color="error" variant="flat" @click="remove">Confirmar eliminación</v-btn>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn variant="tonal" color="primary" :prepend-icon="mdiCashRegister" @click="sell">Vender</v-btn>
        <v-btn color="primary" variant="flat" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 12px 12px 20px;
}
.head__title {
  width: 100%;
  font-size: 1.25rem;
  font-weight: 650;
  color: inherit;
  background: transparent;
  border: none;
  outline: none;
  border-bottom: 1px dashed transparent;
}
.head__title:focus {
  border-bottom-color: rgba(var(--v-theme-primary), 0.6);
}
.min-w-0 {
  min-width: 0;
}
.flex-none {
  flex: none;
}
.tiers {
  display: grid;
  gap: 4px;
}
.tier {
  display: grid;
  grid-template-columns: minmax(140px, 1fr) 130px minmax(190px, auto) 90px 84px;
  align-items: center;
  gap: 10px;
  padding: 4px 8px;
  border-radius: 8px;
}
.tier--fixed {
  background: rgba(var(--v-theme-primary), 0.08);
}
@media (max-width: 959px) {
  .tier {
    grid-template-columns: minmax(0, 1fr) 120px;
    row-gap: 2px;
  }
  .tier > :nth-child(n + 3) {
    text-align: left !important;
    font-size: 0.8125rem;
  }
}
</style>
