<script setup lang="ts">
/* Ventas: what was sold and to whom, what is left to collect or deliver, and
   the customers with their tier. A sale opens in the shared sale dialog, so
   the same editor serves Inicio, Impresiones, Proyectos and Calculadora. */
import { mdiAccountPlusOutline, mdiCashCheck, mdiCashRegister, mdiMagnify, mdiPackageVariantClosedCheck, mdiReceiptTextOutline } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useDisplay } from 'vuetify'
import CustomerDialog from '../components/CustomerDialog.vue'
import { editSale, sell } from '../composables/useQuickActions'
import { todayIso } from '../domain/calc'
import { pricingOf, tierLabel } from '../domain/pricing'
import { touch } from '../domain/records'
import { customerFigures, customerName, SALE_STATUS_COLOR, saleTotals, salesFigures } from '../domain/sales'
import { periodRange, type StatsPeriod } from '../domain/stats'
import type { Customer, PaymentMethod, Sale } from '../domain/types'
import { formatDate, formatEur, formatNumber, formatShortDate } from '../lib/format'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const oRoute = useRoute()
const { xs, mdAndUp } = useDisplay()
const sToday = todayIso()

const aSales = computed(() => oDataStore.oData?.sales ?? [])
const aCustomers = computed(() => oDataStore.oData?.customers ?? [])
const oRules = computed(() => pricingOf(oDataStore.oData?.settings ?? {}))
const circleOf = (sKey: string) => oRules.value.circles.find((oCircle) => oCircle.key === sKey)

/* ── Period and figures ─────────────────────────────────────────────── */
const sPeriod = ref<StatsPeriod>('year')
const PERIODS: { sValue: StatsPeriod; sLabel: string }[] = [
  { sValue: '30', sLabel: '30 días' },
  { sValue: '90', sLabel: '90 días' },
  { sValue: 'year', sLabel: 'Este año' },
  { sValue: 'all', sLabel: 'Todo' },
]
const sFrom = computed(() => periodRange(sPeriod.value, sToday).sFrom ?? undefined)
const oFigures = computed(() => salesFigures(aSales.value, sFrom.value))
const sPct = (fValue: number) => `${formatNumber(Math.round(fValue * 100))} %`

/* ── Sales list ─────────────────────────────────────────────────────── */
type Tab = 'sales' | 'customers'
type Filter = 'all' | 'unpaid' | 'undelivered'
const sTab = ref<Tab>('sales')
const sFilter = ref<Filter>('all')
const sSearch = ref('')
watch(
  () => oRoute.query.filtro,
  (sValue) => {
    if (sValue === 'cobrar') sFilter.value = 'unpaid'
    else if (sValue === 'entregar') sFilter.value = 'undelivered'
    if (sValue) sTab.value = 'sales'
  },
  { immediate: true },
)

const aRows = computed(() => {
  const sQuery = sSearch.value.trim().toLocaleLowerCase('es')
  return [...aSales.value]
    .filter((oSale) => {
      if (sFilter.value === 'unpaid' && (oSale.paid || saleTotals(oSale).fCharged === 0)) return false
      if (sFilter.value === 'undelivered' && oSale.status === 'Entregada') return false
      if (sFilter.value === 'all' && sFrom.value && oSale.date < sFrom.value) return false
      if (!sQuery) return true
      const sText = `${customerName(aCustomers.value, oSale.customerId)} ${oSale.lines.map((oLine) => oLine.title).join(' ')} ${oSale.notes ?? ''}`
      return sText.toLocaleLowerCase('es').includes(sQuery)
    })
    .sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date) || oRight.createdAt.localeCompare(oLeft.createdAt))
    .map((oSale) => ({ oSale, oTotals: saleTotals(oSale) }))
})
const sFilterNote = computed(() => (sFilter.value === 'all' ? '' : 'Pendientes de cualquier fecha.'))

const linesText = (oSale: Sale) => oSale.lines.map((oLine) => (oLine.units > 1 ? `${oLine.units} × ${oLine.title}` : oLine.title)).join(', ')
const sSigned = (fValue: number) => `${fValue < -0.004 ? '−' : fValue > 0.004 ? '+' : ''}${formatEur(Math.abs(fValue))}`

const lastMethod = (): PaymentMethod => [...aSales.value].sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date)).find((oSale) => oSale.paymentMethod)?.paymentMethod ?? 'Bizum'
async function markPaid(oSale: Sale) {
  await oDataStore.upsert('sales', touch({ ...oSale, paid: true, paidAt: sToday, paymentMethod: oSale.paymentMethod ?? lastMethod() }))
}
async function markDelivered(oSale: Sale) {
  await oDataStore.upsert('sales', touch({ ...oSale, status: 'Entregada' }))
}

/* ── Customers ──────────────────────────────────────────────────────── */
const aCustomerRows = computed(() => {
  const sQuery = sSearch.value.trim().toLocaleLowerCase('es')
  return aCustomers.value
    .filter((oCustomer) => !sQuery || `${oCustomer.name} ${oCustomer.contact ?? ''}`.toLocaleLowerCase('es').includes(sQuery))
    .map((oCustomer) => ({ oCustomer, oFigures: customerFigures(aSales.value, oCustomer.id) }))
    .sort((oLeft, oRight) => (oRight.oFigures.sLast ?? '').localeCompare(oLeft.oFigures.sLast ?? '') || oLeft.oCustomer.name.localeCompare(oRight.oCustomer.name, 'es'))
})
const bCustomer = ref(false)
const oCustomerToEdit = ref<Customer | null>(null)
const openCustomer = (oCustomer: Customer | null) => {
  oCustomerToEdit.value = oCustomer
  bCustomer.value = true
}
const showSalesOf = (oCustomer: Customer) => {
  sSearch.value = oCustomer.name
  sFilter.value = 'all'
  sPeriod.value = 'all'
  sTab.value = 'sales'
}
</script>

<template>
  <div v-if="oDataStore.oData">
    <div class="d-flex flex-wrap align-center ga-3 mb-4">
      <v-btn-toggle v-model="sPeriod" mandatory density="comfortable" variant="outlined" divided color="primary">
        <v-btn v-for="oPeriod in PERIODS" :key="oPeriod.sValue" :value="oPeriod.sValue">{{ oPeriod.sLabel }}</v-btn>
      </v-btn-toggle>
      <v-spacer />
      <v-btn color="primary" variant="flat" :prepend-icon="mdiCashRegister" @click="sell()">Nueva venta</v-btn>
    </div>

    <!-- Figures: the period scopes the first three and the gifts; pending is always all time -->
    <v-sheet border rounded="lg" class="figures mb-4 text-tabular">
      <div class="figure">
        <div class="figure__label">Cobro</div>
        <div class="figure__value text-primary">{{ formatEur(oFigures.fCharged) }}</div>
        <div class="figure__note">{{ oFigures.iSales === 1 ? '1 venta' : `${oFigures.iSales} ventas` }}</div>
      </div>
      <div class="figure" :class="{ 'figure--alert': oFigures.fProfit < -0.004 }">
        <div class="figure__label">Beneficio</div>
        <div class="figure__value" :class="{ 'text-error': oFigures.fProfit < -0.004 }">{{ sSigned(oFigures.fProfit) }}</div>
        <div class="figure__note">tras filamento, luz, amortización, fallos, extras y comisiones</div>
      </div>
      <div class="figure">
        <div class="figure__label">Margen medio</div>
        <div class="figure__value">{{ oFigures.fCharged > 0 ? sPct(oFigures.fMarginPct) : '—' }}</div>
        <div class="figure__note">beneficio sobre lo cobrado</div>
      </div>
      <div class="figure" :class="{ 'figure--warn': oFigures.iUnpaid > 0 }">
        <div class="figure__label">Por cobrar</div>
        <div class="figure__value" :class="{ 'text-warning': oFigures.iUnpaid > 0 }">{{ formatEur(oFigures.fUnpaid) }}</div>
        <div class="figure__note">{{ oFigures.iUnpaid === 1 ? '1 venta' : `${oFigures.iUnpaid} ventas` }}, de cualquier fecha</div>
      </div>
      <div class="figure">
        <div class="figure__label">Regalado</div>
        <div class="figure__value">{{ formatEur(oFigures.fGifted) }}</div>
        <div class="figure__note">coste de lo dado a precio 0</div>
      </div>
    </v-sheet>

    <!-- Tools -->
    <div class="toolbar mb-4">
      <v-btn-toggle v-model="sTab" mandatory density="comfortable" variant="outlined" divided color="primary">
        <v-btn value="sales">Ventas</v-btn>
        <v-btn value="customers">Clientes ({{ aCustomers.length }})</v-btn>
      </v-btn-toggle>
      <v-text-field
        v-model="sSearch"
        :prepend-inner-icon="mdiMagnify"
        :placeholder="sTab === 'sales' ? 'Buscar cliente o producto' : 'Buscar cliente'"
        density="compact"
        clearable
        hide-details
        class="toolbar__search"
      />
      <v-btn-toggle v-if="sTab === 'sales'" v-model="sFilter" mandatory density="comfortable" variant="outlined" divided>
        <v-btn value="all">Todas</v-btn>
        <v-btn value="unpaid">Por cobrar</v-btn>
        <v-btn value="undelivered">Por entregar</v-btn>
      </v-btn-toggle>
      <v-btn v-else variant="tonal" :prepend-icon="mdiAccountPlusOutline" @click="openCustomer(null)">Nuevo cliente</v-btn>
    </div>

    <!-- Sales -->
    <template v-if="sTab === 'sales'">
      <div v-if="sFilterNote" class="text-caption text-medium-emphasis mb-2">{{ sFilterNote }}</div>
      <v-card v-if="aRows.length" border flat>
        <div
          v-for="{ oSale, oTotals } in aRows"
          :key="oSale.id"
          class="sale"
          role="button"
          tabindex="0"
          @click="editSale(oSale)"
          @keydown.enter="editSale(oSale)"
        >
          <div class="sale__date text-tabular">{{ formatShortDate(oSale.date) }}</div>
          <div class="sale__main">
            <div class="d-flex align-center ga-2 min-w-0">
              <span class="font-weight-medium text-truncate">{{ customerName(aCustomers, oSale.customerId) }}</span>
              <v-chip size="x-small" variant="outlined" class="flex-none">{{ circleOf(oSale.circle)?.publicName ?? oSale.circle }}</v-chip>
            </div>
            <div class="text-body-2 text-medium-emphasis text-truncate">{{ linesText(oSale) }}</div>
          </div>
          <div class="sale__status">
            <v-chip size="small" variant="tonal" :color="SALE_STATUS_COLOR[oSale.status]">{{ oSale.status }}</v-chip>
            <v-chip v-if="oTotals.fCharged === 0" size="small" variant="tonal">Regalo</v-chip>
            <v-chip v-else-if="oSale.paid" size="small" variant="tonal" color="success">Cobrada<template v-if="mdAndUp && oSale.paymentMethod"> · {{ oSale.paymentMethod }}</template></v-chip>
            <v-chip v-else size="small" variant="tonal" color="warning">Por cobrar</v-chip>
          </div>
          <div class="sale__money text-tabular">
            <div class="font-weight-medium">{{ formatEur(oTotals.fCharged) }}</div>
            <div class="text-caption" :class="oTotals.fProfit < -0.004 ? 'text-error' : 'text-medium-emphasis'">{{ sSigned(oTotals.fProfit) }}</div>
          </div>
          <div class="sale__actions">
            <v-btn
              v-if="!oSale.paid && oTotals.fCharged > 0"
              :icon="mdiCashCheck"
              size="small"
              variant="text"
              color="success"
              :aria-label="`Marcar como cobrada: ${customerName(aCustomers, oSale.customerId)}`"
              @click.stop="markPaid(oSale)"
            />
            <v-btn
              v-if="oSale.status !== 'Entregada'"
              :icon="mdiPackageVariantClosedCheck"
              size="small"
              variant="text"
              :aria-label="`Marcar como entregada: ${customerName(aCustomers, oSale.customerId)}`"
              @click.stop="markDelivered(oSale)"
            />
          </div>
        </div>
      </v-card>
      <v-card v-else border flat class="pa-8 text-center">
        <v-icon :icon="mdiReceiptTextOutline" size="36" class="text-medium-emphasis mb-2" />
        <div v-if="aSales.length" class="text-medium-emphasis">Ninguna venta con estos filtros.</div>
        <div v-else class="text-medium-emphasis">
          Sin ventas todavía. Se registran con «Nueva venta» o con «Vender» en una impresión, una pieza por partes o un presupuesto.
        </div>
      </v-card>
    </template>

    <!-- Customers -->
    <template v-else>
      <v-card v-if="aCustomerRows.length" border flat>
        <div
          v-for="{ oCustomer, oFigures: oCustomerFigures } in aCustomerRows"
          :key="oCustomer.id"
          class="customer"
          role="button"
          tabindex="0"
          @click="openCustomer(oCustomer)"
          @keydown.enter="openCustomer(oCustomer)"
        >
          <div class="min-w-0">
            <div class="font-weight-medium text-truncate">{{ oCustomer.name }}</div>
            <div class="text-caption text-medium-emphasis text-truncate">
              {{ circleOf(oCustomer.circle) ? tierLabel(circleOf(oCustomer.circle)!) : oCustomer.circle
              }}<template v-if="oCustomer.referredBy"> · presentado por {{ customerName(aCustomers, oCustomer.referredBy) }}</template
              ><template v-if="oCustomer.contact"> · {{ oCustomer.contact }}</template>
            </div>
          </div>
          <div class="customer__money text-tabular">
            <div>{{ formatEur(oCustomerFigures.fCharged) }}</div>
            <div class="text-caption text-medium-emphasis">
              {{ oCustomerFigures.iSales === 1 ? '1 venta' : `${oCustomerFigures.iSales} ventas` }}<template v-if="oCustomerFigures.sLast && !xs">, última el {{ formatDate(oCustomerFigures.sLast) }}</template>
            </div>
            <div v-if="oCustomerFigures.fUnpaid > 0" class="text-caption text-warning">{{ formatEur(oCustomerFigures.fUnpaid) }} por cobrar</div>
          </div>
          <v-btn v-if="oCustomerFigures.iSales" variant="text" size="small" class="flex-none" @click.stop="showSalesOf(oCustomer)">Ventas</v-btn>
        </div>
      </v-card>
      <v-card v-else border flat class="pa-8 text-center text-medium-emphasis">
        {{ aCustomers.length ? 'Ningún cliente con esta búsqueda.' : 'Sin clientes. Se crean desde una venta, escribiendo un nombre nuevo, o con «Nuevo cliente».' }}
      </v-card>
    </template>

    <CustomerDialog v-model="bCustomer" :o-customer="oCustomerToEdit" />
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
  flex: 1 1 220px;
  max-width: 360px;
}
.sale,
.customer {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  cursor: pointer;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.sale:first-child,
.customer:first-child {
  border-top: none;
}
.sale:hover,
.customer:hover,
.sale:focus-visible,
.customer:focus-visible {
  background: rgba(var(--v-theme-on-surface), 0.04);
  outline: none;
}
.sale__date {
  flex: 0 0 64px;
  font-size: 0.875rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.sale__main {
  flex: 1 1 auto;
  min-width: 0;
}
.sale__status {
  display: flex;
  gap: 6px;
  flex: none;
}
.sale__money,
.customer__money {
  flex: 0 0 96px;
  text-align: right;
  line-height: 1.3;
}
.customer__money {
  flex-basis: 170px;
}
.customer > :first-child {
  flex: 1 1 auto;
}
.sale__actions {
  display: flex;
  flex: 0 0 76px;
  justify-content: flex-end;
}
.min-w-0 {
  min-width: 0;
}
.flex-none {
  flex: none;
}
@media (max-width: 959px) {
  .sale {
    flex-wrap: wrap;
    row-gap: 6px;
  }
  .sale__date {
    flex-basis: 52px;
  }
  .sale__main {
    flex-basis: calc(100% - 66px - 110px);
  }
  .sale__money {
    flex-basis: 80px;
  }
  .sale__status {
    order: 5;
    margin-left: 66px;
  }
  .sale__actions {
    order: 6;
    flex: 1 0 auto;
  }
  .customer__money {
    flex-basis: 120px;
  }
}
</style>
