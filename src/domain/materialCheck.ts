/* Is there filament enough to finish a piece? Adds up the grams its unprinted
   parts still need, spool by spool, and sets them against what each spool has
   left (plus any unopened spare of the same material and colour).

   What counts: the pending plates and the failed ones nobody has queued again,
   the same criterion as remainingMinutes() in calc.ts. A plate on the printer
   does NOT count: its grams already came off the spool (spoolStock discounts
   «En curso»), and a plate already printed is done with. */

import { hasSpare, spoolStock } from './calc'
import type { DataSet, Filament, Print, Project } from './types'

export interface MaterialNeed {
  oFilament: Filament
  fNeedG: number
  fRemainingG: number // what is left on this very spool
  fSpareG: number // nominal weight of the unopened spares of the same material and colour
  fMissingG: number // 0 when there is enough
  iSpares: number
}

export interface MaterialCheck {
  aNeeds: MaterialNeed[]
  /** Parts still to print whose spools are not chosen yet: their grams are known, the spool is not. */
  aUnassigned: { sTitle: string; fGrams: number }[]
  /** Spools named by a part but no longer in the list (deleted spool). */
  aUnknownSpools: { sFilamentId: string; fGrams: number }[]
  iParts: number
  fNeedG: number
  fMissingG: number
}

/** Parts whose filament is still to be spent: pending, and failed with nothing queued again. */
export function partsToPrint(aParts: Print[]): Print[] {
  const aPending = aParts.filter((oPart) => oPart.status === 'Pendiente')
  const mPlates = new Map<string, Print[]>()
  for (const oPart of aParts) {
    const sKey = oPart.plateIndex ? `placa:${oPart.plateIndex}` : `parte:${oPart.id}`
    mPlates.set(sKey, [...(mPlates.get(sKey) ?? []), oPart])
  }
  const aToRepeat: Print[] = []
  for (const aPlate of mPlates.values()) {
    if (aPlate.some((oPart) => oPart.status === 'OK' || oPart.status === 'Pendiente' || oPart.status === 'En curso')) continue
    const oLast = [...aPlate].sort((oLeft, oRight) => oLeft.date.localeCompare(oRight.date))[aPlate.length - 1]
    if (oLast) aToRepeat.push(oLast)
  }
  return [...aPending, ...aToRepeat]
}

/** Grams of a part, from its spools or, failing that, from what the .3mf said. */
const gramsOf = (oPart: Print): number => (oPart.modelG ?? 0) + (oPart.purgeG ?? 0)

export function materialCheck(oProject: Pick<Project, 'id'>, oData: Pick<DataSet, 'prints' | 'filaments' | 'stock'>): MaterialCheck {
  const aParts = partsToPrint(oData.prints.filter((oPrint) => oPrint.projectId === oProject.id))
  const mNeed = new Map<string, number>()
  const aUnassigned: { sTitle: string; fGrams: number }[] = []

  for (const oPart of aParts) {
    if (oPart.usage.length === 0) {
      const fGrams = gramsOf(oPart)
      aUnassigned.push({ sTitle: oPart.title, fGrams })
      continue
    }
    for (const oUsage of oPart.usage) mNeed.set(oUsage.filamentId, (mNeed.get(oUsage.filamentId) ?? 0) + oUsage.grams)
  }

  const aNeeds: MaterialNeed[] = []
  const aUnknownSpools: { sFilamentId: string; fGrams: number }[] = []
  for (const [sFilamentId, fNeedG] of mNeed) {
    const oFilament = oData.filaments.find((oCandidate) => oCandidate.id === sFilamentId)
    if (!oFilament) {
      aUnknownSpools.push({ sFilamentId, fGrams: fNeedG })
      continue
    }
    const fRemainingG = spoolStock(oFilament, oData).fRemainingG
    const aSpares = hasSpare(oFilament, oData.filaments)
      ? oData.filaments.filter(
          (oOther) =>
            oOther.id !== oFilament.id &&
            oOther.status === 'Sin abrir' &&
            oOther.material.trim().toLowerCase() === oFilament.material.trim().toLowerCase() &&
            oOther.color.trim().toLowerCase() === oFilament.color.trim().toLowerCase(),
        )
      : []
    const fSpareG = aSpares.reduce((fSum, oSpare) => fSum + Math.max(0, oSpare.nominalWeightG - (oSpare.usedBeforeG ?? 0)), 0)
    aNeeds.push({
      oFilament,
      fNeedG: Math.round(fNeedG * 10) / 10,
      fRemainingG: Math.round(fRemainingG),
      fSpareG: Math.round(fSpareG),
      iSpares: aSpares.length,
      fMissingG: Math.max(0, Math.round(fNeedG - fRemainingG - fSpareG)),
    })
  }
  aNeeds.sort((oLeft, oRight) => oRight.fMissingG - oLeft.fMissingG || oRight.fNeedG - oLeft.fNeedG)

  return {
    aNeeds,
    aUnassigned,
    aUnknownSpools,
    iParts: aParts.length,
    fNeedG: Math.round([...mNeed.values()].reduce((fSum, fGrams) => fSum + fGrams, 0) + aUnassigned.reduce((fSum, oPart) => fSum + oPart.fGrams, 0)),
    fMissingG: aNeeds.reduce((fSum, oNeed) => fSum + oNeed.fMissingG, 0),
  }
}
