import { describe, expect, it } from 'vitest'
import { duplicatedParts, pieceFrom } from './duplicate'
import type { Print, Project } from './types'

const sAt = '2026-12-01T10:00:00Z'
const makePrint = (sId: string, oFields: Partial<Print>): Print =>
  ({ id: sId, createdAt: sAt, updatedAt: sAt, title: sId, date: '2026-12-01', status: 'OK', units: 1, minutes: 60, usage: [{ filamentId: 'f1', grams: 20 }], ...oFields }) as Print
const oPlant: Project = { id: 'pr1', createdAt: sAt, updatedAt: sAt, name: 'Planta piraña', units: 1, photo: 'photos/p.webp', designer: 'Studio Wymr', license: 'Standard Digital File License', plates: [{ index: 1, name: 'Head', minutes: 60, grams: 20, filaments: [], objects: [] }] } as unknown as Project

describe('duplicating a piece', () => {
  const aPrints = [
    makePrint('head-failed', { projectId: 'pr1', plateIndex: 1, status: 'Fallida', completedPct: 30, failureCause: 'Atasco' }),
    makePrint('head', { projectId: 'pr1', plateIndex: 1, createdAt: '2026-12-02T00:00:00Z', rates: { eurPerKwh: 0.156 } as Print['rates'], saleId: 's1', notes: 'x', designer: 'Studio Wymr' }),
    makePrint('pot', { projectId: 'pr1', plateIndex: 14, status: 'Pendiente', minutes: 300, photo: 'photos/pot.webp' }),
    makePrint('other', { projectId: 'pr2' }),
  ]
  it('copies one pending part per plate, from its last attempt that did not fail', () => {
    const { aParts, iUnits } = duplicatedParts({ sKind: 'project', oProject: oPlant }, aPrints, 'new', '2026-12-12')
    expect(aParts.map((oPart) => [oPart.title, oPart.plateIndex, oPart.status, oPart.date, oPart.projectId])).toEqual([
      ['head', 1, 'Pendiente', '2026-12-12', 'new'],
      ['pot', 14, 'Pendiente', '2026-12-12', 'new'],
    ])
    expect(iUnits).toBe(1)
    const oHead = aParts[0]!
    expect(oHead.id).not.toBe('head')
    expect(oHead.usage).toEqual([{ filamentId: 'f1', grams: 20 }])
    for (const sKey of ['rates', 'saleId', 'notes', 'designer', 'failureCause', 'completedPct']) expect(oHead).not.toHaveProperty(sKey)
    expect(aParts[1]!.photo).toBe('photos/pot.webp')
  })
  it('a single print becomes a one-part piece with its units', () => {
    const { aParts, iUnits } = duplicatedParts({ sKind: 'print', oPrint: makePrint('keyring', { units: 4 }) }, [], 'new', '2026-12-12')
    expect(aParts).toHaveLength(1)
    expect(iUnits).toBe(4)
  })
  it('the new piece takes picture, credits and planned plates, and its own name', () => {
    const oFrom = pieceFrom({ sKind: 'project', oProject: oPlant }, aPrints)
    expect(oFrom).toMatchObject({ name: 'Planta piraña', photo: 'photos/p.webp', designer: 'Studio Wymr' })
    expect(oFrom.plates).toEqual(oPlant.plates)
    expect(oFrom.plates).not.toBe(oPlant.plates)
  })
})
