/* What closing a print proposes, shared by Proyectos and the quick actions:
   date of today if it was still open, spools and split from the plate of its
   .3mf when the print has none yet. Nothing is saved: the editor shows it. */

import { usageFromSlice } from './colors'
import type { Filament, IsoDate, Plate, Print, PrintStatus, Project } from './types'

export function plateOf(oPrint: Print, aProjects: Project[]): Plate | undefined {
  if (!oPrint.projectId || !oPrint.plateIndex) return undefined
  return aProjects.find((oProject) => oProject.id === oPrint.projectId)?.plates?.find((oPlate) => oPlate.index === oPrint.plateIndex)
}

/** Spools of a print: the ones already set, otherwise the ones proposed by its plate. */
export function proposedUsage(oPrint: Print, oPlate: Plate | undefined, aFilaments: Filament[]): Print['usage'] {
  if (oPrint.usage.length) return oPrint.usage
  return oPlate ? usageFromSlice(oPlate.filaments, aFilaments) : []
}

export function finishPatch(oPrint: Print, aProjects: Project[], aFilaments: Filament[], sStatus: PrintStatus, sToday: IsoDate): Partial<Print> {
  const oPlate = plateOf(oPrint, aProjects)
  const oPatch: Partial<Print> = {
    status: sStatus,
    date: oPrint.status === 'Pendiente' || oPrint.status === 'En curso' ? sToday : oPrint.date,
    usage: proposedUsage(oPrint, oPlate, aFilaments),
  }
  if (!oPrint.modelG && !oPrint.purgeG && oPlate?.modelG !== undefined) Object.assign(oPatch, { modelG: oPlate.modelG, purgeG: oPlate.purgeG ?? 0 })
  if (sStatus === 'Cancelada' && !oPrint.failureCause) oPatch.failureCause = 'Cancelada a mano'
  return oPatch
}

/** Units proposed for a single plate: identical objects repeated on it. */
export function repeatedUnits(aObjects: string[]): number {
  if (aObjects.length < 2) return 1
  const sFirst = aObjects[0].replace(/[\s_-]*\d+$/, '')
  return aObjects.every((sObject) => sObject.replace(/[\s_-]*\d+$/, '') === sFirst) ? aObjects.length : 1
}
