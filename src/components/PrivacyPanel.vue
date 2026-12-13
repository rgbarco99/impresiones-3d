<script setup lang="ts">
/* Ventas → Privacidad: who answers for the customers' data, the notice the shop shows,
   the record of the processing, and the tools for access and erasure requests and for
   the retention time. */
import { mdiContentCopy, mdiDeleteSweepOutline, mdiEraser, mdiShieldAccountOutline } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import PrivacyNotice from './PrivacyNotice.vue'
import ShopLiveChip from './ShopLiveChip.vue'
import { isDone } from '../domain/sales'
import { customerData, ORDER_DATA_MONTHS, privacyOwner, privacyRecord, staleOrders } from '../domain/privacy'
import { touch } from '../domain/records'
import type { Customer, Order } from '../domain/types'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()

/* ── Owner ──────────────────────────────────────────────────────────── */
const sOwner = ref('')
const sEmail = ref('')
watch(
  () => oDataStore.oData?.settings.shop,
  (oShop) => {
    sOwner.value = oShop?.owner ?? ''
    sEmail.value = oShop?.ownerEmail ?? ''
  },
  { immediate: true },
)
const bEmailOk = computed(() => !sEmail.value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sEmail.value.trim()))
const bChanged = computed(() => {
  const oShop = oDataStore.oData?.settings.shop
  return sOwner.value.trim() !== (oShop?.owner ?? '') || sEmail.value.trim() !== (oShop?.ownerEmail ?? '')
})
const bSaving = ref(false)
async function saveOwner() {
  const oSettings = oDataStore.oData?.settings
  if (!oSettings || !bEmailOk.value) return
  bSaving.value = true
  try {
    const oShop = { ...oSettings.shop, owner: sOwner.value.trim() || undefined, ownerEmail: sEmail.value.trim() || undefined }
    if (!oShop.owner) delete oShop.owner
    if (!oShop.ownerEmail) delete oShop.ownerEmail
    // Published by itself with the shop texts (accessHash)
    await oDataStore.saveSettings({ ...oSettings, shop: oShop })
  } finally {
    bSaving.value = false
  }
}
const oOwner = computed(() => privacyOwner(oDataStore.oData?.settings.shop))
const aRecord = computed(() => privacyRecord(oOwner.value))

/* ── Access and erasure ─────────────────────────────────────────────── */
const aCustomers = computed(() => [...(oDataStore.oData?.customers ?? [])].sort((oLeft, oRight) => oLeft.name.localeCompare(oRight.name, 'es')))
const sCustomerId = ref<string | null>(null)
const oCustomer = computed(() => aCustomers.value.find((oCandidate) => oCandidate.id === sCustomerId.value))
const aCustomerOrders = computed(() => (oDataStore.oData?.orders ?? []).filter((oOrder) => oOrder.customerId === sCustomerId.value))
const bHasContact = computed(
  () => !!oCustomer.value && (!!oCustomer.value.contact || !!oCustomer.value.address || aCustomerOrders.value.some((oOrder) => oOrder.phone || oOrder.address)),
)
const sNotice = ref('')
const bNotice = computed({ get: () => !!sNotice.value, set: (bValue: boolean) => void (bValue || (sNotice.value = '')) })
async function copyData() {
  if (!oCustomer.value) return
  await navigator.clipboard.writeText(JSON.stringify(customerData(oCustomer.value, oDataStore.oData?.orders ?? []), null, 2))
  sNotice.value = `Datos de ${oCustomer.value.name} copiados: se pueden pegar en un mensaje o correo.`
}
const bConfirmErase = ref(false)
const withoutContact = (oOrder: Order): Order => {
  const { address: _sAddress, ...oRest } = oOrder
  return touch<Order>({ ...oRest, phone: '' })
}
async function eraseContact() {
  const oTarget = oCustomer.value
  if (!oTarget) return
  const { contact: _sContact, address: _sAddress, ...oRest } = oTarget
  await oDataStore.upsert('customers', touch<Customer>(oRest as Customer))
  for (const oOrder of aCustomerOrders.value) if (oOrder.phone || oOrder.address) await oDataStore.upsert('orders', withoutContact(oOrder))
  bConfirmErase.value = false
  sNotice.value = `Teléfono y dirección de ${oTarget.name} borrados de su ficha y de sus pedidos.`
}

/* ── Retention ──────────────────────────────────────────────────────── */
const aStale = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  // A sale closes when delivered and paid (or a gift): the later of both dates
  const mClosed = new Map(oData.sales.map((oSale) => [oSale.id, isDone(oSale) ? [oSale.deliveredAt, oSale.paidAt].filter(Boolean).sort().at(-1) ?? oSale.updatedAt : undefined]))
  return staleOrders(oData.orders, mClosed, new Date().toISOString())
})
const bConfirmPurge = ref(false)
async function purge() {
  const iCount = aStale.value.length
  for (const oOrder of aStale.value) await oDataStore.upsert('orders', withoutContact(oOrder))
  bConfirmPurge.value = false
  sNotice.value = `Teléfono y dirección borrados de ${iCount} ${iCount === 1 ? 'pedido' : 'pedidos'}.`
}
</script>

<template>
  <div class="privacy-panel">
    <v-alert type="info" variant="tonal" :icon="mdiShieldAccountOutline" class="mb-4">
      Ventas ocasionales a familia y amigos, con invitación. Al cobrar por las piezas hay relación con una actividad comercial, así que la exención doméstica del RGPD (artículo
      2.2.c) no las cubre con seguridad. Lo de esta pestaña cumple lo básico del RGPD y la LOPDGDD: informar al pedir los datos, pedir solo los necesarios, guardarlos protegidos,
      borrarlos cuando dejan de hacer falta y atender a quien pregunte por los suyos.
    </v-alert>

    <v-card border flat class="pa-4 mb-4">
      <div class="d-flex align-center justify-space-between flex-wrap ga-2 mb-3">
        <h2 class="text-subtitle-1 font-weight-medium">Responsable de los datos</h2>
        <ShopLiveChip />
      </div>
      <div class="owner">
        <v-text-field v-model="sOwner" label="Nombre" hide-details="auto" />
        <v-text-field v-model="sEmail" label="Correo para ejercer derechos" type="email" :error-messages="bEmailOk ? '' : 'El correo no parece correcto.'" hide-details="auto" />
        <v-btn color="primary" variant="flat" :disabled="!bChanged || !bEmailOk" :loading="bSaving" @click="saveOwner">Guardar</v-btn>
      </div>
      <p class="text-caption text-medium-emphasis mt-2">
        Con los dos rellenos, la tienda muestra el aviso en el pedido y en «Solicitar pieza», y el enlace «Privacidad» al pie. Se publica solo, como el nombre de la tienda.
      </p>
      <v-alert v-if="!oOwner" type="warning" variant="tonal" density="compact" class="mt-3">Sin responsable, la tienda no muestra el aviso de privacidad.</v-alert>
    </v-card>

    <v-card v-if="oOwner" border flat class="pa-4 mb-4">
      <h2 class="text-subtitle-1 font-weight-medium mb-2">Aviso en la tienda</h2>
      <div class="shop-sample"><PrivacyNotice :o-owner="oOwner" /></div>
    </v-card>

    <v-card border flat class="pa-4 mb-4">
      <h2 class="text-subtitle-1 font-weight-medium mb-2">Registro del tratamiento</h2>
      <dl class="record">
        <template v-for="oRow in aRecord" :key="oRow.sLabel">
          <dt>{{ oRow.sLabel }}</dt>
          <dd>{{ oRow.sText }}</dd>
        </template>
      </dl>
    </v-card>

    <v-card border flat class="pa-4 mb-4">
      <h2 class="text-subtitle-1 font-weight-medium mb-1">Peticiones de un cliente</h2>
      <p class="text-body-2 text-medium-emphasis mb-3">Hay un mes para responder. Para borrarlo todo, «Eliminar» en su ficha de Clientes: sus ventas quedan sin nombre.</p>
      <div class="rights">
        <v-autocomplete v-model="sCustomerId" :items="aCustomers" item-title="name" item-value="id" label="Cliente" clearable hide-details />
        <v-btn :disabled="!oCustomer" variant="tonal" :prepend-icon="mdiContentCopy" @click="copyData">Copiar sus datos</v-btn>
        <v-btn v-if="!bConfirmErase" :disabled="!bHasContact" variant="tonal" color="error" :prepend-icon="mdiEraser" @click="bConfirmErase = true">Borrar teléfono y dirección</v-btn>
        <v-btn v-else variant="flat" color="error" @click="eraseContact">Borrar de la ficha y de {{ aCustomerOrders.length }} {{ aCustomerOrders.length === 1 ? 'pedido' : 'pedidos' }}</v-btn>
      </div>
    </v-card>

    <v-card border flat class="pa-4 mb-4">
      <h2 class="text-subtitle-1 font-weight-medium mb-1">Conservación</h2>
      <p class="text-body-2 text-medium-emphasis mb-3">
        Un pedido cerrado (entregado y cobrado, o rechazado) guarda teléfono y dirección {{ ORDER_DATA_MONTHS }} meses; después se borran aquí. Las ventas y los importes se quedan.
      </p>
      <div class="d-flex align-center flex-wrap ga-3">
        <span class="text-body-2">{{ aStale.length ? `${aStale.length} ${aStale.length === 1 ? 'pedido pasado' : 'pedidos pasados'} de plazo con teléfono o dirección.` : 'Ningún pedido pasado de plazo.' }}</span>
        <template v-if="aStale.length">
          <v-btn v-if="!bConfirmPurge" variant="tonal" color="error" :prepend-icon="mdiDeleteSweepOutline" @click="bConfirmPurge = true">Borrar esos datos</v-btn>
          <v-btn v-else variant="flat" color="error" @click="purge">Borrar de {{ aStale.length }} {{ aStale.length === 1 ? 'pedido' : 'pedidos' }}</v-btn>
        </template>
      </div>
    </v-card>

    <p class="text-caption text-medium-emphasis">
      Fuera de este apartado: para Hacienda y la Seguridad Social cuenta la habitualidad. Si las ventas pasan a ser continuas y con beneficio, son una actividad económica (alta
      censal y, según el caso, autónomos), diga lo que diga cualquier aviso.
    </p>

    <v-snackbar v-model="bNotice" :timeout="4000" color="surface-variant">{{ sNotice }}</v-snackbar>
  </div>
</template>

<style scoped>
.owner {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 12px;
  align-items: start;
}
.rights {
  display: grid;
  grid-template-columns: minmax(220px, 1fr) auto auto;
  gap: 12px;
  align-items: center;
}
.record {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 6px 16px;
  margin: 0;
  font-size: 0.875rem;
}
.record dt {
  font-weight: 600;
}
.record dd {
  margin: 0;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
/* The shop is light: its notice is shown on its own background */
.shop-sample {
  background: #fff;
  border-radius: 12px;
  padding: 2px 14px 12px;
}
@media (max-width: 760px) {
  .owner,
  .rights,
  .record {
    grid-template-columns: 1fr;
  }
  .record dd {
    margin-bottom: 6px;
  }
}
</style>
