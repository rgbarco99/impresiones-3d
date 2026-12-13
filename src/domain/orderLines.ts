/* What stands behind each line of a sale: units handed from the ready stock, and the pieces
   and single prints made for it. The order belongs to the parent: a piece in parts holds its
   sale and line (Project.saleId, saleLine) and its parts follow it; a single print holds its own. */

import type { Customer, Order, Print, Project, Sale, SaleLine } from './types'

export type WorkPrint = Pick<Print, 'id' | 'saleId' | 'saleLine' | 'status' | 'projectId' | 'plateIndex' | 'title' | 'units' | 'createdAt'>
export type WorkPiece = Pick<Project, 'id' | 'name' | 'units' | 'saleId' | 'saleLine' | 'tracked'>
export interface WorkData {
  prints: WorkPrint[]
  projects: WorkPiece[]
}
type WorkSale = Pick<Sale, 'id' | 'lines'>
type WorkLine = Pick<SaleLine, 'id' | 'title' | 'units' | 'fromStock'>

const bLost = (oPrint: Pick<Print, 'status'>) => oPrint.status === 'Fallida' || oPrint.status === 'Cancelada'

/** A piece is a project (listed in Proyectos) once created as one or made for an order; before the mark, when any part was started. */
export function isTracked(oProject: Pick<Project, 'id' | 'tracked' | 'saleId'>, aPrints: Pick<Print, 'projectId' | 'status'>[]): boolean {
  if (oProject.saleId) return true
  if (oProject.tracked !== undefined) return oProject.tracked
  return aPrints.some((oPrint) => oPrint.projectId === oProject.id && oPrint.status !== 'Pendiente')
}

/** Made for this line: assigned to the sale and the line (or to the only line of an older sale). */
const forLine = (oItem: Pick<Project, 'saleId' | 'saleLine'>, oSale: WorkSale, oLine: Pick<SaleLine, 'id'>) =>
  oItem.saleId === oSale.id && (oItem.saleLine ? oItem.saleLine === oLine.id : oSale.lines.length === 1)

/** How far one piece or single print made for an order is. */
export interface ItemWork {
  sId: string
  sName: string
  bPiece: boolean // a piece in parts (plates), or a single print
  iUnits: number // complete units it makes
  bDone: boolean
  iDone: number // plates with a correct print (a single print: 1 once done)
  iTotal: number // plates
  bRunning: boolean
}

export function pieceWork(oPiece: WorkPiece, aPrints: WorkPrint[]): ItemWork {
  const mDone = new Map<string, boolean>()
  let bRunning = false
  for (const oPrint of aPrints) {
    // A failed attempt is not a plate to make: its retry is (as in the piece's own count)
    if (oPrint.projectId !== oPiece.id || bLost(oPrint)) continue
    const sKey = `${oPrint.plateIndex ?? oPrint.title}`
    mDone.set(sKey, (mDone.get(sKey) ?? false) || oPrint.status === 'OK')
    bRunning ||= oPrint.status === 'En curso'
  }
  const iDone = [...mDone.values()].filter(Boolean).length
  return { sId: oPiece.id, sName: oPiece.name, bPiece: true, iUnits: Math.max(1, oPiece.units || 1), bDone: mDone.size > 0 && iDone === mDone.size, iDone, iTotal: mDone.size, bRunning }
}

const printWork = (oPrint: WorkPrint): ItemWork => ({
  sId: oPrint.id,
  sName: oPrint.title,
  bPiece: false,
  iUnits: Math.max(1, oPrint.units || 1),
  bDone: oPrint.status === 'OK',
  iDone: Number(oPrint.status === 'OK'),
  iTotal: 1,
  bRunning: oPrint.status === 'En curso',
})

export interface LineWork {
  sLineId: string
  sTitle: string
  iUnits: number // ordered
  iFromStock: number // handed from the units ready for sale
  iMake: number // units the pieces and prints made for the line add up to (whole pieces, so it can exceed what is missing)
  iReady: number // units of the order already made, the ones from stock included
  iSurplus: number // units made beyond the order: ready stock once made
  iSurplusReady: number
  aItems: ItemWork[] // pieces and single prints made for the line
  oCurrent?: ItemWork // the next one to finish
}

export function lineWork(oSale: WorkSale, oLine: WorkLine, oData: WorkData): LineWork {
  const aItems = [
    ...oData.projects.filter((oPiece) => forLine(oPiece, oSale, oLine)).map((oPiece) => pieceWork(oPiece, oData.prints)),
    ...oData.prints.filter((oPrint) => !oPrint.projectId && !bLost(oPrint) && forLine(oPrint, oSale, oLine)).map(printWork),
  ]
  const iUnits = Math.max(0, oLine.units || 0)
  const iMake = aItems.reduce((iSum, oItem) => iSum + oItem.iUnits, 0)
  // Lines accepted before fromStock: what nothing was made for came from stock
  const iFromStock = Math.min(iUnits, Math.max(0, oLine.fromStock ?? (iMake ? iUnits - iMake : iUnits)))
  const iMadeDone = aItems.filter((oItem) => oItem.bDone).reduce((iSum, oItem) => iSum + oItem.iUnits, 0)
  const aOpen = aItems.filter((oItem) => !oItem.bDone)
  const oCurrent = aOpen.find((oItem) => oItem.bRunning || oItem.iDone > 0) ?? aOpen[0]
  return {
    sLineId: oLine.id,
    sTitle: oLine.title,
    iUnits,
    iFromStock,
    iMake,
    iReady: Math.min(iUnits, iFromStock + iMadeDone),
    iSurplus: Math.max(0, iFromStock + iMake - iUnits),
    iSurplusReady: Math.max(0, iFromStock + iMadeDone - iUnits),
    aItems,
    ...(oCurrent ? { oCurrent } : {}),
  }
}

/** Work behind every line of a sale; empty for sales that are not from a shop order and have nothing made for them. */
export function saleWork(oSale: WorkSale & Pick<Sale, 'orderId'>, oData: WorkData): LineWork[] {
  const bAssigned = oData.projects.some((oPiece) => oPiece.saleId === oSale.id) || oData.prints.some((oPrint) => !oPrint.projectId && oPrint.saleId === oSale.id)
  if (!oSale.orderId && !bAssigned) return []
  return (oSale.lines ?? []).map((oLine) => lineWork(oSale, oLine, oData))
}

/** Short Spanish summary of a line: «1 de 2 listas · la siguiente: 7 de 20 placas». */
export function lineLabel(oWork: Pick<LineWork, 'iUnits' | 'iReady' | 'oCurrent'>): string {
  const oCurrent = oWork.oCurrent
  const bMoving = !!oCurrent && (oCurrent.iDone > 0 || oCurrent.bRunning)
  const sReady = oWork.iUnits === 1 ? (oWork.iReady ? 'Lista' : bMoving ? 'En marcha' : 'Por hacer') : `${oWork.iReady} de ${oWork.iUnits} listas`
  if (!oCurrent || oWork.iReady >= oWork.iUnits) return sReady
  const sWhich = oWork.iUnits === 1 ? '' : oWork.iReady ? 'la siguiente: ' : 'la primera: '
  if (oCurrent.bPiece && oCurrent.iTotal > 1) return `${sReady} · ${sWhich}${oCurrent.iDone} de ${oCurrent.iTotal} placas`
  return oCurrent.bRunning ? `${sReady} · imprimiéndose` : sReady
}

/** «P-C9HNN · Ivan» for sales from a shop order, «Venta a Ivan» for the rest: how pieces name what they are made for. */
export function saleTags(oData: { sales: Pick<Sale, 'id' | 'orderId' | 'customerId'>[]; orders: Pick<Order, 'id' | 'number'>[]; customers: Pick<Customer, 'id' | 'name'>[] }): Map<string, string> {
  const mOrders = new Map(oData.orders.map((oOrder) => [oOrder.id, oOrder.number]))
  const mNames = new Map(oData.customers.map((oCustomer) => [oCustomer.id, oCustomer.name.trim().split(/\s+/)[0] ?? '']))
  return new Map(
    oData.sales.map((oSale) => {
      const sName = oSale.customerId ? (mNames.get(oSale.customerId) ?? '') : ''
      const sNumber = oSale.orderId ? mOrders.get(oSale.orderId) : undefined
      return [oSale.id, sNumber ? [sNumber, sName].filter(Boolean).join(' · ') : sName ? `Venta a ${sName}` : 'Venta']
    }),
  )
}

export interface OrderChoice {
  sValue: string // «saleId|lineId», or '' for none
  sTitle: string
  sSubtitle?: string
}

/** Orders a piece or a single print can be made for: open sales (Encargada), line by line, plus the current one. */
export function orderChoices(
  oData: { sales: Pick<Sale, 'id' | 'orderId' | 'customerId' | 'status' | 'lines' | 'date'>[]; orders: Pick<Order, 'id' | 'number'>[]; customers: Pick<Customer, 'id' | 'name'>[] },
  oCurrent?: Pick<Project, 'saleId' | 'saleLine'>,
): OrderChoice[] {
  const mTags = saleTags(oData)
  const aChoices: OrderChoice[] = [{ sValue: '', sTitle: 'Sin pedido' }]
  for (const oSale of [...oData.sales].sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date))) {
    if (oSale.status !== 'Encargada' && oSale.id !== oCurrent?.saleId) continue
    for (const oLine of oSale.lines) {
      aChoices.push({
        sValue: `${oSale.id}|${oLine.id}`,
        sTitle: `${mTags.get(oSale.id) ?? 'Venta'}${oSale.lines.length > 1 ? ` · ${oLine.title}` : ''}`,
        sSubtitle: `${oLine.units > 1 ? `${oLine.units} × ` : ''}${oLine.title}${oSale.status !== 'Encargada' ? ` · ${oSale.status.toLocaleLowerCase('es')}` : ''}`,
      })
    }
  }
  return aChoices
}

/** «saleId|lineId» of what a piece or print is made for; the only line when an older record has none. */
export function orderValue(oItem: Pick<Project, 'saleId' | 'saleLine'>, aSales: Pick<Sale, 'id' | 'lines'>[]): string {
  if (!oItem.saleId) return ''
  const sLine = oItem.saleLine ?? aSales.find((oSale) => oSale.id === oItem.saleId)?.lines[0]?.id ?? ''
  return `${oItem.saleId}|${sLine}`
}

/** The fields to store for a choice: both, or neither. */
export function orderFields(sValue: string): { saleId?: string; saleLine?: string } {
  const [sSaleId, sLineId] = sValue.split('|')
  return sSaleId ? { saleId: sSaleId, ...(sLineId ? { saleLine: sLineId } : {}) } : {}
}
