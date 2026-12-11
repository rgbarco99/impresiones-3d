<script setup lang="ts">
/* Sale price rules: what each customer circle pays for, its margin, platform
   commission, minimum and rounding, plus the finishing rate, packaging and the
   window used for the failure surcharge. */
import { mdiClose, mdiRestore } from '@mdi/js'
import { ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { DEFAULT_PRICING, pricingOf, type PricingCircle, type PricingSettings } from '../domain/pricing'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const oDataStore = useDataStore()
const { smAndDown } = useDisplay()

const oDraft = ref<PricingSettings>(structuredClone(DEFAULT_PRICING))
watch(bOpen, (bIsOpen) => {
  if (bIsOpen && oDataStore.oData) oDraft.value = pricingOf(oDataStore.oData.settings)
})

const ROUNDINGS = [
  { value: 0, title: 'Céntimo' },
  { value: 0.1, title: '0,10 €' },
  { value: 0.5, title: '0,50 €' },
  { value: 1, title: '1 €' },
]
const SWITCHES: { sKey: keyof PricingCircle; sLabel: string }[] = [
  { sKey: 'electricity', sLabel: 'Luz' },
  { sKey: 'amortization', sLabel: 'Amortización' },
  { sKey: 'failures', sLabel: 'Fallos' },
  { sKey: 'finishing', sLabel: 'Acabado' },
  { sKey: 'packaging', sLabel: 'Embalaje' },
]
const reset = () => (oDraft.value = structuredClone(DEFAULT_PRICING))
const num = (fValue: unknown) => (Number.isFinite(Number(fValue)) ? Math.max(0, Number(fValue)) : 0)

async function save() {
  const oData = oDataStore.oData
  if (!oData) return
  const oClean: PricingSettings = {
    finishingRate: num(oDraft.value.finishingRate),
    packagingCost: num(oDraft.value.packagingCost),
    failureWindowDays: Math.max(7, Math.round(num(oDraft.value.failureWindowDays))),
    circles: oDraft.value.circles.map((oCircle) => ({
      ...oCircle,
      name: oCircle.name.trim() || DEFAULT_PRICING.circles.find((oDefault) => oDefault.key === oCircle.key)!.name,
      publicName: oCircle.publicName.trim() || DEFAULT_PRICING.circles.find((oDefault) => oDefault.key === oCircle.key)!.publicName,
      marginPct: num(oCircle.marginPct),
      commissionPct: Math.min(90, num(oCircle.commissionPct)),
      minPrice: num(oCircle.minPrice),
    })),
  }
  await oDataStore.saveSettings({ ...oData.settings, pricing: oClean })
  bOpen.value = false
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="1180" :fullscreen="smAndDown" scrollable>
    <v-card>
      <v-card-item title="Reglas de precio" subtitle="El filamento se repercute siempre; el resto, según el tier del cliente">
        <template #append><v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" @click="bOpen = false" /></template>
      </v-card-item>
      <v-divider />
      <v-card-text>
        <v-row dense class="mb-2">
          <v-col cols="12" sm="4"><v-text-field v-model.number="oDraft.finishingRate" type="number" min="0" step="0.5" label="Acabado o pintura" suffix="€/h" /></v-col>
          <v-col cols="12" sm="4"><v-text-field v-model.number="oDraft.packagingCost" type="number" min="0" step="0.1" label="Embalaje" suffix="€/ud" /></v-col>
          <v-col cols="12" sm="4">
            <v-text-field v-model.number="oDraft.failureWindowDays" type="number" min="7" label="Recargo por fallos: últimos" suffix="días" hint="Coste de fallidas y canceladas sobre el de las correctas" persistent-hint />
          </v-col>
        </v-row>

        <div class="circles">
          <div v-for="oCircle in oDraft.circles" :key="oCircle.key" class="circle">
            <div class="circle__names">
              <v-text-field v-model="oCircle.publicName" label="Tier" density="compact" hide-details class="circle__tier" />
              <v-text-field v-model="oCircle.name" label="Para quién (privado)" density="compact" hide-details />
            </div>
            <div class="circle__switches">
              <v-checkbox v-for="oSwitch in SWITCHES" :key="oSwitch.sKey" v-model="oCircle[oSwitch.sKey]" :label="oSwitch.sLabel" density="compact" hide-details color="primary" />
            </div>
            <div class="circle__numbers">
              <v-text-field v-model.number="oCircle.marginPct" type="number" min="0" label="Margen" suffix="%" density="compact" hide-details />
              <v-text-field v-model.number="oCircle.commissionPct" type="number" min="0" label="Comisión" suffix="%" density="compact" hide-details />
              <v-text-field v-model.number="oCircle.minPrice" type="number" min="0" step="0.5" label="Mínimo" suffix="€" density="compact" hide-details />
              <v-select v-model="oCircle.rounding" :items="ROUNDINGS" label="Redondeo al alza" density="compact" hide-details />
            </div>
          </div>
        </div>
        <div class="text-caption text-medium-emphasis mt-3">
          <strong>Margen</strong>: lo que se suma al coste repercutido y queda para uno (60 % sobre 5 € → 8 €). <strong>Comisión</strong>: la parte del precio final que se queda la tienda o plataforma; el precio sube lo justo para que, tras pagarla, quede lo mismo (8 € con un 12 % → 9,09 €).
          Precio = (coste repercutido × (1 + margen)) / (1 − comisión), como poco el mínimo y redondeado hacia arriba. El beneficio descuenta el coste real (filamento, luz, amortización, fallos esperados y embalaje si se usa); las horas de acabado son la paga del trabajo.
          Las listas de precios compartidas muestran solo el nombre del tier.
        </div>
      </v-card-text>
      <v-divider />
      <v-card-actions class="ga-2">
        <v-btn :prepend-icon="mdiRestore" variant="text" @click="reset">Valores iniciales</v-btn>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" @click="save">Guardar reglas</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.circles {
  display: grid;
  gap: 10px;
}
.circle {
  display: grid;
  grid-template-columns: minmax(220px, 260px) minmax(0, 1fr) minmax(0, 440px);
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
}
.circle__names {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 8px;
}
.circle__switches {
  display: flex;
  flex-wrap: wrap;
  gap: 0 4px;
}
.circle__numbers {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
@media (max-width: 1099px) {
  .circle {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 599px) {
  .circle__numbers {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
