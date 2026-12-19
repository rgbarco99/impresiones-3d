import { describe, expect, it } from 'vitest'
import { hasSpare, lowStockFilaments, printCosts, spoolStock, withFrozenRates } from './calc'
import { defaultSettings } from './defaults'
import type { Filament, Print, StockAdjustment } from './types'

const makeFilament = (oOverrides: Partial<Filament>): Filament => ({
  id: 'f',
  createdAt: '2026-08-01T00:00:00Z',
  updatedAt: '2026-08-01T00:00:00Z',
  name: 'PLA Basic Negro',
  brand: 'Bambu Lab',
  material: 'PLA Basic',
  color: 'Negro',
  status: 'En uso',
  nominalWeightG: 1000,
  price: 20,
  usedBeforeG: 0,
  notify: false,
  ...oOverrides,
})

const makePrint = (oOverrides: Partial<Print>): Print => ({
  id: 'p',
  createdAt: '2026-09-01T10:00:00Z',
  updatedAt: '2026-09-01T10:00:00Z',
  title: 'Prueba',
  date: '2026-09-01',
  status: 'OK',
  units: 1,
  minutes: 120,
  usage: [],
  ...oOverrides,
})

const oBlack = makeFilament({ id: 'black', price: 20 }) // 0,02 €/g
const oSilk = makeFilament({ id: 'silk', material: 'PLA Silk+', color: 'Gris', price: 30 }) // 0,03 €/g
const mFilaments = new Map([oBlack, oSilk].map((oFilament) => [oFilament.id, oFilament]))
const oData = { settings: defaultSettings(), shopping: [], prints: [] as Print[], stock: [] as StockAdjustment[] }

describe('print costs', () => {
  it('weights filament cost by the grams of each spool (Notion averaged prices)', () => {
    const oPrint = makePrint({ usage: [{ filamentId: 'black', grams: 80 }, { filamentId: 'silk', grams: 5 }] })
    const oCosts = printCosts(oPrint, oData, mFilaments)
    expect(oCosts.fFilament).toBeCloseTo(80 * 0.02 + 5 * 0.03, 6)
  })

  it('uses the Notion electricity and amortization rules', () => {
    const oCosts = printCosts(makePrint({ minutes: 120 }), oData, mFilaments)
    expect(oCosts.fElectricity).toBeCloseTo((0.047 + 0.11 * 2) * 0.156, 6)
    expect(oCosts.fAmortization).toBeCloseTo(2 * 0.174, 6)
  })

  it('prorates time and filament of a failed print by the % reached', () => {
    const oPrint = makePrint({ status: 'Fallida', completedPct: 50, minutes: 240, usage: [{ filamentId: 'black', grams: 200 }] })
    const oCosts = printCosts(oPrint, oData, mFilaments)
    expect(oCosts.fHours).toBe(2)
    expect(oCosts.fGrams).toBe(100)
    expect(oCosts.fFilament).toBeCloseTo(2, 6)
  })

  it('divides the total by units', () => {
    const oCosts = printCosts(makePrint({ units: 4, usage: [{ filamentId: 'black', grams: 100 }] }), oData, mFilaments)
    expect(oCosts.fPerUnit).toBeCloseTo(oCosts.fTotal / 4, 6)
  })

  it('freezes the rates in force when a print is closed, and keeps them afterwards', () => {
    const oClosed = withFrozenRates(makePrint({ status: 'OK' }), oData)
    expect(oClosed.rates?.eurPerKwh).toBe(0.156)
    const oLaterSettings = { ...oData, settings: { ...defaultSettings(), electricity: [{ from: '2026-01-01', eurPerKwh: 0.5 }] } }
    expect(printCosts(oClosed, oLaterSettings, mFilaments).oRates.eurPerKwh).toBe(0.156)
    expect(withFrozenRates(makePrint({ status: 'En curso' }), oData).rates).toBeUndefined()
  })
})

describe('spool stock', () => {
  it('subtracts consumption of OK, failed and in-progress prints, not pending ones', () => {
    const aPrints = [
      makePrint({ id: '1', usage: [{ filamentId: 'black', grams: 100 }] }),
      makePrint({ id: '2', status: 'Fallida', completedPct: 50, usage: [{ filamentId: 'black', grams: 100 }] }),
      makePrint({ id: '3', status: 'En curso', usage: [{ filamentId: 'black', grams: 20 }] }),
      makePrint({ id: '4', status: 'Pendiente', usage: [{ filamentId: 'black', grams: 500 }] }),
    ]
    const oStock = spoolStock(oBlack, { prints: aPrints, stock: [] })
    expect(oStock.fConsumedG).toBe(170)
    expect(oStock.fRemainingG).toBe(830)
    expect(oStock.iPrintCount).toBe(4)
  })

  it('restarts from the last weighing and only subtracts later prints', () => {
    const oWeighing: StockAdjustment = {
      id: 'w',
      createdAt: '2026-09-10T12:00:00Z',
      updatedAt: '2026-09-10T12:00:00Z',
      filamentId: 'black',
      date: '2026-09-10',
      measuredG: 650,
      tareG: 250,
    }
    const aPrints = [
      makePrint({ id: 'before', date: '2026-09-05', usage: [{ filamentId: 'black', grams: 300 }] }),
      makePrint({ id: 'same-day-before', date: '2026-09-10', createdAt: '2026-09-10T09:00:00Z', usage: [{ filamentId: 'black', grams: 10 }] }),
      makePrint({ id: 'after', date: '2026-09-12', usage: [{ filamentId: 'black', grams: 50 }] }),
    ]
    const oStock = spoolStock(oBlack, { prints: aPrints, stock: [oWeighing] })
    expect(oStock.fRemainingG).toBe(350)
  })

  it('subtracts the purge of each load, and forgets the ones before a weighing', () => {
    const makeSpend = (oOverrides: Partial<StockAdjustment>): StockAdjustment => ({
      id: 's',
      createdAt: '2026-09-02T10:00:00Z',
      updatedAt: '2026-09-02T10:00:00Z',
      filamentId: 'black',
      date: '2026-09-02',
      measuredG: 0,
      tareG: 0,
      spentG: 2,
      reason: 'Purga',
      ...oOverrides,
    })
    const aPrints = [makePrint({ usage: [{ filamentId: 'black', grams: 100 }] })]

    const oStock = spoolStock(oBlack, { prints: aPrints, stock: [makeSpend({ id: 's1' }), makeSpend({ id: 's2', spentG: 3 })] })
    expect(oStock.fSpentG).toBe(5)
    expect(oStock.fConsumedG).toBe(105)
    expect(oStock.fRemainingG).toBe(895)
    expect(oStock.iPrintCount).toBe(1) // a purge is not a print

    // A weighing is the new baseline: purges before it are already in what the scale read
    const oWeighing: StockAdjustment = {
      id: 'w',
      createdAt: '2026-09-10T12:00:00Z',
      updatedAt: '2026-09-10T12:00:00Z',
      filamentId: 'black',
      date: '2026-09-10',
      measuredG: 600,
      tareG: 200,
    }
    const oAfter = spoolStock(oBlack, {
      prints: [],
      stock: [oWeighing, makeSpend({ id: 'old' }), makeSpend({ id: 'new', date: '2026-09-11', createdAt: '2026-09-11T10:00:00Z', spentG: 4 })],
    })
    expect(oAfter.fSpentG).toBe(4)
    expect(oAfter.fRemainingG).toBe(396)
    expect(oAfter.oLastWeighing?.id).toBe('w') // a purge is never taken for a weighing
  })

  it('alerts only for flagged spools below the threshold without a spare', () => {
    const oFlagged = makeFilament({ id: 'a', notify: true, alertThresholdG: 200 })
    const aPrints = [makePrint({ usage: [{ filamentId: 'a', grams: 900 }] })]
    expect(lowStockFilaments({ filaments: [oFlagged], prints: aPrints, stock: [] })).toHaveLength(1)

    const oSpare = makeFilament({ id: 'b', status: 'Sin abrir' })
    expect(hasSpare(oFlagged, [oFlagged, oSpare])).toBe(true)
    expect(lowStockFilaments({ filaments: [oFlagged, oSpare], prints: aPrints, stock: [] })).toHaveLength(0)

    const oUnflagged = makeFilament({ id: 'c', notify: false })
    expect(lowStockFilaments({ filaments: [oUnflagged], prints: [makePrint({ usage: [{ filamentId: 'c', grams: 999 }] })], stock: [] })).toHaveLength(0)
  })
})
