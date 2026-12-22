import { describe, expect, it } from 'vitest'
import { emptyDataSet } from './defaults'
import { materialCheck, partsToPrint } from './materialCheck'
import type { DataSet, Filament, Print } from './types'

const makeFilament = (sId: string, sColor: string, oExtra: Partial<Filament> = {}): Filament => ({
  id: sId,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  name: `PLA ${sColor}`,
  brand: 'Bambu Lab',
  material: 'PLA Basic',
  color: sColor,
  status: 'En uso',
  nominalWeightG: 1000,
  price: 19.99,
  usedBeforeG: 0,
  notify: false,
  ...oExtra,
})

const makePart = (sId: string, oExtra: Partial<Print> = {}): Print => ({
  id: sId,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  title: sId,
  date: '2026-12-20',
  status: 'Pendiente',
  units: 1,
  minutes: 120,
  usage: [],
  projectId: 'piece',
  ...oExtra,
})

const dataWith = (aPrints: Print[], aFilaments: Filament[]): DataSet => ({ ...emptyDataSet(), prints: aPrints, filaments: aFilaments })

describe('partsToPrint', () => {
  it('counts pending plates and failures nobody queued again', () => {
    const aParts = [
      makePart('pendiente', { plateIndex: 1 }),
      makePart('en curso', { plateIndex: 2, status: 'En curso' }),
      makePart('hecha', { plateIndex: 3, status: 'OK' }),
      makePart('fallida sin repetir', { plateIndex: 4, status: 'Fallida' }),
      makePart('fallida con reintento', { plateIndex: 5, status: 'Fallida' }),
      makePart('reintento', { plateIndex: 5 }),
    ]
    expect(partsToPrint(aParts).map((oPart) => oPart.id).sort()).toEqual(['fallida sin repetir', 'pendiente', 'reintento'])
  })
})

describe('materialCheck', () => {
  it('adds up the grams of each spool and says what is missing', () => {
    const oData = dataWith(
      [
        makePart('p1', { plateIndex: 1, usage: [{ filamentId: 'negro', grams: 120 }] }),
        makePart('p2', { plateIndex: 2, usage: [{ filamentId: 'negro', grams: 90 }, { filamentId: 'rojo', grams: 300 }] }),
      ],
      [makeFilament('negro', 'Negro'), makeFilament('rojo', 'Rojo', { nominalWeightG: 250 })],
    )
    const oCheck = materialCheck({ id: 'piece' }, oData)

    expect(oCheck.iParts).toBe(2)
    expect(oCheck.aNeeds.map((oNeed) => [oNeed.oFilament.id, oNeed.fNeedG, oNeed.fMissingG])).toEqual([
      ['rojo', 300, 50], // 250 g on the spool, 300 needed
      ['negro', 210, 0],
    ])
    expect(oCheck.fMissingG).toBe(50)
  })

  it('counts an unopened spare of the same material and colour', () => {
    const oData = dataWith(
      [makePart('p1', { plateIndex: 1, usage: [{ filamentId: 'rojo', grams: 300 }] })],
      [makeFilament('rojo', 'Rojo', { nominalWeightG: 250 }), makeFilament('rojo2', 'Rojo', { status: 'Sin abrir' })],
    )
    const oCheck = materialCheck({ id: 'piece' }, oData)
    expect(oCheck.aNeeds[0].iSpares).toBe(1)
    expect(oCheck.aNeeds[0].fSpareG).toBe(1000)
    expect(oCheck.fMissingG).toBe(0)
  })

  it('does not count a plate on the printer, whose grams already left the spool', () => {
    const oData = dataWith([makePart('p1', { plateIndex: 1, status: 'En curso', usage: [{ filamentId: 'negro', grams: 120 }] })], [makeFilament('negro', 'Negro')])
    expect(materialCheck({ id: 'piece' }, oData).aNeeds).toEqual([])
  })

  it('sets apart the parts with no spool chosen', () => {
    const oData = dataWith([makePart('sin bobina', { plateIndex: 1, modelG: 40, purgeG: 5 })], [makeFilament('negro', 'Negro')])
    const oCheck = materialCheck({ id: 'piece' }, oData)
    expect(oCheck.aUnassigned).toEqual([{ sTitle: 'sin bobina', fGrams: 45 }])
    expect(oCheck.fNeedG).toBe(45)
  })
})
