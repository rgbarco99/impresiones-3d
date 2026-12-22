<script setup lang="ts">
/* Shopping list by block: what is left to buy (with its expected range), what was
   bought (with its real cost) and the printer spares that add to the amortization. */
import {
  mdiAlertOutline,
  mdiCartOutline,
  mdiCashMultiple,
  mdiChartLine,
  mdiMagnify,
  mdiNoteTextOutline,
  mdiOpenInNew,
  mdiPlus,
  mdiPrinter3dNozzleOutline,
  mdiScaleBalance,
  mdiTextRecognition,
} from '@mdi/js'
import { computed, ref } from 'vue'
import { useDisplay } from 'vuetify'
import MaterialCheckDialog from '../components/MaterialCheckDialog.vue'
import PurchaseShotDialog from '../components/PurchaseShotDialog.vue'
import ShoppingDialog from '../components/ShoppingDialog.vue'
import { todayIso } from '../domain/calc'
import { touch } from '../domain/records'
import { blockIcon, shoppingIcon } from '../domain/shopping'
import type { ShoppingItem } from '../domain/types'
import { formatEur, formatShortDate } from '../lib/format'
import { useDataStore } from '../stores/data'
import { searchQuery, useSearchText } from '../composables/useSearch'

const oDataStore = useDataStore()
const { mdAndUp, xs } = useDisplay()

/* Reading a ticket or a basket, and checking the filament of a piece */
const bShot = ref(false)
const bMaterial = ref(false)

type Filter = 'pending' | 'bought' | 'all'
const sFilter = ref<Filter>('pending')
const sSearch = useSearchText()

const aItems = computed(() => oDataStore.oData?.shopping ?? [])
const NO_BLOCK = 'Sin bloque'

const hasCost = (oItem: ShoppingItem) => Number(oItem.actualCost) > 0
const range = (fMin: number | undefined, fMax: number | undefined): string => {
  if (fMin === undefined && fMax === undefined) return '—'
  if (fMin === undefined || fMax === undefined || fMin === fMax) return formatEur((fMin ?? fMax) as number)
  return `${formatEur(fMin).replace(/\s?€/, '')}–${formatEur(fMax)}`
}

/* ── Figures ────────────────────────────────────────────────────────── */
const oSummary = computed(() => {
  const aBought = aItems.value.filter((oItem) => oItem.bought)
  const aPending = aItems.value.filter((oItem) => !oItem.bought)
  const fSpent = aBought.reduce((fSum, oItem) => fSum + (Number(oItem.actualCost) || 0), 0)
  const fPendingMin = aPending.reduce((fSum, oItem) => fSum + (oItem.min ?? oItem.max ?? 0), 0)
  const fPendingMax = aPending.reduce((fSum, oItem) => fSum + (oItem.max ?? oItem.min ?? 0), 0)
  // Real cost against the expected maximum, only where both are known
  const aCompared = aBought.filter((oItem) => hasCost(oItem) && oItem.max !== undefined)
  const fDeviation = aCompared.reduce((fSum, oItem) => fSum + (Number(oItem.actualCost) - (oItem.max as number)), 0)
  const fSpares = aBought.filter((oItem) => oItem.isPrinterSpare).reduce((fSum, oItem) => fSum + (Number(oItem.actualCost) || 0), 0)
  return {
    fSpent,
    iBought: aBought.length,
    iPending: aPending.length,
    fPendingMin,
    fPendingMax,
    fDeviation,
    iCompared: aCompared.length,
    fSpares,
    iSpares: aBought.filter((oItem) => oItem.isPrinterSpare).length,
    iWithoutCost: aBought.filter((oItem) => !hasCost(oItem)).length,
  }
})

/* ── Groups by block ────────────────────────────────────────────────── */
const aGroups = computed(() => {
  const sQuery = searchQuery(sSearch.value)
  const mGroups = new Map<string, ShoppingItem[]>()
  for (const oItem of aItems.value) {
    if (sFilter.value === 'pending' && oItem.bought) continue
    if (sFilter.value === 'bought' && !oItem.bought) continue
    if (sQuery && !`${oItem.item} ${oItem.purpose ?? ''} ${oItem.notes ?? ''}`.toLocaleLowerCase('es').includes(sQuery)) continue
    const sBlock = oItem.block?.trim() || NO_BLOCK
    mGroups.set(sBlock, [...(mGroups.get(sBlock) ?? []), oItem])
  }
  return [...mGroups]
    .sort(([sLeft], [sRight]) => (sLeft === NO_BLOCK ? 1 : sRight === NO_BLOCK ? -1 : sLeft.localeCompare(sRight, 'es', { numeric: true })))
    .map(([sBlock, aGroupItems]) => {
      const aSorted = [...aGroupItems].sort((oLeft, oRight) => Number(oLeft.bought) - Number(oRight.bought) || oLeft.item.localeCompare(oRight.item, 'es'))
      const aPending = aSorted.filter((oItem) => !oItem.bought)
      return {
        sBlock,
        aItems: aSorted,
        sPending: aPending.length ? range(aPending.reduce((fSum, oItem) => fSum + (oItem.min ?? oItem.max ?? 0), 0), aPending.reduce((fSum, oItem) => fSum + (oItem.max ?? oItem.min ?? 0), 0)) : '',
        fSpent: aSorted.filter((oItem) => oItem.bought).reduce((fSum, oItem) => fSum + (Number(oItem.actualCost) || 0), 0),
        iPending: aPending.length,
      }
    })
})

/* ── Editing ────────────────────────────────────────────────────────── */
const bDialog = ref(false)
const oSelected = ref<ShoppingItem | null>(null)
const oPatch = ref<Partial<ShoppingItem> | undefined>(undefined)
const sNewBlock = ref<string | undefined>(undefined)
const openEditor = (oItem: ShoppingItem | null, oChanges?: Partial<ShoppingItem>, sBlock?: string) => {
  oSelected.value = oItem
  oPatch.value = oChanges
  sNewBlock.value = sBlock
  bDialog.value = true
}

const openLink = (oItem: ShoppingItem) => oItem.link && window.open(oItem.link, '_blank', 'noopener')
/** Shop name for the link button: "amazon.es" */
const linkHost = (sUrl: string) => {
  try {
    return new URL(sUrl).hostname.replace(/^www\./, '')
  } catch {
    return 'Enlace'
  }
}

/** Ticking an item: bought today. Without a real cost yet, the editor opens to type it. */
const toggleBought = async (oItem: ShoppingItem) => {
  if (oItem.bought) {
    const { purchaseDate: _sDate, ...oRest } = oItem
    await oDataStore.upsert('shopping', touch({ ...oRest, bought: false }))
    return
  }
  const oChanges = { bought: true, purchaseDate: oItem.purchaseDate || todayIso() }
  if (hasCost(oItem)) await oDataStore.upsert('shopping', touch({ ...oItem, ...oChanges }))
  else openEditor(oItem, oChanges)
}
</script>

<template>
  <div>
    <!-- Figures -->
    <v-sheet border rounded="lg" class="figures mb-4 text-tabular">
      <div class="figure">
        <div class="figure__label"><v-icon :icon="mdiCashMultiple" size="16" class="mr-1" />Gastado</div>
        <div class="figure__value text-primary">{{ formatEur(oSummary.fSpent) }}</div>
        <div class="figure__note">{{ oSummary.iBought }} artículos comprados</div>
      </div>
      <div class="figure">
        <div class="figure__label"><v-icon :icon="mdiCartOutline" size="16" class="mr-1" />Por comprar</div>
        <div class="figure__value">{{ oSummary.iPending }}</div>
        <div class="figure__note">{{ range(oSummary.fPendingMin, oSummary.fPendingMax) }} previstos</div>
      </div>
      <div class="figure" :class="{ 'figure--alert': oSummary.fDeviation > 0 }">
        <div class="figure__label"><v-icon :icon="mdiChartLine" size="16" class="mr-1" />Frente a lo previsto</div>
        <div class="figure__value" :class="oSummary.fDeviation > 0 ? 'text-error' : 'text-success'">
          {{ oSummary.fDeviation > 0 ? '+' : '' }}{{ formatEur(oSummary.fDeviation) }}
        </div>
        <div class="figure__note">coste real menos máximo, en {{ oSummary.iCompared }} compras</div>
      </div>
      <div class="figure">
        <div class="figure__label"><v-icon :icon="mdiPrinter3dNozzleOutline" size="16" class="mr-1" />Suma a la amortización</div>
        <div class="figure__value">{{ formatEur(oSummary.fSpares) }}</div>
        <div class="figure__note">{{ oSummary.iSpares === 1 ? '1 recambio' : `${oSummary.iSpares} recambios` }} de la impresora</div>
      </div>
      <div class="figure" :class="{ 'figure--warn': oSummary.iWithoutCost > 0 }">
        <div class="figure__label"><v-icon :icon="mdiAlertOutline" size="16" class="mr-1" />Sin coste real</div>
        <div class="figure__value" :class="{ 'text-warning': oSummary.iWithoutCost > 0 }">{{ oSummary.iWithoutCost }}</div>
        <div class="figure__note">compras con el importe por anotar</div>
      </div>
    </v-sheet>

    <!-- Tools -->
    <div class="toolbar mb-4">
      <v-text-field v-model="sSearch" :prepend-inner-icon="mdiMagnify" placeholder="Buscar artículo" density="compact" clearable class="toolbar__search" />
      <v-btn-toggle v-model="sFilter" mandatory density="comfortable" variant="outlined" divided color="primary">
        <v-btn value="pending">Por comprar</v-btn>
        <v-btn value="bought">Comprados</v-btn>
        <v-btn value="all">Todos</v-btn>
      </v-btn-toggle>
      <v-spacer class="toolbar__spacer" />
      <div class="toolbar__new d-flex ga-2">
        <v-btn variant="tonal" color="primary" :prepend-icon="mdiTextRecognition" @click="bShot = true">{{ xs ? 'Captura' : 'Leer captura' }}</v-btn>
        <v-btn variant="tonal" color="primary" :prepend-icon="mdiScaleBalance" @click="bMaterial = true">{{ xs ? 'Material' : 'Comprobar material' }}</v-btn>
        <v-btn color="primary" variant="flat" :prepend-icon="mdiPlus" @click="openEditor(null)">{{ xs ? 'Nuevo' : 'Nuevo artículo' }}</v-btn>
      </div>
    </div>

    <!-- Blocks -->
    <section v-for="oGroup in aGroups" :key="oGroup.sBlock" class="mb-5">
      <div class="group-head">
        <span class="text-subtitle-1 font-weight-bold"><v-icon :icon="blockIcon(oGroup.sBlock)" size="18" color="primary" class="mr-1" />{{ oGroup.sBlock }}</span>
        <span class="text-body-2 text-medium-emphasis text-tabular">
          <template v-if="oGroup.iPending">{{ oGroup.iPending }} por comprar, {{ oGroup.sPending }}</template>
          <template v-if="oGroup.iPending && oGroup.fSpent">; </template>
          <template v-if="oGroup.fSpent">{{ formatEur(oGroup.fSpent) }} gastados</template>
        </span>
        <v-spacer />
        <v-btn size="small" variant="text" :prepend-icon="mdiPlus" @click="openEditor(null, undefined, oGroup.sBlock === 'Sin bloque' ? undefined : oGroup.sBlock)">Añadir</v-btn>
      </div>

      <div class="shop-list" :class="{ 'shop-list--wide': mdAndUp }">
        <div v-if="mdAndUp" class="shop-row shop-row--head">
          <span />
          <span>Artículo</span>
          <span>Tienda</span>
          <span class="text-end">Previsto</span>
          <span class="text-end">Coste real</span>
          <span class="text-end">Fecha</span>
        </div>
        <div
          v-for="oItem in oGroup.aItems"
          :key="oItem.id"
          class="shop-row"
          :class="{ 'shop-row--bought': oItem.bought }"
          role="button"
          tabindex="0"
          @click="openEditor(oItem)"
          @keydown.enter="openEditor(oItem)"
        >
          <span @click.stop @keydown.enter.stop>
            <v-checkbox-btn :model-value="oItem.bought" color="success" :aria-label="oItem.bought ? 'Marcar como no comprado' : 'Marcar como comprado'" @update:model-value="toggleBought(oItem)" />
          </span>
          <div class="shop-row__main">
            <div class="shop-row__name">
              <v-icon :icon="shoppingIcon(oItem)" size="16" class="mr-1 text-medium-emphasis" aria-hidden="true" />{{ oItem.item }}
              <v-icon v-if="oItem.isPrinterSpare" :icon="mdiPrinter3dNozzleOutline" size="16" color="tertiary" class="ml-1" title="Recambio de la impresora: suma a la amortización" />
              <v-icon v-if="oItem.notes" :icon="mdiNoteTextOutline" size="16" class="ml-1 text-medium-emphasis" :title="oItem.notes" />
            </div>
            <div v-if="oItem.purpose" class="text-caption text-medium-emphasis">{{ oItem.purpose }}</div>
            <v-btn
              v-if="!mdAndUp && oItem.link"
              size="x-small"
              variant="tonal"
              color="primary"
              :append-icon="mdiOpenInNew"
              class="mt-1"
              @click.stop="openLink(oItem)"
            >
              {{ linkHost(oItem.link) }}
            </v-btn>
            <div v-if="!mdAndUp" class="text-caption text-tabular mt-1">
              <span class="text-medium-emphasis">Previsto {{ range(oItem.min, oItem.max) }}</span>
              <template v-if="oItem.bought">
                ·
                <span v-if="hasCost(oItem)" class="font-weight-medium">{{ formatEur(Number(oItem.actualCost)) }}</span>
                <span v-else class="text-warning">sin coste real</span>
                <template v-if="oItem.purchaseDate">, {{ formatShortDate(oItem.purchaseDate) }}</template>
              </template>
            </div>
          </div>
          <template v-if="mdAndUp">
            <span @click.stop @keydown.enter.stop>
              <v-btn
                v-if="oItem.link"
                size="small"
                variant="tonal"
                color="primary"
                :append-icon="mdiOpenInNew"
                class="shop-row__link"
                :title="oItem.link"
                @click="openLink(oItem)"
              >
                {{ linkHost(oItem.link) }}
              </v-btn>
            </span>
            <span class="text-end text-tabular text-medium-emphasis">{{ range(oItem.min, oItem.max) }}</span>
            <span class="text-end text-tabular">
              <template v-if="oItem.bought">
                <span v-if="hasCost(oItem)" class="font-weight-medium" :class="{ 'text-error': oItem.max !== undefined && Number(oItem.actualCost) > oItem.max }">
                  {{ formatEur(Number(oItem.actualCost)) }}
                </span>
                <span v-else class="text-warning">por anotar</span>
              </template>
            </span>
            <span class="text-end text-tabular text-medium-emphasis">{{ oItem.bought && oItem.purchaseDate ? formatShortDate(oItem.purchaseDate) : '' }}</span>
          </template>
        </div>
      </div>
    </section>

    <v-empty-state
      v-if="aGroups.length === 0"
      title="Nada en la lista"
      :text="sFilter === 'pending' ? 'No queda nada por comprar.' : 'Ningún artículo coincide con el filtro.'"
    />

    <ShoppingDialog v-model="bDialog" :o-item="oSelected" :o-patch="oPatch" :s-default-block="sNewBlock" />
    <PurchaseShotDialog v-model="bShot" />
    <MaterialCheckDialog v-model="bMaterial" />
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.toolbar__search {
  flex: 1 1 240px;
  max-width: 340px;
}
.group-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-bottom: 8px;
}
.shop-list {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
  overflow: hidden;
  background: rgb(var(--v-theme-surface));
}
.shop-row {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  padding: 8px 16px 8px 6px;
  border-top: 1px solid rgba(var(--v-border-color), 0.08);
  cursor: pointer;
}
.shop-list--wide .shop-row {
  grid-template-columns: 44px minmax(0, 1fr) 170px 140px 120px 90px;
  gap: 16px;
}
.shop-row:first-child {
  border-top: none;
}
.shop-row:hover:not(.shop-row--head),
.shop-row:focus-visible {
  background: rgba(var(--v-theme-on-surface), 0.04);
  outline: none;
}
.shop-row--head {
  cursor: default;
  font-size: 0.8125rem;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  padding-top: 10px;
  padding-bottom: 10px;
}
.shop-row--bought .shop-row__link {
  max-width: 100%;
  text-transform: none;
}
.shop-row__link :deep(.v-btn__content) {
  overflow: hidden;
  text-overflow: ellipsis;
}
.shop-row__name {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.shop-row__link {
  max-width: 100%;
  text-transform: none;
}
.shop-row__link :deep(.v-btn__content) {
  overflow: hidden;
  text-overflow: ellipsis;
}
.shop-row__name {
  font-weight: 500;
  line-height: 1.35;
}
@media (max-width: 599px) {
  .toolbar__search {
    flex-basis: 100%;
    max-width: none;
  }
  .toolbar__spacer {
    display: none;
  }
  .toolbar__new {
    flex: 1 1 100%;
  }
  .toolbar__new .v-btn {
    flex: 1 1 0;
    min-width: 0;
  }
}
</style>
