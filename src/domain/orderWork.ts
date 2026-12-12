/* Work for a shop order made to order: when it is accepted, the prints it needs
   are created as pending and linked to its sale; marking them «Hecha» moves the
   order forward for the customer («En preparación · 2 de 5 piezas»). */

import { createRecord } from './records'
import { entryReady } from './shopCatalog'
import type { DataSet, IsoDate, Order, Print, Project, Sale } from './types'

type WorkData = Pick<DataSet, 'gallery' | 'prints' | 'projects' | 'quotes' | 'sales'>

export interface OrderWork {
  oSale: Sale // lines pointed at the new print when one print makes the whole item; units added and prints taken noted
  aPrints: Print[] // new pending prints, and prints the piece already had, linked to the sale
  aProjects: Project[] // pieces with more complete units
}

const bLost = (oPrint: Pick<Print, 'status'>) => oPrint.status === 'Fallida' || oPrint.status === 'Cancelada'
const bOpen = (oPrint: Pick<Print, 'status'>) => oPrint.status === 'Pendiente' || oPrint.status === 'En curso'

/** A new pending print like oTemplate, for the sale. */
function copyFor(oTemplate: Print, sSaleId: string, sNumber: string, sToday: IsoDate): Print {
  const { id: _sId, createdAt: _sCreated, updatedAt: _sUpdated, rates: _oRates, failureCause: _sCause, completedPct: _iPct, startedAt: _sStarted, saleId: _sSale, notes: _sNotes, ...oFields } =
    structuredClone(oTemplate)
  return createRecord<Print>({ ...oFields, status: 'Pendiente', date: sToday, saleId: sSaleId, notes: `Para el pedido ${sNumber}` })
}

/** One template per part of a piece (by plate, or by title when it has none): its latest print that did not fail. */
export function partTemplates(aParts: Print[]): { aTemplates: Print[]; iSets: number } {
  const mByPart = new Map<string, Print[]>()
  for (const oPart of [...aParts].sort((oLeft, oRight) => oLeft.createdAt.localeCompare(oRight.createdAt))) {
    if (bLost(oPart)) continue
    const sKey = oPart.plateIndex !== undefined ? `plate:${oPart.plateIndex}` : `title:${oPart.title}`
    mByPart.set(sKey, [...(mByPart.get(sKey) ?? []), oPart])
  }
  const aGroups = [...mByPart.values()]
  return { aTemplates: aGroups.map((aGroup) => aGroup[aGroup.length - 1]), iSets: Math.max(1, ...aGroups.map((aGroup) => aGroup.length)) }
}

export function workForOrder(oOrder: Order, oSale: Sale, oData: WorkData, sToday: IsoDate): OrderWork {
  const aPrints: Print[] = []
  const mProjects = new Map<string, Project>()
  const aMade: NonNullable<Sale['madeToOrder']> = []
  const aLinked: string[] = []
  const aLines = oSale.lines.map((oLine) => ({ ...oLine }))
  const take = (oPrint: Print) => {
    aPrints.push({ ...oPrint, saleId: oSale.id, updatedAt: new Date().toISOString() })
    aLinked.push(oPrint.id)
  }
  oOrder.items.forEach((oItem, iIndex) => {
    const oEntry = oData.gallery.find((oCandidate) => oCandidate.id === oItem.itemId)
    if (!oEntry) return
    const iMissing = oItem.qty - Math.min(oItem.qty, entryReady(oEntry, oData))
    if (iMissing <= 0) return
    const oProject = oEntry.projectId ? (mProjects.get(oEntry.projectId) ?? oData.projects.find((oCandidate) => oCandidate.id === oEntry.projectId)) : undefined
    if (oProject) {
      // A new set of parts makes as many complete pieces as each set made so far
      const aOwn = oData.prints.filter((oPrint) => oPrint.projectId === oProject.id)
      const { aTemplates, iSets } = partTemplates(aOwn)
      if (!aTemplates.length) return
      const iPerSet = Math.max(1, Math.round(Math.max(1, oProject.units) / iSets))
      let iLeft = iMissing
      // A piece being made for nobody yet (one set, unfinished, never sold): its parts are this order's work
      const bSoldBefore = aOwn.some((oPrint) => oPrint.saleId) || oData.sales.some((oOther) => oOther.id !== oSale.id && oOther.lines.some((oLine) => oLine.projectId === oProject.id))
      if (iSets === 1 && !bSoldBefore && aOwn.some(bOpen)) {
        for (const oPart of aOwn) if (!bLost(oPart)) take(oPart)
        iLeft -= iPerSet
      }
      if (iLeft <= 0) return
      const iCopies = Math.ceil(iLeft / iPerSet)
      for (let iCopy = 0; iCopy < iCopies; iCopy++) for (const oTemplate of aTemplates) aPrints.push(copyFor(oTemplate, oSale.id, oOrder.number, sToday))
      mProjects.set(oProject.id, { ...oProject, units: Math.max(1, oProject.units) + iCopies * iPerSet })
      aMade.push({ projectId: oProject.id, units: iCopies * iPerSet })
      return
    }
    const oTemplate = oEntry.printId ? oData.prints.find((oCandidate) => oCandidate.id === oEntry.printId) : undefined
    if (!oTemplate) return
    // The print is still to be made and nobody has it: it is this order's
    if (bOpen(oTemplate) && !oTemplate.saleId) {
      take(oTemplate)
      if (iMissing <= oTemplate.units) return
    }
    const iLeft = bOpen(oTemplate) && aLinked.includes(oTemplate.id) ? iMissing - oTemplate.units : iMissing
    const iCopies = Math.ceil(iLeft / Math.max(1, oTemplate.units))
    const aNew = Array.from({ length: iCopies }, () => copyFor(oTemplate, oSale.id, oOrder.number, sToday))
    aPrints.push(...aNew)
    // The whole item comes out of one new print: the sale counts against it, not against the first one
    const oLine = aLines[iIndex]
    if (oLine && aNew.length === 1 && iLeft === oItem.qty && oLine.printId === oTemplate.id) oLine.printId = aNew[0].id
  })
  return {
    oSale: { ...oSale, lines: aLines, ...(aMade.length ? { madeToOrder: aMade } : {}), ...(aLinked.length ? { linkedPrints: aLinked } : {}) },
    aPrints,
    aProjects: [...mProjects.values()],
  }
}
