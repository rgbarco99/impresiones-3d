<script setup lang="ts">
/* One sale: customer and tier, what is sold, delivery and payment. Each line
   takes the price of the customer's tier unless one is typed; its real cost
   is frozen when the line is set, so past profit does not change later. */
import { mdiClose, mdiContentCopy, mdiDelete, mdiFolderArrowRightOutline, mdiPlus } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useDisplay } from 'vuetify'
import { useLookups } from '../composables/useLookups'
import { useOpenGuard } from '../composables/useOpenGuard'
import type { SellFrom } from '../composables/useQuickActions'
import { todayIso } from '../domain/calc'
import { lineLabel, saleWork, type ItemWork, type LineWork } from '../domain/orderLines'
import { undoWork } from '../domain/orderWork'
import { failureRate, pricingOf, tierLabel, type CircleKey } from '../domain/pricing'
import { cloneRecord, createRecord, touch } from '../domain/records'
import {
  itemStock,
  lastPrices,
  lineBasis,
  lineForPrint,
  lineForProject,
  lineForQuote,
  newLineId,
  PAYMENT_METHODS,
  priceLine,
  saleFee,
  saleTotals,
  SALE_STATUSES,
  suggestedCircle,
  type ItemKind,
} from '../domain/sales'
import type { Customer, PaymentMethod, Sale, SaleLine } from '../domain/types'
import { formatEur, formatNumber, formatShortDate } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
const oProps = defineProps<{ oSale: Sale | null; oFrom: SellFrom | null; iRequest: number }>()
const emit = defineEmits<{ saved: [oSale: Sale] }>()
const oDataStore = useDataStore()
const { mCosts } = useLookups()
const { smAndDown, xs } = useDisplay()
const sToday = todayIso()

const oRules = computed(() => pricingOf(oDataStore.oData?.settings ?? {}))
const oFailures = computed(() => failureRate(oDataStore.oData?.prints ?? [], mCosts.value, sToday, oRules.value.failureWindowDays))
const aCustomers = computed(() => [...(oDataStore.oData?.customers ?? [])].sort((oLeft, oRight) => oLeft.name.localeCompare(oRight.name, 'es')))

/* ── Draft ──────────────────────────────────────────────────────────── */
const oDraft = ref<Sale | null>(null)
/* A sale made from a shop order keeps what the order states: lines, tier,
   fee and discount are fixed; delivery, payment, dates and notes stay open. */
const oFromOrder = computed(() => (oDraft.value?.orderId ? oDataStore.oData?.orders.find((oOrder) => oOrder.id === oDraft.value?.orderId) ?? null : null))
const bFromOrder = computed(() => !!oDraft.value?.orderId)
/* Line by line: units from stock, and the pieces and prints made for it with how far they are */
const aLineWork = computed<LineWork[]>(() => {
  const oData = oDataStore.oData
  const oSale = oData?.sales.find((oCandidate) => oCandidate.id === oDraft.value?.id)
  return oSale && oData ? saleWork(oSale, oData) : []
})
const planText = (oWork: LineWork): string => {
  const iPieces = oWork.aItems.filter((oItem) => oItem.bPiece).length
  const iPrints = oWork.aItems.length - iPieces
  const aBits: string[] = []
  if (oWork.iFromStock) aBits.push(`${oWork.iFromStock} de las listas para vender`)
  if (iPieces) aBits.push(`${iPieces} ${iPieces === 1 ? 'pieza' : 'piezas'} para el pedido`)
  if (iPrints) aBits.push(`${iPrints} ${iPrints === 1 ? 'impresión' : 'impresiones'} para el pedido`)
  if (oWork.iSurplus) aBits.push(`sobran ${oWork.iSurplus}, que pasan a listas para vender al terminar`)
  return aBits.join(' · ')
}
const itemText = (oItem: ItemWork) => {
  if (oItem.bDone) return 'hecha'
  if (oItem.bPiece) return `${oItem.iDone} de ${oItem.iTotal} placas`
  return oItem.bRunning ? 'imprimiéndose' : 'pendiente'
}
const oRouter = useRouter()
/* A piece made for the order opens in Proyectos */
const goToPiece = (oItem: ItemWork) => {
  if (!oItem.bPiece) return
  bOpen.value = false
  void oRouter.push({ path: '/proyectos', query: { pieza: oItem.sId } })
}
const bExisting = computed(() => !!oDataStore.oData?.sales.some((oSale) => oSale.id === oDraft.value?.id))
const bConfirm = ref(false)
const sError = ref('')

/* Customer: an existing one (item) or a new name typed */
interface CustomerItem {
  title: string
  value: string
  sSubtitle: string
}
const oCustomerPick = ref<CustomerItem | string | null>(null)
const sNewReferredBy = ref<string | null>(null)
const bCircleTouched = ref(false) // tier chosen by hand for a new customer

/* Prices typed by hand, as text (comma decimals), per line id */
const mPriceText = ref<Record<string, string>>({})
const setTyped = ref(new Set<string>())

const lastMethod = (): PaymentMethod => {
  const aSales = [...(oDataStore.oData?.sales ?? [])].sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date))
  return aSales.find((oSale) => oSale.paymentMethod)?.paymentMethod ?? 'Bizum'
}

function blankSale(): Sale {
  return createRecord<Sale>({
    date: sToday,
    circle: 'friend',
    commissionPct: 0,
    status: 'Entregada',
    deliveredAt: sToday,
    paid: true,
    paidAt: sToday,
    paymentMethod: lastMethod(),
    lines: [],
    extras: [],
    orderFee: 0,
    orderCost: 0,
    discount: 0,
  })
}

const customerItem = (oCustomer: Customer): CustomerItem => {
  const oCircle = oRules.value.circles.find((oCandidate) => oCandidate.key === oCustomer.circle)
  return { title: oCustomer.name, value: oCustomer.id, sSubtitle: oCircle ? tierLabel(oCircle) : '' }
}
const aCustomerItems = computed(() => aCustomers.value.map(customerItem))


/* A new line has no product until one is picked */
const setBlank = ref(new Set<string>())
const emptyLine = (): SaleLine => {
  const oLine: SaleLine = { id: newLineId(), source: 'custom', title: '', units: 1, price: 0, suggestedPrice: 0, unitCost: 0, handMinutes: 0 }
  setBlank.value.add(oLine.id)
  return oLine
}

/* ── Customer and tier ──────────────────────────────────────────────── */
const oPickedCustomer = computed(() => {
  const oPick = oCustomerPick.value
  if (!oPick) return null
  if (typeof oPick !== 'string') return aCustomers.value.find((oCustomer) => oCustomer.id === oPick.value) ?? null
  const sName = oPick.trim().toLocaleLowerCase('es')
  return aCustomers.value.find((oCustomer) => oCustomer.name.trim().toLocaleLowerCase('es') === sName) ?? null
})
const sNewName = computed(() => (typeof oCustomerPick.value === 'string' && !oPickedCustomer.value ? oCustomerPick.value.trim() : ''))

watch(oPickedCustomer, (oCustomer) => {
  if (!oDraft.value || !oCustomer || bExisting.value) return
  if (oDraft.value.circle !== oCustomer.circle) applyCircle(oCustomer.circle)
})
watch(sNewReferredBy, (sReferrer) => {
  if (!oDraft.value || bCircleTouched.value || !sNewName.value) return
  applyCircle(suggestedCircle(sReferrer ?? undefined))
})

const oCircle = computed(() => oRules.value.circles.find((oCandidate) => oCandidate.key === oDraft.value?.circle) ?? oRules.value.circles[0])
function applyCircle(sCircle: CircleKey) {
  if (!oDraft.value) return
  oDraft.value.circle = sCircle
  oDraft.value.commissionPct = oRules.value.circles.find((oCandidate) => oCandidate.key === sCircle)?.commissionPct ?? 0
  if (oDraft.value.commissionPct > 0 && !bExisting.value) oDraft.value.paymentMethod = 'Plataforma'
  for (const oLine of oDraft.value.lines) reprice(oLine)
}
const pickCircle = (sCircle: CircleKey) => {
  bCircleTouched.value = true
  applyCircle(sCircle)
}

/* ── Lines ──────────────────────────────────────────────────────────── */
const kindOf = (oLine: SaleLine): ItemKind | null => (oLine.source === 'print' ? 'print' : oLine.source === 'project' ? 'project' : null)
const idOf = (oLine: SaleLine) => (oLine.source === 'print' ? oLine.printId : oLine.projectId)
function availableFor(oLine: SaleLine, sSaleId: string | undefined): number {
  const oData = oDataStore.oData
  const sKind = kindOf(oLine)
  const sId = idOf(oLine)
  if (!oData || !sKind || !sId) return 0
  // Units in other lines of this same sale count as taken
  const iHere = (oDraft.value?.lines ?? []).filter((oOther) => oOther.id !== oLine.id && kindOf(oOther) === sKind && idOf(oOther) === sId).reduce((iSum, oOther) => iSum + (oOther.units || 0), 0)
  return Math.max(0, itemStock(oData, sKind, sId, mCosts.value, sSaleId).iAvailable - iHere)
}

/** Sets the suggested price and frozen cost of a line from the tier; untyped prices follow. */
function reprice(oLine: SaleLine) {
  const oData = oDataStore.oData
  if (!oData || !oDraft.value) return
  const oBasis = lineBasis(oLine, oData, mCosts.value)
  if (oBasis) {
    const oQuote = oLine.quoteId ? oData.quotes.find((oCandidate) => oCandidate.id === oLine.quoteId) : undefined
    const fRate = oLine.source === 'quote' && oQuote ? oQuote.failureRate : oFailures.value.fRate
    const { fSuggested, fUnitCost } = priceLine(oBasis, oDraft.value.circle, oRules.value, Math.max(0, Number(oLine.handMinutes) || 0), fRate, oQuote?.prices?.[oDraft.value.circle])
    oLine.suggestedPrice = fSuggested
    oLine.unitCost = Math.round(fUnitCost * 10000) / 10000
  }
  if (!setTyped.value.has(oLine.id)) {
    oLine.price = oLine.suggestedPrice
    delete mPriceText.value[oLine.id]
  }
}

/* Product picker: what has units left, quotes, or something else */
interface ProductItem {
  title: string
  value: string
  sSubtitle: string
}
const productValue = (oLine: SaleLine) =>
  setBlank.value.has(oLine.id)
    ? null
    : oLine.source === 'print' ? `print:${oLine.printId}` : oLine.source === 'project' ? `project:${oLine.projectId}` : oLine.source === 'quote' ? `quote:${oLine.quoteId}` : 'custom'
const aProducts = computed<ProductItem[]>(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  const aInLines = new Set((oDraft.value?.lines ?? []).map(productValue))
  const aItems: ProductItem[] = []
  for (const oProject of oData.projects) {
    const oStock = itemStock(oData, 'project', oProject.id, mCosts.value, oDraft.value?.id)
    if (oStock.iAvailable > 0 || aInLines.has(`project:${oProject.id}`))
      aItems.push({ title: oProject.name, value: `project:${oProject.id}`, sSubtitle: `Pieza por partes · ${oStock.iAvailable} de ${oStock.iMade} disponibles` })
  }
  const aPrints = [...oData.prints].filter((oPrint) => !oPrint.projectId && oPrint.status === 'OK').sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date))
  for (const oPrint of aPrints) {
    const oStock = itemStock(oData, 'print', oPrint.id, mCosts.value, oDraft.value?.id)
    if (oStock.iAvailable > 0 || aInLines.has(`print:${oPrint.id}`))
      aItems.push({ title: oPrint.title, value: `print:${oPrint.id}`, sSubtitle: `${formatShortDate(oPrint.date)} · ${oStock.iAvailable} de ${oStock.iMade} disponibles` })
  }
  const aQuotes = [...oData.quotes].sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date))
  for (const oQuote of aQuotes) aItems.push({ title: oQuote.title, value: `quote:${oQuote.id}`, sSubtitle: `Presupuesto del ${formatShortDate(oQuote.date)} · encargo sin imprimir` })
  aItems.push({ title: 'Otra cosa', value: 'custom', sSubtitle: 'Nombre y coste a mano' })
  return aItems
})

function pickProduct(oLine: SaleLine, sValue: string | null) {
  const oData = oDataStore.oData
  if (!oData || !sValue) return
  setBlank.value.delete(oLine.id)
  const [sKind, sId] = sValue.split(':')
  const iUnits = Math.max(1, oLine.units || 1)
  delete oLine.printId
  delete oLine.projectId
  if (sKind === 'print') {
    const oPrint = oData.prints.find((oCandidate) => oCandidate.id === sId)
    Object.assign(oLine, { source: 'print', printId: sId, title: oPrint?.title ?? '' })
  } else if (sKind === 'project') {
    const oProject = oData.projects.find((oCandidate) => oCandidate.id === sId)
    Object.assign(oLine, { source: 'project', projectId: sId, title: oProject?.name ?? '' })
  } else if (sKind === 'quote') {
    const oQuote = oData.quotes.find((oCandidate) => oCandidate.id === sId)
    Object.assign(oLine, { source: 'quote', quoteId: sId, title: oQuote?.title ?? '', handMinutes: oQuote?.handMinutes ?? oLine.handMinutes })
  } else {
    delete oLine.quoteId
    Object.assign(oLine, { source: 'custom', title: '', unitCost: 0, suggestedPrice: 0 })
  }
  if (sKind !== 'quote' && sKind !== 'custom' && oLine.quoteId && !oData.quotes.some((oQuote) => oQuote.id === oLine.quoteId && (oQuote.printId === sId || oQuote.projectId === sId))) delete oLine.quoteId
  const iAvailable = availableFor(oLine, oDraft.value?.id)
  oLine.units = kindOf(oLine) && iAvailable > 0 ? Math.min(iUnits, iAvailable) : iUnits
  setTyped.value.delete(oLine.id)
  reprice(oLine)
}

const addLine = () => oDraft.value?.lines.push(emptyLine())
function removeLine(oLine: SaleLine) {
  if (!oDraft.value) return
  oDraft.value.lines = oDraft.value.lines.filter((oCandidate) => oCandidate.id !== oLine.id)
  if (oDraft.value.lines.length === 0) addLine()
}

const parseAmount = (sValue: string): number | undefined => {
  if (sValue.trim() === '') return undefined
  const fValue = Number(sValue.replace(',', '.'))
  return Number.isFinite(fValue) && fValue >= 0 ? Math.round(fValue * 100) / 100 : undefined
}
const priceText = (oLine: SaleLine) => mPriceText.value[oLine.id] ?? String(oLine.price).replace('.', ',')
function typePrice(oLine: SaleLine, sValue: string) {
  mPriceText.value[oLine.id] = sValue
  const fValue = parseAmount(sValue)
  if (fValue === undefined) {
    // Emptied: back to the tier price
    setTyped.value.delete(oLine.id)
    oLine.price = oLine.suggestedPrice
    return
  }
  setTyped.value.add(oLine.id)
  oLine.price = fValue
}
const useSuggested = (oLine: SaleLine) => {
  setTyped.value.delete(oLine.id)
  oLine.price = oLine.suggestedPrice
  delete mPriceText.value[oLine.id]
}
const onHandMinutes = (oLine: SaleLine) => reprice(oLine)
/* A custom line has no rule: its typed cost is the cost, and its price is typed */
const onCustomCost = (oLine: SaleLine, sValue: string) => (oLine.unitCost = parseAmount(sValue) ?? 0)

const sSigned = (fValue: number) => `${fValue < -0.004 ? '−' : fValue > 0.004 ? '+' : ''}${formatEur(Math.abs(fValue))}`
const customerOf = (sId: string | undefined) => aCustomers.value.find((oCustomer) => oCustomer.id === sId)?.name

/** Short facts under a line: tier price, cost, units left, last price. */
function lineFacts(oLine: SaleLine): string[] {
  const oData = oDataStore.oData
  if (!oData || !oDraft.value || setBlank.value.has(oLine.id)) return []
  const aFacts: string[] = []
  if (oLine.source !== 'custom') aFacts.push(`${oCircle.value.publicName}: ${formatEur(oLine.suggestedPrice)}`)
  aFacts.push(`coste ${formatEur(oLine.unitCost)}/ud`)
  if (kindOf(oLine)) {
    const iAvailable = availableFor(oLine, oDraft.value.id)
    aFacts.push(iAvailable === 1 ? '1 disponible' : `${iAvailable} disponibles`)
  }
  const { oToCustomer, oAny } = lastPrices(oData.sales, oLine, oPickedCustomer.value?.id, oDraft.value.id)
  if (oToCustomer) aFacts.push(`a este cliente: ${formatEur(oToCustomer.fPrice)} (${formatShortDate(oToCustomer.sDate)})`)
  else if (oAny) aFacts.push(`última vez: ${formatEur(oAny.fPrice)} a ${customerOf(oAny.sCustomerId) ?? 'sin cliente'} (${formatShortDate(oAny.sDate)})`)
  return aFacts
}
const overStock = (oLine: SaleLine) => !!kindOf(oLine) && (oLine.units || 0) > availableFor(oLine, oDraft.value?.id)

/* ── Extras ─────────────────────────────────────────────────────────── */
const addExtra = () => oDraft.value?.extras.push({ label: 'Envío', cost: 0, charged: 0 })
const removeExtra = (iIndex: number) => oDraft.value?.extras.splice(iIndex, 1)

/* ── Payment ────────────────────────────────────────────────────────── */
/* Delivery date follows the status; it can be changed by hand */
watch(
  () => oDraft.value?.status,
  (sStatus, sWas) => {
    if (!oDraft.value || sWas === undefined) return
    if (sStatus === 'Entregada') oDraft.value.deliveredAt ||= sToday
    else delete oDraft.value.deliveredAt
  },
)
watch(
  () => oDraft.value?.paid,
  (bPaid, bWas) => {
    if (!oDraft.value || bWas === undefined) return
    if (bPaid) {
      oDraft.value.paidAt ||= sToday
      oDraft.value.paymentMethod ||= lastMethod()
    }
  },
)

const oTotals = computed(() => (oDraft.value ? saleTotals(oDraft.value) : null))
/* Order fee: preparation and delivery of the tier, raised to its minimum order; typed = fixed */
const bFeeTyped = ref(false)
const oSuggestedFee = computed(() => {
  const oSale = oDraft.value
  if (!oSale) return { fFee: 0, fCost: 0, fTopUp: 0 }
  const fGoods = oSale.lines.filter(isFilled).reduce((fSum, oLine) => fSum + (oLine.price || 0) * (oLine.units || 0), 0)
  return fGoods > 0 ? saleFee(oSale.circle, oRules.value, fGoods) : { fFee: 0, fCost: 0, fTopUp: 0 }
})
watch(oSuggestedFee, (oFee) => {
  if (!oDraft.value || bFeeTyped.value) return
  oDraft.value.orderFee = oFee.fFee
  oDraft.value.orderCost = oFee.fCost
})
const typeFee = (sValue: string) => {
  if (!oDraft.value) return
  const fValue = parseAmount(sValue)
  bFeeTyped.value = fValue !== undefined
  oDraft.value.orderFee = fValue ?? oSuggestedFee.value.fFee
}
const useSuggestedFee = () => {
  if (!oDraft.value) return
  bFeeTyped.value = false
  oDraft.value.orderFee = oSuggestedFee.value.fFee
  oDraft.value.orderCost = oSuggestedFee.value.fCost
}

const bGift = computed(() => !!oTotals.value && oTotals.value.fCharged === 0 && oTotals.value.fLineCost > 0)
const isFilled = (oLine: SaleLine) => (oLine.units || 0) > 0 && !setBlank.value.has(oLine.id) && (oLine.source !== 'custom' || !!oLine.title.trim())
const bCanSave = computed(() => !!oDraft.value?.lines.some(isFilled))

/* ── Opening: a saved sale, or a new one from a print, piece or quote ─ */
// Declared after everything it calls, so it can run on creation
watch(
  () => [bOpen.value, oProps.iRequest] as const,
  ([bIsOpen]) => {
    const oData = oDataStore.oData
    if (!bIsOpen || !oData) return
    bConfirm.value = false
    sError.value = ''
    mPriceText.value = {}
    setTyped.value = new Set()
    setBlank.value = new Set()
    sNewReferredBy.value = null
    bCircleTouched.value = false
    bFeeTyped.value = !!oProps.oSale
    if (oProps.oSale) {
      // Saved sale (or a copy): its prices stand as they were
      oDraft.value = cloneRecord(oProps.oSale)
      oDraft.value.orderFee ??= 0
      oDraft.value.orderCost ??= 0
      for (const oLine of oDraft.value.lines) setTyped.value.add(oLine.id)
      const oCustomer = oData.customers.find((oCandidate) => oCandidate.id === oProps.oSale?.customerId)
      oCustomerPick.value = oCustomer ? customerItem(oCustomer) : null
      return
    }
    oDraft.value = blankSale()
    const oSale = oDraft.value
    oCustomerPick.value = null
    const oFrom = oProps.oFrom ?? {}
    if (oFrom.quoteId) {
      const oQuote = oData.quotes.find((oCandidate) => oCandidate.id === oFrom.quoteId)
      if (oQuote) {
        oSale.lines.push(lineForQuote(oQuote))
        const oLine = oSale.lines[0]
        if (oLine.source === 'quote') {
          Object.assign(oSale, { status: 'Encargada', paid: false })
          delete oSale.paidAt
          delete oSale.deliveredAt
        }
        else oLine.units = Math.max(1, Math.min(oLine.units, availableFor(oLine, oSale.id) || oLine.units))
      }
    } else if (oFrom.printId) {
      const oPrint = oData.prints.find((oCandidate) => oCandidate.id === oFrom.printId)
      if (oPrint) oSale.lines.push(lineForPrint(oPrint, 1))
    } else if (oFrom.projectId) {
      const oProject = oData.projects.find((oCandidate) => oCandidate.id === oFrom.projectId)
      if (oProject) oSale.lines.push(lineForProject(oProject, 1))
    }
    if (oSale.lines.length === 0) addLine()
    applyCircle(oSale.circle)
  },
  { immediate: true },
)

/* ── Save ───────────────────────────────────────────────────────────── */
async function save() {
  const oDraftSale = oDraft.value
  if (!oDraftSale || !bCanSave.value) return
  sError.value = ''
  let sCustomerId = oPickedCustomer.value?.id
  if (sNewName.value) {
    const oCustomer = createRecord<Customer>({ name: sNewName.value, circle: oDraftSale.circle, ...(sNewReferredBy.value ? { referredBy: sNewReferredBy.value } : {}) })
    await oDataStore.upsert('customers', oCustomer)
    sCustomerId = oCustomer.id
  }
  const oSale: Sale = {
    ...oDraftSale,
    lines: oDraftSale.lines
      .filter(isFilled)
      .map((oLine) => ({
        ...oLine,
        title: oLine.title.trim(),
        units: Math.max(1, Math.round(Number(oLine.units) || 1)),
        price: Math.max(0, Math.round((Number(oLine.price) || 0) * 100) / 100),
        handMinutes: Math.max(0, Number(oLine.handMinutes) || 0),
      })),
    extras: oDraftSale.extras
      .filter((oExtra) => oExtra.label.trim() || oExtra.cost || oExtra.charged)
      .map((oExtra) => ({ label: oExtra.label.trim() || 'Extra', cost: Math.max(0, Number(oExtra.cost) || 0), charged: Math.max(0, Number(oExtra.charged) || 0) })),
    discount: Math.max(0, Number(oDraftSale.discount) || 0),
  }
  if (sCustomerId) oSale.customerId = sCustomerId
  else delete oSale.customerId
  if (!oSale.paid) {
    delete oSale.paidAt
    delete oSale.paymentMethod
  }
  if (oSale.status !== 'Entregada') delete oSale.deliveredAt
  oSale.orderedAt ||= oSale.date
  const sNotes = oSale.notes?.trim()
  if (sNotes) oSale.notes = sNotes
  else delete oSale.notes
  await oDataStore.upsert('sales', bExisting.value ? touch(oSale) : oSale)
  emit('saved', oSale)
  bOpen.value = false
}

async function remove() {
  if (!oDraft.value) return
  // Pieces and prints made for it and not started go too; the rest stay, free of the sale
  const oSaved = oDataStore.oData?.sales.find((oCandidate) => oCandidate.id === oDraft.value?.id)
  if (oSaved && oDataStore.oData) {
    const oUndo = undoWork(oSaved, oDataStore.oData)
    for (const sId of oUndo.aRemovePrints) await oDataStore.remove('prints', sId)
    for (const sId of oUndo.aRemoveProjects) await oDataStore.remove('projects', sId)
    for (const oPrint of oUndo.aPrints) await oDataStore.upsert('prints', oPrint)
    for (const oProject of oUndo.aProjects) await oDataStore.upsert('projects', oProject)
  }
  await oDataStore.remove('sales', oDraft.value.id)
  bOpen.value = false
}

/** Same lines for someone else: a new sale with today's date and no customer. */
function duplicate() {
  if (!oDraft.value) return
  const oCopy = createRecord<Sale>({
    ...cloneRecord(oDraft.value),
    date: sToday,
    status: 'Entregada',
    deliveredAt: sToday,
    paid: true,
    paidAt: sToday,
    paymentMethod: lastMethod(),
    lines: oDraft.value.lines.map((oLine) => ({ ...oLine, id: newLineId() })),
  } as Omit<Sale, 'id' | 'createdAt' | 'updatedAt'>)
  delete oCopy.customerId
  delete oCopy.orderId
  delete oCopy.orderedAt
  delete oCopy.discountCode
  oDraft.value = oCopy
  oCustomerPick.value = null
  mPriceText.value = {}
  setTyped.value = new Set()
  bFeeTyped.value = false
  for (const oLine of oCopy.lines) {
    const iAvailable = availableFor(oLine, oCopy.id)
    if (kindOf(oLine)) oLine.units = Math.max(1, Math.min(oLine.units, iAvailable || 1))
    reprice(oLine)
  }
}

const sTitle = computed(() => (bExisting.value && oDraft.value ? `Venta del ${formatShortDate(oDraft.value.date)}` : 'Nueva venta'))
</script>

<template>
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="920" :fullscreen="smAndDown" scrollable>
    <v-card v-if="oDraft">
      <div class="head">
        <div class="text-h6 flex-grow-1">{{ sTitle }}</div>
        <v-text-field v-model="oDraft.date" type="date" label="Fecha" density="compact" hide-details class="head__date" />
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" @click="bOpen = false" />
      </div>
      <v-divider />

      <v-card-text class="pt-4">
        <!-- Customer and tier -->
        <div class="customer">
          <v-combobox
            v-model="oCustomerPick"
            :items="aCustomerItems"
            label="Cliente"
            placeholder="Nombre de un cliente o uno nuevo"
            :readonly="bFromOrder"
            :clearable="!bFromOrder"
            hide-details="auto"
            :hint="sNewName ? 'Cliente nuevo: se guarda con el tier elegido.' : ''"
            persistent-hint
          >
            <template #item="{ props: oItemProps, item }">
              <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle" />
            </template>
          </v-combobox>
          <v-autocomplete
            v-if="sNewName"
            v-model="sNewReferredBy"
            :items="aCustomerItems"
            label="Presentado por"
            clearable
            hide-details
          />
        </div>
        <v-alert v-if="bFromOrder" type="info" variant="tonal" density="compact" class="mt-3">
          Venta del pedido {{ oFromOrder?.number ?? 'de la tienda' }} ({{ oCircle.publicName }}): lo vendido y los importes son los del pedido. Aquí se registran la entrega y el cobro.
        </v-alert>
        <div v-if="bFromOrder && (aLineWork.length || oDraft.assemblyStartedAt)" class="order-work mt-2">
          <div v-for="oWork in aLineWork" :key="oWork.sLineId" class="line-work">
            <div class="d-flex align-center flex-wrap ga-2">
              <span class="font-weight-medium">{{ oWork.sTitle }}<template v-if="oWork.iUnits > 1"> ×{{ oWork.iUnits }}</template></span>
              <span class="text-body-2 text-medium-emphasis">{{ lineLabel(oWork) }}</span>
            </div>
            <div v-if="planText(oWork)" class="text-caption text-medium-emphasis">{{ planText(oWork) }}</div>
            <div v-if="oWork.aItems.length" class="d-flex flex-wrap ga-1 mt-1">
              <v-chip
                v-for="oItem in oWork.aItems"
                :key="oItem.sId"
                size="small"
                variant="tonal"
                :color="oItem.bDone ? 'success' : oItem.bRunning ? 'info' : undefined"
                :prepend-icon="oItem.bPiece ? mdiFolderArrowRightOutline : undefined"
                :title="oItem.bPiece ? 'Ir al proyecto' : undefined"
                @click="goToPiece(oItem)"
              >
                {{ oItem.sName }} · {{ itemText(oItem) }}
              </v-chip>
            </div>
          </div>
          <div v-if="oDraft.assemblyStartedAt" class="text-body-2">{{ oDraft.assemblyEndedAt ? 'Montaje terminado' : 'En montaje' }}</div>
        </div>
        <div v-else class="tiers mt-3" role="radiogroup" aria-label="Tier de la venta">
          <v-chip
            v-for="oTier in oRules.circles"
            :key="oTier.key"
            role="radio"
            :aria-checked="oDraft.circle === oTier.key"
            :color="oDraft.circle === oTier.key ? 'primary' : undefined"
            :variant="oDraft.circle === oTier.key ? 'flat' : 'outlined'"
            @click="pickCircle(oTier.key)"
          >
            {{ xs ? oTier.publicName : tierLabel(oTier) }}
          </v-chip>
        </div>
        <div v-if="!bFromOrder && oPickedCustomer && oPickedCustomer.circle !== oDraft.circle" class="text-caption text-medium-emphasis mt-1">
          El tier de {{ oPickedCustomer.name }} es {{ oRules.circles.find((oTier) => oTier.key === oPickedCustomer!.circle)?.publicName }}; esta venta usa {{ oCircle.publicName }}.
        </div>

        <!-- Lines -->
        <div class="text-subtitle-2 mt-5 mb-2">Qué se vende</div>
        <template v-if="bFromOrder">
          <div v-for="oLine in oDraft.lines" :key="oLine.id" class="fixed-line">
            <div class="min-w-0">
              <div class="font-weight-medium">{{ oLine.units }} × {{ oLine.title }}</div>
              <div class="text-caption text-medium-emphasis">{{ formatEur(oLine.price) }}/ud · coste {{ formatEur(oLine.unitCost) }}/ud</div>
            </div>
            <div class="line__total text-tabular">
              <div class="font-weight-medium">{{ formatEur((oLine.price || 0) * (oLine.units || 0)) }}</div>
              <div class="text-caption" :class="oLine.price - oLine.unitCost < -0.004 ? 'text-error' : 'text-medium-emphasis'">{{ sSigned((oLine.price - oLine.unitCost) * (oLine.units || 0)) }}</div>
            </div>
          </div>
        </template>
        <template v-else>
        <div v-for="oLine in oDraft.lines" :key="oLine.id" class="line">
          <div class="line__main">
            <v-autocomplete
              :model-value="productValue(oLine)"
              :items="aProducts"
              label="Producto"
              hide-details
              density="comfortable"
              auto-select-first
              class="line__product"
              @update:model-value="pickProduct(oLine, $event)"
            >
              <template #item="{ props: oItemProps, item }">
                <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle" />
              </template>
            </v-autocomplete>
            <v-text-field v-if="oLine.source === 'custom'" v-model="oLine.title" label="Qué es" hide-details density="comfortable" class="line__custom" />
            <v-text-field v-model.number="oLine.units" type="number" min="1" label="Uds" hide-details density="comfortable" class="line__units" />
            <v-text-field
              :model-value="priceText(oLine)"
              label="Precio/ud"
              suffix="€"
              inputmode="decimal"
              hide-details
              density="comfortable"
              class="line__price"
              @update:model-value="typePrice(oLine, $event)"
            />
            <v-text-field
              v-if="oLine.source === 'custom'"
              :model-value="String(oLine.unitCost).replace('.', ',')"
              label="Coste/ud"
              suffix="€"
              inputmode="decimal"
              hide-details
              density="comfortable"
              class="line__price"
              @update:model-value="onCustomCost(oLine, $event)"
            />
            <v-text-field
              v-else
              v-model.number="oLine.handMinutes"
              type="number"
              min="0"
              step="1"
              label="Trabajo extra"
              suffix="min/ud"
              hide-details
              density="comfortable"
              class="line__price"
              @change="onHandMinutes(oLine)"
            />
            <div class="line__total text-tabular">
              <div class="font-weight-medium">{{ formatEur((oLine.price || 0) * (oLine.units || 0)) }}</div>
              <div class="text-caption" :class="oLine.price && oLine.price - oLine.unitCost < -0.004 ? 'text-error' : 'text-medium-emphasis'">
                {{ oLine.price ? sSigned((oLine.price - oLine.unitCost) * (oLine.units || 0)) : 'regalo' }}
              </div>
            </div>
            <v-btn :icon="mdiDelete" variant="text" size="small" :aria-label="`Quitar ${oLine.title || 'línea'}`" @click="removeLine(oLine)" />
          </div>
          <div class="line__facts text-caption text-medium-emphasis">
            <span>{{ lineFacts(oLine).join(' · ') }}</span>
            <button v-if="oLine.source !== 'custom' && Math.abs(oLine.price - oLine.suggestedPrice) > 0.004" type="button" class="link" @click="useSuggested(oLine)">
              Usar {{ formatEur(oLine.suggestedPrice) }}
            </button>
            <span v-if="overStock(oLine)" class="text-warning">Más unidades de las disponibles.</span>
          </div>
        </div>
        <v-btn variant="text" :prepend-icon="mdiPlus" class="mt-1" @click="addLine">Añadir línea</v-btn>
        </template>

        <!-- Delivery and payment -->
        <v-row class="mt-3" align="center">
          <v-col cols="12" md="5">
            <div class="text-subtitle-2 mb-2">Entrega</div>
            <v-btn-toggle v-model="oDraft.status" mandatory divided variant="outlined" density="comfortable" color="primary">
              <v-btn v-for="sStatus in SALE_STATUSES" :key="sStatus" :value="sStatus">{{ sStatus }}</v-btn>
            </v-btn-toggle>
            <v-text-field v-if="oDraft.status === 'Entregada'" v-model="oDraft.deliveredAt" type="date" label="Entregada el" hide-details density="compact" class="pay__date mt-3" />
          </v-col>
          <v-col cols="12" md="7">
            <div class="d-flex flex-wrap align-center ga-3">
              <v-switch v-model="oDraft.paid" label="Cobrada" color="success" hide-details density="compact" class="flex-none" />
              <template v-if="oDraft.paid">
                <v-select v-model="oDraft.paymentMethod" :items="PAYMENT_METHODS" label="Método" hide-details density="compact" class="pay__method" />
                <v-text-field v-model="oDraft.paidAt" type="date" label="Cobrada el" hide-details density="compact" class="pay__date" />
              </template>
            </div>
          </v-col>
        </v-row>

        <!-- Once per order -->
        <div class="fee mt-4">
          <div class="min-w-0">
            <div class="font-weight-medium">Preparación y entrega</div>
            <div class="text-caption text-medium-emphasis">
              {{ oCircle.publicName }}: {{ formatEur(oSuggestedFee.fFee) }}<template v-if="oSuggestedFee.fTopUp">, con {{ formatEur(oSuggestedFee.fTopUp) }} hasta el pedido mínimo de {{ formatEur(oCircle.minOrder) }}</template><template v-if="oDraft.orderCost">; embalaje {{ formatEur(oDraft.orderCost) }} de coste</template>
              <button v-if="!bFromOrder && bFeeTyped && Math.abs(oDraft.orderFee - oSuggestedFee.fFee) > 0.004" type="button" class="link ml-2" @click="useSuggestedFee">Usar {{ formatEur(oSuggestedFee.fFee) }}</button>
            </div>
          </div>
          <v-text-field
            :model-value="String(oDraft.orderFee).replace('.', ',')"
            label="Cobro"
            suffix="€"
            inputmode="decimal"
            hide-details
            density="compact"
            class="fee__field"
            :readonly="bFromOrder"
            @update:model-value="typeFee($event)"
          />
        </div>

        <!-- Extras and discount -->
        <div class="text-subtitle-2 mt-5 mb-2">Extras y descuento</div>
        <div v-for="(oExtra, iIndex) in oDraft.extras" :key="iIndex" class="extra">
          <v-text-field v-model="oExtra.label" label="Concepto" hide-details density="compact" />
          <v-text-field v-model.number="oExtra.cost" type="number" min="0" step="0.1" label="Coste" suffix="€" hide-details density="compact" />
          <v-text-field v-model.number="oExtra.charged" type="number" min="0" step="0.1" label="Cobrado" suffix="€" hide-details density="compact" :readonly="bFromOrder && !!oExtra.charged" />
          <v-btn :icon="mdiDelete" variant="text" size="small" :aria-label="`Quitar ${oExtra.label}`" @click="removeExtra(iIndex)" />
        </div>
        <div class="d-flex flex-wrap align-center ga-3">
          <v-btn variant="text" :prepend-icon="mdiPlus" @click="addExtra">Envío, embalaje u otro</v-btn>
          <v-spacer />
          <v-text-field v-model.number="oDraft.discount" type="number" min="0" step="0.5" label="Descuento" suffix="€" hide-details density="compact" class="pay__method" :readonly="bFromOrder" />
        </div>

        <!-- Summary -->
        <div v-if="oTotals" class="summary mt-5">
          <div>
            <div class="summary__label">Cobro</div>
            <div class="summary__value text-tabular">{{ formatEur(oTotals.fCharged) }}</div>
          </div>
          <div>
            <div class="summary__label">Coste real</div>
            <div class="summary__value text-tabular">{{ formatEur(oTotals.fCost) }}</div>
            <div v-if="oTotals.fCommission > 0.004" class="text-caption text-medium-emphasis">comisión {{ formatEur(oTotals.fCommission) }}</div>
          </div>
          <div>
            <div class="summary__label">Beneficio</div>
            <div class="summary__value text-tabular" :class="{ 'text-error': oTotals.fProfit < -0.004 }">{{ sSigned(oTotals.fProfit) }}</div>
          </div>
          <div>
            <div class="summary__label">Margen</div>
            <div class="summary__value text-tabular">{{ oTotals.fCharged > 0 ? `${formatNumber(Math.round(oTotals.fMarginPct * 100))} %` : '—' }}</div>
          </div>
        </div>
        <div v-if="bGift" class="text-body-2 text-medium-emphasis mt-2">Regalo: {{ formatEur(oTotals!.fGifted) }} de coste sin ingreso.</div>

        <v-textarea v-model="oDraft.notes" label="Notas" rows="2" auto-grow hide-details class="mt-4" />
        <v-alert v-if="sError" type="error" variant="tonal" density="compact" class="mt-3">{{ sError }}</v-alert>
      </v-card-text>

      <v-divider />
      <v-card-actions class="px-4 py-3 flex-wrap ga-2">
        <template v-if="bExisting">
          <v-btn v-if="!bConfirm" :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirm = true">Eliminar</v-btn>
          <v-btn v-else color="error" variant="flat" @click="remove">Confirmar eliminación</v-btn>
          <v-btn v-if="!bFromOrder" variant="text" :prepend-icon="mdiContentCopy" @click="duplicate">Repetir</v-btn>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" :disabled="!bCanSave" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.order-work {
  display: grid;
  gap: 10px;
}
.line-work + .line-work {
  padding-top: 10px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 12px 12px 20px;
}
.head__date {
  max-width: 170px;
}
.customer {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 0.8fr);
  align-items: start;
  gap: 12px;
}
.customer > :only-child {
  grid-column: 1 / -1;
}
.tiers {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.line {
  padding: 10px 0 8px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.line__main {
  display: flex;
  align-items: center;
  gap: 10px;
}
.line__product {
  flex: 2 1 220px;
  min-width: 0;
}
.line__custom {
  flex: 1.2 1 140px;
}
.line__units {
  flex: 0 0 76px;
}
.line__price {
  flex: 0 0 116px;
}
.fixed-line {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.fixed-line > :first-child {
  flex: 1;
}
.line__total {
  flex: 0 0 88px;
  text-align: right;
  line-height: 1.25;
}
.line__facts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 6px;
}
.link {
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  color: rgb(var(--v-theme-primary));
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.extra {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 120px 120px 40px;
  gap: 10px;
  align-items: center;
  margin-bottom: 8px;
}
.fee {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(var(--v-theme-on-surface), 0.04);
}
.fee > :first-child {
  flex: 1 1 auto;
}
.fee__field {
  flex: 0 0 120px;
}
.min-w-0 {
  min-width: 0;
}
.pay__method {
  max-width: 170px;
}
.pay__date {
  max-width: 170px;
}
.flex-none {
  flex: none;
}
.summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  padding: 14px 16px;
  border-radius: 12px;
  background: rgba(var(--v-theme-on-surface), 0.05);
}
.summary__label {
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.summary__value {
  font-size: 1.25rem;
  font-weight: 700;
}
@media (max-width: 959px) {
  .customer {
    grid-template-columns: 1fr;
  }
  .line__main {
    flex-wrap: wrap;
  }
  .line__product {
    flex-basis: calc(100% - 50px);
  }
  .line__custom {
    flex-basis: 100%;
  }
  .line__units {
    flex: 0 0 70px;
  }
  .line__price {
    flex: 1 1 100px;
  }
  .line__total {
    flex: 1 0 70px;
  }
  .extra {
    grid-template-columns: minmax(0, 1fr) 90px 90px 36px;
  }
  .summary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .head__date {
    max-width: 150px;
  }
}
</style>
