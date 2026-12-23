import { describe, expect, it } from 'vitest'
import { duplicatedParts, duplicatePiece, duplicatePrint, pieceFrom } from './duplicate'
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
  it('keeps two parts sharing a plate number (re-sliced .3mf) and never copies a failure', () => {
    const aResliced = [
      makePrint('Head Upper', { projectId: 'pr1', plateIndex: 1 }),
      makePrint('Dots Big', { projectId: 'pr1', plateIndex: 1, createdAt: '2026-12-18T00:00:00Z' }),
      makePrint('Dots Big', { projectId: 'pr1', plateIndex: 1, status: 'Fallida', createdAt: '2026-12-17T00:00:00Z' }),
      makePrint('Head Dots Mixed', { projectId: 'pr1', plateIndex: 4, status: 'Fallida' }),
    ]
    const { aParts, iUnits } = duplicatedParts({ sKind: 'project', oProject: oPlant }, aResliced, 'new', '2026-12-12')
    expect(aParts.map((oPart) => oPart.title).sort()).toEqual(['Dots Big', 'Head Upper'])
    expect(iUnits).toBe(1)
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

describe('«Duplicar» in the editors', () => {
  const oRates = { eurPerKwh: 0.2, startupKwh: 0.05, runningKw: 0.1, amortEurPerHour: 0.3, amortScenarioId: 'old' }
  it('a print becomes a pending copy of today without order, outcome or frozen rates', () => {
    const oSource = makePrint('stand', {
      status: 'Fallida',
      completedPct: 40,
      failureCause: 'Atasco',
      startedAt: '2026-12-01T09:00:00Z',
      saleId: 's1',
      saleLine: 'l1',
      rates: oRates,
      units: 3,
      designer: 'Someone',
      notes: 'Brim de 5 mm',
      photo: 'photos/stand.webp',
    })
    const oCopy = duplicatePrint(oSource, '2026-12-18')
    expect(oCopy.id).not.toBe('stand')
    expect(oCopy).toMatchObject({ title: 'stand', status: 'Pendiente', date: '2026-12-18', units: 3, designer: 'Someone', notes: 'Brim de 5 mm', photo: 'photos/stand.webp' })
    for (const sKey of ['rates', 'saleId', 'saleLine', 'failureCause', 'completedPct', 'startedAt']) expect(oCopy).not.toHaveProperty(sKey)
    oCopy.usage[0]!.grams = 99
    expect(oSource.usage[0]!.grams).toBe(20)
  })
  it('a part stays in its piece', () => {
    expect(duplicatePrint(makePrint('head', { projectId: 'pr1', plateIndex: 1 }), '2026-12-18')).toMatchObject({ projectId: 'pr1', plateIndex: 1 })
  })
  it('a piece becomes a new piece with its parts pending, without its order', () => {
    const aPrints = [
      makePrint('head', { projectId: 'pr1', plateIndex: 1, rates: oRates }),
      makePrint('pot', { projectId: 'pr1', plateIndex: 14, status: 'En curso' }),
    ]
    const oSource = { ...oPlant, saleId: 's1', saleLine: 'l1', notes: 'Pegar con cianoacrilato', tracked: true } as Project
    const { oPiece, aParts } = duplicatePiece(oSource, aPrints, '2026-12-18', true)
    expect(oPiece.id).not.toBe('pr1')
    expect(oPiece).toMatchObject({ name: 'Planta piraña', units: 1, tracked: true, notes: 'Pegar con cianoacrilato', photo: 'photos/p.webp' })
    expect(oPiece).not.toHaveProperty('saleId')
    expect(oPiece).not.toHaveProperty('saleLine')
    expect(aParts.map((oPart) => [oPart.plateIndex, oPart.status, oPart.projectId, oPart.date])).toEqual([
      [1, 'Pendiente', oPiece.id, '2026-12-18'],
      [14, 'Pendiente', oPiece.id, '2026-12-18'],
    ])
    expect(aParts[0]).not.toHaveProperty('rates')
    expect(duplicatePiece(oSource, aPrints, '2026-12-18', false).oPiece).not.toHaveProperty('tracked')
  })
})
