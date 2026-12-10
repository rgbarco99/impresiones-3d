import { describe, expect, it } from 'vitest'
import { amortizationBase, effectiveAt, eurPerHour } from './calc'
import { defaultSettings } from './defaults'
import type { ShoppingItem } from './types'

describe('calc', () => {
  it('picks the tariff in force on a given date', () => {
    const aRates = [
      { from: '2026-08-01', eurPerKwh: 0.156 },
      { from: '2027-01-01', eurPerKwh: 0.18 },
    ]
    expect(effectiveAt(aRates, '2026-12-31')?.eurPerKwh).toBe(0.156)
    expect(effectiveAt(aRates, '2027-01-01')?.eurPerKwh).toBe(0.18)
    expect(effectiveAt(aRates, '2026-07-01')).toBeUndefined()
  })

  it('adds bought printer spares to the amortization base', () => {
    const oSpare = { bought: true, isPrinterSpare: true, actualCost: 30 } as ShoppingItem
    const oTool = { bought: true, isPrinterSpare: false, actualCost: 50 } as ShoppingItem
    expect(amortizationBase({ settings: defaultSettings(), shopping: [oSpare, oTool] })).toBe(900)
  })

  it('matches the current Notion rate: 870 € over 5,000 h', () => {
    expect(eurPerHour(870, 5000)).toBeCloseTo(0.174, 6)
  })
})
