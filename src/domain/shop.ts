/* Rules of the private shop shared by the app, the shop page and the order
   inbox (a Cloudflare Worker): access and discount codes, cart totals and how
   an order is checked. Only type imports, so the inbox bundles this file alone. */

import { saleWork, type WorkData } from './orderLines'
import { currentCircle, type CircleKey } from './pricing'
import type { Customer, DiscountCode, IsoDate, Order, OrderDelivery, OrderItem, Sale } from './types'

/** Prices the inbox checks orders against, saved privately at every publish. */
export interface ShopSnapshot {
  generatedAt: string
  items: Record<string, { title: string; prices: Partial<Record<CircleKey, number>>; only?: string }> // only: commission for that customer id
  tiers: Partial<Record<CircleKey, ShopTierTerms>>
}

/** What a tier pays once per order. */
export interface ShopTierTerms {
  fee: number // preparation and delivery
  minOrder: number
}

/* ── Codes ──────────────────────────────────────────────────────────── */

// No 0/O, 1/I/L: codes are read out loud and typed on phones
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export function newCode(iLength = 12): string {
  const aBytes = crypto.getRandomValues(new Uint8Array(iLength))
  return Array.from(aBytes, (iByte) => ALPHABET[iByte % ALPHABET.length]).join('')
}

/** Upper case without spaces or dashes: "abcd-efgh" and "ABCDEFGH" are the same code. */
export const normalizeCode = (sCode: string): string => sCode.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** "ABCDEFGHJKMN" → "ABCD-EFGH-JKMN" */
export const formatCode = (sCode: string): string => normalizeCode(sCode).replace(/(.{4})(?=.)/g, '$1-')

export const newOrderNumber = (): string => `P-${newCode(5)}`
export const newRequestNumber = (): string => `S-${newCode(5)}`

/** Code of a commission («Por encargo»): 8 characters, "ABCD-EFGH" when shown. */
export const newPrivateCode = (): string => newCode(8)

/* ── Cart ───────────────────────────────────────────────────────────── */

export interface CartTotals {
  iUnits: number
  fSubtotal: number
  fFee: number // with what is added to reach the minimum order
  fTopUp: number
  fDiscount: number
  fTotal: number
}

const cents = (fValue: number) => Math.round(fValue * 100) / 100

export function cartTotals(aLines: { qty: number; unitPrice: number }[], oTerms: ShopTierTerms, fDiscountPct = 0): CartTotals {
  const iUnits = aLines.reduce((iSum, oLine) => iSum + Math.max(0, oLine.qty), 0)
  const fSubtotal = cents(aLines.reduce((fSum, oLine) => fSum + Math.max(0, oLine.qty) * oLine.unitPrice, 0))
  if (iUnits === 0) return { iUnits, fSubtotal: 0, fFee: 0, fTopUp: 0, fDiscount: 0, fTotal: 0 }
  const fTopUp = cents(Math.max(0, oTerms.minOrder - fSubtotal - oTerms.fee))
  const fFee = cents(oTerms.fee + fTopUp)
  const fDiscount = cents(((fSubtotal + fFee) * Math.min(100, Math.max(0, fDiscountPct))) / 100)
  return { iUnits, fSubtotal, fFee, fTopUp, fDiscount, fTotal: cents(fSubtotal + fFee - fDiscount) }
}

/* ── Discount codes ─────────────────────────────────────────────────── */

/** Orders that used a code; rejected ones give the use back. */
export const discountUses = (sCode: string, aOrders: Pick<Order, 'discountCode' | 'status'>[]): number =>
  aOrders.filter((oOrder) => oOrder.discountCode && normalizeCode(oOrder.discountCode) === normalizeCode(sCode) && oOrder.status !== 'Rechazado').length

export interface DiscountCheck {
  bOk: boolean
  fPct: number
  sReason?: string
  oCode?: DiscountCode
}

export function checkDiscount(sCode: string, aCodes: DiscountCode[], aOrders: Pick<Order, 'discountCode' | 'status'>[], sCustomerId: string, sToday: IsoDate): DiscountCheck {
  const sWanted = normalizeCode(sCode)
  const oCode = aCodes.find((oCandidate) => normalizeCode(oCandidate.code) === sWanted)
  if (!sWanted || !oCode || !oCode.active || (oCode.customerId && oCode.customerId !== sCustomerId)) return { bOk: false, fPct: 0, sReason: 'Código de descuento no válido.' }
  if (oCode.validUntil && sToday > oCode.validUntil) return { bOk: false, fPct: 0, sReason: 'El código de descuento ha caducado.' }
  if (oCode.maxUses !== null && discountUses(oCode.code, aOrders) >= oCode.maxUses) return { bOk: false, fPct: 0, sReason: 'El código de descuento ya se ha usado.' }
  return { bOk: true, fPct: Math.min(100, Math.max(0, oCode.pct)), oCode }
}

/* ── Orders ─────────────────────────────────────────────────────────── */

/** What the shop page sends. */
export interface OrderRequest {
  code: string // invitation
  items: { id: string; qty: number }[]
  discount?: string
  name: string
  phone: string
  delivery: OrderDelivery
  address?: string
  comment?: string
  expectedTotal?: number // what the cart showed
}

export interface OrderContext {
  aCustomers: Customer[]
  aDiscounts: DiscountCode[]
  aOrders: Order[]
  oSnapshot: ShopSnapshot | undefined
  sToday: IsoDate
  sNow: string
  sId: string
}

export type OrderCheck = { bOk: true; oOrder: Order; oCustomer: Customer } | { bOk: false; iStatus: number; sMessage: string }

const text = (oValue: unknown, iMax: number): string => (typeof oValue === 'string' ? oValue.trim().slice(0, iMax) : '')

/** Finds the customer of an invitation code that is still valid. */
export const customerOfCode = (sCode: string, aCustomers: Customer[]): Customer | undefined => {
  const sWanted = normalizeCode(sCode)
  return sWanted ? aCustomers.find((oCustomer) => oCustomer.invite && !oCustomer.invite.revoked && normalizeCode(oCustomer.invite.code) === sWanted) : undefined
}

/** The phone of a customer's record, when it holds one (not an e-mail or a nickname); '' otherwise. */
export function phoneOnFile(oCustomer: Pick<Customer, 'contact'>): string {
  const sContact = (oCustomer.contact ?? '').trim()
  return /^\+?[\d\s().-]+$/.test(sContact) && sContact.replace(/\D/g, '').length >= 6 ? sContact.slice(0, 30) : ''
}

const addressOnFile = (oCustomer: Pick<Customer, 'address'>): string => (oCustomer.address ?? '').trim().slice(0, 300)

/** What the order form may know about the saved details: the last two digits of the phone and
    whether there is an address. The data itself never leaves the private repo. */
export interface SavedDetails {
  phoneEnd?: string
  address?: true
}

export function savedDetails(oCustomer: Pick<Customer, 'contact' | 'address'>): SavedDetails {
  const sPhone = phoneOnFile(oCustomer)
  return { ...(sPhone ? { phoneEnd: sPhone.replace(/\D/g, '').slice(-2) } : {}), ...(addressOnFile(oCustomer) ? { address: true } : {}) }
}

/** Checks a request against the private data and builds the order, or says why not. */
export function checkOrder(oRequest: Partial<OrderRequest>, oContext: OrderContext): OrderCheck {
  const fail = (iStatus: number, sMessage: string): OrderCheck => ({ bOk: false, iStatus, sMessage })
  const oCustomer = customerOfCode(text(oRequest.code, 40), oContext.aCustomers)
  if (!oCustomer) return fail(403, 'La invitación no es válida. Pedir un enlace nuevo a quien lo compartió.')
  const oSnapshot = oContext.oSnapshot
  const sCircle = currentCircle(oCustomer.circle)
  const oTerms = oSnapshot?.tiers[sCircle]
  if (!oSnapshot || !oTerms) return fail(503, 'La tienda no está publicada todavía.')

  const sName = text(oRequest.name, 80)
  // Left empty: the ones saved in the customer's record
  const sPhone = text(oRequest.phone, 30) || phoneOnFile(oCustomer)
  const sAddress = text(oRequest.address, 300) || addressOnFile(oCustomer)
  const sComment = text(oRequest.comment, 1000)
  const sDelivery: OrderDelivery = oRequest.delivery === 'envio' ? 'envio' : 'mano'
  if (!sName) return fail(400, 'Falta el nombre.')
  if (!sPhone) return fail(400, 'Falta el teléfono.')
  if (sPhone.replace(/\D/g, '').length < 6) return fail(400, 'El teléfono no parece correcto.')
  if (sDelivery === 'envio' && !sAddress) return fail(400, 'Falta la dirección de envío.')
  const aRequested = Array.isArray(oRequest.items) ? oRequest.items : []
  if (aRequested.length === 0 || aRequested.length > 50) return fail(400, 'El carrito está vacío.')

  const aItems: OrderItem[] = []
  for (const oLine of aRequested) {
    const iQty = Math.round(Number(oLine?.qty))
    const oItem = typeof oLine?.id === 'string' ? oSnapshot.items[oLine.id] : undefined
    const fPrice = oItem?.prices[sCircle]
    if (!oItem || fPrice === undefined) return fail(409, 'Un producto ya no está disponible. Recargar el catálogo.')
    if (oItem.only && oItem.only !== oCustomer.id) return fail(403, `«${oItem.title}» es un encargo para otra persona.`)
    if (!(iQty >= 1 && iQty <= 99)) return fail(400, 'Cantidad no válida.')
    const oSame = aItems.find((oCandidate) => oCandidate.itemId === oLine.id)
    if (oSame) oSame.qty = Math.min(99, oSame.qty + iQty)
    else aItems.push({ itemId: oLine.id, title: oItem.title, qty: iQty, unitPrice: fPrice })
  }

  let oDiscount: DiscountCheck = { bOk: true, fPct: 0 }
  const sDiscount = text(oRequest.discount, 40)
  if (sDiscount) {
    oDiscount = checkDiscount(sDiscount, oContext.aDiscounts, oContext.aOrders, oCustomer.id, oContext.sToday)
    if (!oDiscount.bOk) return fail(409, oDiscount.sReason!)
  }
  const oTotals = cartTotals(aItems, oTerms, oDiscount.fPct)
  if (typeof oRequest.expectedTotal === 'number' && Math.abs(oRequest.expectedTotal - oTotals.fTotal) > 0.004) {
    return fail(409, 'Los precios han cambiado. Recargar el catálogo para ver los nuevos.')
  }

  const oOrder: Order = {
    id: oContext.sId,
    createdAt: oContext.sNow,
    updatedAt: oContext.sNow,
    number: newOrderNumber(),
    customerId: oCustomer.id,
    name: sName,
    phone: sPhone,
    delivery: sDelivery,
    ...(sDelivery === 'envio' ? { address: sAddress } : {}),
    ...(sComment ? { comment: sComment } : {}),
    items: aItems,
    subtotal: oTotals.fSubtotal,
    fee: oTotals.fFee,
    ...(oDiscount.oCode ? { discountCode: oDiscount.oCode.code } : {}),
    discountPct: oDiscount.fPct,
    discount: oTotals.fDiscount,
    total: oTotals.fTotal,
    status: 'Nuevo',
  }
  return { bOk: true, oOrder, oCustomer }
}

/* ── Requests («Solicitar pieza») ───────────────────────────────────── */

/** What the shop page sends to ask for a piece that is not in the catalogue. */
export interface PieceRequest {
  code: string // invitation
  link?: string
  text?: string
  itemId?: string // commission of the catalogue: the piece asked for, instead of a link
  qty?: number
  name?: string
  phone?: string
}

/** A link as typed: the scheme is added when missing; null when it is not a web address. */
export function normalizeLink(sTyped: string): string | null {
  const sTrimmed = sTyped.trim()
  if (!sTrimmed) return null
  const sLink = /^https?:\/\//i.test(sTrimmed) ? sTrimmed : `https://${sTrimmed}`
  return /^https?:\/\/[^\s/.]+\.[^\s]+$/i.test(sLink) && sLink.length <= 500 ? sLink : null
}

export type RequestCheck = { bOk: true; oOrder: Order; oCustomer: Customer } | { bOk: false; iStatus: number; sMessage: string }

/**
 * Checks a request and builds it as an order of kind «request». A free request
 * carries a link and/or a description; a commission of the catalogue («Por encargo»)
 * carries its piece, with the units and the price of the tier, and the details typed.
 */
export function checkRequest(oRequest: Partial<PieceRequest>, oContext: Pick<OrderContext, 'aCustomers' | 'sNow' | 'sId'> & Partial<Pick<OrderContext, 'oSnapshot'>>): RequestCheck {
  const fail = (iStatus: number, sMessage: string): RequestCheck => ({ bOk: false, iStatus, sMessage })
  const oCustomer = customerOfCode(text(oRequest.code, 40), oContext.aCustomers)
  if (!oCustomer) return fail(403, 'La invitación no es válida. Pedir un enlace nuevo a quien lo compartió.')
  const sTypedLink = text(oRequest.link, 600)
  const sLink = sTypedLink ? normalizeLink(sTypedLink) : null
  if (sTypedLink && !sLink) return fail(400, 'El enlace no parece una dirección web.')
  const sText = text(oRequest.text, 1000)

  // Commission of the catalogue: its price is the fixed one of the tier
  const aItems: OrderItem[] = []
  const sItemId = text(oRequest.itemId, 80)
  if (sItemId) {
    const oItem = oContext.oSnapshot?.items[sItemId]
    const fPrice = oItem?.prices[currentCircle(oCustomer.circle)]
    if (!oItem || fPrice === undefined) return fail(409, 'Ese encargo ya no está disponible. Recargar el catálogo.')
    if (oItem.only && oItem.only !== oCustomer.id) return fail(403, `«${oItem.title}» es un encargo para otra persona.`)
    const iQty = Math.round(Number(oRequest.qty ?? 1))
    if (!(iQty >= 1 && iQty <= 99)) return fail(400, 'Cantidad no válida.')
    aItems.push({ itemId: sItemId, title: oItem.title, qty: iQty, unitPrice: fPrice })
  } else if (!sLink && !sText) {
    return fail(400, 'Falta el enlace de la pieza o una descripción.')
  }

  // Left empty, or a free request: the name and the phone of the customer's record
  const sName = text(oRequest.name, 80) || oCustomer.name
  const sPhone = text(oRequest.phone, 30) || phoneOnFile(oCustomer)
  if (sItemId) {
    if (!sName) return fail(400, 'Falta el nombre.')
    if (!sPhone) return fail(400, 'Falta el teléfono.')
    if (sPhone.replace(/\D/g, '').length < 6) return fail(400, 'El teléfono no parece correcto.')
  }
  const fSubtotal = cents(aItems.reduce((fSum, oItem) => fSum + oItem.qty * oItem.unitPrice, 0))
  const oOrder: Order = {
    id: oContext.sId,
    createdAt: oContext.sNow,
    updatedAt: oContext.sNow,
    number: newRequestNumber(),
    kind: 'request',
    customerId: oCustomer.id,
    name: sName,
    phone: sPhone,
    delivery: 'mano',
    ...(sLink ? { link: sLink } : {}),
    ...(sText ? { comment: sText } : {}),
    items: aItems,
    subtotal: fSubtotal,
    fee: 0,
    discountPct: 0,
    discount: 0,
    total: fSubtotal,
    status: 'Nuevo',
  }
  return { bOk: true, oOrder, oCustomer }
}

/* ── Orders as the customer sees them («Tus pedidos») ─────────────────── */

export type CustomerOrderState = 'received' | 'rejected' | 'accepted' | 'preparing' | 'assembling' | 'ready' | 'delivered' | 'answered'

export const CUSTOMER_ORDER_TEXT: Record<CustomerOrderState, string> = {
  received: 'Recibido',
  rejected: 'Rechazado',
  accepted: 'Aceptado',
  preparing: 'En preparación',
  assembling: 'En montaje',
  ready: 'Listo para entregar',
  delivered: 'Entregado',
  answered: 'Respondida',
}
/** A request is «una solicitud»: the same states in feminine. */
export const CUSTOMER_REQUEST_TEXT: Partial<Record<CustomerOrderState, string>> = { received: 'Recibida', rejected: 'Rechazada', answered: 'Respondida' }

export interface CustomerOrder {
  number: string
  createdAt: string
  total: number
  state: CustomerOrderState
  progress?: { done: number; total: number } // units ready of the units ordered, while «En preparación» (before inbox 6: prints done)
  reply?: string
  items: CustomerOrderItem[]
  kind?: 'request'
  link?: string
  text?: string
  code?: string // commission sent with the answer to a request
}

export interface CustomerOrderItem {
  itemId: string
  title: string
  qty: number
  ready?: number // units ready, those from stock included (inbox 6 onwards)
  plates?: { done: number; total: number } // the unit under way of a piece in parts
  printing?: true // a print of it is on the printer now
}

/** Orders shown in «Tus pedidos». */
export const MAX_CUSTOMER_ORDERS = 20

type SaleState = Pick<Sale, 'id' | 'status' | 'assemblyStartedAt' | 'assemblyEndedAt' | 'lines' | 'orderId'>

/** Where an accepted order stands: its sale, the assembly started by hand and, line by line, the units made for it. */
export function acceptedState(
  oSale: SaleState | undefined,
  oWork: WorkData,
): { sState: CustomerOrderState; oProgress?: { done: number; total: number }; aItems?: Pick<CustomerOrderItem, 'ready' | 'plates' | 'printing'>[] } {
  if (oSale?.status === 'Entregada') return { sState: 'delivered' }
  if (oSale?.status === 'Lista') return { sState: 'ready' }
  const aWork = oSale ? saleWork(oSale, oWork) : []
  const aItems = aWork.map((oLine) => ({
    ready: oLine.iReady,
    ...(oLine.oCurrent?.bPiece && oLine.oCurrent.iTotal > 1 && oLine.iReady < oLine.iUnits ? { plates: { done: oLine.oCurrent.iDone, total: oLine.oCurrent.iTotal } } : {}),
    ...(oLine.oCurrent?.bRunning && oLine.iReady < oLine.iUnits ? { printing: true as const } : {}),
  }))
  if (oSale?.assemblyStartedAt && !oSale.assemblyEndedAt) return { sState: 'assembling', ...(aItems.length ? { aItems } : {}) }
  const iUnits = aWork.reduce((iSum, oLine) => iSum + oLine.iUnits, 0)
  const iReady = aWork.reduce((iSum, oLine) => iSum + oLine.iReady, 0)
  const bMoving = aWork.some((oLine) => oLine.aItems.some((oItem) => oItem.bDone || oItem.iDone > 0 || oItem.bRunning))
  // Made to order and under way, or partly ready: «En preparación» with what is ready
  const bMadeToOrder = aWork.some((oLine) => oLine.iMake > 0)
  if (iUnits > 0 && bMadeToOrder && (bMoving || iReady > 0)) return { sState: 'preparing', oProgress: { done: iReady, total: iUnits }, aItems }
  return { sState: 'accepted', ...(aItems.length && bMadeToOrder ? { aItems } : {}) }
}

/** The orders of whoever holds an invitation code, newest first; null when the code opens nothing. */
export function customerOrders(sCode: string, aCustomers: Customer[], aOrders: Order[], aSales: SaleState[], oWork: WorkData = { prints: [], projects: [] }): CustomerOrder[] | null {
  const oCustomer = customerOfCode(sCode, aCustomers)
  if (!oCustomer) return null
  return aOrders
    .filter((oOrder) => oOrder.customerId === oCustomer.id)
    .sort((oLeft, oRight) => oRight.createdAt.localeCompare(oLeft.createdAt))
    .slice(0, MAX_CUSTOMER_ORDERS)
    .map((oOrder) => {
      if (oOrder.kind === 'request') {
        const sState: CustomerOrderState = oOrder.status === 'Rechazado' ? 'rejected' : oOrder.status === 'Aceptado' ? 'answered' : 'received'
        return {
          number: oOrder.number,
          createdAt: oOrder.createdAt,
          total: oOrder.total,
          state: sState,
          kind: 'request' as const,
          ...(oOrder.link ? { link: oOrder.link } : {}),
          ...(oOrder.comment ? { text: oOrder.comment } : {}),
          ...(oOrder.status !== 'Nuevo' && oOrder.reply?.trim() ? { reply: oOrder.reply.trim() } : {}),
          ...(oOrder.status === 'Aceptado' && oOrder.answerCode ? { code: oOrder.answerCode } : {}),
          items: oOrder.items.map((oItem) => ({ itemId: oItem.itemId, title: oItem.title, qty: oItem.qty })),
        }
      }
      const oSale = oOrder.saleId ? aSales.find((oCandidate) => oCandidate.id === oOrder.saleId) : undefined
      const oAccepted = oOrder.status === 'Aceptado' ? acceptedState(oSale, oWork) : null
      const sState: CustomerOrderState = oOrder.status === 'Rechazado' ? 'rejected' : oOrder.status === 'Nuevo' ? 'received' : (oAccepted?.sState ?? 'accepted')
      return {
        number: oOrder.number,
        createdAt: oOrder.createdAt,
        total: oOrder.total,
        state: sState,
        ...(oAccepted?.oProgress ? { progress: oAccepted.oProgress } : {}),
        ...(oOrder.status === 'Rechazado' && oOrder.reply?.trim() ? { reply: oOrder.reply.trim() } : {}),
        // Order items and sale lines go in the same order
        items: oOrder.items.map((oItem, iIndex) => ({ itemId: oItem.itemId, title: oItem.title, qty: oItem.qty, ...(oAccepted?.aItems?.[iIndex] ?? {}) })),
      }
    })
}
