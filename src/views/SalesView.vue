<script setup lang="ts">
/* Ventas: sales still pending and finished ones with their profit and dates,
   orders arriving from the private shop, customers with their tier and
   invitation, and discount codes. A sale opens in the shared sale dialog, so
   the same editor serves Inicio, Impresiones, Proyectos and Presupuestos. */
import {
  mdiAccountPlusOutline,
  mdiCashCheck,
  mdiCashRegister,
  mdiCheck,
  mdiClose,
  mdiDeleteOutline,
  mdiHammerScrewdriver,
  mdiMagnify,
  mdiPackageVariantClosedCheck,
  mdiPhoneOutline,
  mdiOpenInNew,
  mdiPlus,
  mdiReceiptTextOutline,
  mdiReplyOutline,
  mdiStorefrontOutline,
  mdiTicketPercentOutline,
  mdiWhatsapp,
} from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDisplay } from 'vuetify'
import ShopLiveChip from '../components/ShopLiveChip.vue'
import CustomerDialog from '../components/CustomerDialog.vue'
import DiscountDialog from '../components/DiscountDialog.vue'
import SaleCollage from '../components/SaleCollage.vue'
import PrivacyPanel from '../components/PrivacyPanel.vue'
import { useLookups } from '../composables/useLookups'
import { editSale, sell } from '../composables/useQuickActions'
import { todayIso } from '../domain/calc'
import { saleWork } from '../domain/orderLines'
import { ORDER_STATUS_COLOR, saleFromOrder, whatsappNumber } from '../domain/orders'
import { undoWork, workForOrder } from '../domain/orderWork'
import { failureRate, pricingOf, tierLabel } from '../domain/pricing'
import { touch } from '../domain/records'
import { customerFigures, customerName, isDone, SALE_STATUS_COLOR, saleTotals, salesFigures } from '../domain/sales'
import { orderPictures, salePictures } from '../domain/salePictures'
import { discountUses, formatCode, phoneOnFile } from '../domain/shop'
import { periodRange, type StatsPeriod } from '../domain/stats'
import type { Customer, DiscountCode, Order, PaymentMethod, Project, Sale } from '../domain/types'
import { formatDate, formatDateTime, formatEur, formatNumber, formatShortDate } from '../lib/format'
import { useDataStore } from '../stores/data'
import { searchQuery, useSearchText } from '../composables/useSearch'

const oDataStore = useDataStore()
const oRoute = useRoute()
const oRouter = useRouter()
const { xs, mdAndUp } = useDisplay()
const { mCosts } = useLookups()
const sToday = todayIso()

const aSales = computed(() => oDataStore.oData?.sales ?? [])
const aCustomers = computed(() => oDataStore.oData?.customers ?? [])
const aOrders = computed(() => oDataStore.oData?.orders ?? [])
const aDiscounts = computed(() => oDataStore.oData?.discounts ?? [])
const oRules = computed(() => pricingOf(oDataStore.oData?.settings ?? {}))
const circleOf = (sKey: string) => oRules.value.circles.find((oCircle) => oCircle.key === sKey)
const sSigned = (fValue: number) => `${fValue < -0.004 ? '−' : fValue > 0.004 ? '+' : ''}${formatEur(Math.abs(fValue))}`
const sPct = (fValue: number) => `${formatNumber(Math.round(fValue * 100))}\u00a0%` // the sign never wraps alone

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

/* ── Tabs ───────────────────────────────────────────────────────────── */
type Tab = 'sales' | 'orders' | 'customers' | 'codes' | 'privacy'
type Filter = 'pending' | 'done' | 'all'
const sTab = ref<Tab>('sales')
const sFilter = ref<Filter>('pending')
const sSearch = useSearchText()
const iNewOrders = computed(() => aOrders.value.filter((oOrder) => oOrder.status === 'Nuevo').length)
watch(
  () => oRoute.query.filtro,
  (sValue) => {
    if (sValue === 'cobrar' || sValue === 'entregar') {
      sTab.value = 'sales'
      sFilter.value = 'pending'
    } else if (sValue === 'pedidos') sTab.value = 'orders'
  },
  { immediate: true },
)
/* «Ver venta» from Proyectos or a print: the sale opens */
watch(
  () => [oRoute.query.venta, oDataStore.oData?.sales.length] as const,
  ([sValue]) => {
    const oSale = typeof sValue === 'string' ? oDataStore.oData?.sales.find((oCandidate) => oCandidate.id === sValue) : undefined
    if (!oSale) return
    sTab.value = 'sales'
    editSale(oSale)
    void oRouter.replace({ path: '/ventas' })
  },
  { immediate: true },
)

/* ── Sales ──────────────────────────────────────────────────────────── */
const aRows = computed(() => {
  const sQuery = searchQuery(sSearch.value)
  return [...aSales.value]
    .filter((oSale) => {
      const bDone = isDone(oSale)
      if (sFilter.value === 'pending' && bDone) return false
      if (sFilter.value === 'done' && (!bDone || (sFrom.value && oSale.date < sFrom.value))) return false
      if (sFilter.value === 'all' && sFrom.value && oSale.date < sFrom.value && bDone) return false
      if (!sQuery) return true
      const sText = `${customerName(aCustomers.value, oSale.customerId)} ${oSale.lines.map((oLine) => oLine.title).join(' ')} ${oSale.notes ?? ''}`
      return sText.toLocaleLowerCase('es').includes(sQuery)
    })
    .sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date) || oRight.createdAt.localeCompare(oLeft.createdAt))
    .map((oSale) => ({ oSale, oTotals: saleTotals(oSale), aPictures: oDataStore.oData ? salePictures(oSale, oDataStore.oData) : [] }))
})
const sFilterNote = computed(() =>
  sFilter.value === 'pending' ? 'Sin entregar o sin cobrar, de cualquier fecha.' : sFilter.value === 'done' ? 'Entregadas y cobradas en el periodo.' : 'Pendientes de cualquier fecha y terminadas del periodo.',
)
const linesText = (oSale: Sale) => oSale.lines.map((oLine) => (oLine.units > 1 ? `${oLine.units} × ${oLine.title}` : oLine.title)).join(', ')
const datesText = (oSale: Sale) => {
  const aParts = [`Pedido ${formatShortDate(oSale.orderedAt ?? oSale.date)}`]
  if (oSale.deliveredAt) aParts.push(`entregado ${formatShortDate(oSale.deliveredAt)}`)
  if (oSale.paid && oSale.paidAt) aParts.push(`cobrado ${formatShortDate(oSale.paidAt)}`)
  return aParts.join(' · ')
}

const lastMethod = (): PaymentMethod => [...aSales.value].sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date)).find((oSale) => oSale.paymentMethod)?.paymentMethod ?? 'Bizum'
const markPaid = (oSale: Sale) => oDataStore.upsert('sales', touch({ ...oSale, paid: true, paidAt: sToday, paymentMethod: oSale.paymentMethod ?? lastMethod() }))
const markDelivered = (oSale: Sale) => oDataStore.upsert('sales', touch({ ...oSale, status: 'Entregada', deliveredAt: sToday }))

/* ── Orders from the shop ───────────────────────────────────────────── */
const bOnlyNew = ref(false)
const aOrderRows = computed(() =>
  [...aOrders.value]
    .filter((oOrder) => !bOnlyNew.value || oOrder.status === 'Nuevo')
    .sort((oLeft, oRight) => Number(oRight.status === 'Nuevo') - Number(oLeft.status === 'Nuevo') || oRight.createdAt.localeCompare(oLeft.createdAt))
    .map((oOrder) => ({ oOrder, aPictures: oDataStore.oData ? orderPictures(oOrder, oDataStore.oData) : [] })),
)
const oOpenOrder = ref<Order | null>(null)
const bOrder = computed({ get: () => !!oOpenOrder.value, set: (bValue: boolean) => void (bValue || (oOpenOrder.value = null)) })
/** A request of a commission names its piece; a free one, its link and what was written. */
const itemsText = (oOrder: Order) =>
  oOrder.kind === 'request' && !oOrder.items.length
    ? `Solicitud: ${[oOrder.link ? linkHost(oOrder.link) : '', oOrder.comment ?? ''].filter(Boolean).join(' · ')}`
    : oOrder.items.map((oItem) => (oItem.qty > 1 ? `${oItem.qty} × ${oItem.title}` : oItem.title)).join(', ')
const linkHost = (sLink: string) => {
  try {
    return new URL(sLink).hostname.replace(/^www\./, '')
  } catch {
    return sLink
  }
}
/* A request is «una solicitud»: its states in feminine */
const REQUEST_STATUS_TEXT: Record<Order['status'], string> = { Nuevo: 'Nueva', Aceptado: 'Respondida', Rechazado: 'Rechazada' }
const statusText = (oOrder: Order) => (oOrder.kind === 'request' ? REQUEST_STATUS_TEXT[oOrder.status] : oOrder.status)

/* An order already states what was sold and at what price: accepting it turns
   it into a sale straight away, without opening the editor. */
const oOrderToast = ref<{ bShow: boolean; sText: string; oSale: Sale | null }>({ bShow: false, sText: '', oSale: null })
async function acceptOrder(oOrder: Order) {
  const oData = oDataStore.oData
  if (!oData) return
  const oNewSale = saleFromOrder(oOrder, oData, mCosts.value, oRules.value, failureRate(oData.prints, mCosts.value, sToday, oRules.value.failureWindowDays).fRate)
  // Made to order: a new piece of its own for a piece in parts (or the one under way), a copy for a single print
  const oWork = oNewSale.status === 'Encargada' ? workForOrder(oOrder, oNewSale, oData, sToday) : { oSale: oNewSale, aPrints: [], aProjects: [] }
  const oSale = oWork.oSale
  for (const oProject of oWork.aProjects) await oDataStore.upsert('projects', touch<Project>(oProject))
  for (const oPrint of oWork.aPrints) await oDataStore.upsert('prints', oPrint)
  await oDataStore.upsert('sales', oSale)
  await oDataStore.upsert('orders', touch<Order>({ ...oOrder, status: 'Aceptado', saleId: oSale.id, handledAt: new Date().toISOString() }))
  const oCustomer = oData.customers.find((oCandidate) => oCandidate.id === oOrder.customerId)
  // The record keeps the first phone and address it gets: later orders can leave them empty
  const oKept: Partial<Customer> = {
    ...(!oCustomer?.contact?.trim() && oOrder.phone ? { contact: oOrder.phone } : {}),
    ...(!oCustomer?.address?.trim() && oOrder.address ? { address: oOrder.address } : {}),
  }
  if (oCustomer && Object.keys(oKept).length) await oDataStore.upsert('customers', touch<Customer>({ ...oCustomer, ...oKept }))
  oOpenOrder.value = null
  const iNewPieces = oSale.madePieces?.length ?? 0
  const iTakenPieces = oWork.aProjects.length - iNewPieces
  const iNewPrints = oWork.aPrints.filter((oPrint) => !oPrint.projectId).length - (oSale.linkedPrints?.length ?? 0)
  const iTakenPrints = oSale.linkedPrints?.length ?? 0
  const aWork = [
    ...(iNewPieces ? [iNewPieces === 1 ? '1 pieza nueva en Proyectos' : `${iNewPieces} piezas nuevas en Proyectos`] : []),
    ...(iTakenPieces ? [iTakenPieces === 1 ? '1 pieza que ya estaba en marcha' : `${iTakenPieces} piezas que ya estaban en marcha`] : []),
    ...(iNewPrints ? [iNewPrints === 1 ? '1 impresión pendiente nueva' : `${iNewPrints} impresiones pendientes nuevas`] : []),
    ...(iTakenPrints ? [iTakenPrints === 1 ? '1 impresión que ya estaba pendiente' : `${iTakenPrints} impresiones que ya estaban pendientes`] : []),
  ]
  const sWork = aWork.length ? ` Para él: ${aWork.join(', ')} (al marcarlas «Hecha», el cliente ve el avance).` : ''
  oOrderToast.value = { bShow: true, sText: `Pedido ${oOrder.number} aceptado: venta creada en Pendientes.${sWork}`, oSale }
}

/* Assembly, started and finished by hand: «En montaje» for the customer; finishing leaves the order ready */
async function startAssembly(oSale: Sale) {
  await oDataStore.upsert('sales', touch<Sale>({ ...oSale, assemblyStartedAt: new Date().toISOString(), assemblyEndedAt: undefined }))
}
async function finishAssembly(oSale: Sale) {
  await oDataStore.upsert('sales', touch<Sale>({ ...oSale, assemblyEndedAt: new Date().toISOString(), status: oSale.status === 'Entregada' ? 'Entregada' : 'Lista' }))
}
/** Units ready of a sale made to order («Listas 1/2»), or plates of its one piece under way («Placas 7/20»). */
const workChipOf = (oSale: Sale): { sText: string; bDone: boolean } | null => {
  const aWork = oDataStore.oData ? saleWork(oSale, oDataStore.oData) : []
  if (!aWork.some((oWork) => oWork.iMake > 0)) return null
  const iUnits = aWork.reduce((iSum, oWork) => iSum + oWork.iUnits, 0)
  const iReady = aWork.reduce((iSum, oWork) => iSum + oWork.iReady, 0)
  const oCurrent = aWork.find((oWork) => oWork.oCurrent?.bPiece && oWork.oCurrent.iTotal > 1 && oWork.iReady < oWork.iUnits)?.oCurrent
  return { sText: iUnits === 1 && oCurrent ? `Placas ${oCurrent.iDone}/${oCurrent.iTotal}` : `Listas ${iReady}/${iUnits}`, bDone: iReady >= iUnits }
}

/* Rejecting asks for an optional reason; the customer reads it in «Tus pedidos» */
const sOrderStep = ref<'view' | 'reject' | 'delete' | 'answer'>('view')
const sRejectReason = ref('')
const bDeleteSaleToo = ref(true)
function openOrder(oOrder: Order, sStep: 'view' | 'reject' | 'answer' = 'view') {
  oOpenOrder.value = oOrder
  sOrderStep.value = sStep
  sRejectReason.value = ''
  sAnswer.value = ''
  sAnswerCode.value = null
  bDeleteSaleToo.value = true
}

/* Answering a request: a message, and optionally a commission by code («Ver el encargo» in the shop) */
const sAnswer = ref('')
const sAnswerCode = ref<string | null>(null)
const aAnswerCodes = computed(() => {
  const sCustomerId = oOpenOrder.value?.customerId
  return (oDataStore.oData?.gallery ?? [])
    .filter((oEntry) => oEntry.privateCode && (!oEntry.privateFor || oEntry.privateFor === sCustomerId))
    .sort((oLeft, oRight) => Number(oRight.privateFor === sCustomerId) - Number(oLeft.privateFor === sCustomerId) || oRight.updatedAt.localeCompare(oLeft.updatedAt))
    .map((oEntry) => ({ title: `${oEntry.title} · ${formatCode(oEntry.privateCode!)}`, value: oEntry.privateCode! }))
})
async function answerRequest(oOrder: Order) {
  const sReply = sAnswer.value.trim()
  if (!sReply && !sAnswerCode.value) return
  const oAnswered = touch<Order>({
    ...oOrder,
    status: 'Aceptado',
    reply: sReply || undefined,
    answerCode: sAnswerCode.value ?? undefined,
    handledAt: new Date().toISOString(),
  })
  await oDataStore.upsert('orders', oAnswered)
  oOpenOrder.value = oAnswered
  sOrderStep.value = 'view'
}
async function rejectOrder(oOrder: Order) {
  const sReply = sRejectReason.value.trim()
  const oRejected = touch<Order>({ ...oOrder, status: 'Rechazado', reply: sReply || undefined, handledAt: new Date().toISOString() })
  await oDataStore.upsert('orders', oRejected)
  oOpenOrder.value = oRejected
  sOrderStep.value = 'view'
}
const sNoticeText = (oOrder: Order) => {
  const sHello = `Hola ${oOrder.name.split(' ')[0]}, `
  if (oOrder.kind === 'request' && oOrder.status === 'Aceptado')
    return `${sHello}sobre la solicitud ${oOrder.number}: ${oOrder.reply ?? ''}${oOrder.answerCode ? ` Se puede pedir en la tienda, en «Por encargo», con el código ${formatCode(oOrder.answerCode)}.` : ''}`.trim()
  if (oOrder.status === 'Rechazado') return `${sHello}${oOrder.kind === 'request' ? 'la solicitud' : 'el pedido'} ${oOrder.number} no se puede atender${oOrder.reply ? `: ${oOrder.reply}` : '.'}`
  return ''
}
const sContactPhone = (oOrder: Order) => oOrder.phone || phoneOnFile(aCustomers.value.find((oCustomer) => oCustomer.id === oOrder.customerId) ?? {})
const sWhatsappHref = (oOrder: Order) => {
  const sText = sNoticeText(oOrder)
  return `https://wa.me/${whatsappNumber(sContactPhone(oOrder))}${sText ? `?text=${encodeURIComponent(sText)}` : ''}`
}

/* Test orders or ones settled by word of mouth can go away, with their sale */
async function deleteOrder(oOrder: Order) {
  const oSale = saleOf(oOrder)
  if (oSale && bDeleteSaleToo.value) {
    // Pieces and prints made for it and not started go too; the rest stay, free of the order
    const oUndo = undoWork(oSale, oDataStore.oData!)
    for (const sId of oUndo.aRemovePrints) await oDataStore.remove('prints', sId)
    for (const sId of oUndo.aRemoveProjects) await oDataStore.remove('projects', sId)
    for (const oPrint of oUndo.aPrints) await oDataStore.upsert('prints', oPrint)
    for (const oProject of oUndo.aProjects) await oDataStore.upsert('projects', oProject)
    await oDataStore.remove('sales', oSale.id)
  }
  await oDataStore.remove('orders', oOrder.id)
  oOpenOrder.value = null
}
const iPendingWork = (oOrder: Order) => {
  const oSale = saleOf(oOrder)
  return oSale && oDataStore.oData ? undoWork(oSale, oDataStore.oData).aRemovePrints.length : 0
}
const saleOf = (oOrder: Order) => aSales.value.find((oSale) => oSale.id === oOrder.saleId)

/* ── Customers ──────────────────────────────────────────────────────── */
const aCustomerRows = computed(() => {
  const sQuery = searchQuery(sSearch.value)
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

/* ── Discount codes ─────────────────────────────────────────────────── */
const bCode = ref(false)
const oCodeToEdit = ref<DiscountCode | null>(null)
const openCode = (oCode: DiscountCode | null) => {
  oCodeToEdit.value = oCode
  bCode.value = true
}
const aCodeRows = computed(() =>
  [...aDiscounts.value]
    .sort((oLeft, oRight) => Number(oRight.active) - Number(oLeft.active) || oRight.createdAt.localeCompare(oLeft.createdAt))
    .map((oCode) => {
      const iUsed = discountUses(oCode.code, aOrders.value)
      const bExpired = !!oCode.validUntil && oCode.validUntil < sToday
      const bSpent = oCode.maxUses !== null && iUsed >= oCode.maxUses
      return { oCode, iUsed, sState: !oCode.active ? 'Inactivo' : bExpired ? 'Caducado' : bSpent ? 'Agotado' : 'Activo' }
    }),
)
const usesText = (oCode: DiscountCode, iUsed: number) => (oCode.maxUses === null ? `${iUsed} ${iUsed === 1 ? 'uso' : 'usos'}, sin límite` : `${iUsed} de ${oCode.maxUses} ${oCode.maxUses === 1 ? 'uso' : 'usos'}`)
</script>

<template>
  <div v-if="oDataStore.oData">
    <div class="d-flex flex-wrap align-center ga-3 mb-4">
      <v-btn-toggle v-model="sPeriod" mandatory density="comfortable" variant="outlined" divided color="primary" class="period">
        <v-btn v-for="oPeriod in PERIODS" :key="oPeriod.sValue" :value="oPeriod.sValue">{{ oPeriod.sLabel }}</v-btn>
      </v-btn-toggle>
      <v-spacer />
      <v-btn color="primary" variant="flat" :prepend-icon="mdiCashRegister" @click="sell()">Nueva venta</v-btn>
    </div>

    <!-- Figures: the period scopes charged, profit and gifts; what is pending counts from any date -->
    <v-sheet border rounded="lg" class="figures mb-4 text-tabular">
      <div class="figure">
        <div class="figure__label">Cobro</div>
        <div class="figure__value text-primary">{{ formatEur(oFigures.fCharged) }}</div>
        <div class="figure__note">{{ oFigures.iSales === 1 ? '1 venta' : `${oFigures.iSales} ventas` }} en el periodo</div>
      </div>
      <div class="figure" :class="{ 'figure--alert': oFigures.fProfit < -0.004 }">
        <div class="figure__label">Beneficio</div>
        <div class="figure__value" :class="{ 'text-error': oFigures.fProfit < -0.004 }">{{ sSigned(oFigures.fProfit) }}</div>
        <div class="figure__note">{{ oFigures.iDone === 1 ? '1 terminada' : `${oFigures.iDone} terminadas` }}<template v-if="oFigures.fMarginPct">, margen {{ sPct(oFigures.fMarginPct) }}</template></div>
      </div>
      <div class="figure">
        <div class="figure__label">Beneficio a futuro</div>
        <div class="figure__value">{{ sSigned(oFigures.fFutureProfit) }}</div>
        <div class="figure__note">{{ oFigures.iPending === 1 ? '1 venta pendiente' : `${oFigures.iPending} ventas pendientes` }}</div>
      </div>
      <div class="figure" :class="{ 'figure--warn': oFigures.iUnpaid > 0 }">
        <div class="figure__label">Por cobrar</div>
        <div class="figure__value" :class="{ 'text-warning': oFigures.iUnpaid > 0 }">{{ formatEur(oFigures.fUnpaid) }}</div>
        <div class="figure__note">{{ oFigures.iUnpaid === 1 ? '1 venta' : `${oFigures.iUnpaid} ventas` }}; {{ oFigures.iToDeliver }} por entregar</div>
      </div>
      <div class="figure">
        <div class="figure__label">Regalado</div>
        <div class="figure__value">{{ formatEur(oFigures.fGifted) }}</div>
        <div class="figure__note">coste de lo dado a precio 0</div>
      </div>
    </v-sheet>

    <v-tabs v-model="sTab" color="primary" class="mb-4" :show-arrows="xs">
      <v-tab value="sales">Ventas</v-tab>
      <v-tab value="orders">
        Pedidos
        <v-badge v-if="iNewOrders" :content="iNewOrders" color="warning" inline />
      </v-tab>
      <v-tab value="customers">Clientes ({{ aCustomers.length }})</v-tab>
      <v-tab value="codes">Códigos ({{ aDiscounts.length }})</v-tab>
      <v-tab value="privacy">Privacidad</v-tab>
    </v-tabs>

    <!-- Sales -->
    <template v-if="sTab === 'sales'">
      <div class="toolbar mb-2">
        <v-btn-toggle v-model="sFilter" mandatory density="comfortable" variant="outlined" divided color="primary">
          <v-btn value="pending">Pendientes</v-btn>
          <v-btn value="done">Terminadas</v-btn>
          <v-btn value="all">Todas</v-btn>
        </v-btn-toggle>
        <v-text-field v-model="sSearch" :prepend-inner-icon="mdiMagnify" placeholder="Buscar cliente o producto" density="compact" clearable hide-details class="toolbar__search" />
      </div>
      <div class="text-caption text-medium-emphasis mb-2">{{ sFilterNote }}</div>
      <v-card v-if="aRows.length" border flat>
        <div v-for="{ oSale, oTotals, aPictures } in aRows" :key="oSale.id" class="row" role="button" tabindex="0" @click="editSale(oSale)" @keydown.enter="editSale(oSale)">
          <SaleCollage :a-pictures="aPictures" :i-size="xs ? 44 : 52" />
          <div class="row__main">
            <div class="d-flex align-center ga-2 min-w-0">
              <span class="font-weight-medium text-truncate">{{ customerName(aCustomers, oSale.customerId) }}</span>
              <v-chip size="x-small" variant="outlined" class="flex-none">{{ circleOf(oSale.circle)?.publicName ?? oSale.circle }}</v-chip>
              <v-icon v-if="oSale.orderId" :icon="mdiStorefrontOutline" size="16" class="text-medium-emphasis" title="Pedido de la tienda" />
            </div>
            <div class="text-body-2 text-truncate">{{ linesText(oSale) }}</div>
            <div class="text-caption text-medium-emphasis">{{ datesText(oSale) }}</div>
          </div>
          <div class="row__status">
            <v-chip size="small" variant="tonal" :color="SALE_STATUS_COLOR[oSale.status]">{{ oSale.status }}</v-chip>
            <template v-if="oSale.status === 'Encargada'">
              <v-chip v-if="oSale.assemblyStartedAt && !oSale.assemblyEndedAt" size="small" variant="tonal" color="primary">En montaje</v-chip>
              <v-chip v-else-if="workChipOf(oSale)" size="small" variant="tonal" :color="workChipOf(oSale)!.bDone ? 'success' : undefined">{{ workChipOf(oSale)!.sText }}</v-chip>
            </template>
            <v-chip v-if="oTotals.fCharged === 0" size="small" variant="tonal">Regalo</v-chip>
            <v-chip v-else-if="oSale.paid" size="small" variant="tonal" color="success">Cobrada<template v-if="mdAndUp && oSale.paymentMethod"> · {{ oSale.paymentMethod }}</template></v-chip>
            <v-chip v-else size="small" variant="tonal" color="warning">Por cobrar</v-chip>
          </div>
          <div class="row__money text-tabular">
            <div class="font-weight-medium">{{ formatEur(oTotals.fCharged) }}</div>
            <div class="text-caption" :class="oTotals.fProfit < -0.004 ? 'text-error' : 'text-medium-emphasis'">{{ sSigned(oTotals.fProfit) }}</div>
          </div>
          <div class="row__actions">
            <template v-if="oSale.orderId && oSale.status === 'Encargada'">
              <v-btn v-if="!oSale.assemblyStartedAt || oSale.assemblyEndedAt" size="small" variant="tonal" :prepend-icon="mdiHammerScrewdriver" @click.stop="startAssembly(oSale)">Empezar montaje</v-btn>
              <v-btn v-else size="small" variant="tonal" color="success" :prepend-icon="mdiCheck" @click.stop="finishAssembly(oSale)">Terminar montaje</v-btn>
            </template>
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
        <div v-else class="text-medium-emphasis">Sin ventas todavía. Se registran con «Nueva venta», con «Vender» en una impresión, una pieza o un presupuesto, o al aceptar un pedido de la tienda.</div>
      </v-card>
    </template>

    <!-- Orders from the shop -->
    <template v-else-if="sTab === 'orders'">
      <div class="toolbar mb-3">
        <v-switch v-model="bOnlyNew" label="Solo los nuevos" color="primary" hide-details density="compact" class="flex-none" />
        <div class="text-caption text-medium-emphasis">Llegan desde la tienda a través del buzón de pedidos. Al aceptar uno se crea la venta con sus precios.</div>
      </div>
      <v-card v-if="aOrderRows.length" border flat>
        <div v-for="{ oOrder, aPictures } in aOrderRows" :key="oOrder.id" class="row" role="button" tabindex="0" @click="openOrder(oOrder)" @keydown.enter="openOrder(oOrder)">
          <SaleCollage :a-pictures="aPictures" :i-size="xs ? 44 : 52" />
          <div class="row__main">
            <div class="d-flex align-center ga-2 min-w-0">
              <span class="font-weight-medium text-truncate">{{ customerName(aCustomers, oOrder.customerId) }}</span>
              <span class="text-caption text-medium-emphasis text-tabular">{{ oOrder.number }}</span>
            </div>
            <div class="text-body-2 text-truncate">{{ itemsText(oOrder) }}</div>
            <div class="text-caption text-medium-emphasis">{{ formatDateTime(oOrder.createdAt) }}<template v-if="oOrder.discountCode"> · código {{ oOrder.discountCode }}</template></div>
          </div>
          <div class="row__status">
            <v-chip size="small" variant="tonal" :color="ORDER_STATUS_COLOR[oOrder.status]">{{ statusText(oOrder) }}</v-chip>
          </div>
          <div class="row__money text-tabular">
            <template v-if="oOrder.kind !== 'request' || oOrder.items.length">
              <div class="font-weight-medium">{{ formatEur(oOrder.total) }}</div>
              <div v-if="oOrder.discount" class="text-caption text-medium-emphasis">−{{ formatEur(oOrder.discount) }}</div>
            </template>
          </div>
          <div class="row__actions">
            <template v-if="oOrder.status === 'Nuevo' && oOrder.kind === 'request'">
              <v-btn :icon="mdiReplyOutline" size="small" variant="tonal" color="success" :aria-label="`Responder la solicitud ${oOrder.number}`" @click.stop="openOrder(oOrder, 'answer')" />
              <v-btn :icon="mdiClose" size="small" variant="text" :aria-label="`Rechazar la solicitud ${oOrder.number}`" @click.stop="openOrder(oOrder, 'reject')" />
            </template>
            <template v-else-if="oOrder.status === 'Nuevo'">
              <v-btn :icon="mdiCheck" size="small" variant="tonal" color="success" :aria-label="`Aceptar el pedido ${oOrder.number}`" @click.stop="acceptOrder(oOrder)" />
              <v-btn :icon="mdiClose" size="small" variant="text" :aria-label="`Rechazar el pedido ${oOrder.number}`" @click.stop="openOrder(oOrder, 'reject')" />
            </template>
          </div>
        </div>
      </v-card>
      <v-card v-else border flat class="pa-8 text-center text-medium-emphasis">
        <v-icon :icon="mdiStorefrontOutline" size="36" class="mb-2" />
        <div>{{ aOrders.length ? 'Ningún pedido nuevo.' : 'Sin pedidos de la tienda todavía. Para recibirlos: invitaciones en Clientes, «Publicar tienda» en Galería y el buzón en Ajustes → Tienda.' }}</div>
      </v-card>
    </template>

    <!-- Customers -->
    <template v-else-if="sTab === 'customers'">
      <div class="toolbar mb-3">
        <v-text-field v-model="sSearch" :prepend-inner-icon="mdiMagnify" placeholder="Buscar cliente" density="compact" clearable hide-details class="toolbar__search" />
        <ShopLiveChip />
        <v-spacer />
        <v-btn variant="tonal" :prepend-icon="mdiAccountPlusOutline" @click="openCustomer(null)">Nuevo cliente</v-btn>
      </div>
      <v-card v-if="aCustomerRows.length" border flat>
        <div v-for="{ oCustomer, oFigures: oCustomerFigures } in aCustomerRows" :key="oCustomer.id" class="row" role="button" tabindex="0" @click="openCustomer(oCustomer)" @keydown.enter="openCustomer(oCustomer)">
          <div class="row__main">
            <div class="d-flex align-center ga-2 min-w-0">
              <span class="font-weight-medium text-truncate">{{ oCustomer.name }}</span>
              <v-chip v-if="oCustomer.invite && !oCustomer.invite.revoked" size="x-small" variant="tonal" color="primary" class="flex-none">Invitación</v-chip>
            </div>
            <div class="text-caption text-medium-emphasis text-truncate">
              {{ circleOf(oCustomer.circle) ? tierLabel(circleOf(oCustomer.circle)!) : oCustomer.circle
              }}<template v-if="oCustomer.referredBy"> · presentado por {{ customerName(aCustomers, oCustomer.referredBy) }}</template
              ><template v-if="oCustomer.contact"> · {{ oCustomer.contact }}</template>
            </div>
          </div>
          <div class="row__money row__money--wide text-tabular">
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

    <!-- Data protection -->
    <PrivacyPanel v-else-if="sTab === 'privacy'" />
    <!-- Discount codes -->
    <template v-else>
      <div class="toolbar mb-3">
        <div class="text-caption text-medium-emphasis">Para pedidos de la tienda: una vez, varias o sin límite; para cualquiera con invitación o para una persona.</div>
        <ShopLiveChip />
        <v-spacer />
        <v-btn variant="tonal" color="primary" :prepend-icon="mdiPlus" @click="openCode(null)">Nuevo código</v-btn>
      </div>
      <v-card v-if="aCodeRows.length" border flat>
        <div v-for="{ oCode, iUsed, sState } in aCodeRows" :key="oCode.id" class="row" role="button" tabindex="0" @click="openCode(oCode)" @keydown.enter="openCode(oCode)">
          <v-icon :icon="mdiTicketPercentOutline" class="text-medium-emphasis flex-none" />
          <div class="row__main">
            <div class="d-flex align-center ga-2"><span class="font-weight-bold text-tabular code">{{ oCode.code }}</span><span class="text-body-2">{{ oCode.pct === 100 ? 'gratis' : `${oCode.pct} %` }}</span></div>
            <div class="text-caption text-medium-emphasis text-truncate">
              {{ usesText(oCode, iUsed) }} · {{ oCode.customerId ? `solo ${customerName(aCustomers, oCode.customerId)}` : 'cualquiera con invitación' }}<template v-if="oCode.validUntil"> · hasta el {{ formatDate(oCode.validUntil) }}</template><template v-if="oCode.note"> · {{ oCode.note }}</template>
            </div>
          </div>
          <v-chip size="small" variant="tonal" :color="sState === 'Activo' ? 'success' : undefined" class="flex-none">{{ sState }}</v-chip>
        </div>
      </v-card>
      <v-card v-else border flat class="pa-8 text-center text-medium-emphasis">Sin códigos de descuento.</v-card>
    </template>

    <!-- Order detail -->
    <v-dialog v-model="bOrder" max-width="560" :fullscreen="xs" scrollable>
      <v-card v-if="oOpenOrder">
        <v-card-item :title="`${oOpenOrder.kind === 'request' ? 'Solicitud' : 'Pedido'} ${oOpenOrder.number}`" :subtitle="`${customerName(aCustomers, oOpenOrder.customerId)} · ${formatDateTime(oOpenOrder.createdAt)}`">
          <template #append><v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" @click="oOpenOrder = null" /></template>
        </v-card-item>
        <v-divider />
        <v-card-text v-if="oOpenOrder.kind === 'request'">
          <div class="text-overline">{{ oOpenOrder.items.length ? 'Encargo solicitado' : 'Pieza solicitada' }}</div>
          <div v-for="oItem in oOpenOrder.items" :key="oItem.itemId" class="d-flex justify-space-between text-tabular py-1">
            <span>{{ oItem.qty }} × {{ oItem.title }}</span><span>{{ formatEur(oItem.qty * oItem.unitPrice) }}</span>
          </div>
          <a v-if="oOpenOrder.link" :href="oOpenOrder.link" target="_blank" rel="noopener" class="request-link">
            <v-icon :icon="mdiOpenInNew" size="16" class="mr-1" />{{ oOpenOrder.link }}
          </a>
          <div v-if="oOpenOrder.comment" class="text-body-2 mt-2 comment">«{{ oOpenOrder.comment }}»</div>
          <div class="mt-4"><strong>{{ oOpenOrder.name }}</strong><template v-if="sContactPhone(oOpenOrder)"> · {{ sContactPhone(oOpenOrder) }}</template></div>
          <v-alert v-if="oOpenOrder.status === 'Aceptado'" type="success" variant="tonal" density="compact" class="mt-3">
            Respondida{{ oOpenOrder.handledAt ? ` el ${formatDateTime(oOpenOrder.handledAt)}` : '' }}. Visible en la tienda:
            {{ oOpenOrder.reply ? `«${oOpenOrder.reply}»` : '' }}{{ oOpenOrder.answerCode ? ` con el encargo ${formatCode(oOpenOrder.answerCode)} («Ver el encargo»).` : '' }}
          </v-alert>
          <v-alert v-if="oOpenOrder.status === 'Rechazado'" type="error" variant="tonal" density="compact" class="mt-3">
            Rechazada{{ oOpenOrder.handledAt ? ` el ${formatDateTime(oOpenOrder.handledAt)}` : '' }}.
            {{ oOpenOrder.reply ? `Motivo visible en la tienda: «${oOpenOrder.reply.replace(/\.$/, '')}».` : 'Sin motivo: en la tienda solo figura como rechazada.' }}
          </v-alert>
          <div class="d-flex flex-wrap ga-2 mt-3">
            <v-btn v-if="sContactPhone(oOpenOrder)" size="small" variant="tonal" :prepend-icon="mdiWhatsapp" :href="sWhatsappHref(oOpenOrder)" target="_blank" rel="noopener">
              {{ oOpenOrder.status === 'Nuevo' ? 'WhatsApp' : 'Avisar por WhatsApp' }}
            </v-btn>
          </div>
          <div class="text-caption text-medium-emphasis mt-3">
            <template v-if="oOpenOrder.items.length">
              Encargo con precio fijo: se concreta con el cliente y, cuando esté cerrado, se registra como venta. La impresión real se enlaza después en su presupuesto.
            </template>
            <template v-else>
              Para venderla: un presupuesto de la pieza y, en su fila de Presupuestos, el candado («Encargo por código»); al responder se adjunta el código y en la tienda sale «Ver el encargo».
            </template>
          </div>

          <!-- Answer: message and optional commission -->
          <div v-if="sOrderStep === 'answer'" class="step mt-4">
            <v-textarea v-model="sAnswer" label="Respuesta para el cliente" hint="Se muestra en «Tus pedidos» de la tienda." persistent-hint rows="2" auto-grow autofocus counter="400" maxlength="400" />
            <v-autocomplete
              v-model="sAnswerCode"
              :items="aAnswerCodes"
              label="Adjuntar un encargo por código (opcional)"
              clearable
              class="mt-3"
              :hint="aAnswerCodes.length ? 'En la tienda sale el botón «Ver el encargo» con la pieza y su precio.' : 'Sin encargos por código todavía: se crean en Presupuestos (candado).'"
              persistent-hint
            />
          </div>
          <div v-if="sOrderStep === 'reject'" class="step mt-4">
            <v-textarea v-model="sRejectReason" label="Motivo para el cliente (opcional)" hint="Se muestra en «Tus pedidos» de la tienda junto al estado Rechazada." persistent-hint rows="2" auto-grow autofocus counter="200" maxlength="200" />
          </div>
          <div v-if="sOrderStep === 'delete'" class="step mt-4">
            <div class="text-body-2">La solicitud {{ oOpenOrder.number }} desaparece de la lista y de «Tus pedidos» en la tienda.</div>
          </div>
        </v-card-text>
        <v-card-text v-else>
          <div v-for="oItem in oOpenOrder.items" :key="oItem.itemId" class="d-flex justify-space-between text-tabular py-1">
            <span>{{ oItem.qty }} × {{ oItem.title }}</span><span>{{ formatEur(oItem.qty * oItem.unitPrice) }}</span>
          </div>
          <v-divider class="my-2" />
          <div class="d-flex justify-space-between text-tabular text-medium-emphasis"><span>Preparación y entrega</span><span>{{ formatEur(oOpenOrder.fee) }}</span></div>
          <div v-if="oOpenOrder.discount" class="d-flex justify-space-between text-tabular text-medium-emphasis">
            <span>Descuento {{ oOpenOrder.discountCode }} ({{ oOpenOrder.discountPct }} %)</span><span>−{{ formatEur(oOpenOrder.discount) }}</span>
          </div>
          <div class="d-flex justify-space-between text-tabular font-weight-bold mt-1"><span>Total</span><span>{{ formatEur(oOpenOrder.total) }}</span></div>
          <div class="mt-4">
            <div><strong>{{ oOpenOrder.name }}</strong> · {{ oOpenOrder.phone }}</div>
            <div class="text-body-2">{{ oOpenOrder.delivery === 'envio' ? `Envío a ${oOpenOrder.address}` : 'Entrega en mano' }}</div>
            <div v-if="oOpenOrder.comment" class="text-body-2 mt-2 comment">«{{ oOpenOrder.comment }}»</div>
          </div>
          <v-alert v-if="oOpenOrder.status === 'Rechazado'" type="error" variant="tonal" density="compact" class="mt-3">
            Rechazado{{ oOpenOrder.handledAt ? ` el ${formatDateTime(oOpenOrder.handledAt)}` : '' }}.
            {{ oOpenOrder.reply ? `Motivo visible en la tienda: «${oOpenOrder.reply.replace(/\.$/, '')}».` : 'Sin motivo: en la tienda solo figura como rechazado.' }}
          </v-alert>
          <div class="d-flex flex-wrap ga-2 mt-3">
            <v-btn size="small" variant="tonal" :prepend-icon="mdiWhatsapp" :href="sWhatsappHref(oOpenOrder)" target="_blank" rel="noopener">
              {{ oOpenOrder.status === 'Rechazado' ? 'Avisar por WhatsApp' : 'WhatsApp' }}
            </v-btn>
            <v-btn size="small" variant="tonal" :prepend-icon="mdiPhoneOutline" :href="`tel:${oOpenOrder.phone.replace(/\s/g, '')}`">Llamar</v-btn>
            <v-btn v-if="saleOf(oOpenOrder)" size="small" variant="text" @click="editSale(saleOf(oOpenOrder)!)">Ver la venta</v-btn>
          </div>

          <!-- Reject: optional reason for the customer -->
          <div v-if="sOrderStep === 'reject'" class="step mt-4">
            <v-textarea
              v-model="sRejectReason"
              label="Motivo para el cliente (opcional)"
              hint="Se muestra en «Tus pedidos» de la tienda junto al estado Rechazado."
              persistent-hint
              rows="2"
              auto-grow
              autofocus
              counter="200"
              maxlength="200"
            />
          </div>

          <!-- Delete -->
          <div v-if="sOrderStep === 'delete'" class="step mt-4">
            <div class="text-body-2">El pedido {{ oOpenOrder.number }} desaparece de la lista y de «Tus pedidos» en la tienda.</div>
            <v-checkbox
              v-if="saleOf(oOpenOrder)"
              v-model="bDeleteSaleToo"
              :label="`Eliminar también la venta del ${formatShortDate(saleOf(oOpenOrder)!.date)}${iPendingWork(oOpenOrder) ? ` y sus ${iPendingWork(oOpenOrder)} impresiones sin empezar` : ''}`"
              hide-details
              density="compact"
              class="mt-1"
            />
          </div>
        </v-card-text>
        <v-divider />
        <v-card-actions class="px-4 py-3 flex-wrap ga-2">
          <template v-if="sOrderStep === 'answer'">
            <v-spacer />
            <v-btn variant="text" @click="sOrderStep = 'view'">Cancelar</v-btn>
            <v-btn color="primary" variant="flat" :prepend-icon="mdiReplyOutline" :disabled="!sAnswer.trim() && !sAnswerCode" @click="answerRequest(oOpenOrder)">Responder</v-btn>
          </template>
          <template v-else-if="sOrderStep === 'reject'">
            <v-spacer />
            <v-btn variant="text" @click="sOrderStep = 'view'">Cancelar</v-btn>
            <v-btn color="error" variant="flat" @click="rejectOrder(oOpenOrder)">{{ oOpenOrder.kind === 'request' ? 'Rechazar solicitud' : 'Rechazar pedido' }}</v-btn>
          </template>
          <template v-else-if="sOrderStep === 'delete'">
            <v-spacer />
            <v-btn variant="text" @click="sOrderStep = 'view'">Cancelar</v-btn>
            <v-btn color="error" variant="flat" @click="deleteOrder(oOpenOrder)">Confirmar eliminación</v-btn>
          </template>
          <template v-else>
            <v-btn :icon="mdiDeleteOutline" variant="text" color="error" aria-label="Eliminar pedido" title="Eliminar pedido" @click="sOrderStep = 'delete'" />
            <v-spacer />
            <template v-if="oOpenOrder.status === 'Nuevo' && oOpenOrder.kind === 'request'">
              <v-btn variant="text" color="error" @click="sOrderStep = 'reject'">Rechazar</v-btn>
              <v-btn color="primary" variant="flat" :prepend-icon="mdiReplyOutline" @click="sOrderStep = 'answer'">Responder</v-btn>
            </template>
            <template v-else-if="oOpenOrder.status === 'Nuevo'">
              <v-btn variant="text" color="error" @click="sOrderStep = 'reject'">Rechazar</v-btn>
              <v-btn color="primary" variant="flat" :prepend-icon="mdiCheck" @click="acceptOrder(oOpenOrder)">Aceptar y crear la venta</v-btn>
            </template>
            <v-btn v-else variant="text" @click="oOpenOrder = null">Cerrar</v-btn>
          </template>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-snackbar v-model="oOrderToast.bShow" :timeout="8000" color="surface-variant">
      {{ oOrderToast.sText }}
      <template #actions>
        <v-btn v-if="oOrderToast.oSale" variant="text" @click="(oOrderToast.bShow = false), editSale(oOrderToast.oSale!)">Ver la venta</v-btn>
      </template>
    </v-snackbar>

    <CustomerDialog v-model="bCustomer" :o-customer="oCustomerToEdit" />
    <DiscountDialog v-model="bCode" :o-code="oCodeToEdit" />
  </div>
</template>

<style scoped>
.request-link {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  overflow-wrap: anywhere;
  color: rgb(var(--v-theme-primary));
}
.step {
  padding-top: 12px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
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
.row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  cursor: pointer;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.row:first-child {
  border-top: none;
}
.row:hover,
.row:focus-visible {
  background: rgba(var(--v-theme-on-surface), 0.04);
  outline: none;
}
.row__main {
  flex: 1 1 auto;
  min-width: 0;
}
.row__status {
  display: flex;
  gap: 6px;
  flex: none;
}
.row__money {
  flex: 0 0 96px;
  text-align: right;
  line-height: 1.3;
}
.row__money--wide {
  flex-basis: 170px;
}
.row__actions {
  display: flex;
  gap: 2px;
  flex: 0 0 84px;
  justify-content: flex-end;
}
.code {
  letter-spacing: 0.04em;
}
.comment {
  white-space: pre-line;
}
.min-w-0 {
  min-width: 0;
}
.flex-none {
  flex: none;
}
@media (max-width: 599px) {
  .period {
    width: 100%;
  }
  .period .v-btn {
    flex: 1 1 0;
    min-width: 0;
    padding: 0 6px;
  }
}
@media (max-width: 959px) {
  .row {
    flex-wrap: wrap;
    row-gap: 6px;
  }
  .row__main {
    flex-basis: calc(100% - 168px);
  }
  .row__money {
    flex-basis: 80px;
  }
  .row__status {
    order: 5;
  }
  .row__actions {
    order: 6;
    flex: 1 0 auto;
  }
}
</style>
