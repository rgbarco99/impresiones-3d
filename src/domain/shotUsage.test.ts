import { describe, expect, it } from 'vitest'
import { spoolsForShot, usageFromShot } from './shotUsage'
import type { Filament } from './types'

const sNow = '2026-12-12T00:00:00Z'
const spool = (sId: string, sColor: string, sHex: string, oFields: Partial<Filament> = {}): Filament =>
  ({ id: sId, createdAt: sNow, updatedAt: sNow, name: `PLA ${sColor}`, brand: 'Bambu Lab', material: 'PLA Basic', color: sColor, colorHex: sHex, status: 'En uso', nominalWeightG: 1000, price: 20, usedBeforeG: 0, notify: false, ...oFields }) as Filament

const aSpools = [
  spool('orange', 'Naranja', '#FF8A3D', { amsSlot: 'A3' }),
  spool('black', 'Negro', '#000000', { amsSlot: 'A1' }),
  spool('red', 'Rojo', '#E3001B', { amsSlot: 'Auxiliar' }),
  spool('green', 'Verde', '#00AE42', { amsSlot: 'Guardado' }),
  spool('yellow', 'Amarillo', '#F4EE2A', { amsSlot: 'A2' }),
]

describe('spools for a screenshot', () => {
  it('Handy: the spool in the slot, Ext is the auxiliary one', () => {
    const aMatches = spoolsForShot(
      [
        { grams: 67, slot: 'A3', colorHex: '#F99A64', material: 'PLA' },
        { grams: 7, slot: 'A1', colorHex: '#000000', material: 'PLA' },
        { grams: 47, slot: 'Ext', colorHex: '#F72322', material: 'PLA' },
      ],
      aSpools,
    )
    expect(aMatches.map((oMatch) => [oMatch.oSpool?.id, oMatch.sBy])).toEqual([
      ['orange', 'slot'],
      ['black', 'slot'],
      ['red', 'slot'],
    ])
  })
  it('Handy: a slot whose spool changed colour falls back to the closest colour', () => {
    const [oMatch] = spoolsForShot([{ grams: 10, slot: 'A1', colorHex: '#00F600' }], aSpools)
    expect([oMatch.oSpool?.id, oMatch.sBy]).toEqual(['green', 'color'])
  })
  it('Studio: closest colour, two filaments on one spool add up, unknown colour stays to pick', () => {
    const aMatches = spoolsForShot([{ grams: 10.16, colorHex: '#FFFF00' }, { grams: 2, colorHex: '#FAF000' }, { grams: 5 }], aSpools)
    expect(usageFromShot(aMatches)).toEqual([
      { filamentId: 'yellow', grams: 12.16 },
      { filamentId: '', grams: 5 },
    ])
  })
})
