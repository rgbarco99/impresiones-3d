<script setup lang="ts">
import { useOpenGuard } from '../composables/useOpenGuard'
/* Editor of one shopping list item. Spares of the printer add their real cost
   to the value being amortized. */
import { mdiCartOutline, mdiClose, mdiDelete, mdiNoteTextOutline, mdiOpenInNew, mdiPrinter3dNozzleOutline, mdiTagOutline } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { amortizationBase, todayIso } from '../domain/calc'
import { cloneRecord, createRecord, touch } from '../domain/records'
import { shoppingIcon } from '../domain/shopping'
import type { ShoppingItem } from '../domain/types'
import { formatEur } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
const oProps = defineProps<{ oItem: ShoppingItem | null; oPatch?: Partial<ShoppingItem>; sDefaultBlock?: string }>()

const oDataStore = useDataStore()
const { smAndDown } = useDisplay()

type ItemDraft = Omit<ShoppingItem, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<ShoppingItem, 'id' | 'createdAt' | 'updatedAt'>>
const emptyItem = (): ItemDraft => ({ item: '', bought: false, isPrinterSpare: false, ...(oProps.sDefaultBlock ? { block: oProps.sDefaultBlock } : {}) })

const oDraft = ref<ItemDraft>(emptyItem())
const sError = ref('')
const bConfirmDelete = ref(false)

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  oDraft.value = oProps.oItem ? cloneRecord(oProps.oItem) : emptyItem()
  if (oProps.oPatch) Object.assign(oDraft.value, oProps.oPatch)
  sError.value = ''
  bConfirmDelete.value = false
})

/* Bought: the date defaults to today */
watch(
  () => oDraft.value.bought,
  (bBought) => {
    if (bBought && !oDraft.value.purchaseDate) oDraft.value.purchaseDate = todayIso()
  },
)

const aBlocks = computed(() =>
  [...new Set((oDataStore.oData?.shopping ?? []).map((oItem) => oItem.block).filter((sBlock): sBlock is string => !!sBlock))].sort((sLeft, sRight) =>
    sLeft.localeCompare(sRight, 'es', { numeric: true }),
  ),
)

/* Amortization: base now and with this item */
const fBaseNow = computed(() => (oDataStore.oData ? amortizationBase(oDataStore.oData) : 0))
const fBaseWith = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return 0
  const aOthers = oData.shopping.filter((oItem) => oItem.id !== oDraft.value.id)
  return amortizationBase({ settings: oData.settings, shopping: [...aOthers, sanitize(oDraft.value) as ShoppingItem] })
})

function sanitize(oItem: ItemDraft): ItemDraft {
  const oClean: ItemDraft = { ...oItem, item: oItem.item.trim() }
  for (const sKey of ['min', 'max', 'actualCost'] as const) {
    const vValue = oClean[sKey] as unknown
    if (vValue === '' || vValue === null || vValue === undefined || Number.isNaN(Number(vValue))) delete oClean[sKey]
    else oClean[sKey] = Number(vValue)
  }
  for (const sKey of ['block', 'purpose', 'link', 'notes', 'purchaseDate'] as const) if (!oClean[sKey]?.toString().trim()) delete oClean[sKey]
  if (oClean.link) oClean.link = oClean.link.trim()
  return oClean
}

const save = async () => {
  const oClean = sanitize(oDraft.value)
  if (!oClean.item) return void (sError.value = 'Falta el nombre del artículo.')
  if (oClean.min !== undefined && oClean.max !== undefined && oClean.min > oClean.max) return void (sError.value = 'El mínimo previsto supera al máximo.')
  await oDataStore.upsert('shopping', oClean.id ? touch(oClean as ShoppingItem) : createRecord<ShoppingItem>(oClean))
  bOpen.value = false
}

/* A link button inside the field never navigates: the field takes the click */
const openLink = () => {
  const sUrl = oDraft.value.link?.trim()
  if (sUrl) window.open(sUrl, '_blank', 'noopener')
}

const remove = async () => {
  if (!oDraft.value.id) return
  await oDataStore.remove('shopping', oDraft.value.id)
  bOpen.value = false
}
</script>

<template>
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="820" :fullscreen="smAndDown" scrollable>
    <v-card class="editor">
      <div class="editor__head">
        <v-icon :icon="shoppingIcon(oDraft)" size="28" color="primary" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">{{ oDraft.id ? 'Compra' : 'Nuevo artículo' }}</div>
          <input v-model="oDraft.item" class="editor__title" placeholder="Nombre del artículo" aria-label="Nombre del artículo" />
        </div>
        <v-switch v-model="oDraft.bought" color="success" label="Comprado" hide-details inset density="compact" class="flex-grow-0 editor__status" />
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" class="editor__close" @click="bOpen = false" />
      </div>
      <v-divider />

      <v-card-text class="editor__main">
        <section class="form-section">
          <div class="form-section__title"><v-icon :icon="mdiTagOutline" size="20" color="primary" />Artículo</div>
          <v-row dense>
            <v-col cols="12" sm="5"><v-combobox v-model="oDraft.block" :items="aBlocks" label="Bloque" hint="Prioridad o grupo de la lista" persistent-hint /></v-col>
            <v-col cols="12" sm="7"><v-text-field v-model="oDraft.purpose" label="Para qué" /></v-col>
            <v-col cols="12">
              <v-text-field v-model="oDraft.link" label="Enlace del artículo" type="url" placeholder="https://" persistent-placeholder>
                <template v-if="oDraft.link" #append-inner>
                  <v-btn :icon="mdiOpenInNew" size="small" variant="text" aria-label="Abrir enlace" @mousedown.stop @click.stop="openLink" />
                </template>
              </v-text-field>
            </v-col>
          </v-row>
        </section>

        <section class="form-section">
          <div class="form-section__title"><v-icon :icon="mdiCartOutline" size="20" color="primary" />Precio</div>
          <v-row dense>
            <v-col cols="6" sm="3"><v-text-field v-model.number="oDraft.min" type="number" min="0" step="0.01" label="Mínimo previsto (€)" /></v-col>
            <v-col cols="6" sm="3"><v-text-field v-model.number="oDraft.max" type="number" min="0" step="0.01" label="Máximo previsto (€)" /></v-col>
            <v-col cols="6" sm="3">
              <v-text-field v-model.number="oDraft.actualCost" type="number" min="0" step="0.01" label="Coste real (€)" :autofocus="oDraft.bought && !oDraft.actualCost" />
            </v-col>
            <v-col cols="6" sm="3"><v-text-field v-model="oDraft.purchaseDate" type="date" label="Fecha de compra" :disabled="!oDraft.bought" /></v-col>
          </v-row>
        </section>

        <section class="form-section">
          <div class="form-section__title"><v-icon :icon="mdiPrinter3dNozzleOutline" size="20" color="primary" />Amortización</div>
          <v-switch v-model="oDraft.isPrinterSpare" color="primary" label="Recambio o mejora de la impresora" hide-details inset density="compact" />
          <div class="text-body-2 text-medium-emphasis mt-2 text-tabular">
            <template v-if="oDraft.isPrinterSpare && oDraft.bought && Number(oDraft.actualCost) > 0">
              Su coste real se suma al valor a amortizar: {{ formatEur(fBaseNow) }} → {{ formatEur(fBaseWith) }}.
            </template>
            <template v-else-if="oDraft.isPrinterSpare">Se suma al valor a amortizar cuando esté comprado y tenga coste real.</template>
            <template v-else>Boquillas, placas, piezas de repuesto… Su coste se suma al valor de la impresora a amortizar.</template>
          </div>
        </section>

        <section class="form-section">
          <div class="form-section__title"><v-icon :icon="mdiNoteTextOutline" size="20" color="primary" />Notas</div>
          <v-textarea v-model="oDraft.notes" label="Notas" rows="3" auto-grow />
        </section>
        <v-alert v-if="sError" type="error" variant="tonal" density="compact">{{ sError }}</v-alert>
      </v-card-text>

      <v-divider />
      <v-card-actions class="editor__actions ga-2">
        <template v-if="oDraft.id">
          <v-btn v-if="!bConfirmDelete" :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirmDelete = true">Eliminar</v-btn>
          <v-btn v-else color="error" variant="flat" @click="remove">Confirmar eliminación</v-btn>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" min-width="120" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
