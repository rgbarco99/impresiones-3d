/* «Duplicar» in a new piece: the parts of another piece, or a single print,
   copied as pending prints with their times, grams, proposed spools, plate
   pictures and link, so a piece is repeated without typing its plates again. */

import { createRecord } from './records'
import type { IsoDate, Print, Project } from './types'

const bLost = (oPrint: Pick<Print, 'status'>) => oPrint.status === 'Fallida' || oPrint.status === 'Cancelada'

/** One template per part of a piece: its latest print that did not fail. Failures never pass to the copy.
 *  A part is its plate AND its title: a re-sliced .3mf reuses plate numbers for other parts
 *  («Head Upper» and «Dots Big» both on plate 1), and keying by number alone dropped one of them. */
export function partTemplates(aParts: Print[]): { aTemplates: Print[]; iSets: number } {
  const mByPart = new Map<string, Print[]>()
  for (const oPart of [...aParts].sort((oLeft, oRight) => oLeft.createdAt.localeCompare(oRight.createdAt))) {
    if (bLost(oPart)) continue
    const sKey = `${oPart.plateIndex ?? ''}|${oPart.title}`
    mByPart.set(sKey, [...(mByPart.get(sKey) ?? []), oPart])
  }
  const aGroups = [...mByPart.values()]
  return { aTemplates: aGroups.map((aGroup) => aGroup[aGroup.length - 1]), iSets: Math.max(1, ...aGroups.map((aGroup) => aGroup.length)) }
}

export type DuplicateSource = { sKind: 'project'; oProject: Project } | { sKind: 'print'; oPrint: Print }

/** A pending copy of a print for the piece sProjectId: what was printed stays with the original. */
function pendingCopy(oTemplate: Print, sProjectId: string, sToday: IsoDate): Print {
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
    designer: _sDesigner,
    license: _sLicense,
    projectId: _sProject,
    ...oFields
  } = structuredClone(oTemplate)
  return createRecord<Print>({ ...oFields, status: 'Pendiente', date: sToday, projectId: sProjectId })
}

/** Parts of the source, as pending prints of the new piece, and the complete units one set of them makes. */
export function duplicatedParts(oSource: DuplicateSource, aPrints: Print[], sProjectId: string, sToday: IsoDate): { aParts: Print[]; iUnits: number } {
  if (oSource.sKind === 'print') return { aParts: [pendingCopy(oSource.oPrint, sProjectId, sToday)], iUnits: Math.max(1, oSource.oPrint.units) }
  const { aTemplates, iSets } = partTemplates(aPrints.filter((oPrint) => oPrint.projectId === oSource.oProject.id))
  const aSorted = [...aTemplates].sort((oLeft, oRight) => (oLeft.plateIndex ?? 999) - (oRight.plateIndex ?? 999) || oLeft.title.localeCompare(oRight.title, 'es'))
  return {
    aParts: aSorted.map((oTemplate) => pendingCopy(oTemplate, sProjectId, sToday)),
    iUnits: Math.max(1, Math.round(Math.max(1, oSource.oProject.units) / iSets)),
  }
}

/** What the new piece takes from the source when it is still empty: picture, link, credits and planned plates. */
export function pieceFrom(oSource: DuplicateSource, aPrints: Print[]): Partial<Project> {
  if (oSource.sKind === 'print') {
    const { oPrint } = oSource
    return {
      name: oPrint.title,
      ...(oPrint.photo ? { photo: oPrint.photo } : {}),
      ...(oPrint.modelUrl ? { modelUrl: oPrint.modelUrl } : {}),
      ...(oPrint.designer ? { designer: oPrint.designer } : {}),
      ...(oPrint.license ? { license: oPrint.license } : {}),
    }
  }
  const { oProject } = oSource
  const sPhoto = oProject.photo ?? aPrints.find((oPrint) => oPrint.projectId === oProject.id && oPrint.photo)?.photo
  const oCopy: Partial<Project> = { name: oProject.name }
  if (sPhoto) oCopy.photo = sPhoto
  for (const sKey of ['modelUrl', 'designer', 'license', 'commercialUse', 'sourceFile', 'slicerVersion', 'slicedForPrinter'] as const) {
    if (oProject[sKey] !== undefined) (oCopy as Record<string, unknown>)[sKey] = oProject[sKey]
  }
  if (oProject.colors?.length) oCopy.colors = [...oProject.colors]
  if (oProject.plates?.length) oCopy.plates = structuredClone(oProject.plates)
  return oCopy
}

/* ── «Duplicar» from the editors: a pending copy of the same job ──────── */

/** A single print (or a part, which stays in its piece) as a new pending print of today: no order,
 *  no outcome and no frozen rates, so its costs use the electricity and amortization in force. */
export function duplicatePrint(oPrint: Print, sToday: IsoDate): Print {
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
    ...oFields
  } = structuredClone(oPrint)
  return createRecord<Print>({ ...oFields, status: 'Pendiente', date: sToday })
}

/** A piece in several parts as a new piece with one pending print per part. It keeps the source's
 *  place in Proyectos (bTracked) but never its order. */
export function duplicatePiece(oProject: Project, aPrints: Print[], sToday: IsoDate, bTracked: boolean): { oPiece: Project; aParts: Print[] } {
  const oFrom = pieceFrom({ sKind: 'project', oProject }, aPrints)
  const oPiece = createRecord<Project>({
    ...oFrom,
    name: oProject.name,
    units: 1,
    ...(oProject.notes ? { notes: oProject.notes } : {}),
    ...(bTracked ? { tracked: true } : {}),
  })
  const { aParts, iUnits } = duplicatedParts({ sKind: 'project', oProject }, aPrints, oPiece.id, sToday)
  oPiece.units = iUnits
  return { oPiece, aParts }
}
