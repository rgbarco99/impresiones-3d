<script setup lang="ts">
/* Is there filament enough to finish a piece? Adds up what its unprinted plates
   need, spool by spool, against what each spool has left and the unopened spares
   of the same material and colour. What is missing goes to the shopping list
   with one click. */
import { mdiAlertOutline, mdiCartPlus, mdiCheckCircleOutline, mdiClose, mdiScaleBalance } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import ColorSwatch from './ColorSwatch.vue'
import { materialCheck, partsToPrint, type MaterialNeed } from '../domain/materialCheck'
import { createRecord } from '../domain/records'
import type { ShoppingItem } from '../domain/types'
import { formatEur, formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const oProps = defineProps<{ sProjectId?: string }>()

const oDataStore = useDataStore()
const { smAndDown } = useDisplay()

const sProject = ref<string | null>(null)
const sAdded = ref('')

/** Pieces with something still to print: the only ones worth checking. */
const aPieces = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  return oData.projects
    .map((oProject) => ({ sValue: oProject.id, sTitle: oProject.name, iLeft: partsToPrint(oData.prints.filter((oPrint) => oPrint.projectId === oProject.id)).length }))
    .filter((oPiece) => oPiece.iLeft > 0)
    .sort((oLeft, oRight) => oLeft.sTitle.localeCompare(oRight.sTitle, 'es'))
})

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  sAdded.value = ''
  sProject.value = oProps.sProjectId ?? sProject.value ?? aPieces.value[0]?.sValue ?? null
})

const oCheck = computed(() => {
  const oData = oDataStore.oData
  if (!oData || !sProject.value) return null
  return materialCheck({ id: sProject.value }, oData)
})

const sGrams = (fGrams: number) => `${formatNumber(Math.round(fGrams))} g`
const sSpoolName = (oNeed: MaterialNeed) => `${oNeed.oFilament.material} ${oNeed.oFilament.color}`

/** One line: enough, or how much is missing. */
const sVerdict = computed(() => {
  const oResult = oCheck.value
  if (!oResult) return ''
  if (oResult.iParts === 0) return 'No queda ninguna placa por imprimir de esta pieza.'
  const sParts = oResult.iParts === 1 ? '1 placa' : `${oResult.iParts} placas`
  return oResult.fMissingG > 0
    ? `Faltan ${sGrams(oResult.fMissingG)} de los ${sGrams(oResult.fNeedG)} que piden ${sParts}.`
    : `Hay material para ${sParts}: ${sGrams(oResult.fNeedG)} en total.`
})

/** Already on the list and not bought: it is not added twice. */
const pendingItem = (sName: string): ShoppingItem | undefined =>
  oDataStore.oData?.shopping.find((oItem) => !oItem.bought && oItem.item.trim().toLocaleLowerCase('es') === sName.trim().toLocaleLowerCase('es'))

const itemNameOf = (oNeed: MaterialNeed) => `${oNeed.oFilament.brand} ${oNeed.oFilament.material} ${oNeed.oFilament.color}`.replace(/\s{2,}/g, ' ').trim()

const addToList = async (oNeed: MaterialNeed) => {
  const sName = itemNameOf(oNeed)
  const sPiece = aPieces.value.find((oPiece) => oPiece.sValue === sProject.value)?.sTitle ?? ''
  await oDataStore.upsert(
    'shopping',
    createRecord<ShoppingItem>({
      item: sName,
      bought: false,
      isPrinterSpare: false,
      block: 'Filamento',
      purpose: `Faltan ${sGrams(oNeed.fMissingG)} para «${sPiece}»`,
      ...(oNeed.oFilament.price > 0 ? { min: oNeed.oFilament.price, max: oNeed.oFilament.price } : {}),
    }),
  )
  sAdded.value = `${sName} está en la lista por comprar.`
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="860" :fullscreen="smAndDown" scrollable>
    <v-card class="editor">
      <div class="editor__head">
        <v-icon :icon="mdiScaleBalance" size="28" color="primary" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">Compras</div>
          <div class="text-h6">Material para una pieza</div>
        </div>
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" class="editor__close" @click="bOpen = false" />
      </div>
      <v-divider />

      <v-card-text class="editor__main">
        <div class="head-row">
          <v-select
            v-model="sProject"
            :items="aPieces"
            item-title="sTitle"
            item-value="sValue"
            label="Pieza"
            density="compact"
            hide-details
            class="head-row__piece"
            no-data-text="Ninguna pieza con placas por imprimir"
          />
          <div v-if="oCheck" class="text-body-2 text-tabular" :class="oCheck.fMissingG > 0 ? 'text-warning' : 'text-medium-emphasis'">
            <v-icon :icon="oCheck.fMissingG > 0 ? mdiAlertOutline : mdiCheckCircleOutline" size="18" class="mr-1" />{{ sVerdict }}
          </div>
        </div>

        <v-alert v-if="sAdded" type="success" variant="tonal" density="compact" closable @click:close="sAdded = ''">{{ sAdded }}</v-alert>

        <template v-if="oCheck && oCheck.aNeeds.length">
          <div class="needs">
            <div class="need-row need-row--head">
              <span />
              <span>Bobina</span>
              <span class="text-end">Necesario</span>
              <span class="text-end">Queda</span>
              <span class="text-end">Falta</span>
              <span />
            </div>
            <div v-for="oNeed in oCheck.aNeeds" :key="oNeed.oFilament.id" class="need-row" :class="{ 'need-row--short': oNeed.fMissingG > 0 }">
              <ColorSwatch :s-color="oNeed.oFilament.colorHex" :i-size="18" />
              <div>
                <div class="font-weight-medium">{{ sSpoolName(oNeed) }}</div>
                <div v-if="oNeed.iSpares" class="text-caption text-medium-emphasis">
                  {{ oNeed.iSpares === 1 ? '1 bobina sin abrir' : `${oNeed.iSpares} bobinas sin abrir` }} ({{ sGrams(oNeed.fSpareG) }})
                </div>
              </div>
              <span class="text-end text-tabular" data-label="Necesario">{{ sGrams(oNeed.fNeedG) }}</span>
              <span class="text-end text-tabular text-medium-emphasis" data-label="Queda">{{ sGrams(oNeed.fRemainingG) }}</span>
              <span class="text-end text-tabular" data-label="Falta" :class="oNeed.fMissingG > 0 ? 'text-error font-weight-medium' : 'text-success'">
                {{ oNeed.fMissingG > 0 ? sGrams(oNeed.fMissingG) : '—' }}
              </span>
              <span>
                <v-btn
                  v-if="oNeed.fMissingG > 0 && !pendingItem(itemNameOf(oNeed))"
                  size="small"
                  variant="tonal"
                  color="primary"
                  :prepend-icon="mdiCartPlus"
                  @click="addToList(oNeed)"
                >
                  Añadir{{ oNeed.oFilament.price > 0 ? ` · ${formatEur(oNeed.oFilament.price)}` : '' }}
                </v-btn>
                <span v-else-if="oNeed.fMissingG > 0" class="text-caption text-medium-emphasis">Ya en la lista</span>
              </span>
            </div>
          </div>
        </template>

        <v-alert v-if="oCheck?.aUnassigned.length" type="info" variant="tonal" density="compact">
          Sin bobina elegida todavía: {{ oCheck.aUnassigned.map((oPart) => `${oPart.sTitle} (${sGrams(oPart.fGrams)})`).join(', ') }}. Esos gramos no se reparten entre bobinas.
        </v-alert>
        <v-alert v-if="oCheck?.aUnknownSpools.length" type="warning" variant="tonal" density="compact">
          Alguna parte apunta a una bobina que ya no está en Filamentos: {{ sGrams(oCheck.aUnknownSpools.reduce((fSum, oSpool) => fSum + oSpool.fGrams, 0)) }} sin comprobar.
        </v-alert>

        <v-empty-state v-if="aPieces.length === 0" :icon="mdiScaleBalance" title="Nada por imprimir" text="Ninguna pieza tiene placas pendientes ni fallos por repetir." />
      </v-card-text>

      <v-divider />
      <v-card-actions class="editor__actions">
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cerrar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.head-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
}
.head-row__piece {
  flex: 1 1 240px;
  max-width: 340px;
}
.needs {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
  overflow: hidden;
}
.need-row {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) 100px 90px 90px 150px;
  align-items: center;
  gap: 12px;
  padding: 8px 14px;
  border-top: 1px solid rgba(var(--v-border-color), 0.08);
}
.need-row:first-child {
  border-top: none;
}
.need-row--head {
  font-size: 0.8125rem;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.need-row--short {
  background: rgba(var(--v-theme-error), 0.06);
}
@media (max-width: 599px) {
  .need-row--head {
    display: none;
  }
  .need-row {
    grid-template-columns: 24px minmax(0, 1fr) 90px;
    row-gap: 4px;
  }
  /* Without the header row, each figure says what it is */
  .need-row > [data-label] {
    grid-column: 2 / -1;
    text-align: left !important;
  }
  .need-row > [data-label]::before {
    content: attr(data-label) ': ';
    color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
    font-weight: 400;
  }
  .need-row > :last-child {
    grid-column: 1 / -1;
  }
}
</style>
