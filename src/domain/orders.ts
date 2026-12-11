/* Shop orders in the app: an accepted order becomes a sale with the prices the
   customer saw, the real cost frozen today and the order fee and discount it
   carried; it starts as "Encargada" unless every unit is already made. */

import type { PrintCosts } from './calc'
import { type PricingSettings } from './pricing'
import { createRecord } from './records'
import { itemStock, lineBasis, lineForPrint, lineForProject, lineForQuote, newLineId, priceLine, saleFee } from './sales'
import type { DataSet, IsoDate, Order, Sale, SaleLine } from './types'

export const ORDER_STATUS_COLOR: Record<Order['status'], string> = { Nuevo: 'warning', Aceptado: 'success', Rechazado: 'error' }

/** Phone as WhatsApp wants it: digits with the country code (Spain when it has none). */
export function whatsappNumber(sPhone: string): string {
  const sDigits = sPhone.replace(/[^\d+]/g, '').replace(/^00/, '+')
  if (sDigits.startsWith('+')) return sDigits.slice(1)
  return sDigits.length === 9 ? `34${sDigits}` : sDigits
}

export function saleFromOrder(
  oOrder: Order,
  oData: Pick<DataSet, 'gallery' | 'prints' | 'projects' | 'quotes' | 'sales' | 'customers'>,
  mCosts: Map<string, PrintCosts>,
  oRules: PricingSettings,
  fFailureRate: number,
): Sale {
  const oCustomer = oData.customers.find((oCandidate) => oCandidate.id === oOrder.customerId)
  const sCircle = oCustomer?.circle ?? 'customer'
  let bAllMade = true
  const aLines: SaleLine[] = oOrder.items.map((oItem) => {
    const oEntry = oData.gallery.find((oCandidate) => oCandidate.id === oItem.itemId)
    const oQuote = oEntry?.quoteId ? oData.quotes.find((oCandidate) => oCandidate.id === oEntry.quoteId) : undefined
    const oProject = oEntry?.projectId ? oData.projects.find((oCandidate) => oCandidate.id === oEntry.projectId) : undefined
    const oPrint = oEntry?.printId ? oData.prints.find((oCandidate) => oCandidate.id === oEntry.printId) : undefined
    const oLine: SaleLine = oQuote
      ? lineForQuote(oQuote)
      : oProject
        ? lineForProject(oProject, oItem.qty)
        : oPrint
          ? lineForPrint(oPrint, oItem.qty)
          : { id: newLineId(), source: 'custom', title: oItem.title, units: oItem.qty, price: 0, suggestedPrice: 0, unitCost: 0, handMinutes: 0 }
    oLine.title = oItem.title
    oLine.units = oItem.qty
    oLine.price = oItem.unitPrice
    oLine.suggestedPrice = oItem.unitPrice
    const oBasis = lineBasis(oLine, oData, mCosts)
    if (oBasis) oLine.unitCost = Math.round(priceLine(oBasis, sCircle, oRules, oLine.handMinutes, oQuote?.failureRate ?? fFailureRate).fUnitCost * 10000) / 10000
    // Units ready now: only for a print or piece already made
    const sKind = oLine.source === 'print' ? 'print' : oLine.source === 'project' ? 'project' : null
    const sId = oLine.source === 'print' ? oLine.printId : oLine.projectId
    if (!sKind || !sId || itemStock(oData, sKind, sId, mCosts).iAvailable < oItem.qty) bAllMade = false
    return oLine
  })
  const sOrdered: IsoDate = oOrder.createdAt.slice(0, 10)
  const aNotes = [oOrder.comment, oOrder.delivery === 'envio' ? `Envío a: ${oOrder.address ?? ''}` : 'Entrega en mano', `Teléfono: ${oOrder.phone}`, `Pedido ${oOrder.number} de la tienda`].filter(Boolean)
  return createRecord<Sale>({
    date: sOrdered,
    ...(oCustomer ? { customerId: oCustomer.id } : {}),
    circle: sCircle,
    commissionPct: oRules.circles.find((oCircle) => oCircle.key === sCircle)?.commissionPct ?? 0,
    status: bAllMade ? 'Lista' : 'Encargada',
    paid: false,
    lines: aLines,
    orderFee: oOrder.fee,
    orderCost: saleFee(sCircle, oRules, oOrder.subtotal).fCost,
    extras: [],
    discount: oOrder.discount,
    ...(oOrder.discountCode ? { discountCode: oOrder.discountCode } : {}),
    orderId: oOrder.id,
    orderedAt: sOrdered,
    notes: aNotes.join('\n'),
  })
}
