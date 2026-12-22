<script setup lang="ts">
/* Reads a screenshot or a photo of a purchase and turns it into shopping list
   items: a ticket or an invoice (already bought, with its real cost) or the
   basket of a shop (still to buy, as the expected price). What the OCR reads is
   never taken for granted: every line can be corrected, marked as a printer
   spare or left out before anything is saved. */
import { mdiClipboardTextOutline, mdiClose, mdiContentPaste, mdiFileUploadOutline, mdiPrinter3dNozzleOutline, mdiTextRecognition } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { todayIso } from '../domain/calc'
import { purchaseSum, readPurchaseShot } from '../domain/purchaseShot'
import { createRecord } from '../domain/records'
import type { ShoppingItem } from '../domain/types'
import { formatEur } from '../lib/format'
import { clipboardImage, readTextLines } from '../lib/ocr'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const oDataStore = useDataStore()
const { smAndDown } = useDisplay()

/** What the screenshot is: it decides whether the articles come in bought or pending. */
type ShotKind = 'ticket' | 'basket'
const sKind = ref<ShotKind>('ticket')
const sBlock = ref<string | undefined>(undefined)
const sPurchaseDate = ref(todayIso())

interface Row {
  bKeep: boolean
  sName: string
  fPrice: number | string
  bSpare: boolean
}
const aRows = ref<Row[]>([])
/* What the reader saw, shown when nothing was recognised: it says why */
const aRead = ref<string[]>([])
const fShotTotal = ref<number | undefined>(undefined)
const bReading = ref(false)
const sError = ref('')
const oInput = ref<HTMLInputElement | null>(null)
const bDragging = ref(false)

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  aRows.value = []
  aRead.value = []
  fShotTotal.value = undefined
  sError.value = ''
  sPurchaseDate.value = todayIso()
})

const aBlocks = computed(() =>
  [...new Set((oDataStore.oData?.shopping ?? []).map((oItem) => oItem.block).filter((sValue): sValue is string => !!sValue))].sort((sLeft, sRight) =>
    sLeft.localeCompare(sRight, 'es', { numeric: true }),
  ),
)

const aKept = computed(() => aRows.value.filter((oRow) => oRow.bKeep && oRow.sName.trim()))
const fSum = computed(() => purchaseSum(aKept.value.map((oRow) => ({ sName: oRow.sName, fPrice: Number(oRow.fPrice) || 0, iUnits: 1 }))))
/** The ticket says one thing and the lines add up to another: OCR dropped something. */
const bMismatch = computed(() => fShotTotal.value !== undefined && Math.abs(fSum.value - fShotTotal.value) >= 0.02)

async function read(oBlob: Blob) {
  bReading.value = true
  sError.value = ''
  try {
    aRead.value = await readTextLines(oBlob)
    const oShot = readPurchaseShot(aRead.value)
    aRows.value = oShot.aLines.map((oLine) => ({
      bKeep: true,
      // Units stay in the name: the list has one line per article, not per unit
      sName: oLine.iUnits > 1 ? `${oLine.iUnits} × ${oLine.sName}` : oLine.sName,
      fPrice: oLine.fPrice,
      bSpare: false,
    }))
    fShotTotal.value = oShot.fTotal
    if (aRows.value.length === 0) sError.value = 'No se ha reconocido ningún artículo con su precio. Puede añadirse a mano desde «Nuevo artículo».'
  } catch (oError) {
    sError.value = oError instanceof Error ? oError.message : 'No se ha podido leer la captura.'
  } finally {
    bReading.value = false
  }
}

const onInput = (oEvent: Event) => {
  const oFile = (oEvent.target as HTMLInputElement).files?.[0]
  ;(oEvent.target as HTMLInputElement).value = ''
  if (oFile) void read(oFile)
}
const onDrop = (oEvent: DragEvent) => {
  bDragging.value = false
  const oFile = oEvent.dataTransfer?.files?.[0]
  if (oFile) void read(oFile)
}
async function fromClipboard() {
  const oBlob = await clipboardImage()
  if (!oBlob) return void (sError.value = 'No hay ninguna imagen en el portapapeles.')
  await read(oBlob)
}

const removeRow = (iIndex: number) => aRows.value.splice(iIndex, 1)

const save = async () => {
  const bBought = sKind.value === 'ticket'
  for (const oRow of aKept.value) {
    const fPrice = Number(oRow.fPrice) || 0
    await oDataStore.upsert(
      'shopping',
      createRecord<ShoppingItem>({
        item: oRow.sName.trim(),
        bought: bBought,
        isPrinterSpare: oRow.bSpare,
        ...(sBlock.value ? { block: sBlock.value } : {}),
        // A ticket brings the real cost; a basket, the price expected
        ...(bBought ? { actualCost: fPrice, purchaseDate: sPurchaseDate.value } : { min: fPrice, max: fPrice }),
      }),
    )
  }
  bOpen.value = false
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="900" :fullscreen="smAndDown" scrollable>
    <v-card class="editor">
      <div class="editor__head">
        <v-icon :icon="mdiTextRecognition" size="28" color="primary" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">Compras</div>
          <div class="text-h6">Leer una captura</div>
        </div>
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" class="editor__close" @click="bOpen = false" />
      </div>
      <v-divider />

      <v-card-text class="editor__main">
        <input ref="oInput" type="file" accept="image/*" hidden @change="onInput" />

        <!-- What the capture is, and where the articles go -->
        <div class="pick-row">
          <v-btn-toggle v-model="sKind" mandatory density="comfortable" variant="outlined" divided color="primary">
            <v-btn value="ticket">Ticket o factura</v-btn>
            <v-btn value="basket">Carrito</v-btn>
          </v-btn-toggle>
          <v-combobox v-model="sBlock" :items="aBlocks" label="Bloque" density="compact" hide-details class="pick-row__block" />
          <v-text-field v-if="sKind === 'ticket'" v-model="sPurchaseDate" type="date" label="Fecha de compra" density="compact" hide-details class="pick-row__date" />
        </div>
        <div class="text-caption text-medium-emphasis">
          {{ sKind === 'ticket' ? 'Los artículos entran como comprados, con su coste real.' : 'Los artículos entran por comprar, con ese precio como previsto.' }}
        </div>

        <div
          class="dropzone"
          :class="{ 'dropzone--active': bDragging }"
          role="button"
          tabindex="0"
          @click="oInput?.click()"
          @keydown.enter="oInput?.click()"
          @dragover.prevent="bDragging = true"
          @dragleave="bDragging = false"
          @drop.prevent="onDrop"
        >
          <v-icon :icon="mdiFileUploadOutline" size="22" color="primary" />
          <div>
            <div class="font-weight-medium">Seleccionar o arrastrar la captura</div>
            <div class="text-body-2 text-medium-emphasis">Foto del ticket o captura del carrito. La primera lectura descarga el lector de texto.</div>
          </div>
          <v-spacer />
          <v-btn variant="tonal" color="primary" :prepend-icon="mdiContentPaste" :loading="bReading" @click.stop="fromClipboard">Pegar</v-btn>
        </div>

        <v-progress-linear v-if="bReading" indeterminate color="primary" />
        <v-alert v-if="sError" type="info" variant="tonal" density="compact">
          {{ sError }}
          <details v-if="aRead.length" class="mt-1">
            <summary class="text-caption">Texto leído ({{ aRead.length }} líneas)</summary>
            <div class="text-caption read-text">{{ aRead.join(' · ') }}</div>
          </details>
        </v-alert>

        <section v-if="aRows.length" class="form-section">
          <div class="form-section__title">
            <v-icon :icon="mdiClipboardTextOutline" size="20" color="primary" />
            Artículos leídos
            <span class="text-body-2 text-medium-emphasis font-weight-regular ms-2 text-tabular">
              {{ aKept.length }} de {{ aRows.length }} · {{ formatEur(fSum) }}
              <template v-if="fShotTotal !== undefined"> de {{ formatEur(fShotTotal) }}</template>
            </span>
            <v-spacer />
            <span v-if="bMismatch" class="text-caption text-warning">La suma no cuadra con el total: falta alguna línea o algún precio está mal leído.</span>
          </div>

          <div v-for="(oRow, iIndex) in aRows" :key="iIndex" class="read-row">
            <v-checkbox-btn v-model="oRow.bKeep" density="compact" :aria-label="`Incluir ${oRow.sName}`" hide-details class="read-row__keep" />
            <v-text-field v-model="oRow.sName" density="compact" hide-details :aria-label="`Nombre del artículo ${iIndex + 1}`" class="read-row__name" />
            <v-text-field v-model.number="oRow.fPrice" type="number" min="0" step="0.01" density="compact" hide-details suffix="€" :aria-label="`Precio de ${oRow.sName}`" class="read-row__price" />
            <v-btn
              :icon="mdiPrinter3dNozzleOutline"
              :color="oRow.bSpare ? 'tertiary' : undefined"
              :variant="oRow.bSpare ? 'tonal' : 'text'"
              size="small"
              :aria-pressed="oRow.bSpare"
              aria-label="Recambio de la impresora: suma a la amortización"
              title="Recambio de la impresora: suma a la amortización"
              @click="oRow.bSpare = !oRow.bSpare"
            />
            <v-btn :icon="mdiClose" variant="text" size="small" aria-label="Quitar esta línea" title="Quitar esta línea" @click="removeRow(iIndex)" />
          </div>
        </section>
      </v-card-text>

      <v-divider />
      <v-card-actions class="editor__actions ga-2">
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" min-width="140" :disabled="aKept.length === 0" @click="save">
          Añadir {{ aKept.length === 1 ? '1 artículo' : `${aKept.length} artículos` }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.pick-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.pick-row__block {
  flex: 1 1 180px;
  max-width: 260px;
}
.pick-row__date {
  flex: 0 1 180px;
}
.dropzone {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  border: 1px dashed rgba(var(--v-theme-primary), 0.5);
  border-radius: 12px;
  cursor: pointer;
}
.dropzone--active,
.dropzone:hover,
.dropzone:focus-visible {
  background: rgba(var(--v-theme-primary), 0.06);
  outline: none;
}
.read-text {
  max-height: 140px;
  overflow: auto;
}
/* Flex, not grid: every Vuetify field is a v-input that grows on its own */
.read-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.read-row + .read-row {
  margin-top: 6px;
}
.read-row__keep {
  flex: none;
}
.read-row__name {
  flex: 1 1 220px;
  min-width: 0;
}
.read-row__price {
  flex: 0 0 120px;
}
.read-row__price :deep(input) {
  text-align: right;
}
</style>
