import { describe, expect, it } from 'vitest'
import { canCloseAtOnce, closingDate, formatMinutes, formatWhen, runningState, stampStart } from './running'
import type { Print } from './types'

const makePrint = (oFields: Partial<Print> = {}): Print => ({
  id: 'p1',
  createdAt: '2026-12-11T08:00:00Z',
  updatedAt: '2026-12-11T09:00:00Z',
  title: 'Soporte',
  date: '2026-12-11',
  status: 'En curso',
  units: 1,
  minutes: 120,
  usage: [],
  ...oFields,
})

describe('runningState', () => {
  it('works out progress, time left and the expected end from startedAt', () => {
    const oState = runningState(makePrint({ startedAt: '2026-12-11T10:00:00Z' }), new Date('2026-12-11T10:30:00Z'))
    expect(oState.fProgress).toBeCloseTo(0.25)
    expect(oState.iLeftMinutes).toBe(90)
    expect(oState.dEnd?.toISOString()).toBe('2026-12-11T12:00:00.000Z')
    expect(oState.bOverdue).toBe(false)
  })

  it('is overdue once the sliced time is over, and falls back to the last change without startedAt', () => {
    const oState = runningState(makePrint(), new Date('2026-12-11T11:00:00Z'))
    expect(oState.bOverdue).toBe(true)
    expect(oState.fProgress).toBe(1)
    expect(oState.iLeftMinutes).toBe(0)
  })

  it('never shows more time left than the sliced time when the clock lags behind the start', () => {
    const oState = runningState(makePrint({ startedAt: '2026-12-11T10:00:20Z', minutes: 20 }), new Date('2026-12-11T10:00:00Z'))
    expect(oState.iLeftMinutes).toBe(20)
    expect(oState.fProgress).toBe(0)
  })

  it('has no end without a sliced time', () => {
    const oState = runningState(makePrint({ minutes: 0 }), new Date('2026-12-11T11:00:00Z'))
    expect(oState.dEnd).toBeNull()
    expect(oState.bOverdue).toBe(false)
  })
})

describe('stampStart', () => {
  const sNow = '2026-12-11T15:00:00.000Z'
  it('stamps a print that goes to the printer, new or not', () => {
    expect(stampStart(undefined, makePrint(), sNow).startedAt).toBe(sNow)
    expect(stampStart(makePrint({ status: 'Pendiente' }), makePrint({ startedAt: 'old' }), sNow).startedAt).toBe(sNow)
  })
  it('keeps the start while it stays on the printer', () => {
    expect(stampStart(makePrint({ startedAt: 'a' }), makePrint({ startedAt: 'a', title: 'x' }), sNow).startedAt).toBe('a')
    expect(stampStart(makePrint(), makePrint(), sNow).startedAt).toBe('2026-12-11T09:00:00Z')
  })
  it('leaves other statuses alone', () => {
    expect(stampStart(makePrint(), makePrint({ status: 'OK' }), sNow).startedAt).toBeUndefined()
  })
})

describe('closing', () => {
  it('records the day it should have ended, or today if it ended early', () => {
    const oPrint = makePrint({ startedAt: '2026-12-10T21:00:00', minutes: 300 }) // local times: ends 02:00 on the 11th
    expect(closingDate(runningState(oPrint, new Date('2026-12-11T09:00:00')), new Date('2026-12-11T09:00:00'))).toBe('2026-12-11')
    expect(closingDate(runningState(oPrint, new Date('2026-12-10T23:00:00')), new Date('2026-12-10T23:00:00'))).toBe('2026-12-10')
  })
  it('skips the editor only with every spool and its grams', () => {
    expect(canCloseAtOnce([])).toBe(false)
    expect(canCloseAtOnce([{ filamentId: 'f1', grams: 12 }, { filamentId: 'f2', grams: 0 }])).toBe(false)
    expect(canCloseAtOnce([{ filamentId: 'f1', grams: 12 }])).toBe(true)
  })
  it('formats durations and moments', () => {
    expect(formatMinutes(45)).toBe('45 min')
    expect(formatMinutes(65)).toBe('1 h 05 min')
    const dNow = new Date('2026-12-11T12:00:00')
    expect(formatWhen(new Date('2026-12-11T18:40:00'), dNow)).toBe('a las 18:40')
    expect(formatWhen(new Date('2026-12-12T02:10:00'), dNow)).toBe('mañana a las 02:10')
    expect(formatWhen(new Date('2026-12-10T23:15:00'), dNow)).toBe('ayer a las 23:15')
  })
})
