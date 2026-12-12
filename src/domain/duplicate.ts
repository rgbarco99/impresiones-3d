/* «Duplicar» in a new piece: the parts of another piece, or a single print,
   copied as pending prints with their times, grams, proposed spools, plate
   pictures and link, so a piece is repeated without typing its plates again. */

import { partTemplates } from './orderWork'
import { createRecord } from './records'
import type { IsoDate, Print, Project } from './types'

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
