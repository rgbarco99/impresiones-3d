<script setup lang="ts">
/* A customer: name, tier, who introduced them and how to reach them. The tier
   prices their next sales; past sales keep the tier they were made with. */
import { mdiClose, mdiContentCopy, mdiDelete, mdiRefresh, mdiStorefrontOutline, mdiWhatsapp } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { useOpenGuard } from '../composables/useOpenGuard'
import { inviteIsServed, oShopLive } from '../composables/shopLive'
import { PUBLIC_SITE_URL } from '../config'
import { whatsappNumber } from '../domain/orders'
import { pricingOf, tierLabel } from '../domain/pricing'
import { formatCode, newCode, phoneOnFile } from '../domain/shop'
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
    sCopied.value = ''
  },
  { immediate: true },
)

const aCircles = computed(() => pricingOf(oDataStore.oData?.settings ?? {}).circles)
const aOthers = computed(() =>
  (oDataStore.oData?.customers ?? []).filter((oCustomer) => oCustomer.id !== oDraft.value?.id).map((oCustomer) => ({ title: oCustomer.name, value: oCustomer.id })),
)
/* Whether this invitation already opens the shop online (it is published by itself after saving) */
const bServed = ref(false)
watch(
  () => [oDraft.value?.invite?.code, oShopLive.sState, oShopLive.aLookups] as const,
  async ([sCode]) => (bServed.value = !!sCode && (await inviteIsServed(sCode))),
  { immediate: true },
)
const bSavedInvite = computed(() => {
  const oSaved = oDataStore.oData?.customers.find((oCustomer) => oCustomer.id === oDraft.value?.id)
  return !!oSaved?.invite && !oSaved.invite.revoked && oSaved.invite.code === oDraft.value?.invite?.code
})
const sInviteState = computed(() => {
  if (bServed.value) return 'Invitación activa: el enlace ya abre la tienda.'
  if (!bSavedInvite.value) return 'Se activa al guardar: la tienda se publica sola y el enlace funciona en 1–2 min.'
  if (oShopLive.sState === 'publishing' || oShopLive.sState === 'deploying') return 'Publicando: el enlace funcionará en 1–2 min.'
  if (oShopLive.sState === 'error') return `La tienda no se ha publicado: ${oShopLive.sError}`
  return 'Pendiente de publicar.'
})
const bExisting = computed(() => !!oDataStore.oData?.customers.some((oCustomer) => oCustomer.id === oDraft.value?.id))
const iSales = computed(() => (oDataStore.oData?.sales ?? []).filter((oSale) => oSale.customerId === oDraft.value?.id).length)
const sDuplicate = computed(() => {
  const sName = oDraft.value?.name.trim().toLocaleLowerCase('es')
  return sName && oDataStore.oData?.customers.some((oCustomer) => oCustomer.id !== oDraft.value?.id && oCustomer.name.trim().toLocaleLowerCase('es') === sName)
    ? 'Ya hay un cliente con este nombre.'
    : ''
})

/* ── Invitation to the shop ─────────────────────────────────────────── */
const bInvited = computed(() => !!oDraft.value?.invite && !oDraft.value.invite.revoked)
const sLink = computed(() => (oDraft.value?.invite ? `${PUBLIC_SITE_URL}tienda/#${formatCode(oDraft.value.invite.code)}` : ''))
const sCopied = ref('')
const invite = () => oDraft.value && (oDraft.value.invite = { code: newCode(), createdAt: new Date().toISOString() })
const revoke = () => oDraft.value?.invite && (oDraft.value.invite = { ...oDraft.value.invite, revoked: true })
async function copyLink() {
  try {
    await navigator.clipboard.writeText(sLink.value)
    sCopied.value = 'Enlace copiado.'
  } catch {
    sCopied.value = 'No se pudo copiar: seleccionar el enlace y copiarlo.'
  }
}
const sWhatsapp = computed(() => {
  const sText = encodeURIComponent(`Catálogo de impresiones 3D: ${sLink.value}`)
  const sPhone = oDraft.value && phoneOnFile(oDraft.value) ? whatsappNumber(phoneOnFile(oDraft.value)) : ''
  return `https://wa.me/${sPhone}?text=${sText}`
})

/* The shop takes the saved phone when an order leaves it empty; it never sees the number */
const sPhoneHint = computed(() => {
  if (!oDraft.value?.contact?.trim()) return 'Con un teléfono, los pedidos de la tienda pueden dejar el suyo vacío.'
  return phoneOnFile(oDraft.value)
    ? 'Los pedidos de la tienda pueden dejar el teléfono vacío: se usa este, sin mostrarlo.'
    : 'No es un teléfono: la tienda lo pide en cada pedido.'
})

async function save() {
  const oCustomer = oDraft.value
  if (!oCustomer || !oCustomer.name.trim() || sDuplicate.value) return
  const oClean: Customer = { ...oCustomer, name: oCustomer.name.trim() }
  for (const sKey of ['contact', 'address', 'notes', 'referredBy'] as const) {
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
        <div class="fields">
          <v-text-field v-model="oDraft.name" label="Nombre" :error-messages="sDuplicate" autofocus />
          <div>
            <div class="text-subtitle-2 mb-2">Tier</div>
            <div class="d-flex flex-wrap ga-2" role="radiogroup" aria-label="Tier del cliente">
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
          </div>
          <v-autocomplete v-model="oDraft.referredBy" :items="aOthers" label="Presentado por" clearable />
          <v-text-field v-model="oDraft.contact" label="Contacto" placeholder="Teléfono, Instagram…" :hint="sPhoneHint" persistent-hint />
          <v-textarea v-model="oDraft.address" label="Dirección de envío" rows="2" auto-grow hint="Para los pedidos con envío. Privada: no se publica." persistent-hint />
          <v-textarea v-model="oDraft.notes" label="Notas" rows="2" auto-grow hide-details />
        </div>

        <div class="invite mt-5">
          <div class="d-flex align-center ga-2 mb-1"><v-icon :icon="mdiStorefrontOutline" size="20" color="primary" /><span class="font-weight-bold">Invitación a la tienda</span></div>
          <template v-if="bInvited">
            <div class="text-body-2 text-medium-emphasis mb-1">Abre el catálogo con los precios de su tier.</div>
            <div class="text-body-2 mb-2" :class="bServed ? 'text-success' : 'text-medium-emphasis'" role="status">{{ sInviteState }}</div>
            <v-text-field :model-value="sLink" label="Enlace" readonly hide-details density="compact" class="invite__link mt-3" @focus="($event.target as HTMLInputElement).select()" />
            <div class="d-flex flex-wrap ga-2 mt-2">
              <v-btn size="small" variant="tonal" color="primary" :prepend-icon="mdiContentCopy" @click="copyLink">Copiar enlace</v-btn>
              <v-btn size="small" variant="tonal" :prepend-icon="mdiWhatsapp" :href="sWhatsapp" target="_blank" rel="noopener">WhatsApp</v-btn>
              <v-btn size="small" variant="text" :prepend-icon="mdiRefresh" @click="invite">Nuevo código</v-btn>
              <v-btn size="small" variant="text" color="error" @click="revoke">Retirar</v-btn>
            </div>
            <div v-if="sCopied" class="text-caption text-medium-emphasis mt-1">{{ sCopied }}</div>
          </template>
          <template v-else>
            <div class="text-body-2 text-medium-emphasis mb-2">{{ oDraft.invite?.revoked ? 'Invitación retirada: al guardar, la tienda se publica sola y el enlace deja de funcionar en 1–2 min.' : 'Sin invitación: no puede ver la tienda.' }}</div>
            <v-btn size="small" variant="tonal" color="primary" :prepend-icon="mdiStorefrontOutline" @click="invite">Crear invitación</v-btn>
          </template>
        </div>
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

<style scoped>
.fields {
  display: grid;
  gap: 16px;
}
.invite {
  padding: 14px 16px;
  border-radius: 12px;
  background: rgba(var(--v-theme-on-surface), 0.04);
}
</style>
