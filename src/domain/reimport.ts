/* Re-importing a .3mf after slicing it again: what changes plate by plate.
   Only plates with nothing printed or running are updated; what is already
   printed keeps its data. */

import type { Plate, Print, Project } from './types'

/** Situation of a plate from its prints. */
export type PlateState = 'printed' | 'running' | 'pending' | 'failed' | 'none'

/** What applying does with a plate. */
export type PlateAction = 'update' | 'same' | 'keep' | 'add' | 'remove' | 'drop'

export interface ReimportRow {
  iIndex: number
  sName: string
  oBefore?: Plate
  oAfter?: Plate
  sState: PlateState
  sAction: PlateAction
  aPending: Print[] // pending prints of the plate (updated or removed)
  iDeltaMinutes: number
  fDeltaG: number
}

export function plateState(aPrints: Print[]): PlateState {
  if (aPrints.some((oPrint) => oPrint.status === 'OK')) return 'printed'
  if (aPrints.some((oPrint) => oPrint.status === 'En curso')) return 'running'
  if (aPrints.some((oPrint) => oPrint.status === 'Pendiente')) return 'pending'
  if (aPrints.length > 0) return 'failed'
  return 'none'
}

const minutesOf = (oPlate?: Plate) => oPlate?.predictedMinutes ?? 0
const gramsOf = (oPlate?: Plate) => oPlate?.predictedG ?? oPlate?.filaments.reduce((fSum, oFilament) => fSum + oFilament.grams, 0) ?? 0

/** Same prediction: time, grams per filament and objects. */
export function samePlate(oLeft: Plate, oRight: Plate): boolean {
  const filamentsKey = (oPlate: Plate) =>
    oPlate.filaments
      .map((oFilament) => `${oFilament.slot}:${oFilament.type}:${oFilament.colorHex}:${oFilament.grams.toFixed(2)}`)
      .sort()
      .join('|')
  return (
    minutesOf(oLeft) === minutesOf(oRight) &&
    Math.abs(gramsOf(oLeft) - gramsOf(oRight)) < 0.01 &&
    oLeft.name === oRight.name &&
    filamentsKey(oLeft) === filamentsKey(oRight) &&
    [...oLeft.objects].sort().join('|') === [...oRight.objects].sort().join('|')
  )
}

/** One row per plate in the stored piece or in the new file, by plate number. */
export function reimportPlan(oProject: Project, aPrints: Print[], aNewPlates: Plate[]): ReimportRow[] {
  const mBefore = new Map((oProject.plates ?? []).map((oPlate) => [oPlate.index, oPlate]))
  const mAfter = new Map(aNewPlates.map((oPlate) => [oPlate.index, oPlate]))
  const aParts = aPrints.filter((oPrint) => oPrint.projectId === oProject.id)
  const aIndexes = [...new Set([...mBefore.keys(), ...mAfter.keys(), ...aParts.map((oPart) => oPart.plateIndex ?? 0).filter(Boolean)])].sort((iLeft, iRight) => iLeft - iRight)

  return aIndexes.map((iIndex): ReimportRow => {
    const oBefore = mBefore.get(iIndex)
    const oAfter = mAfter.get(iIndex)
    const aPlateParts = aParts.filter((oPart) => oPart.plateIndex === iIndex)
    const sState = plateState(aPlateParts)
    const aPending = aPlateParts.filter((oPart) => oPart.status === 'Pendiente')
    const bOpen = sState === 'pending' || sState === 'failed' || sState === 'none'

    let sAction: PlateAction
    if (!oAfter) sAction = aPending.length > 0 && bOpen ? 'remove' : bOpen && oBefore ? 'drop' : 'keep'
    else if (!bOpen) sAction = 'keep'
    else if (!oBefore && aPlateParts.length === 0) sAction = 'add'
    else if (oBefore && samePlate(oBefore, oAfter)) sAction = 'same'
    else sAction = 'update'

    return {
      iIndex,
      sName: oAfter?.name || oBefore?.name || aPlateParts[0]?.title || '',
      oBefore,
      oAfter,
      sState,
      sAction,
      aPending,
      iDeltaMinutes: oAfter && oBefore ? minutesOf(oAfter) - minutesOf(oBefore) : 0,
      fDeltaG: oAfter && oBefore ? Math.round((gramsOf(oAfter) - gramsOf(oBefore)) * 100) / 100 : 0,
    }
  })
}

/**
 * Plates of the piece after applying: updated and new plates take the new
 * prediction; printed or running plates keep the stored one; plates no longer
 * in the file stay only if something was printed from them.
 */
export function mergedPlates(aRows: ReimportRow[], bApplyRemovals: boolean): Plate[] {
  const aPlates: Plate[] = []
  for (const oRow of aRows) {
    if (oRow.sAction === 'update' || oRow.sAction === 'add' || oRow.sAction === 'same') aPlates.push(oRow.oAfter!)
    else if (oRow.sAction === 'keep' && oRow.oBefore) aPlates.push(oRow.oBefore)
    else if ((oRow.sAction === 'remove' || oRow.sAction === 'drop') && !bApplyRemovals && oRow.oBefore) aPlates.push(oRow.oBefore)
  }
  return aPlates
}

/**
 * Key to recognise the same project file: "Gato_plate_2 (1).gcode.3mf" and
 * "gato.3mf" both give "gato".
 */
export function sourceKey(sFileName: string | undefined): string {
  return (sFileName ?? '')
    .toLocaleLowerCase('es')
    .replace(/(\.gcode)?\.3mf$/, '')
    .replace(/\s*\(\d+\)$/, '')
    .replace(/_plate_\d+$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}
