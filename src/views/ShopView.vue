<script setup lang="ts">
/* Private shop. Opens with a personal invitation code: the code unlocks the
   catalogue and the prices of that person's tier, decrypted in the browser.
   Pieces go to a cart; the order is sent to the order inbox, which checks it
   again against the private data. In preview mode (signed in) the same page
   is built from the local data for any tier, and orders are not sent. */
import '@fontsource-variable/archivo/wdth.css'
import { mdiCheckCircle, mdiClipboardTextClockOutline, mdiClose, mdiLockOpenVariantOutline, mdiMagnify, mdiMinus, mdiOpenInNew, mdiPlus, mdiShoppingOutline, mdiTimerOutline, mdiTrashCanOutline } from '@mdi/js'
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDisplay } from 'vuetify'
import PrivacyNotice from '../components/PrivacyNotice.vue'
import ShopPicture from '../components/shop/ShopPicture.vue'
import { SHOP_URL } from '../config'
import { usePublish } from '../composables/usePublish'
import { pricingOf, type CircleKey } from '../domain/pricing'
import { cartTotals, CUSTOMER_ORDER_TEXT, CUSTOMER_REQUEST_TEXT, formatCode, normalizeCode, normalizeLink, type CustomerOrder, type CustomerOrderItem, type OrderRequest, type PieceRequest, type SavedDetails } from '../domain/shop'
import { lineLabel } from '../domain/orderLines'
import { privacyOwner } from '../domain/privacy'
import type { ShopAccess, ShopContent, ShopDiscount, ShopFile, ShopItem, ShopOrderedItem, ShopTier } from '../domain/shopCatalog'
import type { OrderDelivery } from '../domain/types'
import { formatEur } from '../lib/format'
import { codeKey, discountHash, fromBase64, inviteLookup, openJson, privateLookup } from '../lib/shopCrypto'
import { useDataStore } from '../stores/data'

const oProps = defineProps<{ bPreview?: boolean }>()
const oRoute = useRoute()
const oRouter = useRouter()
const { smAndDown, xs } = useDisplay()

const CODE_KEY = 'tienda:codigo'
const storage = {
  get: (sKey: string) => {
    try {
      return localStorage.getItem(sKey)
    } catch {
      return null
    }
  },
  set: (sKey: string, sValue: string | null) => {
    try {
      if (sValue === null) localStorage.removeItem(sKey)
      else localStorage.setItem(sKey, sValue)
    } catch {
      /* private mode: the cart lives in memory */
    }
  },
}

/* ── Unlocking ──────────────────────────────────────────────────────── */
type Phase = 'locked' | 'loading' | 'ready'
const sPhase = ref<Phase>('loading')
const sCodeInput = ref('')
const sError = ref('')
const sCode = ref('')
const sLookup = ref('')
const oContent = ref<ShopContent | null>(null)
const oTier = ref<ShopTier | null>(null)
const oAccess = ref<Pick<ShopAccess, 'name' | 'discounts' | 'ordered'> | null>(null)
const oShopFile = ref<ShopFile | null>(null)

async function unlock(sTyped: string) {
  const sNormalized = normalizeCode(sTyped)
  if (sNormalized.length < 8) {
    sError.value = 'El código tiene 12 letras y números.'
    sPhase.value = 'locked'
    return
  }
  sPhase.value = 'loading'
  sError.value = ''
  try {
    const oResponse = await fetch(`${SHOP_URL}catalogo.json`, { cache: 'no-cache' })
    if (!oResponse.ok) throw new Error('missing')
    const oFile = (await oResponse.json()) as ShopFile
    const sFound = await inviteLookup(sNormalized)
    const oInvite = oFile.invites[sFound]
    if (!oInvite) throw new Error('code')
    const oOpened = await openJson<ShopAccess>(await codeKey(sNormalized, fromBase64(oInvite.salt)), oInvite)
    oContent.value = await openJson<ShopContent>(fromBase64(oOpened.kc), oFile.content)
    oTier.value = await openJson<ShopTier>(fromBase64(oOpened.kt), oFile.tiers[oOpened.tier])
    oAccess.value = { name: oOpened.name, discounts: oOpened.discounts, ordered: oOpened.ordered }
    oShopFile.value = oFile
    sCode.value = sNormalized
    sLookup.value = sFound
    storage.set(CODE_KEY, sNormalized)
    await reopenCommissions()
    loadCart()
    sPhase.value = 'ready'
    if (sPendingCommission.value) {
      openCommission(sPendingCommission.value)
      sPendingCommission.value = ''
    }
  } catch (oError) {
    storage.set(CODE_KEY, null)
    sError.value =
      oError instanceof Error && oError.message === 'code'
        ? 'No se encuentra esta invitación. Si es nueva, se activa en un par de minutos: volver a abrir el enlace entonces. Si no, pedir un enlace nuevo a quien lo compartió.'
        : 'El catálogo no está disponible ahora. Volver a intentarlo en unos minutos.'
    sPhase.value = 'locked'
  }
}

/* ── Preview from the local data ────────────────────────────────────── */
const oDataStore = useDataStore()
const { oCatalogue } = usePublish()
const sPreviewTier = ref<CircleKey>('customer')
const aPreviewTiers = computed(() => pricingOf(oDataStore.oData?.settings ?? {}).circles)
watch(
  () => [oProps.bPreview, oCatalogue.value, sPreviewTier.value] as const,
  ([bPreview, oBuilt, sTier]) => {
    if (!bPreview || !oBuilt) return
    const oShop = oDataStore.oData?.settings.shop
    oContent.value = {
      name: oShop?.name?.trim() || 'Impresiones 3D',
      welcome: oShop?.welcome,
      ...(privacyOwner(oShop) ? { privacy: privacyOwner(oShop)! } : {}),
      generatedAt: '',
      items: oBuilt.aRows.map((oRow) => oRow.oItem),
      salt: '',
      discounts: [],
    }
    oTier.value = { ...oBuilt.oTerms[sTier], prices: Object.fromEntries(oBuilt.aRows.filter((oRow) => oRow.oPrices?.[sTier] !== undefined).map((oRow) => [oRow.oEntry.id, oRow.oPrices![sTier]!])) }
    oAccess.value = { name: 'Vista previa', discounts: [] }
    sLookup.value = 'vista'
    sPhase.value = 'ready'
  },
  { immediate: true },
)

// The code arrives in the link (#/tienda/<code>) or was remembered on this device.
// A commission link (#/tienda/encargo-<code>) opens «Por encargo» once the shop is open.
const sPendingCommission = ref('')
if (!oProps.bPreview) {
  const sParam = typeof oRoute.params.code === 'string' ? oRoute.params.code : ''
  const oCommission = /^encargo[-:]?(.+)$/i.exec(sParam)
  if (oCommission) sPendingCommission.value = oCommission[1]
  const sFromLink = oCommission ? '' : sParam
  const sRemembered = storage.get(CODE_KEY) ?? ''
  if (sParam) void oRouter.replace('/tienda') // the code does not stay in the address bar
  if (sFromLink || sRemembered) void unlock(sFromLink || sRemembered)
  else sPhase.value = 'locked'
}

/* ── Catalogue ──────────────────────────────────────────────────────── */
const aItems = computed(() => oContent.value?.items ?? [])
/* Commissions («Por encargo») opened with their code on this device: orderable like the catalogue */
const aCommissions = ref<ShopItem[]>([])
const aAllItems = computed(() => [...aItems.value, ...aCommissions.value.filter((oItem) => !aItems.value.some((oShown) => oShown.id === oItem.id))])
const priceOf = (oItem: ShopItem) => oTier.value?.prices[oItem.id]
const iReady = computed(() => aItems.value.filter((oItem) => oItem.available > 0 && priceOf(oItem) !== undefined).length)
const tint = (oItem: Pick<ShopItem, 'colors'>) => {
  const sHex = oItem.colors.find((oColor) => oColor.hex && !/^#f{3,6}$/i.test(oColor.hex))?.hex
  return sHex ? `color-mix(in srgb, ${sHex} 22%, #ffffff)` : '#ECEEF1'
}
/* Search: every word in the title, description, designer, materials or colours, accents ignored */
const sQuery = ref('')
const fold = (sText: string) => sText.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const aShown = computed(() => {
  const aWords = fold(sQuery.value).split(/\s+/).filter(Boolean)
  if (!aWords.length) return aItems.value
  return aItems.value.filter((oItem) => {
    const sText = fold([oItem.title, oItem.description ?? '', oItem.designer ?? '', ...oItem.materials, ...oItem.colors.map((oColor) => oColor.name)].join(' '))
    return aWords.every((sWord) => sText.includes(sWord))
  })
})
const sDuration = (iMinutes: number) => (iMinutes >= 60 ? `${Math.floor(iMinutes / 60)} h ${String(iMinutes % 60).padStart(2, '0')} min` : `${iMinutes} min`)

/* ── Cart ───────────────────────────────────────────────────────────── */
const oCart = reactive<Record<string, number>>({})
const cartKey = () => `tienda:carrito:${sLookup.value}`
function loadCart() {
  for (const sKey of Object.keys(oCart)) delete oCart[sKey]
  try {
    const oSaved = JSON.parse(storage.get(cartKey()) ?? '{}') as Record<string, number>
    for (const [sId, iQty] of Object.entries(oSaved)) if (aAllItems.value.some((oItem) => oItem.id === sId) && iQty > 0) oCart[sId] = Math.min(99, Math.round(iQty))
  } catch {
    /* nothing saved */
  }
}
watch(oCart, () => sLookup.value && sLookup.value !== 'vista' && storage.set(cartKey(), JSON.stringify(oCart)), { deep: true })

const add = (oItem: ShopItem, iQty = 1) => (oCart[oItem.id] = Math.min(99, (oCart[oItem.id] ?? 0) + iQty))
const setQty = (sId: string, iQty: number) => {
  if (iQty <= 0) delete oCart[sId]
  else oCart[sId] = Math.min(99, iQty)
}
const aLines = computed(() =>
  Object.entries(oCart)
    .map(([sId, iQty]) => ({ oItem: aAllItems.value.find((oCandidate) => oCandidate.id === sId), qty: iQty }))
    .filter((oLine): oLine is { oItem: ShopItem; qty: number } => !!oLine.oItem && priceOf(oLine.oItem) !== undefined)
    .map((oLine) => ({ ...oLine, unitPrice: priceOf(oLine.oItem)! })),
)

/* «Tus pedidos»: where each order is, asked to the inbox with the invitation code */
const bMyOrders = ref(false)
const bMyOrdersBusy = ref(false)
const aMyOrders = ref<CustomerOrder[]>([])
/* Inbox 6 onwards tells, piece by piece, the units ready and the plates of the one under way */
const bByItem = (oMine: CustomerOrder) => oMine.items.some((oThing) => typeof oThing.ready === 'number')
const sItemStep = (oMine: CustomerOrder, oThing: CustomerOrderItem) => {
  if (typeof oThing.ready !== 'number' || !['accepted', 'preparing', 'assembling'].includes(oMine.state)) return ''
  const oCurrent =
    oThing.plates || oThing.printing
      ? { sId: '', sName: '', bPiece: !!oThing.plates, iUnits: 1, bDone: false, iDone: oThing.plates?.done ?? 0, iTotal: oThing.plates?.total ?? 1, bRunning: !!oThing.printing }
      : undefined
  return lineLabel({ iUnits: oThing.qty, iReady: oThing.ready, oCurrent })
}
/** Share of the bar: units ready plus the plates done of the unit under way */
const iBarPct = (oMine: CustomerOrder) => {
  const { done: iDone, total: iTotal } = oMine.progress!
  if (!bByItem(oMine)) return Math.round((100 * iDone) / Math.max(1, iTotal))
  const fDone = oMine.items.reduce((fSum, oThing) => fSum + (oThing.ready ?? 0) + (oThing.plates ? oThing.plates.done / Math.max(1, oThing.plates.total) : 0), 0)
  return Math.min(100, Math.round((100 * fDone) / Math.max(1, iTotal)))
}
const sProgressText = (oMine: CustomerOrder) => {
  const { done: iDone, total: iTotal } = oMine.progress!
  if (bByItem(oMine)) return `${iDone} de ${iTotal} ${iTotal === 1 ? 'pieza lista' : 'piezas listas'}`
  return `${iDone} de ${iTotal} ${iTotal === 1 ? 'impresión hecha' : 'impresiones hechas'}`
}
const sMyOrdersError = ref('')
async function openMyOrders() {
  bMyOrders.value = true
  sMyOrdersError.value = ''
  const sEndpoint = oContent.value?.endpoint
  if (!sEndpoint) return void (sMyOrdersError.value = 'Los pedidos aún no están activados en esta tienda.')
  bMyOrdersBusy.value = true
  try {
    const oResponse = await fetch(`${sEndpoint}/mis-pedidos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: sCode.value }) })
    if (oResponse.status === 404) throw new Error('El estado de los pedidos todavía no se puede consultar aquí.')
    const oBody = (await oResponse.json()) as { orders?: CustomerOrder[]; error?: string }
    if (!oResponse.ok) throw new Error(oBody.error ?? 'No se ha podido consultar el estado de los pedidos.')
    aMyOrders.value = oBody.orders ?? []
  } catch (oError) {
    sMyOrdersError.value = oError instanceof Error && oError.message !== 'Failed to fetch' ? oError.message : 'No se ha podido consultar el estado de los pedidos.'
  } finally {
    bMyOrdersBusy.value = false
  }
}
const sOrderDate = (sIso: string) => new Date(sIso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
/* The piece of an ordered item, for its photo: in the catalogue, or kept in the invitation once withdrawn */
const itemOf = (sItemId: string | undefined): ShopOrderedItem | undefined =>
  sItemId ? (aAllItems.value.find((oItem) => oItem.id === sItemId) ?? oAccess.value?.ordered?.find((oItem) => oItem.id === sItemId)) : undefined

/* ── «Por encargo»: a commission by its code, or a request for a piece ─── */
const commissionsKey = () => `tienda:encargos:${sLookup.value}`
const rememberedCommissions = (): string[] => {
  try {
    const aSaved = JSON.parse(storage.get(commissionsKey()) ?? '[]') as unknown
    return Array.isArray(aSaved) ? aSaved.filter((sCode): sCode is string => typeof sCode === 'string') : []
  } catch {
    return []
  }
}
/** The commission filed under a code, decrypted with it; null when the code opens nothing. */
async function findCommission(sTyped: string): Promise<ShopItem | null> {
  const sNormalized = normalizeCode(sTyped)
  const oSealed = sNormalized ? oShopFile.value?.privates?.[await privateLookup(sNormalized)] : undefined
  if (!oSealed) return null
  try {
    return await openJson<ShopItem>(await codeKey(sNormalized, fromBase64(oSealed.salt)), oSealed)
  } catch {
    return null
  }
}
const keepCommission = (oItem: ShopItem, sNormalized: string) => {
  aCommissions.value = [...aCommissions.value.filter((oOther) => oOther.id !== oItem.id), oItem]
  storage.set(commissionsKey(), JSON.stringify([...new Set([...rememberedCommissions(), sNormalized])]))
}
/* The ones opened before on this device come back with the shop (codes that stopped working are forgotten) */
async function reopenCommissions() {
  aCommissions.value = []
  const aKept: string[] = []
  for (const sCode of rememberedCommissions()) {
    const oItem = await findCommission(sCode)
    if (!oItem) continue
    aCommissions.value.push(oItem)
    aKept.push(sCode)
  }
  storage.set(commissionsKey(), aKept.length ? JSON.stringify(aKept) : null)
}

type CommissionTab = 'code' | 'request'
const bCommission = ref(false)
const sCommissionTab = ref<CommissionTab>('code')
const sCommissionCode = ref('')
const oCommission = ref<ShopItem | null>(null)
const iCommissionQty = ref(1)
const sCommissionError = ref('')
const bCommissionBusy = ref(false)
function openCommission(sCodeToFind = '') {
  sCommissionTab.value = 'code'
  sCommissionError.value = ''
  oCommission.value = null
  iCommissionQty.value = 1
  sCommissionCode.value = sCodeToFind ? formatCode(sCodeToFind) : ''
  oRequestSent.value = null
  sRequestError.value = ''
  bCommission.value = true
  if (sCodeToFind) void searchCommission()
}
async function searchCommission() {
  sCommissionError.value = ''
  oCommission.value = null
  const sNormalized = normalizeCode(sCommissionCode.value)
  if (sNormalized.length < 6) return void (sCommissionError.value = 'El código tiene 8 letras y números.')
  bCommissionBusy.value = true
  try {
    const oFound = await findCommission(sNormalized)
    if (!oFound) return void (sCommissionError.value = 'No hay ningún encargo con ese código. Si es nuevo, funciona en un par de minutos; si no, revisarlo con quien lo envió.')
    keepCommission(oFound, sNormalized)
    oCommission.value = oFound
    iCommissionQty.value = 1
  } finally {
    bCommissionBusy.value = false
  }
}
const addCommission = () => {
  if (!oCommission.value) return
  add(oCommission.value, iCommissionQty.value)
  bCommission.value = false
}

/* A commission of the catalogue: its piece is asked for with the details, and answered later */
const oRequestItem = ref<ShopItem | null>(null)
const iRequestQty = ref(1)
/** Version of the inbox: from 8 it files the piece of a commission; before that it travels in the text. */
const iInbox = ref(0)
async function askInbox() {
  const sEndpoint = oContent.value?.endpoint
  if (oProps.bPreview || !sEndpoint || iInbox.value) return
  try {
    const oResponse = await fetch(`${sEndpoint}/salud`)
    const oBody = (await oResponse.json()) as { version?: string }
    iInbox.value = Math.max(1, Number(oBody.version ?? 1) || 1)
  } catch {
    /* no answer: the piece travels in the text, so the request is never left without it */
  }
}
function openRequest(oItem: ShopItem, iQty = 1) {
  oRequestItem.value = oItem
  iRequestQty.value = Math.max(1, iQty)
  sCommissionTab.value = 'request'
  sCommissionError.value = ''
  sRequestError.value = ''
  oRequestSent.value = null
  bDetail.value = false
  bCommission.value = true
  void askSavedDetails()
  void askInbox()
}

/* Request: the page of the piece and/or a description; one of the two is enough */
const sRequestLink = ref('')
const sRequestText = ref('')
const sRequestError = ref('')
const bRequestBusy = ref(false)
const oRequestSent = ref<{ sNumber: string } | null>(null)
const sLinkProblem = computed(() => (sRequestLink.value.trim() && !normalizeLink(sRequestLink.value) ? 'No parece una dirección web.' : ''))
const bRequestOk = computed(() =>
  oRequestItem.value ? !!oForm.name.trim() && bPhoneOk.value : !sLinkProblem.value && (!!sRequestLink.value.trim() || !!sRequestText.value.trim()),
)
async function sendRequest() {
  sRequestError.value = ''
  if (!bRequestOk.value) return
  const sEndpoint = oContent.value?.endpoint
  if (!sEndpoint) return void (sRequestError.value = 'Las solicitudes aún no están activadas en esta tienda.')
  bRequestBusy.value = true
  try {
    // Until the inbox files the piece by itself, it goes at the head of the text
    const oItem = oRequestItem.value
    const sPiece = oItem && iInbox.value < 8 ? `Encargo: ${iRequestQty.value} × ${oItem.title}` : ''
    const sText = [sPiece, sRequestText.value.trim()].filter(Boolean).join('\n')
    const oRequest: PieceRequest = {
      code: sCode.value,
      ...(oItem
        ? { itemId: oItem.id, qty: iRequestQty.value, name: oForm.name.trim(), ...(oForm.phone.trim() ? { phone: oForm.phone.trim() } : {}) }
        : sRequestLink.value.trim()
          ? { link: normalizeLink(sRequestLink.value)! }
          : {}),
      ...(sText ? { text: sText } : {}),
    }
    const oResponse = await fetch(`${sEndpoint}/solicitud`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(oRequest) })
    const oAnswer = (await oResponse.json().catch(() => ({}))) as { number?: string; error?: string }
    if (oResponse.status === 404) throw new Error('El buzón todavía no admite solicitudes. Volver a intentarlo más tarde.')
    if (!oResponse.ok || !oAnswer.number) throw new Error(oAnswer.error || 'No se pudo enviar la solicitud. Volver a intentarlo en un rato.')
    oRequestSent.value = { sNumber: oAnswer.number }
    sRequestLink.value = ''
    sRequestText.value = ''
    oRequestItem.value = null
  } catch (oError) {
    sRequestError.value = oError instanceof Error && oError.message !== 'Failed to fetch' ? oError.message : 'Sin conexión con el buzón. Volver a intentarlo en un rato.'
  } finally {
    bRequestBusy.value = false
  }
}
/** What the piece says on its corner: ready, printed when ordered, or a commission to ask for. */
const pillOf = (oItem: ShopItem): string => (oItem.available > 0 ? 'Lista ya' : oItem.request ? 'Por encargo' : 'Se imprime al pedir')

const stateText = (oMine: CustomerOrder) => (oMine.kind === 'request' ? (CUSTOMER_REQUEST_TEXT[oMine.state] ?? CUSTOMER_ORDER_TEXT[oMine.state]) : CUSTOMER_ORDER_TEXT[oMine.state])
const linkHost = (sLink: string) => {
  try {
    return new URL(sLink).hostname.replace(/^www\./, '')
  } catch {
    return sLink
  }
}
const seeCommission = (sCodeToFind: string) => {
  bMyOrders.value = false
  openCommission(sCodeToFind)
}

/* Discount code: checked against the published hashes; the inbox checks it again */
const sDiscountInput = ref('')
const oDiscount = ref<{ sCode: string; fPct: number; sNote?: string } | null>(null)
const sDiscountError = ref('')
async function applyDiscount() {
  sDiscountError.value = ''
  const sWanted = normalizeCode(sDiscountInput.value)
  if (!sWanted || !oContent.value) return
  const sHash = await discountHash(sWanted, oContent.value.salt)
  const oFound: ShopDiscount | undefined = [...(oAccess.value?.discounts ?? []), ...oContent.value.discounts].find((oCandidate) => oCandidate.h === sHash)
  if (!oFound) {
    oDiscount.value = null
    sDiscountError.value = 'Código de descuento no válido.'
    return
  }
  oDiscount.value = { sCode: sWanted, fPct: oFound.pct, ...(oFound.note ? { sNote: oFound.note } : {}) }
  sDiscountInput.value = ''
}
const oTotals = computed(() => cartTotals(aLines.value, { fee: oTier.value?.fee ?? 0, minOrder: oTier.value?.minOrder ?? 0 }, oDiscount.value?.fPct ?? 0))

/* ── Detail ─────────────────────────────────────────────────────────── */
const oOpen = ref<ShopItem | null>(null)
const iOpenQty = ref(1)
const bDetail = computed({ get: () => !!oOpen.value, set: (bValue: boolean) => void (bValue || (oOpen.value = null)) })
const openItem = (oItem: ShopItem) => {
  oOpen.value = oItem
  iOpenQty.value = 1
  iPhoto.value = 0
}
/* Photos of the detail: swiped, or chosen with the dots */
const oPhotos = ref<HTMLElement | null>(null)
const iPhoto = ref(0)
const onPhotosScroll = () => {
  const oElement = oPhotos.value
  if (oElement) iPhoto.value = Math.round(oElement.scrollLeft / Math.max(1, oElement.clientWidth))
}
const showPhoto = (iIndex: number) => oPhotos.value?.scrollTo({ left: iIndex * oPhotos.value.clientWidth, behavior: 'smooth' })
const addOpen = () => {
  if (!oOpen.value) return
  add(oOpen.value, iOpenQty.value)
  oOpen.value = null
}

/* ── Checkout ───────────────────────────────────────────────────────── */
type Step = 'cart' | 'details' | 'sent'
const bCart = ref(false)
const sStep = ref<Step>('cart')
const oForm = reactive({ name: '', phone: '', delivery: 'mano' as OrderDelivery, address: '', comment: '' })
watch(oAccess, (oValue) => !oForm.name && oValue && oValue.name !== 'Vista previa' && (oForm.name = oValue.name))
const bSending = ref(false)
const sSendError = ref('')
const oSent = ref<{ sNumber: string; fTotal: number } | null>(null)
const openCart = () => {
  oSent.value = null
  sStep.value = 'cart'
  bCart.value = true
}
/* Phone and address saved by the shop owner: the form may leave them empty and the inbox takes them.
   Only whether they exist and the last two digits of the phone reach this page. */
const oSavedDetails = ref<SavedDetails>({})
const bOtherPhone = ref(false)
const bOtherAddress = ref(false)
const bKeptPhone = computed(() => !!oSavedDetails.value.phoneEnd && !bOtherPhone.value)
const bKeptAddress = computed(() => !!oSavedDetails.value.address && !bOtherAddress.value)
const useOtherPhone = () => {
  bOtherPhone.value = true
  oForm.phone = ''
}
const useOtherAddress = () => {
  bOtherAddress.value = true
  oForm.address = ''
}
let bSavedAsked = false
async function askSavedDetails() {
  const sEndpoint = oContent.value?.endpoint
  if (oProps.bPreview || !sEndpoint || !sCode.value || bSavedAsked) return
  bSavedAsked = true
  try {
    const oResponse = await fetch(`${sEndpoint}/mis-datos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: sCode.value }) })
    // 404: an older inbox, without saved details; the form asks for everything as before
    if (!oResponse.ok) return void (bSavedAsked = oResponse.status === 404 || oResponse.status === 403)
    const oBody = (await oResponse.json()) as SavedDetails
    oSavedDetails.value = {
      ...(typeof oBody.phoneEnd === 'string' && /^\d{1,2}$/.test(oBody.phoneEnd) ? { phoneEnd: oBody.phoneEnd } : {}),
      ...(oBody.address === true ? { address: true } : {}),
    }
  } catch {
    bSavedAsked = false // no connection: asked again next time
  }
}
watch(sStep, (sValue) => sValue === 'details' && void askSavedDetails())
watch(sCode, () => {
  oSavedDetails.value = {}
  bSavedAsked = false
  bOtherPhone.value = false
  bOtherAddress.value = false
})
const bPhoneOk = computed(() => (bKeptPhone.value ? true : oForm.phone.replace(/\D/g, '').length >= 6))
const bAddressOk = computed(() => oForm.delivery === 'mano' || bKeptAddress.value || !!oForm.address.trim())
const bFormOk = computed(() => !!oForm.name.trim() && bPhoneOk.value && bAddressOk.value)

async function send() {
  sSendError.value = ''
  if (oProps.bPreview) return void (sSendError.value = 'Vista previa: el pedido no se envía.')
  const sEndpoint = oContent.value?.endpoint
  if (!sEndpoint) return void (sSendError.value = 'Los pedidos aún no están activados en esta tienda.')
  bSending.value = true
  try {
    const oRequest: OrderRequest = {
      code: sCode.value,
      items: aLines.value.map((oLine) => ({ id: oLine.oItem.id, qty: oLine.qty })),
      ...(oDiscount.value ? { discount: oDiscount.value.sCode } : {}),
      name: oForm.name.trim(),
      phone: oForm.phone.trim(),
      delivery: oForm.delivery,
      ...(oForm.delivery === 'envio' ? { address: oForm.address.trim() } : {}),
      ...(oForm.comment.trim() ? { comment: oForm.comment.trim() } : {}),
      expectedTotal: oTotals.value.fTotal,
    }
    const oResponse = await fetch(`${sEndpoint}/pedido`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(oRequest) })
    const oAnswer = (await oResponse.json().catch(() => ({}))) as { number?: string; total?: number; error?: string }
    if (!oResponse.ok || !oAnswer.number) throw new Error(oAnswer.error || 'No se pudo enviar el pedido. Volver a intentarlo en un rato.')
    oSent.value = { sNumber: oAnswer.number, fTotal: oAnswer.total ?? oTotals.value.fTotal }
    for (const sKey of Object.keys(oCart)) delete oCart[sKey]
    oDiscount.value = null
    oForm.comment = ''
    sStep.value = 'sent'
  } catch (oError) {
    sSendError.value = oError instanceof Error && oError.message !== 'Failed to fetch' ? oError.message : 'Sin conexión con el buzón de pedidos. Volver a intentarlo en un rato.'
  } finally {
    bSending.value = false
  }
}
const sUnits = (iUnits: number) => (iUnits === 1 ? '1 pieza' : `${iUnits} piezas`)
</script>

<template>
  <v-theme-provider theme="light" with-background class="shop">
    <!-- Preview bar -->
    <div v-if="bPreview" class="preview-bar">
      <span class="preview-bar__label">Vista previa con los precios de</span>
      <v-btn-toggle v-model="sPreviewTier" mandatory density="compact" variant="outlined" divided>
        <v-btn v-for="oCircle in aPreviewTiers" :key="oCircle.key" :value="oCircle.key" size="small">{{ oCircle.publicName }}</v-btn>
      </v-btn-toggle>
      <v-spacer />
      <v-btn variant="text" size="small" :prepend-icon="mdiClose" @click="$router.push('/galeria')">Cerrar</v-btn>
    </div>

    <!-- Locked: code entry -->
    <section v-if="sPhase !== 'ready'" class="gate">
      <div class="gate__box">
        <div class="brand">Impresiones 3D</div>
        <h1 class="gate__title">Catálogo privado</h1>
        <p class="gate__text">Se abre con el código de la invitación: 12 letras y números.</p>
        <p v-if="sPendingCommission" class="gate__text">El encargo se abre después, con la tienda.</p>
        <form class="gate__form" @submit.prevent="unlock(sCodeInput)">
          <input
            v-model="sCodeInput"
            class="gate__input"
            aria-label="Código de invitación"
            placeholder="XXXX-XXXX-XXXX"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            :disabled="sPhase === 'loading'"
            @blur="sCodeInput = sCodeInput && formatCode(sCodeInput)"
          />
          <button class="btn btn--gold" type="submit" :disabled="sPhase === 'loading'">{{ sPhase === 'loading' ? 'Abriendo…' : 'Entrar' }}</button>
        </form>
        <p v-if="sError" class="gate__error" role="alert">{{ sError }}</p>
      </div>
    </section>

    <template v-else-if="oContent && oTier">
      <!-- Plate: greeting -->
      <header class="plate">
        <div class="plate__inner">
          <div class="brand">{{ oContent.name }}</div>
          <h1 class="plate__hello">Hola, {{ oAccess?.name || 'qué tal' }}</h1>
          <p class="plate__welcome">{{ oContent.welcome || 'Piezas impresas en casa, una a una. Las que están listas se entregan ya; el resto se imprime por encargo.' }}</p>
          <div class="plate__facts">
            <span>{{ sUnits(aItems.length) }}</span>
            <span v-if="iReady"><span class="dot dot--ready" />{{ iReady === 1 ? '1 lista ya' : `${iReady} listas ya` }}</span>
            <span v-if="oTier.minOrder">Pedido mínimo {{ formatEur(oTier.minOrder) }}</span>
            <button v-if="!bPreview" type="button" class="facts-btn facts-btn--line" @click="openCommission()">
              <v-icon :icon="mdiLockOpenVariantOutline" size="16" />Por encargo
            </button>
            <button v-if="!bPreview && oContent.endpoint" type="button" class="facts-btn" @click="openMyOrders">
              <v-icon :icon="mdiClipboardTextClockOutline" size="16" />Tus pedidos
            </button>
          </div>
        </div>
      </header>

      <!-- Pieces -->
      <main class="shelf">
        <div v-if="aItems.length > 1" class="search">
          <v-icon :icon="mdiMagnify" size="18" class="search__icon" />
          <input v-model="sQuery" type="search" class="search__input" placeholder="Buscar piezas" aria-label="Buscar piezas" enterkeyhint="search" @keydown.esc="sQuery = ''" />
          <button v-if="sQuery" type="button" class="search__clear" aria-label="Borrar la búsqueda" @click="sQuery = ''"><v-icon :icon="mdiClose" size="16" /></button>
        </div>
        <div v-if="!aItems.length" class="empty">Todavía no hay piezas en el catálogo.</div>
        <div v-else-if="!aShown.length" class="empty" role="status">
          Ninguna pieza coincide con «{{ sQuery.trim() }}».
          <button type="button" class="link" @click="sQuery = ''">Ver todas</button>
        </div>
        <div class="grid">
          <article v-for="oItem in aShown" :key="oItem.id" class="card" :class="{ 'card--off': oItem.unavailable }">
            <button type="button" class="card__picture" :style="{ background: oItem.unavailable ? undefined : tint(oItem) }" :aria-label="`Ver ${oItem.title}`" @click="openItem(oItem)">
              <ShopPicture :o-photo="oItem.photos[0]" :i-width="480" :s-alt="oItem.title">
                <template #fallback><span class="card__blank" :style="{ borderColor: oItem.colors[0]?.hex ?? '#C9CDD3' }" /></template>
              </ShopPicture>
              <span v-if="oItem.unavailable" class="pill pill--off">No disponible</span>
              <span v-else class="pill" :class="oItem.available > 0 ? 'pill--ready' : 'pill--order'">{{ pillOf(oItem) }}</span>
            </button>
            <div class="card__body">
              <button type="button" class="card__title" @click="openItem(oItem)">{{ oItem.title }}</button>
              <div class="card__spools" :aria-label="oItem.colors.map((oColor) => oColor.name).join(', ')">
                <span v-for="oColor in oItem.colors.slice(0, 5)" :key="oColor.name" class="spool" :style="{ background: oColor.hex ?? '#ccc' }" />
                <span class="card__material">{{ oItem.materials.join(' · ') }}</span>
              </div>
              <div class="card__foot">
                <span v-if="priceOf(oItem) !== undefined" class="price">{{ formatEur(priceOf(oItem)!) }}</span>
                <span v-else-if="!oItem.unavailable" class="card__note">No disponible</span>
                <button
                  v-if="priceOf(oItem) !== undefined"
                  type="button"
                  class="add"
                  :class="{ 'add--in': oCart[oItem.id] }"
                  :aria-label="oItem.request ? `Solicitar ${oItem.title}` : `Añadir ${oItem.title}`"
                  :title="oItem.request ? 'Se solicita: no va al carrito' : undefined"
                  @click="oItem.request ? openRequest(oItem) : add(oItem)"
                >
                  <v-icon :icon="oItem.request ? mdiLockOpenVariantOutline : mdiPlus" size="20" />
                  <span v-if="!oItem.request && oCart[oItem.id]" class="add__count">{{ oCart[oItem.id] }}</span>
                </button>
              </div>
            </div>
          </article>
        </div>
        <footer class="foot">
          <span>Precios por pieza. La preparación y la entrega se suman una vez por pedido{{ oTier.fee ? ` (${formatEur(oTier.fee)})` : '' }}.</span>
          <PrivacyNotice v-if="oContent?.privacy" :o-owner="oContent.privacy" b-link-only />
        </footer>
      </main>

      <!-- Cart bar -->
      <transition name="rise">
        <button v-if="oTotals.iUnits > 0" type="button" class="cartbar" @click="openCart">
          <v-icon :icon="mdiShoppingOutline" size="22" />
          <span class="cartbar__count">{{ oTotals.iUnits }}</span>
          <span class="cartbar__text">{{ sUnits(oTotals.iUnits) }} · {{ formatEur(oTotals.fTotal) }}</span>
          <span class="cartbar__go">Ver pedido</span>
        </button>
      </transition>

      <!-- Piece detail -->
      <v-dialog v-model="bDetail" :fullscreen="xs" max-width="880" scrollable>
        <div v-if="oOpen" class="detail shop-vars">
          <button type="button" class="detail__close" aria-label="Cerrar" @click="oOpen = null"><v-icon :icon="mdiClose" /></button>
          <div class="detail__gallery">
          <div ref="oPhotos" class="detail__photos" :class="{ 'detail__photos--off': oOpen.unavailable }" :style="{ background: oOpen.unavailable ? undefined : tint(oOpen) }" @scroll.passive="onPhotosScroll">
            <div v-for="(oPhoto, iIndex) in oOpen.photos" :key="iIndex" class="detail__photo">
              <ShopPicture :o-photo="oPhoto" :i-width="1000" :s-alt="`${oOpen.title}, foto ${iIndex + 1}`" b-contain>
                <template #fallback><span class="card__blank" :style="{ borderColor: oOpen.colors[0]?.hex ?? '#C9CDD3' }" /></template>
              </ShopPicture>
            </div>
            <div v-if="!oOpen.photos.length" class="detail__photo"><span class="card__blank" :style="{ borderColor: oOpen.colors[0]?.hex ?? '#C9CDD3' }" /></div>
          </div>
          <div v-if="oOpen.photos.length > 1" class="dots" role="group" aria-label="Fotos">
            <button
              v-for="(_oPhoto, iIndex) in oOpen.photos"
              :key="iIndex"
              type="button"
              class="dots__dot"
              :class="{ 'dots__dot--on': iIndex === iPhoto }"
              :aria-label="`Foto ${iIndex + 1} de ${oOpen.photos.length}`"
              :aria-current="iIndex === iPhoto"
              @click="showPhoto(iIndex)"
            />
          </div>
          </div>
          <div class="detail__body">
            <span v-if="oOpen.unavailable" class="pill pill--inline pill--off">No disponible</span>
            <span v-else class="pill pill--inline" :class="oOpen.available > 0 ? 'pill--ready' : 'pill--order'">{{ oOpen.available > 0 ? (oOpen.available === 1 ? '1 lista ya' : `${oOpen.available} listas ya`) : pillOf(oOpen) }}</span>
            <h2 class="detail__title">{{ oOpen.title }}</h2>
            <div v-if="priceOf(oOpen) !== undefined" class="price price--big">{{ formatEur(priceOf(oOpen)!) }}</div>
            <p v-if="oOpen.description" class="detail__text">{{ oOpen.description }}</p>
            <dl class="specs">
              <template v-if="oOpen.materials.length"><dt>Material</dt><dd>{{ oOpen.materials.join(', ') }}</dd></template>
              <template v-if="oOpen.colors.length">
                <dt>Colores</dt>
                <dd class="specs__colors"><span v-for="oColor in oOpen.colors" :key="oColor.name"><span class="spool" :style="{ background: oColor.hex ?? '#ccc' }" />{{ oColor.name }}</span></dd>
              </template>
              <template v-if="oOpen.printMinutes"><dt>Impresión</dt><dd><v-icon :icon="mdiTimerOutline" size="16" class="mr-1" />{{ sDuration(oOpen.printMinutes) }} por pieza</dd></template>
              <template v-if="oOpen.designer"><dt>Diseño</dt><dd><a v-if="oOpen.creditUrl" :href="oOpen.creditUrl" target="_blank" rel="noopener">{{ oOpen.designer }}</a><template v-else>{{ oOpen.designer }}</template></dd></template>
              <template v-if="oOpen.license"><dt>Licencia</dt><dd>{{ oOpen.license }}</dd></template>
            </dl>
            <div v-if="priceOf(oOpen) !== undefined" class="detail__buy">
              <div class="stepper" role="group" aria-label="Cantidad">
                <button type="button" aria-label="Una menos" :disabled="iOpenQty <= 1" @click="iOpenQty--"><v-icon :icon="mdiMinus" size="18" /></button>
                <span aria-live="polite">{{ iOpenQty }}</span>
                <button type="button" aria-label="Una más" :disabled="iOpenQty >= 99" @click="iOpenQty++"><v-icon :icon="mdiPlus" size="18" /></button>
              </div>
              <button v-if="oOpen.request" type="button" class="btn btn--gold btn--wide" @click="openRequest(oOpen, iOpenQty)">Solicitar por encargo</button>
              <button v-else type="button" class="btn btn--gold btn--wide" @click="addOpen">Añadir al pedido · {{ formatEur(priceOf(oOpen)! * iOpenQty) }}</button>
            </div>
            <p v-if="oOpen.request" class="detail__text detail__note">Se prepara a medida: al solicitarla se responde para concretarla antes de nada.</p>
          </div>
        </div>
      </v-dialog>

      <!-- «Por encargo»: a commission by code, or a request for a piece -->
      <v-dialog v-model="bCommission" :fullscreen="smAndDown" max-width="520" scrollable>
        <div class="order shop-vars">
          <div class="order__head">
            <h2 class="order__title">{{ oRequestItem ? 'Solicitar por encargo' : 'Por encargo' }}</h2>
            <button type="button" class="icon-btn" aria-label="Cerrar" @click="bCommission = false"><v-icon :icon="mdiClose" /></button>
          </div>
          <div class="order__scroll">
            <div v-if="!oRequestItem" class="choice choice--tabs" role="tablist" aria-label="Por encargo">
              <button type="button" role="tab" :class="{ 'choice--on': sCommissionTab === 'code' }" :aria-selected="sCommissionTab === 'code'" @click="sCommissionTab = 'code'">Buscar por código</button>
              <button type="button" role="tab" :class="{ 'choice--on': sCommissionTab === 'request' }" :aria-selected="sCommissionTab === 'request'" @click="sCommissionTab = 'request'">Solicitar pieza</button>
            </div>

            <!-- By code -->
            <template v-if="sCommissionTab === 'code' && !oRequestItem">
              <p class="hint">Una pieza preparada aparte, que no está en el catálogo: se abre con el código que llega con ella (8 letras y números).</p>
              <form class="discount" @submit.prevent="searchCommission">
                <input
                  v-model="sCommissionCode"
                  class="field"
                  aria-label="Código del encargo"
                  placeholder="XXXX-XXXX"
                  autocomplete="off"
                  autocapitalize="characters"
                  spellcheck="false"
                  @blur="sCommissionCode = sCommissionCode && formatCode(sCommissionCode)"
                />
                <button type="submit" class="btn btn--line" :disabled="bCommissionBusy || !sCommissionCode.trim()">{{ bCommissionBusy ? 'Buscando…' : 'Buscar' }}</button>
              </form>
              <p v-if="sCommissionError" class="error" role="alert">{{ sCommissionError }}</p>
              <div v-if="oCommission" class="found">
                <button type="button" class="found__picture" :style="{ background: tint(oCommission) }" :aria-label="`Ver ${oCommission.title}`" @click="(bCommission = false), openItem(oCommission)">
                  <ShopPicture :o-photo="oCommission.photos[0]" :i-width="320" :s-alt="oCommission.title">
                    <template #fallback><span class="card__blank" :style="{ borderColor: oCommission.colors[0]?.hex ?? '#C9CDD3' }" /></template>
                  </ShopPicture>
                </button>
                <div class="found__body">
                  <div class="found__title">{{ oCommission.title }}</div>
                  <div class="card__spools" :aria-label="oCommission.colors.map((oColor) => oColor.name).join(', ')">
                    <span v-for="oColor in oCommission.colors.slice(0, 6)" :key="oColor.name" class="spool" :style="{ background: oColor.hex ?? '#ccc' }" />
                    <span class="card__material">{{ oCommission.materials.join(' · ') }}</span>
                  </div>
                  <div v-if="priceOf(oCommission) !== undefined" class="price">{{ formatEur(priceOf(oCommission)!) }}</div>
                  <div v-else class="card__note">No se puede pedir ahora.</div>
                </div>
              </div>
              <div v-if="oCommission && priceOf(oCommission) !== undefined" class="detail__buy">
                <div class="stepper" role="group" aria-label="Cantidad">
                  <button type="button" aria-label="Una menos" :disabled="iCommissionQty <= 1" @click="iCommissionQty--"><v-icon :icon="mdiMinus" size="18" /></button>
                  <span aria-live="polite">{{ iCommissionQty }}</span>
                  <button type="button" aria-label="Una más" :disabled="iCommissionQty >= 99" @click="iCommissionQty++"><v-icon :icon="mdiPlus" size="18" /></button>
                </div>
                <button type="button" class="btn btn--gold btn--wide" @click="addCommission">Añadir al pedido · {{ formatEur(priceOf(oCommission)! * iCommissionQty) }}</button>
              </div>
            </template>

            <!-- Request -->
            <template v-else>
              <div v-if="oRequestSent" class="sent">
                <v-icon :icon="mdiCheckCircle" size="48" class="sent__icon" />
                <div class="sent__number">{{ oRequestSent.sNumber }}</div>
                <p>Solicitud enviada. La respuesta se ve en «Tus pedidos»; para concretarla se contesta por teléfono o por aquí.</p>
                <button type="button" class="btn btn--dark" @click="oRequestSent = null">Solicitar otra pieza</button>
              </div>
              <!-- A commission of the catalogue: its piece, the units and the details -->
              <template v-else-if="oRequestItem">
                <div class="found">
                  <span class="found__picture" :style="{ background: tint(oRequestItem) }">
                    <ShopPicture :o-photo="oRequestItem.photos[0]" :i-width="320" :s-alt="oRequestItem.title">
                      <template #fallback><span class="card__blank" :style="{ borderColor: oRequestItem.colors[0]?.hex ?? '#C9CDD3' }" /></template>
                    </ShopPicture>
                  </span>
                  <div class="found__body">
                    <div class="found__title">{{ oRequestItem.title }}</div>
                    <div v-if="priceOf(oRequestItem) !== undefined" class="price">{{ formatEur(priceOf(oRequestItem)!) }}</div>
                    <div class="stepper stepper--tight" role="group" aria-label="Cantidad">
                      <button type="button" aria-label="Una menos" :disabled="iRequestQty <= 1" @click="iRequestQty--"><v-icon :icon="mdiMinus" size="18" /></button>
                      <span aria-live="polite">{{ iRequestQty }}</span>
                      <button type="button" aria-label="Una más" :disabled="iRequestQty >= 99" @click="iRequestQty++"><v-icon :icon="mdiPlus" size="18" /></button>
                    </div>
                  </div>
                </div>
                <p class="hint">Se prepara a medida: con estos datos se responde para concretarla. Nada se cobra todavía.</p>
                <label class="label" for="request-name">Nombre</label>
                <input id="request-name" v-model="oForm.name" class="field" autocomplete="name" />
                <template v-if="bKeptPhone">
                  <span class="label">Teléfono</span>
                  <div class="kept">
                    <span><v-icon :icon="mdiCheckCircle" size="16" />Se usa el teléfono que ya tenemos</span>
                    <button type="button" class="link" @click="useOtherPhone">Usar otro</button>
                  </div>
                </template>
                <template v-else>
                  <label class="label" for="request-phone">Teléfono</label>
                  <input id="request-phone" v-model="oForm.phone" class="field" type="tel" autocomplete="tel" placeholder="Para contestar la solicitud" />
                </template>
                <label class="label" for="request-text">Comentario</label>
                <textarea id="request-text" v-model="sRequestText" class="field" rows="3" maxlength="1000" placeholder="Colores, tamaño, fecha, cualquier detalle" />
                <p v-if="sRequestError" class="error" role="alert">{{ sRequestError }}</p>
                <PrivacyNotice v-if="oContent?.privacy" :o-owner="oContent.privacy" />
              </template>

              <template v-else>
                <p class="hint">Una pieza que no está en el catálogo: el enlace a su página (MakerWorld, Printables…) y/o una descripción. Con uno de los dos basta.</p>
                <label class="label" for="request-link">Enlace de la pieza</label>
                <input id="request-link" v-model="sRequestLink" class="field" type="url" inputmode="url" placeholder="https://makerworld.com/…" autocomplete="off" />
                <p v-if="sLinkProblem" class="error">{{ sLinkProblem }}</p>
                <label class="label" for="request-text">Descripción</label>
                <textarea id="request-text" v-model="sRequestText" class="field" rows="4" maxlength="1000" placeholder="Qué pieza, colores, tamaño, para cuándo…" />
                <p v-if="sRequestError" class="error" role="alert">{{ sRequestError }}</p>
                <PrivacyNotice v-if="oContent?.privacy" :o-owner="oContent.privacy" />
              </template>
            </template>
          </div>
          <div v-if="sCommissionTab === 'request' && !oRequestSent" class="order__foot">
            <div class="order__actions">
              <button type="button" class="btn btn--gold btn--wide" :disabled="!bRequestOk || bRequestBusy" @click="sendRequest">{{ bRequestBusy ? 'Enviando…' : 'Enviar solicitud' }}</button>
            </div>
          </div>
        </div>
      </v-dialog>

      <!-- Orders already sent -->
      <v-dialog v-model="bMyOrders" :fullscreen="smAndDown" max-width="520" scrollable>
        <div class="order shop-vars">
          <div class="order__head">
            <h2 class="order__title">Tus pedidos</h2>
            <button type="button" class="icon-btn" aria-label="Cerrar" @click="bMyOrders = false"><v-icon :icon="mdiClose" /></button>
          </div>
          <div class="order__scroll">
            <div v-if="bMyOrdersBusy" class="empty">Consultando…</div>
            <div v-else-if="sMyOrdersError" class="empty">{{ sMyOrdersError }}</div>
            <div v-else-if="!aMyOrders.length" class="empty">Todavía no hay pedidos.</div>
            <div v-for="oMine in bMyOrdersBusy ? [] : aMyOrders" :key="oMine.number" class="mine">
              <div class="mine__head">
                <strong>{{ oMine.number }}</strong>
                <span class="state" :class="`state--${oMine.state}`">{{ stateText(oMine) }}</span>
              </div>
              <div class="mine__meta">
                {{ sOrderDate(oMine.createdAt) }}{{ oMine.kind === 'request' && !oMine.items.length ? ' · Solicitud de pieza' : oMine.kind === 'request' ? ` · Encargo · ${formatEur(oMine.total)}` : ` · ${formatEur(oMine.total)}` }}
              </div>
              <div v-if="oMine.kind === 'request'" class="mine__request">
                <a v-if="oMine.link" :href="oMine.link" target="_blank" rel="noopener" class="link"><v-icon :icon="mdiOpenInNew" size="14" class="mr-1" />{{ linkHost(oMine.link) }}</a>
                <p v-if="oMine.text">{{ oMine.text }}</p>
              </div>
              <div v-if="oMine.progress" class="mine__progress" role="progressbar" :aria-valuenow="oMine.progress.done" aria-valuemin="0" :aria-valuemax="oMine.progress.total">
                <div class="mine__bar"><span :style="{ width: `${iBarPct(oMine)}%` }" /></div>
                <span>{{ sProgressText(oMine) }}</span>
              </div>
              <div class="mine__items">
                <div v-for="oThing in oMine.items" :key="oThing.itemId ?? oThing.title" class="mine__item">
                  <div class="mine__pic" :style="{ background: itemOf(oThing.itemId) ? tint(itemOf(oThing.itemId)!) : undefined }">
                    <ShopPicture v-if="itemOf(oThing.itemId)?.photos[0]" :o-photo="itemOf(oThing.itemId)!.photos[0]" :i-width="120" :s-alt="oThing.title">
                      <template #fallback><span class="card__blank" :style="{ borderColor: itemOf(oThing.itemId)?.colors[0]?.hex ?? '#C9CDD3' }" /></template>
                    </ShopPicture>
                    <span v-else class="card__blank" :style="{ borderColor: itemOf(oThing.itemId)?.colors[0]?.hex ?? '#C9CDD3' }" />
                  </div>
                  <div class="mine__thing">
                    <span>{{ oThing.qty > 1 ? `${oThing.qty} × ${oThing.title}` : oThing.title }}</span>
                    <span v-if="sItemStep(oMine, oThing)" class="mine__step">{{ sItemStep(oMine, oThing) }}</span>
                  </div>
                </div>
              </div>
              <p v-if="oMine.reply" class="mine__reply" :class="{ 'mine__reply--ok': oMine.state === 'answered' }">{{ oMine.reply }}</p>
              <button v-if="oMine.code" type="button" class="btn btn--gold mine__see" @click="seeCommission(oMine.code)">Ver el encargo</button>
            </div>
          </div>
        </div>
      </v-dialog>

      <!-- Order -->
      <v-dialog v-model="bCart" :fullscreen="smAndDown" max-width="520" scrollable>
        <div class="order shop-vars">
          <div class="order__head">
            <h2 class="order__title">{{ sStep === 'sent' ? 'Pedido enviado' : sStep === 'details' ? 'Datos del pedido' : 'Pedido' }}</h2>
            <button type="button" class="icon-btn" aria-label="Cerrar" @click="bCart = false"><v-icon :icon="mdiClose" /></button>
          </div>

          <!-- Sent -->
          <div v-if="sStep === 'sent' && oSent" class="sent">
            <v-icon :icon="mdiCheckCircle" size="56" class="sent__icon" />
            <div class="sent__number">{{ oSent.sNumber }}</div>
            <p>Total {{ formatEur(oSent.fTotal) }}. El pedido queda pendiente de confirmar: su estado se consulta en «Tus pedidos» y la confirmación llega también por mensaje al teléfono indicado.</p>
            <button type="button" class="btn btn--dark" @click="bCart = false">Seguir viendo piezas</button>
          </div>

          <template v-else>
            <div class="order__scroll">
              <!-- Lines -->
              <div v-if="sStep === 'cart'">
                <div v-if="!aLines.length" class="empty">El pedido está vacío.</div>
                <div v-for="oLine in aLines" :key="oLine.oItem.id" class="line">
                  <div class="line__picture" :style="{ background: tint(oLine.oItem) }">
                    <ShopPicture :o-photo="oLine.oItem.photos[0]" :i-width="160" :s-alt="oLine.oItem.title">
                      <template #fallback><span class="card__blank" :style="{ borderColor: oLine.oItem.colors[0]?.hex ?? '#C9CDD3' }" /></template>
                    </ShopPicture>
                  </div>
                  <div class="line__main">
                    <div class="line__title">{{ oLine.oItem.title }}</div>
                    <div class="line__price">{{ formatEur(oLine.unitPrice) }} / pieza</div>
                    <div class="stepper stepper--small" role="group" :aria-label="`Cantidad de ${oLine.oItem.title}`">
                      <button type="button" :aria-label="oLine.qty === 1 ? 'Quitar' : 'Una menos'" @click="setQty(oLine.oItem.id, oLine.qty - 1)">
                        <v-icon :icon="oLine.qty === 1 ? mdiTrashCanOutline : mdiMinus" size="16" />
                      </button>
                      <span>{{ oLine.qty }}</span>
                      <button type="button" aria-label="Una más" @click="setQty(oLine.oItem.id, oLine.qty + 1)"><v-icon :icon="mdiPlus" size="16" /></button>
                    </div>
                  </div>
                  <div class="line__total">{{ formatEur(oLine.unitPrice * oLine.qty) }}</div>
                </div>

                <form v-if="aLines.length" class="discount" @submit.prevent="applyDiscount">
                  <input v-model="sDiscountInput" class="field" aria-label="Código de descuento" placeholder="Código de descuento" autocapitalize="characters" />
                  <button type="submit" class="btn btn--line" :disabled="!sDiscountInput.trim()">Aplicar</button>
                </form>
                <p v-if="sDiscountError" class="error">{{ sDiscountError }}</p>
                <p v-if="oDiscount" class="ok">
                  Código {{ oDiscount.sCode }}: {{ oDiscount.fPct === 100 ? 'pedido gratis' : `${oDiscount.fPct} % de descuento` }}.
                  <button type="button" class="link" @click="oDiscount = null">Quitar</button>
                  <span v-if="oDiscount.sNote" class="ok__note">{{ oDiscount.sNote }}</span>
                </p>
              </div>

              <!-- Details -->
              <div v-else class="form">
                <label class="label" for="shop-name">Nombre</label>
                <input id="shop-name" v-model="oForm.name" class="field" autocomplete="name" />
                <template v-if="bKeptPhone">
                  <span class="label">Teléfono</span>
                  <div class="kept">
                    <span><v-icon :icon="mdiCheckCircle" size="16" />Se usa el teléfono que ya tenemos</span>
                    <button type="button" class="link" @click="useOtherPhone">Usar otro</button>
                  </div>
                </template>
                <template v-else>
                  <label class="label" for="shop-phone">Teléfono</label>
                  <input id="shop-phone" v-model="oForm.phone" class="field" type="tel" autocomplete="tel" placeholder="Para confirmar el pedido" />
                </template>
                <span class="label">Entrega</span>
                <div class="choice" role="radiogroup" aria-label="Entrega">
                  <button type="button" role="radio" :aria-checked="oForm.delivery === 'mano'" :class="{ 'choice--on': oForm.delivery === 'mano' }" @click="oForm.delivery = 'mano'">En mano</button>
                  <button type="button" role="radio" :aria-checked="oForm.delivery === 'envio'" :class="{ 'choice--on': oForm.delivery === 'envio' }" @click="oForm.delivery = 'envio'">Envío</button>
                </div>
                <template v-if="oForm.delivery === 'envio'">
                  <template v-if="bKeptAddress">
                    <span class="label">Dirección</span>
                    <div class="kept">
                      <span><v-icon :icon="mdiCheckCircle" size="16" />Se usa la dirección que ya tenemos</span>
                      <button type="button" class="link" @click="useOtherAddress">Usar otra</button>
                    </div>
                  </template>
                  <template v-else>
                    <label class="label" for="shop-address">Dirección</label>
                    <textarea id="shop-address" v-model="oForm.address" class="field" rows="2" autocomplete="street-address" />
                  </template>
                  <p class="hint">El coste del envío se confirma aparte.</p>
                </template>
                <label class="label" for="shop-comment">Comentario</label>
                <textarea id="shop-comment" v-model="oForm.comment" class="field" rows="3" placeholder="Colores, fecha, cualquier detalle" />
                <PrivacyNotice v-if="oContent?.privacy" :o-owner="oContent.privacy" />
              </div>
            </div>

            <!-- Totals and action -->
            <div v-if="aLines.length" class="order__foot">
              <div class="sum"><span>Piezas</span><span>{{ formatEur(oTotals.fSubtotal) }}</span></div>
              <div v-if="oTotals.fFee" class="sum">
                <span>Preparación y entrega<template v-if="oTotals.fTopUp"> (hasta el mínimo de {{ formatEur(oTier.minOrder) }})</template></span>
                <span>{{ formatEur(oTotals.fFee) }}</span>
              </div>
              <div v-if="oTotals.fDiscount" class="sum sum--discount"><span>Descuento</span><span>−{{ formatEur(oTotals.fDiscount) }}</span></div>
              <div class="sum sum--total"><span>Total</span><span>{{ formatEur(oTotals.fTotal) }}</span></div>
              <p v-if="sSendError" class="error" role="alert">{{ sSendError }}</p>
              <div class="order__actions">
                <button v-if="sStep === 'details'" type="button" class="btn btn--line" @click="sStep = 'cart'">Volver</button>
                <button v-if="sStep === 'cart'" type="button" class="btn btn--gold btn--wide" @click="sStep = 'details'">Continuar</button>
                <button v-else type="button" class="btn btn--gold btn--wide" :disabled="!bFormOk || bSending" @click="send">{{ bSending ? 'Enviando…' : `Enviar pedido · ${formatEur(oTotals.fTotal)}` }}</button>
              </div>
            </div>
          </template>
        </div>
      </v-dialog>
    </template>
  </v-theme-provider>
</template>

<style scoped>
/* Shop palette: the graphite build plate with gold speckles, pieces on a cool light shelf,
   their own filament colours as the only bright colour on the page.
   Dialogs are rendered outside .shop, so they carry the same variables. */
.shop,
.shop-vars {
  --plate: #1f232a;
  --plate-soft: #2a2f37;
  --speckle: rgba(217, 164, 65, 0.2);
  --shelf: #eef0f3;
  --card: #ffffff;
  --ink: #1f232a;
  --muted: #5d6370;
  --gold: #d9a441;
  --gold-deep: #9a6b12;
  --ready: #2e7d4f;
  --line: #dde1e6;
  color: var(--ink);
  font-family: 'Archivo Variable', system-ui, sans-serif;
}
.shop {
  min-height: 100vh;
  min-height: 100dvh;
  background: var(--shelf) !important;
}
.brand {
  font-weight: 700;
  font-size: 0.875rem;
  color: var(--gold);
  letter-spacing: 0.01em;
}
.display,
.plate__hello,
.gate__title,
.detail__title,
.order__title,
.price,
.sent__number {
  font-stretch: 118%;
}

/* Preview */
.preview-bar {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 8px 16px;
  background: #fff3d6;
  border-bottom: 1px solid #e8d29d;
}
.preview-bar__label {
  font-size: 0.875rem;
  font-weight: 600;
}

/* Gate */
.gate {
  min-height: 100vh;
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: 24px;
  background-color: var(--plate);
  background-image: radial-gradient(var(--speckle) 1px, transparent 1.6px);
  background-size: 14px 14px;
  color: #fff;
}
.gate__box {
  width: min(420px, 100%);
}
.gate__title {
  font-size: clamp(2.25rem, 9vw, 3.25rem);
  font-weight: 800;
  line-height: 1;
  margin: 8px 0 12px;
}
.gate__text {
  color: #c4c8cf;
  margin: 0 0 24px;
}
.gate__form {
  display: flex;
  gap: 8px;
}
.gate__input {
  flex: 1;
  min-width: 0;
  padding: 14px 16px;
  border-radius: 12px;
  border: 2px solid #4a505a;
  background: var(--plate-soft);
  color: #fff;
  font: inherit;
  font-size: 1.125rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.gate__input:focus {
  outline: none;
  border-color: var(--gold);
}
.gate__error {
  margin-top: 14px;
  color: #ffb4a8;
}

/* Plate header */
.plate {
  background-color: var(--plate);
  background-image: radial-gradient(var(--speckle) 1px, transparent 1.6px);
  background-size: 14px 14px;
  color: #fff;
  padding: 40px 16px 88px;
}
.plate__inner {
  max-width: 1160px;
  margin: 0 auto;
}
.plate__hello {
  font-size: clamp(2.5rem, 10vw, 4.75rem);
  font-weight: 800;
  line-height: 0.95;
  margin: 10px 0 14px;
}
.plate__welcome {
  max-width: 56ch;
  font-size: 1.0625rem;
  line-height: 1.5;
  color: #d3d6db;
  margin: 0;
}
.plate__facts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 20px;
}
.plate__facts > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--plate-soft);
  font-size: 0.875rem;
  color: #e6e8eb;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}
.dot--ready {
  background: #54c287;
}

/* Shelf of pieces: overlaps the plate so the pieces sit on its edge */
.shelf {
  max-width: 1192px; /* 1160 of content, like the plate, plus its padding */
  margin: -56px auto 0;
  padding: 0 16px 120px;
}
/* Search: a white bar resting on the plate edge, where the cards rest without it */
.search {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 340px;
  height: 42px;
  margin-bottom: 28px;
  padding: 0 4px 0 14px;
  background: var(--card);
  border-radius: 999px;
  box-shadow: 0 1px 0 rgba(31, 35, 42, 0.06), 0 10px 24px -14px rgba(31, 35, 42, 0.35);
}
.search:focus-within {
  outline: 3px solid var(--gold);
  outline-offset: 2px;
}
.search__icon {
  color: var(--muted);
}
.search__input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 0.9375rem;
  color: var(--ink);
  outline: none;
}
.search__input::-webkit-search-cancel-button {
  display: none;
}
.search__clear {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
.search__clear:focus-visible {
  outline: 3px solid var(--gold);
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 18px;
}
/* Not available now: the photo in grey, no price */
.card--off .card__picture,
.detail__photos--off {
  background: #e6e8eb;
}
.card--off .card__picture > :not(.pill),
.detail__photos--off .detail__photo > * {
  filter: grayscale(1);
  opacity: 0.55;
}
.card--off .card__title {
  color: var(--muted);
}
.card {
  display: flex;
  flex-direction: column;
  background: var(--card);
  border-radius: 18px;
  overflow: hidden;
  box-shadow: 0 1px 0 rgba(31, 35, 42, 0.06), 0 10px 24px -14px rgba(31, 35, 42, 0.35);
}
.card__picture {
  position: relative;
  aspect-ratio: 1;
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  cursor: pointer;
  overflow: hidden;
}
.card__picture:focus-visible,
.card__title:focus-visible,
.add:focus-visible,
.btn:focus-visible,
.cartbar:focus-visible {
  outline: 3px solid var(--gold);
  outline-offset: 2px;
}
/* No photo: a spool of the piece's main filament */
.card__blank {
  display: block;
  width: 44%;
  aspect-ratio: 1;
  margin: 28% auto 0;
  border-radius: 50%;
  border: 14px solid;
  box-shadow: inset 0 0 0 10px rgba(255, 255, 255, 0.55);
  opacity: 0.9;
}
.line__picture .card__blank {
  border-width: 6px;
  box-shadow: inset 0 0 0 4px rgba(255, 255, 255, 0.55);
}
.pill {
  position: absolute;
  left: 10px;
  top: 10px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.92);
}
.pill--inline {
  position: static;
  display: inline-block;
  border: 1px solid var(--line);
}
.pill--ready {
  color: var(--ready);
}
.pill--order {
  color: var(--muted);
}
.pill--off {
  background: var(--plate);
  color: #fff;
}
.card__body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 14px 14px 16px;
  flex: 1;
}
.card__title {
  text-align: left;
  font: inherit;
  font-weight: 700;
  font-size: 1.0625rem;
  line-height: 1.25;
  color: var(--ink);
  background: none;
  border: 0;
  padding: 0;
  cursor: pointer;
}
.card__spools {
  display: flex;
  align-items: center;
  gap: 0;
  min-width: 0;
}
.spool {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 3px solid #fff;
  box-shadow: 0 0 0 1px rgba(31, 35, 42, 0.25);
  margin-right: -3px;
  flex: none;
}
.card__material {
  margin-left: 10px;
  font-size: 0.8125rem;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card__foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.card__note {
  font-size: 0.875rem;
  color: var(--muted);
}
.price {
  font-weight: 800;
  font-size: 1.375rem;
  font-variant-numeric: tabular-nums;
}
.price--big {
  font-size: 2rem;
  margin: 4px 0 8px;
}
.add {
  position: relative;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 0;
  background: var(--gold);
  color: var(--ink);
  cursor: pointer;
  transition: transform 0.12s ease;
}
.add:active {
  transform: scale(0.92);
}
.add--in {
  background: var(--ink);
  color: #fff;
}
.add__count {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--gold);
  color: var(--ink);
  font-size: 0.75rem;
  font-weight: 800;
  line-height: 20px;
}
.empty {
  padding: 32px 0;
  color: var(--muted);
}
.foot {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  justify-content: space-between;
  margin-top: 28px;
  font-size: 0.8125rem;
  color: var(--muted);
}
.link {
  background: none;
  border: 0;
  padding: 0;
  font: inherit;
  color: var(--gold-deep);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}

/* Cart bar */
.cartbar {
  position: fixed;
  left: 50%;
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 10px;
  width: min(560px, calc(100% - 24px));
  padding: 10px 10px 10px 18px;
  border: 0;
  border-radius: 999px;
  background: var(--plate);
  color: #fff;
  font: inherit;
  cursor: pointer;
  box-shadow: 0 14px 30px -12px rgba(31, 35, 42, 0.6);
}
.cartbar__count {
  min-width: 24px;
  height: 24px;
  border-radius: 999px;
  background: var(--gold);
  color: var(--ink);
  font-weight: 800;
  font-size: 0.8125rem;
  line-height: 24px;
}
.cartbar__text {
  flex: 1;
  text-align: left;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.cartbar__go {
  padding: 10px 16px;
  border-radius: 999px;
  background: var(--gold);
  color: var(--ink);
  font-weight: 700;
}
.rise-enter-active,
.rise-leave-active {
  transition: transform 0.25s ease, opacity 0.25s ease;
}
.rise-enter-from,
.rise-leave-to {
  transform: translate(-50%, 24px);
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .rise-enter-active,
  .rise-leave-active,
  .add {
    transition: none;
  }
}

/* Buttons and fields */
.btn {
  padding: 13px 20px;
  border-radius: 12px;
  border: 0;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.btn--gold {
  background: var(--gold);
  color: var(--ink);
}
.btn--dark {
  background: var(--ink);
  color: #fff;
}
.btn--line {
  background: transparent;
  color: var(--ink);
  box-shadow: inset 0 0 0 2px var(--line);
}
.btn--wide {
  flex: 1;
}
.icon-btn {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 0;
  background: transparent;
  cursor: pointer;
  color: var(--ink);
}
.field {
  width: 100%;
  padding: 12px 14px;
  border-radius: 12px;
  border: 2px solid var(--line);
  background: #fff;
  font: inherit;
  color: var(--ink);
  resize: vertical;
}
.field:focus {
  outline: none;
  border-color: var(--gold);
}
.label {
  display: block;
  font-size: 0.875rem;
  font-weight: 700;
  margin: 14px 0 6px;
}
.hint {
  font-size: 0.8125rem;
  color: var(--muted);
  margin: 6px 0 0;
}
.error {
  color: #b3261e;
  font-size: 0.875rem;
  margin: 8px 0 0;
}
.ok {
  color: var(--ready);
  font-size: 0.875rem;
  margin: 8px 0 0;
}
.choice {
  display: flex;
  gap: 8px;
}
.choice button {
  flex: 1;
  padding: 12px;
  border-radius: 12px;
  border: 2px solid var(--line);
  background: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.choice .choice--on {
  border-color: var(--ink);
  background: var(--ink);
  color: #fff;
}
.stepper {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  box-shadow: inset 0 0 0 2px var(--line);
}
.stepper button {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  background: none;
  cursor: pointer;
  color: var(--ink);
}
.stepper button:disabled {
  opacity: 0.35;
}
.stepper span {
  min-width: 28px;
  text-align: center;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.stepper--small button {
  width: 34px;
  height: 34px;
}

/* Detail */
.detail {
  position: relative;
  display: grid;
  grid-template-columns: 1.1fr 1fr;
  background: #fff;
  border-radius: 20px;
  overflow: hidden;
  max-height: 90vh;
  color: var(--ink);
}
.detail__close {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 2;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 0;
  background: rgba(255, 255, 255, 0.9);
  cursor: pointer;
}
.detail__gallery {
  position: relative;
  min-width: 0;
}
.detail__photos {
  display: flex;
  height: 100%;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scrollbar-width: none;
}
.dots {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 12px;
  display: flex;
  justify-content: center;
  gap: 4px;
}
.dots__dot {
  width: 28px;
  height: 28px;
  border: 0;
  padding: 0;
  background: none;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.dots__dot::after {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: rgba(31, 35, 42, 0.3);
}
.dots__dot--on::after {
  background: var(--ink);
}
.detail__photo {
  flex: 0 0 100%;
  aspect-ratio: 1;
  scroll-snap-align: start;
}
.detail__body {
  padding: 24px;
  overflow-y: auto;
}
.detail__title {
  font-size: 1.75rem;
  font-weight: 800;
  line-height: 1.1;
  margin: 10px 0 0;
}
.detail__text {
  line-height: 1.55;
  white-space: pre-line;
  margin: 0 0 16px;
}
.specs {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 6px 16px;
  font-size: 0.9375rem;
  margin: 0 0 20px;
}
.specs dt {
  color: var(--muted);
}
.specs dd {
  margin: 0;
}
.specs a {
  color: var(--gold-deep);
}
.specs__colors {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
}
.specs__colors .spool {
  margin-right: 6px;
  vertical-align: -2px;
}
.detail__buy {
  display: flex;
  gap: 10px;
  align-items: center;
}

/* Order */
.order {
  display: flex;
  flex-direction: column;
  background: #fff;
  border-radius: 20px;
  max-height: 90vh;
  color: var(--ink);
}
.order__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 12px 8px 20px;
}
.order__title {
  font-size: 1.375rem;
  font-weight: 800;
  margin: 0;
}
.order__scroll {
  padding: 0 20px 12px;
  overflow-y: auto;
  flex: 1;
}
.line {
  display: grid;
  grid-template-columns: 64px 1fr auto;
  gap: 12px;
  align-items: center;
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
}
.line__picture {
  width: 64px;
  height: 64px;
  border-radius: 12px;
  overflow: hidden;
}
.line__title {
  font-weight: 700;
  line-height: 1.25;
}
.line__price {
  font-size: 0.8125rem;
  color: var(--muted);
  margin-bottom: 4px;
}
.line__total {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.discount {
  display: flex;
  gap: 8px;
  margin-top: 16px;
}
.order__foot {
  padding: 12px 20px 20px;
  border-top: 1px solid var(--line);
}
.sum {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 3px 0;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}
.sum--discount {
  color: var(--ready);
}
.sum--total {
  color: var(--ink);
  font-weight: 800;
  font-size: 1.25rem;
  padding-top: 8px;
}
.order__actions {
  display: flex;
  gap: 8px;
}
.order__foot .sum + .order__actions,
.order__foot .error + .order__actions {
  margin-top: 14px;
}
.sent {
  padding: 20px 24px 28px;
  text-align: center;
}
.sent__icon {
  color: var(--ready);
}
.sent__number {
  font-size: 2rem;
  font-weight: 800;
  margin: 8px 0;
  letter-spacing: 0.04em;
}
.sent p {
  color: var(--muted);
  line-height: 1.5;
  margin: 0 0 20px;
}

@media (max-width: 599px) {
  .plate {
    padding: 28px 16px 76px;
  }
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .card {
    border-radius: 16px;
  }
  .card__body {
    padding: 10px 10px 12px 12px;
    gap: 6px;
  }
  .card__title {
    font-size: 0.9375rem;
  }
  .card__material {
    display: none;
  }
  .price {
    font-size: 1.125rem;
  }
  .price--big {
    font-size: 1.75rem;
  }
  .add {
    width: 40px;
    height: 40px;
  }
  .detail {
    grid-template-columns: 1fr;
    border-radius: 0;
    max-height: none;
    min-height: 100%;
  }
  .order {
    border-radius: 0;
    max-height: none;
    height: 100%;
  }
}
.ok__note {
  display: block;
  margin-top: 4px;
  font-style: italic;
}
.facts-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  font: inherit;
  font-size: 0.875rem;
  color: var(--plate);
  background: var(--gold);
  cursor: pointer;
}
.facts-btn:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}
.facts-btn--line {
  color: var(--gold);
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--gold);
}
/* «Por encargo» */
.choice--tabs {
  margin-bottom: 14px;
}
.choice--tabs button {
  padding: 10px;
  font-size: 0.9375rem;
}
.found {
  display: flex;
  gap: 14px;
  align-items: center;
  margin-top: 16px;
  padding: 12px;
  border-radius: 14px;
  border: 2px solid var(--line);
}
.found__picture {
  flex: none;
  width: 96px;
  height: 96px;
  padding: 0;
  border: 0;
  border-radius: 10px;
  overflow: hidden;
  cursor: pointer;
}
.found__picture .card__blank {
  width: 52px;
  margin: 22px auto 0;
  border-width: 8px;
  box-shadow: inset 0 0 0 6px rgba(255, 255, 255, 0.55);
}
.found__picture:focus-visible {
  outline: 3px solid var(--gold);
  outline-offset: 2px;
}
.found__body {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.found__title {
  font-weight: 700;
  font-size: 1.0625rem;
  line-height: 1.25;
}
.found__body .price {
  justify-self: start;
}
.found + .detail__buy {
  margin-top: 14px;
}
.stepper--tight {
  margin-top: 8px;
  width: max-content;
}
/* A detail already on file: it is used without showing it, or another one is typed */
.kept {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #f6f7f9;
  font-size: 0.9375rem;
}
.kept span {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.kept .link {
  flex: none;
}
.detail__note {
  margin-top: 10px;
  font-size: 0.875rem;
}
.mine__request {
  margin-top: 8px;
  font-size: 0.875rem;
}
.mine__request p {
  margin: 4px 0 0;
  white-space: pre-line;
}
.mine__see {
  margin-top: 10px;
}
.mine {
  padding: 14px 0;
  border-bottom: 1px solid rgba(31, 35, 42, 0.1);
}
.mine__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.mine__meta {
  color: var(--muted);
  font-size: 0.875rem;
  margin-top: 2px;
}
.mine__items {
  display: grid;
  gap: 6px;
  margin-top: 8px;
  font-size: 0.875rem;
}
.mine__item {
  display: flex;
  align-items: center;
  gap: 10px;
}
.mine__pic {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 8px;
  overflow: hidden;
  display: grid;
  place-items: center;
  background: #eef0f2;
}
.mine__pic .card__blank {
  width: 26px;
  height: 26px;
  margin: 0;
  border-width: 4px;
  box-shadow: inset 0 0 0 3px rgba(255, 255, 255, 0.55);
}
.mine__thing {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.mine__step {
  font-size: 0.8125rem;
  color: var(--muted);
}
.mine__progress {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
  font-size: 0.8125rem;
  color: var(--muted);
}
.mine__bar {
  flex: 1;
  height: 6px;
  border-radius: 3px;
  background: rgba(31, 35, 42, 0.1);
  overflow: hidden;
}
.mine__bar span {
  display: block;
  height: 100%;
  background: var(--gold);
}
.mine__reply {
  margin: 8px 0 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(179, 38, 30, 0.08);
  font-size: 0.875rem;
}
.mine__reply--ok {
  background: rgba(46, 125, 79, 0.1);
}
.state {
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
  background: rgba(31, 35, 42, 0.08);
}
.state--preparing,
.state--assembling {
  background: rgba(217, 164, 65, 0.22);
  color: var(--gold-deep);
}
.state--accepted {
  background: rgba(217, 164, 65, 0.22);
  color: var(--gold-deep);
}
.state--ready,
.state--delivered {
  background: rgba(46, 125, 79, 0.14);
  color: var(--ready);
}
.state--rejected {
  background: rgba(179, 38, 30, 0.12);
  color: #b3261e;
}
.state--answered {
  background: rgba(46, 125, 79, 0.14);
  color: var(--ready);
}
</style>
