<script setup lang="ts">
/* A discount code for shop orders: a percentage (100 % = free), how many
   times it can be used, optionally only for one person and until a date. */
import { mdiClose, mdiDelete, mdiDiceMultipleOutline } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { useOpenGuard } from '../composables/useOpenGuard'
import { cloneRecord, createRecord, touch } from '../domain/records'
import { discountUses, newCode, normalizeCode } from '../domain/shop'
import type { DiscountCode } from '../domain/types'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
const oProps = defineProps<{ oCode: DiscountCode | null }>()
const oDataStore = useDataStore()
const { xs } = useDisplay()

type Uses = 'once' | 'some' | 'unlimited'
const oDraft = ref<DiscountCode | null>(null)
const sUses = ref<Uses>('once')
const iSome = ref(3)
const bConfirm = ref(false)
watch(
  bOpen,
  (bIsOpen) => {
    if (!bIsOpen) return
    oDraft.value = oProps.oCode ? cloneRecord(oProps.oCode) : createRecord<DiscountCode>({ code: newCode(6), pct: 100, maxUses: 1, active: true })
    const iMax = oDraft.value.maxUses
    sUses.value = iMax === null ? 'unlimited' : iMax === 1 ? 'once' : 'some'
    iSome.value = iMax && iMax > 1 ? iMax : 3
    bConfirm.value = false
  },
  { immediate: true },
)

const aCustomers = computed(() =>
  [...(oDataStore.oData?.customers ?? [])].sort((oLeft, oRight) => oLeft.name.localeCompare(oRight.name, 'es')).map((oCustomer) => ({ title: oCustomer.name, value: oCustomer.id })),
)
const bExisting = computed(() => !!oDataStore.oData?.discounts.some((oCode) => oCode.id === oDraft.value?.id))
const iUsed = computed(() => (oDraft.value ? discountUses(oDraft.value.code, oDataStore.oData?.orders ?? []) : 0))
const sCodeError = computed(() => {
  const sCode = normalizeCode(oDraft.value?.code ?? '')
  if (sCode.length < 4) return 'Al menos 4 letras o números.'
  return oDataStore.oData?.discounts.some((oCode) => oCode.id !== oDraft.value?.id && normalizeCode(oCode.code) === sCode) ? 'Ya existe un código igual.' : ''
})
const fPct = computed(() => Math.min(100, Math.max(1, Math.round(Number(oDraft.value?.pct) || 0))))

async function save() {
  const oCode = oDraft.value
  if (!oCode || sCodeError.value) return
  const oClean: DiscountCode = {
    ...oCode,
    code: normalizeCode(oCode.code),
    pct: fPct.value,
    maxUses: sUses.value === 'unlimited' ? null : sUses.value === 'once' ? 1 : Math.max(2, Math.round(Number(iSome.value) || 2)),
  }
  for (const sKey of ['customerId', 'validUntil', 'note'] as const) {
    const sValue = oClean[sKey]?.trim()
    if (sValue) oClean[sKey] = sValue
    else delete oClean[sKey]
  }
  await oDataStore.upsert('discounts', bExisting.value ? touch(oClean) : oClean)
  bOpen.value = false
}
async function remove() {
  if (!oDraft.value) return
  await oDataStore.remove('discounts', oDraft.value.id)
  bOpen.value = false
}
</script>

<template>
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="520" :fullscreen="xs" scrollable>
    <v-card v-if="oDraft">
      <v-card-item :title="bExisting ? `Código ${oDraft.code}` : 'Nuevo código de descuento'">
        <template #append><v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" @click="bOpen = false" /></template>
      </v-card-item>
      <v-divider />
      <v-card-text>
        <v-text-field v-model="oDraft.code" label="Código" :error-messages="sCodeError" @blur="oDraft.code = normalizeCode(oDraft.code)">
          <template #append-inner>
            <v-btn :icon="mdiDiceMultipleOutline" size="small" variant="text" aria-label="Generar otro código" title="Generar otro código" @mousedown.stop @click.stop="oDraft.code = newCode(6)" />
          </template>
        </v-text-field>
        <v-text-field
          v-model.number="oDraft.pct"
          type="number"
          min="1"
          max="100"
          label="Descuento"
          suffix="%"
          class="mt-3"
          :hint="fPct === 100 ? 'Pedido gratis, preparación incluida' : 'Se descuenta del total del pedido'"
          persistent-hint
        />
        <div class="text-subtitle-2 mt-5 mb-2">Usos</div>
        <v-btn-toggle v-model="sUses" mandatory divided variant="outlined" density="comfortable" color="primary">
          <v-btn value="once">Una vez</v-btn>
          <v-btn value="some">Varias</v-btn>
          <v-btn value="unlimited">Sin límite</v-btn>
        </v-btn-toggle>
        <v-text-field v-if="sUses === 'some'" v-model.number="iSome" type="number" min="2" label="Número de usos" class="mt-3 uses" hide-details />
        <div class="text-caption text-medium-emphasis mt-2">{{ iUsed === 1 ? 'Usado 1 vez.' : `Usado ${iUsed} veces.` }} Los pedidos rechazados devuelven el uso.</div>
        <v-autocomplete v-model="oDraft.customerId" :items="aCustomers" label="Solo para" clearable class="mt-5" hint="Vacío: sirve a cualquiera con invitación" persistent-hint />
        <v-text-field v-model="oDraft.validUntil" type="date" label="Válido hasta" clearable class="mt-4" hint="Vacío: no caduca" persistent-hint />
        <v-text-field v-model="oDraft.note" label="Nota para el cliente" class="mt-4" hint="Se muestra en la tienda al aplicar el código" persistent-hint />
        <v-switch v-model="oDraft.active" color="primary" label="Activo" hide-details density="compact" class="mt-2" />
        <div class="text-caption text-medium-emphasis">Al guardar, la tienda se publica sola; el código funciona en cuanto termina el despliegue (1–2 min).</div>
      </v-card-text>
      <v-divider />
      <v-card-actions class="px-4 py-3">
        <template v-if="bExisting">
          <v-btn v-if="!bConfirm" :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirm = true">Eliminar</v-btn>
          <v-btn v-else color="error" variant="flat" @click="remove">Confirmar eliminación</v-btn>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" :disabled="!!sCodeError" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.code {
  font-variant-numeric: tabular-nums;
}
.uses {
  max-width: 200px;
}
</style>
