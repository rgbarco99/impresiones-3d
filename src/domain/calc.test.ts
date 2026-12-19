import { describe, expect, it } from 'vitest'
import { ACTUAL_SCENARIO_ID, amortizationBase, effectiveAt, eurPerHour, piecesFromParts, realPrinterHours, resolveActiveScenario } from './calc'
import { defaultSettings } from './defaults'
import type { Print, PrintStatus, ShoppingItem } from './types'

describe('complete pieces of a piece in parts', () => {
  const oPart = (oOverrides: Partial<Print>): Pick<Print, 'status' | 'units' | 'plateIndex' | 'title'> => ({
    status: 'OK',
    units: 1,
    title: 'Parte',
    ...oOverrides,
  })

  it('takes the plate that yields fewest: 4 bases and 4 logos are 4 pieces, not 8', () => {
    const aParts = [oPart({ plateIndex: 1, title: 'Bases', units: 4 }), oPart({ plateIndex: 2, title: 'Logos', units: 4 })]
    expect(piecesFromParts(aParts)).toBe(4)
  })

  it('a plate short of copies limits the piece', () => {
    const aParts = [oPart({ plateIndex: 1, units: 4 }), oPart({ plateIndex: 2, units: 2 })]
    expect(piecesFromParts(aParts)).toBe(2)
  })

  it('adds up a plate printed twice and ignores what failed', () => {
    const aParts = [
      oPart({ plateIndex: 1, units: 2 }),
      oPart({ plateIndex: 1, units: 2 }),
      oPart({ plateIndex: 1, units: 4, status: 'Fallida' }),
      oPart({ plateIndex: 2, units: 4 }),
    ]
    expect(piecesFromParts(aParts)).toBe(4)
  })

  it('groups by title when the plates have no number, and says nothing without parts', () => {
    expect(piecesFromParts([oPart({ title: 'Cuerpo', units: 3 }), oPart({ title: 'Tapa', units: 5 })])).toBe(3)
    expect(piecesFromParts([])).toBe(0)
  })
})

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

  it('counts real hours from closed prints only, prorating failures', () => {
    const makePrint = (status: PrintStatus, minutes: number, completedPct?: number) => ({ status, minutes, completedPct }) as Print
    const aPrints = [
      makePrint('OK', 120),
      makePrint('Fallida', 60, 50),
      makePrint('Cancelada', 60), // no % given: counts in full, like Notion
      makePrint('Pendiente', 600),
      makePrint('En curso', 300),
    ]
    expect(realPrinterHours(aPrints)).toBeCloseTo(3.5, 6)
  })

  it('resolves the built-in "Actual" scenario from real hours', () => {
    const oSettings = defaultSettings()
    oSettings.amortization.activeScenarioId = ACTUAL_SCENARIO_ID
    const oScenario = resolveActiveScenario({ settings: oSettings, prints: [{ status: 'OK', minutes: 600 } as Print] })
    expect(oScenario?.bActual).toBe(true)
    expect(oScenario?.lifeHours).toBe(10)
    expect(eurPerHour(870, oScenario?.lifeHours ?? 0)).toBe(87)
  })
})
