import { describe, expect, it } from 'vitest'
import { mergedPlates, reimportPlan, sourceKey } from './reimport'
import type { Plate, Print, Project } from './types'

const plate = (iIndex: number, iMinutes: number, fGrams: number, sName = `P${iIndex}`): Plate => ({
  index: iIndex,
  name: sName,
  predictedMinutes: iMinutes,
  predictedG: fGrams,
  filaments: [{ slot: 1, type: 'PLA', colorHex: '#000000', grams: fGrams }],
  objects: [sName],
})
const part = (iIndex: number, sStatus: Print['status']): Print => ({
  id: `p${iIndex}-${sStatus}`,
  createdAt: '',
  updatedAt: '',
  title: `P${iIndex}`,
  date: '2026-12-01',
  status: sStatus,
  units: 1,
  minutes: 60,
  usage: [],
  projectId: 'x',
  plateIndex: iIndex,
})

const oProject: Project = {
  id: 'x',
  createdAt: '',
  updatedAt: '',
  name: 'Gato',
  units: 1,
  plates: [plate(1, 60, 10), plate(2, 90, 20), plate(3, 30, 5), plate(4, 45, 8), plate(5, 20, 4)],
}
// 1 printed, 2 pending, 3 running, 4 failed only, 5 pending (will vanish)
const aPrints = [part(1, 'OK'), part(2, 'Pendiente'), part(3, 'En curso'), part(4, 'Fallida'), part(5, 'Pendiente')]

describe('reimportPlan', () => {
  const aNew = [plate(1, 50, 9), plate(2, 80, 18.5), plate(3, 25, 4), plate(4, 45, 8), plate(6, 10, 2)]
  const aRows = reimportPlan(oProject, aPrints, aNew)
  const byIndex = (iIndex: number) => aRows.find((oRow) => oRow.iIndex === iIndex)!

  it('keeps what is printed or running', () => {
    expect(byIndex(1).sAction).toBe('keep')
    expect(byIndex(3).sAction).toBe('keep')
  })
  it('updates pending plates with the difference', () => {
    expect(byIndex(2)).toMatchObject({ sAction: 'update', iDeltaMinutes: -10, fDeltaG: -1.5 })
    expect(byIndex(2).aPending.map((oPrint) => oPrint.id)).toEqual(['p2-Pendiente'])
  })
  it('marks unchanged plates and adds new ones', () => {
    expect(byIndex(4).sAction).toBe('same')
    expect(byIndex(6).sAction).toBe('add')
  })
  it('offers to remove pending parts of plates no longer in the file', () => {
    expect(byIndex(5).sAction).toBe('remove')
  })
  it('merges the plate list', () => {
    const aMerged = mergedPlates(aRows, true)
    expect(aMerged.map((oPlate) => [oPlate.index, oPlate.predictedMinutes])).toEqual([
      [1, 60],
      [2, 80],
      [3, 30],
      [4, 45],
      [6, 10],
    ])
    expect(mergedPlates(aRows, false).some((oPlate) => oPlate.index === 5)).toBe(true)
  })
})

describe('sourceKey', () => {
  it('recognises the same project file', () => {
    expect(sourceKey('Gato_plate_2 (1).gcode.3mf')).toBe('gato')
    expect(sourceKey('gato.3mf')).toBe('gato')
    expect(sourceKey('Piranha Plant S – Dot Version.3mf')).toBe('piranha plant s dot version')
  })
})
