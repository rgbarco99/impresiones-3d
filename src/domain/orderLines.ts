/* What stands behind each line of a sale: units handed from the ready stock, units made for it
   (whole sets of parts or whole prints) and how far they are. Prints made for a sale carry
   saleId and saleLine; prints from before saleLine existed are matched by piece. */

import type { Customer, LinePlan, Order, Print, Project, Sale, SaleLine } from './types'

export type WorkPrint = Pick<Print, 'id' | 'saleId' | 'saleLine' | 'status' | 'projectId' | 'plateIndex' | 'title' | 'units' | 'createdAt' | 'updatedAt'>
type WorkSale = Pick<Sale, 'id' | 'lines' | 'madeToOrder' | 'linkedPrints'>
type WorkLine = Pick<SaleLine, 'id' | 'title' | 'units' | 'projectId' | 'printId' | 'plan'>

const bLost = (oPrint: Pick<Print, 'status'>) => oPrint.status === 'Fallida' || oPrint.status === 'Cancelada'
const partKey = (oPrint: WorkPrint) => `${oPrint.plateIndex ?? oPrint.title}`

/** A piece is a project (listed in Proyectos) once created as one; before the flag, when any part was started or made for an order. */
export function isTracked(oProject: Pick<Project, 'id' | 'tracked'>, aPrints: Pick<Print, 'projectId' | 'status' | 'saleId'>[]): boolean {
  if (oProject.tracked !== undefined) return oProject.tracked
  return aPrints.some((oPrint) => oPrint.projectId === oProject.id && (oPrint.status !== 'Pendiente' || !!oPrint.saleId))
}

/** Prints made for one line of the sale. */
export function linePrints(oSale: Pick<Sale, 'id' | 'lines'>, oLine: Pick<SaleLine, 'id' | 'projectId'>, aPrints: WorkPrint[]): WorkPrint[] {
  return aPrints.filter((oPrint) => {
    if (oPrint.saleId !== oSale.id) return false
    if (oPrint.saleLine) return oPrint.saleLine === oLine.id
    if (oSale.lines.length === 1) return true
    return oLine.projectId ? oPrint.projectId === oLine.projectId : !oPrint.projectId
  })
}

/** Most attempts that did not fail of any one part: the sets of parts under way or made. */
function setsIn(aPrints: WorkPrint[]): number {
  const mLive = new Map<string, number>()
  for (const oPrint of aPrints) if (!bLost(oPrint)) mLive.set(partKey(oPrint), (mLive.get(partKey(oPrint)) ?? 0) + 1)
  return Math.max(0, ...mLive.values())
}

/** The line's plan; lines accepted before plans existed get one worked out from their prints. */
export function linePlan(oSale: WorkSale, oLine: WorkLine, aLinePrints: WorkPrint[]): LinePlan {
  if (oLine.plan) return oLine.plan
  const iUnits = Math.max(0, oLine.units || 0)
  if (!aLinePrints.length) return { stock: iUnits, make: 0, perSet: 1 }
  if (oLine.projectId) {
    const iMadeUnits = (oSale.madeToOrder ?? []).filter((oMade) => oMade.projectId === oLine.projectId).reduce((iSum, oMade) => iSum + oMade.units, 0)
    const bLinked = aLinePrints.some((oPrint) => oSale.linkedPrints?.includes(oPrint.id))
    const iNewSets = setsIn(aLinePrints) - (bLinked ? 1 : 0)
    const iPerSet = iMadeUnits && iNewSets > 0 ? Math.max(1, Math.round(iMadeUnits / iNewSets)) : 1
    const iMake = iMadeUnits + (bLinked ? iPerSet : 0)
    return { stock: Math.max(0, iUnits - iMake), make: iMake, perSet: iPerSet }
  }
  const iPerSet = Math.max(1, aLinePrints[0].units || 1)
  const iCopies = aLinePrints.filter((oPrint) => !bLost(oPrint)).length || aLinePrints.length
  const iMake = iCopies * iPerSet
  return { stock: Math.max(0, iUnits - iMake), make: iMake, perSet: iPerSet }
}

export interface LineWork {
  sLineId: string
  sTitle: string
  iUnits: number // ordered
  oPlan: LinePlan
  iReady: number // units of the order already made, the ones from stock included
  iSurplus: number // units made beyond the order: ready stock once made
  iSurplusReady: number
  iSets: number // sets of parts (or prints) made for the line
  iSetsDone: number
  iPlates: number // plates in one set (1 for a print)
  oCurrent?: { iDone: number; iTotal: number; bRunning: boolean } // the set under way: plates done of its plates
  aPrints: WorkPrint[]
}

export function lineWork(oSale: WorkSale, oLine: WorkLine, aPrints: WorkPrint[]): LineWork {
  const aLinePrints = linePrints(oSale, oLine, aPrints)
  const oPlan = linePlan(oSale, oLine, aLinePrints)
  const iUnits = Math.max(0, oLine.units || 0)
  const iSets = oPlan.make > 0 ? Math.ceil(oPlan.make / Math.max(1, oPlan.perSet)) : 0
  let iSetsDone = 0
  let iPlates = 1
  let oCurrent: LineWork['oCurrent']
  const bRunning = aLinePrints.some((oPrint) => oPrint.status === 'En curso')
  if (oLine.projectId) {
    // A set is done when every part has one more correct print than the sets before it
    const mDone = new Map<string, number>()
    for (const oPrint of aLinePrints) mDone.set(partKey(oPrint), (mDone.get(partKey(oPrint)) ?? 0) + Number(oPrint.status === 'OK'))
    iPlates = Math.max(1, mDone.size)
    iSetsDone = mDone.size ? Math.min(iSets, ...mDone.values()) : 0
    if (iSetsDone < iSets) oCurrent = { iDone: [...mDone.values()].filter((iDone) => iDone > iSetsDone).length, iTotal: iPlates, bRunning }
  } else {
    iSetsDone = Math.min(iSets, aLinePrints.filter((oPrint) => oPrint.status === 'OK').length)
    if (iSetsDone < iSets && bRunning) oCurrent = { iDone: 0, iTotal: 1, bRunning }
  }
  const iMadeDone = Math.min(oPlan.make, iSetsDone * oPlan.perSet)
  return {
    sLineId: oLine.id,
    sTitle: oLine.title,
    iUnits,
    oPlan,
    iReady: Math.min(iUnits, oPlan.stock + iMadeDone),
    iSurplus: Math.max(0, oPlan.stock + oPlan.make - iUnits),
    iSurplusReady: Math.max(0, oPlan.stock + iMadeDone - iUnits),
    iSets,
    iSetsDone,
    iPlates,
    ...(oCurrent ? { oCurrent } : {}),
    aPrints: aLinePrints,
  }
}

/** Work behind every line of a sale; empty for sales that are not from a shop order and have no prints made for them. */
export function saleWork(oSale: WorkSale & Pick<Sale, 'orderId'>, aPrints: WorkPrint[]): LineWork[] {
  if (!oSale.orderId && !aPrints.some((oPrint) => oPrint.saleId === oSale.id)) return []
  return (oSale.lines ?? []).map((oLine) => lineWork(oSale, oLine, aPrints))
}

/** Short Spanish summary of a line: «1 de 2 listas · la siguiente: 7 de 20 placas». */
export function lineLabel(oWork: Pick<LineWork, 'iUnits' | 'iReady' | 'oCurrent' | 'iPlates'>): string {
  const bMoving = !!oWork.oCurrent && (oWork.oCurrent.iDone > 0 || oWork.oCurrent.bRunning)
  const sReady = oWork.iUnits === 1 ? (oWork.iReady ? 'Lista' : bMoving ? 'En marcha' : 'Por hacer') : `${oWork.iReady} de ${oWork.iUnits} listas`
  if (!oWork.oCurrent || oWork.iReady >= oWork.iUnits) return sReady
  const sWhich = oWork.iUnits === 1 ? '' : oWork.iReady ? 'la siguiente: ' : 'la primera: '
  if (oWork.iPlates > 1) return `${sReady} · ${sWhich}${oWork.oCurrent.iDone} de ${oWork.oCurrent.iTotal} placas`
  return oWork.oCurrent.bRunning ? `${sReady} · imprimiéndose` : sReady
}

/** «P-C9HNN · Ivan» for sales from a shop order, «Venta a Ivan» for the rest: how prints name what they are made for. */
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
