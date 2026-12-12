<script setup lang="ts">
/* Commission by code for a quote: a fixed code that orders its piece from
   «Por encargo» in the shop without showing it in the catalogue, optionally only
   for one person. Saving publishes the shop by itself (like discount codes). */
import { mdiCheck, mdiClose, mdiContentCopy, mdiDelete, mdiLockOutline, mdiWhatsapp } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import ShopLiveChip from './ShopLiveChip.vue'
import { PUBLIC_SITE_URL } from '../config'
import { useOpenGuard } from '../composables/useOpenGuard'
import { whatsappNumber } from '../domain/orders'
import { cardOfQuote, privateCardForQuote, privateLink } from '../domain/quoteShop'
import { createRecord, touch } from '../domain/records'
import { firstName } from '../domain/shopCatalog'
import { formatCode, newPrivateCode } from '../domain/shop'
import type { GalleryEntry, Quote } from '../domain/types'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
const oProps = defineProps<{ oQuote: Quote | null }>()
const oDataStore = useDataStore()
const { xs } = useDisplay()

const sFor = ref<string | null>(null)
const bConfirm = ref(false)
const bCopied = ref(false)
const bSaving = ref(false)

const oCard = computed(() => (oProps.oQuote ? cardOfQuote(oProps.oQuote, oDataStore.oData?.gallery ?? []) : undefined))
const sCode = computed(() => (oCard.value?.privateCode ? formatCode(oCard.value.privateCode) : ''))
const sLink = computed(() => (sCode.value ? privateLink(PUBLIC_SITE_URL, sCode.value) : ''))
watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  sFor.value = oCard.value?.privateFor ?? null
  bConfirm.value = false
  bCopied.value = false
})

const aCustomers = computed(() =>
  [...(oDataStore.oData?.customers ?? [])]
    .sort((oLeft, oRight) => Number(!!oRight.invite && !oRight.invite.revoked) - Number(!!oLeft.invite && !oLeft.invite.revoked) || oLeft.name.localeCompare(oRight.name, 'es'))
    .map((oCustomer) => ({ title: oCustomer.name, value: oCustomer.id, subtitle: oCustomer.invite && !oCustomer.invite.revoked ? undefined : 'Sin invitación a la tienda' })),
)
const oFor = computed(() => oDataStore.oData?.customers.find((oCustomer) => oCustomer.id === sFor.value))
const sForWarning = computed(() => (oFor.value && (!oFor.value.invite || oFor.value.invite.revoked) ? `${oFor.value.name} no tiene invitación: hace falta una para entrar en la tienda (Ventas → Clientes).` : ''))
const bPublished = computed(() => !!oCard.value?.published)

/** Stores the card with or without the code; the shop publishes itself after the next sync. */
async function store(oCardToSave: Partial<GalleryEntry> & Pick<GalleryEntry, 'title' | 'photos' | 'showPrintTime' | 'published'>) {
  bSaving.value = true
  try {
    const oClean = { ...oCardToSave } as GalleryEntry
    if (!oClean.privateFor) delete oClean.privateFor
    if (!oClean.privateCode) delete oClean.privateCode
    await oDataStore.upsert('gallery', oClean.id ? touch(oClean) : createRecord<GalleryEntry>(oClean))
  } finally {
    bSaving.value = false
  }
}
async function create() {
  const oData = oDataStore.oData
  if (!oData || !oProps.oQuote) return
  await store({ ...privateCardForQuote(oProps.oQuote, oData), privateCode: newPrivateCode(), ...(sFor.value ? { privateFor: sFor.value } : {}) })
}
async function saveFor() {
  if (!oCard.value) return
  await store({ ...oCard.value, privateFor: sFor.value ?? undefined })
}
async function remove() {
  if (!oCard.value) return
  await store({ ...oCard.value, privateCode: undefined, privateFor: undefined })
  bConfirm.value = false
}
async function copy() {
  try {
    await navigator.clipboard.writeText(sLink.value)
    bCopied.value = true
    setTimeout(() => (bCopied.value = false), 2000)
  } catch {
    /* no clipboard: the link stays selectable in the field */
  }
}
const sWhatsapp = computed(() => {
  const sGreeting = oFor.value ? `Hola ${firstName(oFor.value.name)}, ` : ''
  const sText = `${sGreeting}el encargo «${oCard.value?.title ?? oProps.oQuote?.title ?? ''}» ya se puede pedir en la tienda: ${sLink.value} (código ${sCode.value}).`
  const sNumber = oFor.value?.contact ? whatsappNumber(oFor.value.contact) : ''
  return `https://wa.me/${/^\d{8,}$/.test(sNumber) ? sNumber : ''}?text=${encodeURIComponent(sText)}`
})
</script>

<template>
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="540" :fullscreen="xs" scrollable>
    <v-card v-if="oQuote">
      <v-card-item :title="`Encargo por código: ${oQuote.title}`">
        <template #append><v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" @click="bOpen = false" /></template>
      </v-card-item>
      <v-divider />
      <v-card-text>
        <p class="text-body-2 mb-4">
          Un código fijo para pedir esta pieza desde «Por encargo» en la tienda, con los precios de este presupuesto{{ bPublished ? '' : ', sin que salga en el catálogo' }}. Quien lo
          use necesita además su invitación; el pedido y su avance se ven en «Tus pedidos».
        </p>
        <v-autocomplete v-model="sFor" :items="aCustomers" label="Solo para" clearable hint="Vacío: cualquiera con invitación y el código" persistent-hint :disabled="bSaving" @update:model-value="sCode && saveFor()">
          <template #item="{ props: oItemProps, item }"><v-list-item v-bind="oItemProps" :subtitle="item.subtitle" /></template>
        </v-autocomplete>
        <v-alert v-if="sForWarning" type="warning" variant="tonal" density="compact" class="mt-3">{{ sForWarning }}</v-alert>

        <template v-if="sCode">
          <div class="code mt-5" aria-label="Código del encargo">{{ sCode }}</div>
          <v-text-field :model-value="sLink" label="Enlace" readonly class="mt-3" hide-details @focus="($event.target as HTMLInputElement).select()">
            <template #append-inner>
              <v-btn :icon="bCopied ? mdiCheck : mdiContentCopy" size="small" variant="text" :aria-label="bCopied ? 'Enlace copiado' : 'Copiar enlace'" @mousedown.stop @click.stop="copy" />
            </template>
          </v-text-field>
          <div class="d-flex flex-wrap align-center ga-2 mt-3">
            <v-btn size="small" variant="tonal" :prepend-icon="mdiWhatsapp" :href="sWhatsapp" target="_blank" rel="noopener">Enviar por WhatsApp</v-btn>
            <ShopLiveChip />
          </div>
          <div class="text-caption text-medium-emphasis mt-2">El código no cambia. Los cambios de la pieza y de «Solo para» se publican solos; funcionan en cuanto termina el despliegue (1–2 min).</div>
        </template>
      </v-card-text>
      <v-divider />
      <v-card-actions class="px-4 py-3">
        <template v-if="sCode">
          <v-btn v-if="!bConfirm" :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirm = true">Quitar el código</v-btn>
          <v-btn v-else color="error" variant="flat" :loading="bSaving" @click="remove">Confirmar: el código deja de servir</v-btn>
          <v-spacer />
          <v-btn variant="text" @click="bOpen = false">Cerrar</v-btn>
        </template>
        <template v-else>
          <v-spacer />
          <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="mdiLockOutline" :loading="bSaving" @click="create">Crear código</v-btn>
        </template>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.code {
  font-size: 2rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  font-variant-numeric: tabular-nums;
  text-align: center;
  padding: 12px;
  border-radius: 12px;
  background: rgba(var(--v-theme-primary), 0.1);
}
</style>
