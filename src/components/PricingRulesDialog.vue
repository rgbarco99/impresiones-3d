<script setup lang="ts">
/* Sale price rules: the value of your hands-on time and how long each kind of
   work takes, the printer rate, packing and failures, and for each tier what
   it pays for, its margin, platform commission, minimum order and rounding.
   With a piece open in the calculator, its prices update while editing. */
import { mdiClose, mdiRestore } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { useOpenGuard } from '../composables/useOpenGuard'
import { DEFAULT_PRICING, MAX_SHARE, pricingOf, quoteCircle, type CostBasis, type PricingCircle, type PricingSettings } from '../domain/pricing'
import { formatEur, formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
const oProps = defineProps<{ oBasis?: CostBasis | null; fHandMinutes?: number; fFailureRate?: number; sTitle?: string }>()
const oDataStore = useDataStore()
const { smAndDown } = useDisplay()

const oDraft = ref<PricingSettings>(structuredClone(DEFAULT_PRICING))
watch(
  bOpen,
  (bIsOpen) => {
    if (bIsOpen && oDataStore.oData) oDraft.value = pricingOf(oDataStore.oData.settings)
  },
  { immediate: true },
)

const ROUNDINGS = [
  { value: 0, title: 'Céntimo' },
  { value: 0.1, title: '0,10 €' },
  { value: 0.5, title: '0,50 €' },
  { value: 1, title: '1 €' },
]
const PAYS: { sKey: keyof PricingCircle; sLabel: string }[] = [
  { sKey: 'electricity', sLabel: 'Luz' },
  { sKey: 'amortization', sLabel: 'Amortización' },
  { sKey: 'failures', sLabel: 'Fallos' },
  { sKey: 'packaging', sLabel: 'Embalaje' },
  { sKey: 'machine', sLabel: 'Extra impresora' },
]
const reset = () => (oDraft.value = structuredClone(DEFAULT_PRICING))
const num = (fValue: unknown) => (Number.isFinite(Number(fValue)) ? Math.max(0, Number(fValue)) : 0)
const shareError = (oCircle: PricingCircle) =>
  num(oCircle.marginPct) + num(oCircle.commissionPct) > MAX_SHARE * 100 ? `Margen y comisión juntos no pueden pasar del ${MAX_SHARE * 100} %.` : ''
const bValid = computed(() => oDraft.value.circles.every((oCircle) => !shareError(oCircle)))

/** The rules as they would be saved: numbers cleaned, names never empty. */
const oClean = computed<PricingSettings>(() => ({
  version: 3,
  laborRate: num(oDraft.value.laborRate),
  machineRate: num(oDraft.value.machineRate),
  packagingCost: num(oDraft.value.packagingCost),
  failureWindowDays: Math.max(7, Math.round(num(oDraft.value.failureWindowDays))),
  minutes: {
    order: num(oDraft.value.minutes.order),
    plate: num(oDraft.value.minutes.plate),
    piece: num(oDraft.value.minutes.piece),
    delivery: num(oDraft.value.minutes.delivery),
  },
  circles: oDraft.value.circles.map((oCircle) => {
    const oDefault = DEFAULT_PRICING.circles.find((oCandidate) => oCandidate.key === oCircle.key)!
    return {
      ...oCircle,
      name: oCircle.name.trim() || oDefault.name,
      publicName: oCircle.publicName.trim() || oDefault.publicName,
      laborPct: Math.min(200, num(oCircle.laborPct)),
      marginPct: Math.min(MAX_SHARE * 100, num(oCircle.marginPct)),
      commissionPct: Math.min(MAX_SHARE * 100, num(oCircle.commissionPct)),
      minOrder: num(oCircle.minOrder),
    }
  }),
}))

/* Live example with the piece open in the calculator, one unit */
const aPreview = computed(() => {
  const oBasis = oProps.oBasis
  if (!oBasis || !bValid.value) return []
  const oInput = { oBasis, iUnits: 1, fHandMinutes: oProps.fHandMinutes ?? 0, fFailureRate: oProps.fFailureRate ?? 0 }
  return oClean.value.circles.map((oCircle) => quoteCircle(oCircle, oInput, oClean.value))
})

async function save() {
  const oData = oDataStore.oData
  if (!oData || !bValid.value) return
  await oDataStore.saveSettings({ ...oData.settings, pricing: oClean.value })
  bOpen.value = false
}
</script>

<template>
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="1180" :fullscreen="smAndDown" scrollable>
    <v-card>
      <v-card-item title="Reglas de precio" subtitle="Precio = (costes + tu tiempo + impresora) / (1 − margen − comisión), redondeado hacia arriba">
        <template #append><v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" @click="bOpen = false" /></template>
      </v-card-item>
      <v-divider />
      <v-card-text>
        <v-row>
          <!-- Your time -->
          <v-col cols="12" md="6">
            <div class="block">
              <div class="block__title">Tu tiempo</div>
              <div class="block__text">Lo que paga un desconocido por una hora de trabajo de manos. Cada tier paga un porcentaje de esta tarifa.</div>
              <v-text-field v-model.number="oDraft.laborRate" type="number" min="0" step="1" label="Tu hora" suffix="€/h" class="rate" />
              <div class="minutes">
                <v-text-field v-model.number="oDraft.minutes.order" type="number" min="0" label="Preparar el encargo" suffix="min/pedido" hint="Laminar, revisar, hablar con quien encarga" persistent-hint />
                <v-text-field v-model.number="oDraft.minutes.delivery" type="number" min="0" label="Embalar y entregar" suffix="min/pedido" hint="Empaquetar, quedar o llevar a correos" persistent-hint />
                <v-text-field v-model.number="oDraft.minutes.plate" type="number" min="0" label="Cambio de placa" suffix="min/placa" hint="Retirar, limpiar y colocar la placa" persistent-hint />
                <v-text-field v-model.number="oDraft.minutes.piece" type="number" min="0" label="Cada pieza" suffix="min/pieza" hint="Soportes, borde, limpieza" persistent-hint />
              </div>
              <div class="block__text mt-3">El trabajo propio de una pieza (montaje, pegado, pintura) se indica en Presupuestos, al calcular.</div>
            </div>
          </v-col>
          <!-- Printer and materials -->
          <v-col cols="12" md="6">
            <div class="block">
              <div class="block__title">Impresora y materiales</div>
              <div class="block__text">Luz y amortización salen de Ajustes. «Impresora» en el precio = amortización + un extra por cada hora en que la máquina está ocupada (solo en los tiers con «Extra impresora»).</div>
              <div class="minutes">
                <v-text-field v-model.number="oDraft.machineRate" type="number" min="0" step="0.1" label="Extra impresora" suffix="€/h" hint="Se suma a la amortización" persistent-hint />
                <v-text-field v-model.number="oDraft.packagingCost" type="number" min="0" step="0.1" label="Embalaje" suffix="€/pedido" />
                <v-text-field v-model.number="oDraft.failureWindowDays" type="number" min="7" label="Fallos de los últimos" suffix="días" hint="Coste de fallidas y canceladas sobre el de las correctas" persistent-hint />
              </div>
              <div class="block__text mt-8">
                <strong>Margen</strong>: parte del precio que queda como beneficio además de pagar tu tiempo (con un 25 %, de 20 € cobrados 5 € son margen).
                <strong>Comisión</strong>: parte del precio que se queda la tienda o plataforma; el precio sube para que, tras pagarla, quede lo mismo.
              </div>
            </div>
          </v-col>
        </v-row>

        <!-- Tiers -->
        <div class="d-flex align-baseline flex-wrap ga-3 mt-4 mb-2">
          <div class="block__title">Qué paga cada tier</div>
          <div class="text-caption text-medium-emphasis">El filamento se cobra siempre; lo marcado, además.</div>
        </div>
        <div v-for="oCircle in oDraft.circles" :key="oCircle.key" class="tier-rule">
          <div class="tier-rule__names">
            <v-text-field v-model="oCircle.publicName" label="Tier" density="compact" hide-details class="tier-rule__short" />
            <v-text-field v-model="oCircle.name" label="Para quién (privado)" density="compact" hide-details />
          </div>
          <div class="tier-rule__pays">
            <div class="d-flex flex-wrap ga-1">
              <v-chip
                v-for="oPay in PAYS"
                :key="oPay.sKey"
                size="small"
                :variant="oCircle[oPay.sKey] ? 'flat' : 'outlined'"
                :color="oCircle[oPay.sKey] ? 'primary' : undefined"
                role="checkbox"
                :aria-checked="!!oCircle[oPay.sKey]"
                @click="(oCircle[oPay.sKey] as boolean) = !oCircle[oPay.sKey]"
              >
                {{ oPay.sLabel }}
              </v-chip>
            </div>
          </div>
          <div class="tier-rule__numbers">
            <v-text-field v-model.number="oCircle.laborPct" type="number" min="0" step="10" label="De tu hora" suffix="%" density="compact" hide-details />
            <v-text-field v-model.number="oCircle.marginPct" type="number" min="0" label="Margen" suffix="%" density="compact" hide-details :error="!!shareError(oCircle)" />
            <v-text-field v-model.number="oCircle.commissionPct" type="number" min="0" label="Comisión" suffix="%" density="compact" hide-details :error="!!shareError(oCircle)" />
            <v-text-field v-model.number="oCircle.minOrder" type="number" min="0" step="1" label="Pedido mínimo" suffix="€" density="compact" hide-details />
            <v-select v-model="oCircle.rounding" :items="ROUNDINGS" label="Redondeo" density="compact" hide-details />
          </div>
          <div v-if="shareError(oCircle)" class="text-caption text-error tier-rule__error">{{ shareError(oCircle) }}</div>
          <div v-if="aPreview.length" class="tier-rule__preview text-tabular">
            <template v-for="oQuote in aPreview.filter((oCandidate) => oCandidate.oCircle.key === oCircle.key)" :key="oQuote.oCircle.key">
              <span class="tier-rule__price">{{ formatEur(oQuote.fTotal) }}</span>
              <span class="text-caption text-medium-emphasis">
                {{ formatEur(oQuote.fPrice) }}{{ oQuote.fFee ? ` + ${formatEur(oQuote.fFee)}` : '' }} · {{ oQuote.fHandHours > 0 && oQuote.fProfit > 0 ? `tu hora ${formatEur(oQuote.fHourly)}` : `beneficio ${formatEur(oQuote.fProfit)}` }}
              </span>
            </template>
          </div>
        </div>
        <div v-if="aPreview.length" class="text-caption text-medium-emphasis mt-1">
          A la derecha: total de un pedido de 1 unidad de «{{ sTitle }}» con estas reglas: precio por unidad + preparación, y a cuánto sale tu hora.
        </div>
        <div v-else class="text-caption text-medium-emphasis mt-1">Con una pieza abierta en Presupuestos → Calcular, aquí se ve su precio con cada cambio.</div>
      </v-card-text>
      <v-divider />
      <v-card-actions class="px-4 py-3">
        <v-btn variant="text" :prepend-icon="mdiRestore" @click="reset">Valores iniciales</v-btn>
        <v-spacer />
        <span v-if="!smAndDown" class="text-caption text-medium-emphasis mr-2">Tu hora: {{ formatNumber(num(oDraft.laborRate)) }} €/h</span>
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" :disabled="!bValid" @click="save">Guardar reglas</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.block {
  height: 100%;
  padding: 16px;
  border-radius: 12px;
  background: rgba(var(--v-theme-on-surface), 0.04);
}
.block__title {
  font-weight: 700;
  font-size: 1rem;
}
.block__text {
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  margin: 2px 0 12px;
}
.rate {
  max-width: 200px;
}
.rate {
  margin-bottom: 8px;
}
.minutes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px 12px;
}
/* Row 1: names, numbers, example price; row 2: what the tier pays for */
.tier-rule {
  display: grid;
  grid-template-columns: minmax(220px, 260px) minmax(0, 1fr) 150px;
  gap: 10px 16px;
  align-items: center;
  padding: 12px 0;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.tier-rule__pays {
  grid-column: 1 / 3;
  grid-row: 2;
}
.tier-rule__names {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 8px;
}
.tier-rule__numbers {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}
.tier-rule__error {
  grid-column: 1 / -1;
  grid-row: 4;
}
.tier-rule__preview {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.25;
}
.tier-rule__price {
  font-weight: 700;
  font-size: 1.0625rem;
}
@media (max-width: 1279px) {
  .tier-rule {
    grid-template-columns: minmax(0, 1fr) 140px;
  }
  .tier-rule__numbers {
    grid-column: 1 / -1;
    grid-row: 2;
  }
  .tier-rule__pays {
    grid-column: 1 / -1;
    grid-row: 3;
  }
  .tier-rule__preview {
    grid-row: 1;
    grid-column: 2;
  }
}
@media (max-width: 599px) {
  .minutes {
    grid-template-columns: 1fr;
  }
  .tier-rule__numbers {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
