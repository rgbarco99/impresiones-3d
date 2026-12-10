import { describe, expect, it } from 'vitest'
import { dailyPrintHours, intervalLabel, maintenanceStates, printerHours, taskState } from './maintenance'
import type { MaintenanceTask, Print, Settings } from './types'

const task = (oFields: Partial<MaintenanceTask>): MaintenanceTask =>
  ({ id: oFields.task ?? 't', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', task: 't', log: [], ...oFields }) as MaintenanceTask
const print = (sDate: string, iMinutes: number, status: Print['status'] = 'OK') => ({ date: sDate, minutes: iMinutes, status, usage: [] }) as unknown as Print

describe('maintenance due dates', () => {
  it('counts days from the last time it was done', () => {
    const oState = taskState(task({ everyDays: 90, log: [{ date: '2026-08-01', printerHours: 0 }] }), 86, '2026-12-10')
    expect(oState.sDueDate).toBe('2026-10-30')
    expect(oState.iDaysLeft).toBe(-41)
    expect(oState.sLevel).toBe('overdue')
  })

  it('warns in the last 15 % of the interval and takes whichever comes first', () => {
    const oByDays = taskState(task({ everyDays: 90, log: [{ date: '2026-09-20', printerHours: 0 }] }), 10, '2026-12-10')
    expect(oByDays.iDaysLeft).toBe(9) // due 2026-12-19
    expect(oByDays.sLevel).toBe('soon')
    const oByHours = taskState(task({ everyDays: 365, everyHours: 200, log: [{ date: '2026-12-01', printerHours: 100 }] }), 305, '2026-12-10')
    expect(oByHours.fHoursLeft).toBe(-5)
    expect(oByHours.sLevel).toBe('overdue')
    expect(taskState(task({ everyHours: 200, log: [{ date: '2026-12-01', printerHours: 100 }] }), 150, '2026-12-10').sLevel).toBe('ok')
  })

  it('flags tasks never done and leaves tasks without interval alone', () => {
    expect(taskState(task({ everyDays: 30 }), 0, '2026-12-10').sLevel).toBe('never')
    expect(taskState(task({}), 0, '2026-12-10').sLevel).toBe('none')
    expect(intervalLabel({})).toBe('cuando haga falta')
    expect(intervalLabel({ everyDays: 90, everyHours: 200 })).toBe('cada 90 días o 200 h de impresión')
  })

  it('uses the latest log entry and sorts the most urgent first', () => {
    const aStates = maintenanceStates(
      {
        maintenance: [
          task({ task: 'ok', everyDays: 90, log: [{ date: '2026-12-01', printerHours: 0 }] }),
          task({ task: 'late', everyDays: 30, log: [{ date: '2026-10-01', printerHours: 0 }, { date: '2026-06-01', printerHours: 0 }] }),
        ],
        prints: [],
        settings: { printerHoursOffset: 0 } as Settings,
      },
      '2026-12-10',
    )
    expect(aStates.map((oState) => oState.oTask.task)).toEqual(['late', 'ok'])
    expect(aStates[0].oLast?.date).toBe('2026-10-01')
  })

  it('adds the counter adjustment to the registered hours and averages recent use', () => {
    const aPrints = [print('2026-12-01', 120), print('2026-11-20', 60, 'Pendiente'), print('2026-01-01', 600)]
    expect(printerHours({ prints: aPrints, settings: { printerHoursOffset: 4.5 } as Settings })).toBeCloseTo(16.5, 6)
    expect(dailyPrintHours(aPrints, '2026-12-10', 90)).toBeCloseTo(2 / 90, 6)
  })
})

import { amortizationSummary } from './amortization'

describe('amortization outlook', () => {
  it('adds what closed prints carried and projects each scenario at the recent pace', () => {
    const oSettings = {
      amortization: { printerValue: 870, activeScenarioId: 'h5000', scenarios: [{ id: 'h500', name: '500 h', lifeHours: 500 }, { id: 'h5000', name: '5.000 h', lifeHours: 5000 }] },
    } as unknown as Settings
    const aPrints = [
      { ...print('2026-12-01', 600), rates: { amortEurPerHour: 0.174 } },
      { ...print('2026-11-01', 300), rates: { amortEurPerHour: 0.174 } },
    ] as Print[]
    const oSummary = amortizationSummary({ settings: oSettings, shopping: [], prints: aPrints }, '2026-12-10')
    expect(oSummary.fHours).toBeCloseTo(15, 6)
    expect(oSummary.fCharged).toBeCloseTo(15 * 0.174, 6)
    expect(oSummary.fRealEurPerHour).toBeCloseTo(58, 6)
    const o500 = oSummary.aOutlook.find((oOutlook) => oOutlook.oScenario.id === 'h500')!
    expect(o500.fHoursLeft).toBe(485)
    // 15 h in 90 days = 1/6 h a day → 485 h take 2910 days
    expect(o500.sDate).toBe('2034-11-28')
    expect(oSummary.aOutlook.find((oOutlook) => oOutlook.bActive)?.oScenario.id).toBe('h5000')
  })
})
