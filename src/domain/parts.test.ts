import { describe, expect, it } from 'vitest'
import { projectStatus, projectSummary, sortParts, stockLevel, type PrintCosts } from './calc'
import type { Print, PrintStatus } from './types'

const makePart = (sId: string, status: PrintStatus, sDate: string, plateIndex?: number): Print =>
  ({ id: sId, status, date: sDate, createdAt: `${sDate}T10:00:00Z`, projectId: 'p1', plateIndex, usage: [] }) as unknown as Print

const costsOf = (fTotal: number, fHours = 1, fGrams = 10) => ({ fTotal, fFilament: fTotal * 0.6, fElectricity: fTotal * 0.1, fAmortization: fTotal * 0.3, fHours, fGrams }) as PrintCosts

describe('prints in several parts', () => {
  it('derives the status of the whole piece', () => {
    expect(projectStatus([])).toBe('Pendiente')
    expect(projectStatus([{ status: 'Pendiente' }, { status: 'Pendiente' }])).toBe('Pendiente')
    expect(projectStatus([{ status: 'OK' }, { status: 'Pendiente' }])).toBe('En curso')
    expect(projectStatus([{ status: 'OK' }, { status: 'Fallida' }])).toBe('OK')
    expect(projectStatus([{ status: 'Fallida' }, { status: 'Cancelada' }])).toBe('Fallida')
    expect(projectStatus([{ status: 'OK' }, { status: 'En curso' }])).toBe('En curso')
  })

  it('orders parts by plate, then by date', () => {
    const aSorted = sortParts([makePart('c', 'OK', '2026-12-02'), makePart('a', 'OK', '2026-12-03', 1), makePart('b', 'OK', '2026-12-01')])
    expect(aSorted.map((oPart) => oPart.id)).toEqual(['a', 'b', 'c'])
  })

  it('adds up the parts and splits the cost per complete piece', () => {
    const aPrints = [makePart('bases', 'OK', '2026-12-01'), makePart('logos', 'OK', '2026-12-01'), makePart('retry', 'Fallida', '2026-11-30')]
    const mCosts = new Map([
      ['bases', costsOf(6.7, 5.73, 243)],
      ['logos', costsOf(2.19, 5.12, 72)],
      ['retry', costsOf(1, 1, 20)],
    ])
    const oSummary = projectSummary({ id: 'p1', units: 4 }, aPrints, mCosts)
    expect(oSummary.aParts).toHaveLength(3)
    expect(oSummary.fTotal).toBeCloseTo(9.89, 6)
    expect(oSummary.fPerUnit).toBeCloseTo(9.89 / 4, 6)
    expect(oSummary.fLost).toBeCloseTo(1, 6)
    expect(oSummary.iDone).toBe(2)
    expect(oSummary.iFailed).toBe(1)
    expect(oSummary.sStatus).toBe('OK')
    expect(oSummary.sDate).toBe('2026-12-01')
  })
})

describe('stock level', () => {
  it('is red below the alert threshold, orange under 40 % and green otherwise', () => {
    expect(stockLevel({}, { fRemainingG: 96, fRemainingPct: 0.096 })).toBe('low')
    expect(stockLevel({ alertThresholdG: 50 }, { fRemainingG: 96, fRemainingPct: 0.096 })).toBe('mid')
    expect(stockLevel({}, { fRemainingG: 568, fRemainingPct: 0.568 })).toBe('ok')
    expect(stockLevel({}, { fRemainingG: 350, fRemainingPct: 0.35 })).toBe('mid')
  })
})
