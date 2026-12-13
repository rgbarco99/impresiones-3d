/* Work for a shop order made to order. The order belongs to the parent: a piece in parts that
   is missing becomes a new piece of its own for the order (like «Duplicar otra»), with its parts
   pending; a single print is copied for it. Units ready for sale are handed first. */

import { duplicatedParts, partTemplates, pieceFrom } from './duplicate'
import { createRecord } from './records'
import { entryReady } from './shopCatalog'
import type { DataSet, IsoDate, Order, Print, Project, Sale } from './types'

export { partTemplates } from './duplicate'

type WorkData = Pick<DataSet, 'gallery' | 'prints' | 'projects' | 'quotes' | 'sales'>

export interface OrderWork {
  oSale: Sale // lines with the units from stock; pieces created and prints taken noted
  aPrints: Print[] // new pending prints (parts of new pieces, copies of single prints) and single prints taken
  aProjects: Project[] // new pieces for the order, and pieces already under way that the order takes
}

const bOpen = (oPrint: Pick<Print, 'status'>) => oPrint.status === 'Pendiente' || oPrint.status === 'En curso'

/** A new pending print like oTemplate, for one line of the sale. */
function copyFor(oTemplate: Print, sSaleId: string, sLineId: string | undefined, sToday: IsoDate): Print {
  const {
    id: _sId,
    createdAt: _sCreated,
    updatedAt: _sUpdated,
    rates: _oRates,
    failureCause: _sCause,
    completedPct: _iPct,
    startedAt: _sStarted,
    saleId: _sSale,
    saleLine: _sLine,
    notes: _sNotes,
    ...oFields
  } = structuredClone(oTemplate)
  return createRecord<Print>({ ...oFields, status: 'Pendiente', date: sToday, saleId: sSaleId, ...(sLineId ? { saleLine: sLineId } : {}) })
}

export function workForOrder(oOrder: Order, oSale: Sale, oData: WorkData, sToday: IsoDate): OrderWork {
  const aPrints: Print[] = []
  const aProjects: Project[] = []
  const aMadePieces: string[] = []
  const aLinked: string[] = []
  const aLines = oSale.lines.map((oLine) => ({ ...oLine }))
  oOrder.items.forEach((oItem, iIndex) => {
    const oEntry = oData.gallery.find((oCandidate) => oCandidate.id === oItem.itemId)
    if (!oEntry) return
    const oLine = aLines[iIndex]
    const sLineId = oLine?.id
    const iFromStock = Math.min(oItem.qty, entryReady(oEntry, oData))
    if (oLine) aLines[iIndex] = { ...oLine, fromStock: iFromStock }
    let iLeft = oItem.qty - iFromStock
    if (iLeft <= 0) return
    const oOrderFields = { saleId: oSale.id, ...(sLineId ? { saleLine: sLineId } : {}) }
    const oProject = oEntry.projectId ? oData.projects.find((oCandidate) => oCandidate.id === oEntry.projectId) : undefined
    if (oProject) {
      const aOwn = oData.prints.filter((oPrint) => oPrint.projectId === oProject.id)
      const { aTemplates, iSets } = partTemplates(aOwn)
      if (!aTemplates.length) return
      // Units one piece makes (an older piece may hold several sets of parts)
      const iPerPiece = Math.max(1, Math.round(Math.max(1, oProject.units) / iSets))
      // A piece being made for nobody (one set, unfinished, never sold): this order takes it
      const bSoldBefore = oData.sales.some((oOther) => oOther.id !== oSale.id && oOther.lines.some((oOtherLine) => oOtherLine.projectId === oProject.id))
      if (!oProject.saleId && iSets === 1 && !bSoldBefore && aOwn.some(bOpen)) {
        aProjects.push({ ...oProject, ...oOrderFields, tracked: true, updatedAt: new Date().toISOString() })
        iLeft -= iPerPiece
      }
      // The rest: new pieces of their own, as many as the units need
      const iNew = Math.max(0, Math.ceil(iLeft / iPerPiece))
      for (let iPiece = 0; iPiece < iNew; iPiece++) {
        const oCopy = pieceFrom({ sKind: 'project', oProject }, oData.prints)
        const oPiece = createRecord<Project>({
          ...oCopy,
          name: iNew > 1 ? `${oProject.name} (${iPiece + 1} de ${iNew})` : oProject.name,
          units: iPerPiece,
          ...oOrderFields,
          tracked: true,
        })
        aProjects.push(oPiece)
        aMadePieces.push(oPiece.id)
        aPrints.push(...duplicatedParts({ sKind: 'project', oProject }, oData.prints, oPiece.id, sToday).aParts)
      }
      return
    }
    const oTemplate = oEntry.printId ? oData.prints.find((oCandidate) => oCandidate.id === oEntry.printId) : undefined
    if (!oTemplate) return
    const iPerPrint = Math.max(1, oTemplate.units)
    // The print is still to be made and nobody has it: it is this order's
    if (bOpen(oTemplate) && !oTemplate.saleId) {
      aPrints.push({ ...oTemplate, ...oOrderFields, updatedAt: new Date().toISOString() })
      aLinked.push(oTemplate.id)
      iLeft -= iPerPrint
    }
    const iCopies = Math.max(0, Math.ceil(iLeft / iPerPrint))
    const aNew = Array.from({ length: iCopies }, () => copyFor(oTemplate, oSale.id, sLineId, sToday))
    aPrints.push(...aNew)
    // The whole item comes out of one new print: the sale counts against it, not against the first one
    if (oLine && aNew.length === 1 && !aLinked.includes(oTemplate.id) && iFromStock === 0 && oLine.printId === oTemplate.id) aLines[iIndex] = { ...aLines[iIndex], printId: aNew[0].id }
  })
  return {
    oSale: { ...oSale, lines: aLines, ...(aMadePieces.length ? { madePieces: aMadePieces } : {}), ...(aLinked.length ? { linkedPrints: aLinked } : {}) },
    aPrints,
    aProjects,
  }
}

export interface UndoWork {
  aRemovePrints: string[]
  aRemoveProjects: string[]
  aProjects: Project[] // pieces that stay, without the order
  aPrints: Print[] // prints that stay, without the order
}

/**
 * What deleting a sale does to its work: pieces created for it with nothing printed go with their
 * parts, and so do copies of single prints not started; everything else stays, free of the order.
 */
export function undoWork(oSale: Pick<Sale, 'id' | 'madePieces' | 'madeToOrder' | 'linkedPrints'>, oData: Pick<DataSet, 'prints' | 'projects'>): UndoWork {
  const oUndo: UndoWork = { aRemovePrints: [], aRemoveProjects: [], aProjects: [], aPrints: [] }
  const setMade = new Set(oSale.madePieces ?? [])
  const sNow = new Date().toISOString()
  for (const oPiece of oData.projects) {
    if (oPiece.saleId !== oSale.id) continue
    const aParts = oData.prints.filter((oPrint) => oPrint.projectId === oPiece.id)
    if (setMade.has(oPiece.id) && aParts.every((oPart) => oPart.status === 'Pendiente')) {
      oUndo.aRemoveProjects.push(oPiece.id)
      oUndo.aRemovePrints.push(...aParts.map((oPart) => oPart.id))
    } else {
      const { saleId: _sSale, saleLine: _sLine, ...oRest } = oPiece
      oUndo.aProjects.push({ ...oRest, updatedAt: sNow })
    }
  }
  const setLinked = new Set(oSale.linkedPrints ?? [])
  for (const oPrint of oData.prints) {
    if (oPrint.saleId !== oSale.id) continue
    if (!setLinked.has(oPrint.id) && !oPrint.projectId && oPrint.status === 'Pendiente') oUndo.aRemovePrints.push(oPrint.id)
    else {
      const { saleId: _sSale, saleLine: _sLine, ...oRest } = oPrint
      oUndo.aPrints.push({ ...oRest, updatedAt: sNow })
    }
  }
  // Before 14/12/2026 a piece grew by the units made for the order
  for (const oMade of oSale.madeToOrder ?? []) {
    const oPiece = oData.projects.find((oCandidate) => oCandidate.id === oMade.projectId)
    if (!oPiece) continue
    const oCurrent = oUndo.aProjects.find((oCandidate) => oCandidate.id === oPiece.id) ?? oPiece
    oUndo.aProjects = [...oUndo.aProjects.filter((oCandidate) => oCandidate.id !== oPiece.id), { ...oCurrent, units: Math.max(1, oCurrent.units - oMade.units), updatedAt: sNow }]
  }
  return oUndo
}
