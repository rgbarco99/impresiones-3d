<script setup lang="ts">
/* A customer: name, tier, who introduced them and how to reach them. The tier
   prices their next sales; past sales keep the tier they were made with. */
import { mdiClose, mdiDelete } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { useOpenGuard } from '../composables/useOpenGuard'
import { pricingOf, tierLabel } from '../domain/pricing'
import { cloneRecord, createRecord, touch } from '../domain/records'
import type { Customer } from '../domain/types'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
const oProps = defineProps<{ oCustomer: Customer | null }>()
const oDataStore = useDataStore()
const { xs } = useDisplay()

const oDraft = ref<Customer | null>(null)
const bConfirm = ref(false)
watch(
  bOpen,
  (bIsOpen) => {
    if (!bIsOpen) return
    oDraft.value = oProps.oCustomer ? cloneRecord(oProps.oCustomer) : createRecord<Customer>({ name: '', circle: 'friend' })
    bConfirm.value = false
  },
  { immediate: true },
)

const aCircles = computed(() => pricingOf(oDataStore.oData?.settings ?? {}).circles)
const aOthers = computed(() =>
  (oDataStore.oData?.customers ?? []).filter((oCustomer) => oCustomer.id !== oDraft.value?.id).map((oCustomer) => ({ title: oCustomer.name, value: oCustomer.id })),
)
const bExisting = computed(() => !!oDataStore.oData?.customers.some((oCustomer) => oCustomer.id === oDraft.value?.id))
const iSales = computed(() => (oDataStore.oData?.sales ?? []).filter((oSale) => oSale.customerId === oDraft.value?.id).length)
const sDuplicate = computed(() => {
  const sName = oDraft.value?.name.trim().toLocaleLowerCase('es')
  return sName && oDataStore.oData?.customers.some((oCustomer) => oCustomer.id !== oDraft.value?.id && oCustomer.name.trim().toLocaleLowerCase('es') === sName)
    ? 'Ya hay un cliente con este nombre.'
    : ''
})

async function save() {
  const oCustomer = oDraft.value
  if (!oCustomer || !oCustomer.name.trim() || sDuplicate.value) return
  const oClean: Customer = { ...oCustomer, name: oCustomer.name.trim() }
  for (const sKey of ['contact', 'notes', 'referredBy'] as const) {
    const sValue = oClean[sKey]?.trim()
    if (sValue) oClean[sKey] = sValue
    else delete oClean[sKey]
  }
  await oDataStore.upsert('customers', bExisting.value ? touch(oClean) : oClean)
  bOpen.value = false
}
async function remove() {
  if (!oDraft.value || iSales.value > 0) return
  await oDataStore.remove('customers', oDraft.value.id)
  bOpen.value = false
}
</script>

<template>
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="560" :fullscreen="xs" scrollable>
    <v-card v-if="oDraft">
      <v-card-item :title="bExisting ? oDraft.name || 'Cliente' : 'Nuevo cliente'">
        <template #append><v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" @click="bOpen = false" /></template>
      </v-card-item>
      <v-divider />
      <v-card-text>
        <v-text-field v-model="oDraft.name" label="Nombre" :error-messages="sDuplicate" autofocus />
        <div class="text-subtitle-2 mb-2">Tier</div>
        <div class="d-flex flex-wrap ga-2 mb-4" role="radiogroup" aria-label="Tier del cliente">
          <v-chip
            v-for="oTier in aCircles"
            :key="oTier.key"
            role="radio"
            :aria-checked="oDraft.circle === oTier.key"
            :color="oDraft.circle === oTier.key ? 'primary' : undefined"
            :variant="oDraft.circle === oTier.key ? 'flat' : 'outlined'"
            @click="oDraft.circle = oTier.key"
          >
            {{ tierLabel(oTier) }}
          </v-chip>
        </div>
        <v-autocomplete v-model="oDraft.referredBy" :items="aOthers" label="Presentado por" clearable />
        <v-text-field v-model="oDraft.contact" label="Contacto" placeholder="Teléfono, Instagram…" />
        <v-textarea v-model="oDraft.notes" label="Notas" rows="2" auto-grow hide-details />
      </v-card-text>
      <v-divider />
      <v-card-actions class="px-4 py-3">
        <template v-if="bExisting">
          <span v-if="iSales > 0" class="text-caption text-medium-emphasis">{{ iSales === 1 ? '1 venta' : `${iSales} ventas` }}: no se puede eliminar.</span>
          <template v-else>
            <v-btn v-if="!bConfirm" :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirm = true">Eliminar</v-btn>
            <v-btn v-else color="error" variant="flat" @click="remove">Confirmar eliminación</v-btn>
          </template>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" :disabled="!oDraft.name.trim() || !!sDuplicate" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
