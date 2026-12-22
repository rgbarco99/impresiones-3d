import { describe, expect, it } from 'vitest'
import { emptyDataSet } from './defaults'
import { applyOps, staleOps, type Op } from './ops'
import type { DataSet, Print } from './types'

const makePrint = (sId: string, sStatus: Print['status'], sUpdated: string): Print => ({
  id: sId,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: sUpdated,
  title: 'Placa 1',
  date: '2026-12-01',
  status: sStatus,
  units: 1,
  minutes: 60,
  modelG: 20,
  usage: [],
})

/** Data set as GitHub has it, with one print already in. */
const baseWith = (oPrint: Print): DataSet => ({ ...emptyDataSet(), prints: [oPrint] })

describe('applyOps', () => {
  it('drops a queued change that another device overtook', () => {
    // The phone marked it as failed at 12:00; this device had queued its own copy at 11:00
    const oData = baseWith(makePrint('p1', 'Fallida', '2026-12-22T12:00:00.000Z'))
    const oStale: Op = { kind: 'upsert', collection: 'prints', record: makePrint('p1', 'En curso', '2026-12-22T11:00:00.000Z') }

    expect(applyOps(oData, [oStale]).prints[0].status).toBe('Fallida')
    expect(staleOps(oData, [oStale])).toEqual([oStale])
  })

  it('applies a change newer than the stored one', () => {
    const oData = baseWith(makePrint('p1', 'En curso', '2026-12-22T11:00:00.000Z'))
    const oOp: Op = { kind: 'upsert', collection: 'prints', record: makePrint('p1', 'OK', '2026-12-22T12:00:00.000Z') }

    expect(applyOps(oData, [oOp]).prints[0].status).toBe('OK')
    expect(staleOps(oData, [oOp])).toEqual([])
  })

  it('always adds a record the data set does not have', () => {
    const oOp: Op = { kind: 'upsert', collection: 'prints', record: makePrint('p2', 'Pendiente', '2026-12-01T10:00:00.000Z') }
    expect(applyOps(emptyDataSet(), [oOp]).prints.map((oPrint) => oPrint.id)).toEqual(['p2'])
    expect(staleOps(emptyDataSet(), [oOp])).toEqual([])
  })

  it('never drops a delete, however old the queued copy is', () => {
    const oData = baseWith(makePrint('p1', 'Fallida', '2026-12-22T12:00:00.000Z'))
    expect(applyOps(oData, [{ kind: 'delete', collection: 'prints', id: 'p1' }]).prints).toEqual([])
  })

  it('chains several changes of its own on the same record', () => {
    const oData = baseWith(makePrint('p1', 'Pendiente', '2026-12-22T09:00:00.000Z'))
    const aOps: Op[] = [
      { kind: 'upsert', collection: 'prints', record: makePrint('p1', 'En curso', '2026-12-22T10:00:00.000Z') },
      { kind: 'upsert', collection: 'prints', record: makePrint('p1', 'OK', '2026-12-22T10:30:00.000Z') },
    ]
    expect(applyOps(oData, aOps).prints[0].status).toBe('OK')
    expect(staleOps(oData, aOps)).toEqual([])
  })

  it('compares settings by the time they were saved', () => {
    const oData: DataSet = { ...emptyDataSet(), settings: { ...emptyDataSet().settings, updatedAt: '2026-12-22T12:00:00.000Z', printerHoursOffset: 10 } }
    const oStale: Op = { kind: 'settings', settings: { ...oData.settings, updatedAt: '2026-12-22T11:00:00.000Z', printerHoursOffset: 99 } }
    expect(applyOps(oData, [oStale]).settings.printerHoursOffset).toBe(10)

    const oNewer: Op = { kind: 'settings', settings: { ...oData.settings, updatedAt: '2026-12-22T13:00:00.000Z', printerHoursOffset: 42 } }
    expect(applyOps(oData, [oNewer]).settings.printerHoursOffset).toBe(42)
  })

  it('applies settings saved before the time was stamped', () => {
    const oData = emptyDataSet()
    const oOp: Op = { kind: 'settings', settings: { ...oData.settings, printerHoursOffset: 7 } }
    expect(applyOps(oData, [oOp]).settings.printerHoursOffset).toBe(7)
  })
})
