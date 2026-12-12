/* Work for a shop order made to order: when it is accepted, the prints it needs
   are created as pending and linked to its sale; marking them «Hecha» moves the
   order forward for the customer («En preparación · 2 de 5 piezas»). */

import { createRecord } from './records'
import { entryReady } from './shopCatalog'
import type { DataSet, IsoDate, Order, Print, Project, Sale } from './types'

type WorkData = Pick<DataSet, 'gallery' | 'prints' | 'projects' | 'quotes' | 'sales'>

export interface OrderWork {
  oSale: Sale // lines pointed at the new print when one print makes the whole item; units added to pieces noted
  aPrints: Print[] // new pending prints, linked to the sale
  aProjects: Project[] // pieces with more complete units
}

const bLost = (oPrint: Pick<Print, 'status'>) => oPrint.status === 'Fallida' || oPrint.status === 'Cancelada'

/** A new pending print like oTemplate, for the sale. */
function copyFor(oTemplate: Print, sSaleId: string, sNumber: string, sToday: IsoDate): Print {
  const { id: _sId, createdAt: _sCreated, updatedAt: _sUpdated, rates: _oRates, failureCause: _sCause, completedPct: _iPct, startedAt: _sStarted, saleId: _sSale, notes: _sNotes, ...oFields } =
    structuredClone(oTemplate)
  return createRecord<Print>({ ...oFields, status: 'Pendiente', date: sToday, saleId: sSaleId, notes: `Para el pedido ${sNumber}` })
}

/** One template per part of a piece (by plate, or by title when it has none): its latest print that did not fail. */
function partTemplates(aParts: Print[]): { aTemplates: Print[]; iSets: number } {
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
  const aLines = oSale.lines.map((oLine) => ({ ...oLine }))
  oOrder.items.forEach((oItem, iIndex) => {
    const oEntry = oData.gallery.find((oCandidate) => oCandidate.id === oItem.itemId)
    if (!oEntry) return
    const iMissing = oItem.qty - Math.min(oItem.qty, entryReady(oEntry, oData))
    if (iMissing <= 0) return
    const oProject = oEntry.projectId ? (mProjects.get(oEntry.projectId) ?? oData.projects.find((oCandidate) => oCandidate.id === oEntry.projectId)) : undefined
    if (oProject) {
      // A new set of parts makes as many complete pieces as each set made so far
      const { aTemplates, iSets } = partTemplates(oData.prints.filter((oPrint) => oPrint.projectId === oProject.id))
      if (!aTemplates.length) return
      const iPerSet = Math.max(1, Math.round(Math.max(1, oProject.units) / iSets))
      const iCopies = Math.ceil(iMissing / iPerSet)
      for (let iCopy = 0; iCopy < iCopies; iCopy++) for (const oTemplate of aTemplates) aPrints.push(copyFor(oTemplate, oSale.id, oOrder.number, sToday))
      mProjects.set(oProject.id, { ...oProject, units: Math.max(1, oProject.units) + iCopies * iPerSet })
      aMade.push({ projectId: oProject.id, units: iCopies * iPerSet })
      return
    }
    const oTemplate = oEntry.printId ? oData.prints.find((oCandidate) => oCandidate.id === oEntry.printId) : undefined
    if (!oTemplate) return
    const iCopies = Math.ceil(iMissing / Math.max(1, oTemplate.units))
    const aNew = Array.from({ length: iCopies }, () => copyFor(oTemplate, oSale.id, oOrder.number, sToday))
    aPrints.push(...aNew)
    // The whole item comes out of one new print: the sale counts against it, not against the first one
    const oLine = aLines[iIndex]
    if (oLine && aNew.length === 1 && iMissing === oItem.qty && oLine.printId === oTemplate.id) oLine.printId = aNew[0].id
  })
  return {
    oSale: { ...oSale, lines: aLines, ...(aMade.length ? { madeToOrder: aMade } : {}) },
    aPrints,
    aProjects: [...mProjects.values()],
  }
}
