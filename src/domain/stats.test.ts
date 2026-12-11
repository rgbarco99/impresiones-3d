import { describe, expect, it } from 'vitest'
import { printCosts, spoolStock } from './calc'
import { defaultSettings } from './defaults'
import { periodRange, periodStats, shoppingStats, stockStats } from './stats'
import type { DataSet, Filament, Print } from './types'

const makeFilament = (oOverrides: Partial<Filament>): Filament => ({
  id: 'f',
  createdAt: '2026-08-01T00:00:00Z',
  updatedAt: '2026-08-01T00:00:00Z',
  name: 'PLA Basic Negro',
  brand: 'Bambu Lab',
  material: 'PLA Basic',
  color: 'Negro',
  colorHex: '#000000',
  status: 'En uso',
  nominalWeightG: 1000,
  price: 20,
  usedBeforeG: 0,
  notify: false,
  ...oOverrides,
})
let iId = 0
const makePrint = (oOverrides: Partial<Print>): Print => ({
  id: `p${++iId}`,
  createdAt: '2026-09-01T10:00:00Z',
  updatedAt: '2026-09-01T10:00:00Z',
  title: `Prueba ${iId}`,
  date: '2026-11-10',
  status: 'OK',
  units: 1,
  minutes: 120,
  usage: [],
  ...oOverrides,
})

const oBlack = makeFilament({ id: 'black' })
const oSilk = makeFilament({ id: 'silk', material: 'PLA Silk+', color: 'Dorado', colorHex: '#E4BD68', price: 30 })
const oSpare = makeFilament({ id: 'spare', status: 'Sin abrir' })
const aPrints = [
  makePrint({ date: '2026-08-20', usage: [{ filamentId: 'black', grams: 100 }] }),
  makePrint({ date: '2026-11-03', usage: [{ filamentId: 'black', grams: 40 }, { filamentId: 'silk', grams: 20 }], modelG: 50, purgeG: 10 }),
  makePrint({ date: '2026-12-05', status: 'Fallida', completedPct: 50, failureCause: 'Atasco', usage: [{ filamentId: 'silk', grams: 30 }] }),
  makePrint({ date: '2026-12-08', status: 'Pendiente', usage: [{ filamentId: 'black', grams: 999 }] }),
]
const oData: DataSet = {
  settings: defaultSettings(),
  filaments: [oBlack, oSilk, oSpare],
  stock: [],
  prints: aPrints,
  projects: [],
  maintenance: [],
  shopping: [
    { id: 's1', createdAt: '', updatedAt: '', item: 'Boquilla', block: 'Recambios', min: 10, max: 15, actualCost: 12, bought: true, isPrinterSpare: true },
    { id: 's2', createdAt: '', updatedAt: '', item: 'Placa', block: 'Recambios', min: 30, max: 40, bought: false, isPrinterSpare: true },
  ],
  gallery: [],
  quotes: [],
  customers: [],
  sales: [],
  discounts: [],
  orders: [],
}
const mFilaments = new Map(oData.filaments.map((oFilament) => [oFilament.id, oFilament]))
const mCosts = new Map(aPrints.map((oPrint) => [oPrint.id, printCosts(oPrint, oData, mFilaments)]))
const TODAY = '2026-12-11'

describe('periodRange', () => {
  it('uses weeks for short periods and months for long ones', () => {
    expect(periodRange('30', TODAY)).toEqual({ sFrom: '2026-11-12', sTo: TODAY, sBucket: 'week' })
    expect(periodRange('year', TODAY)).toMatchObject({ sFrom: '2026-01-01', sBucket: 'month' })
    expect(periodRange('all', TODAY).sFrom).toBeNull()
  })
})

describe('periodStats', () => {
  const oAll = periodStats(oData, mCosts, mFilaments, 'all', TODAY)

  it('counts closed prints, success rate and lost cost', () => {
    expect(oAll.iClosed).toBe(3)
    expect(oAll.iOk).toBe(2)
    expect(oAll.fSuccessRate).toBeCloseTo(2 / 3, 6)
    expect(oAll.aFailures).toEqual([{ sCause: 'Atasco', iCount: 1, fLost: mCosts.get(aPrints[2].id)!.fTotal }])
    expect(oAll.aByStatus.map((oRow) => oRow.sLabel)).toEqual(['OK', 'Fallida', 'Pendiente'])
  })

  it('builds continuous monthly buckets from the first print', () => {
    expect(oAll.aBuckets.map((oBucket) => oBucket.sKey)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
    expect(oAll.aBuckets[1].fTotal).toBe(0)
    expect(oAll.aBuckets[4].iClosed).toBe(1)
  })

  it('splits grams by material and colour, prorating failed prints', () => {
    expect(oAll.aByMaterial.map((oRow) => [oRow.sMaterial, oRow.fGrams])).toEqual([
      ['PLA Basic', 140],
      ['PLA Silk+', 35],
    ])
    expect(oAll.aByMaterial[1]).toMatchObject({ iClosed: 2, iOk: 1 })
    expect(oAll.aByColor[0]).toMatchObject({ sColor: 'Negro', fGrams: 140 })
  })

  it('measures purge on multicolour prints and success by kind', () => {
    expect(oAll.fPurgeAvgPct).toBeCloseTo(10 / 60, 6)
    expect(oAll.aByKind).toEqual([
      { sKind: 'Un color', iClosed: 2, iOk: 1 },
      { sKind: 'Multicolor', iClosed: 1, iOk: 1 },
    ])
  })

  it('scopes to the period', () => {
    const oMonth = periodStats(oData, mCosts, mFilaments, '30', TODAY)
    expect(oMonth.iClosed).toBe(1)
    expect(oMonth.aBuckets[0].sKey).toBe('2026-11-09') // Monday of the week of 12 Nov
  })
})

describe('stockStats', () => {
  it('estimates days left at the recent pace', () => {
    const mStock = new Map(oData.filaments.map((oFilament) => [oFilament.id, spoolStock(oFilament, oData)]))
    const oStock = stockStats(oData, mStock, TODAY)
    const oBlackRow = oStock.aRows.find((oRow) => oRow.oFilament.id === 'black')!
    // 40 g in the last 90 days (the August print is older); the pending one does not count
    expect(oBlackRow.fDailyG).toBeCloseTo(40 / 90, 6)
    expect(oBlackRow.iDaysLeft).toBe(Math.floor(860 / (40 / 90)))
    expect(oStock.iUnopened).toBe(1)
    expect(oStock.aRows.at(-1)?.oFilament.id).toBe('spare')
  })
})

describe('shoppingStats', () => {
  it('compares real cost with the planned maximum', () => {
    expect(shoppingStats(oData)).toMatchObject({ fSpent: 12, fPendingMin: 30, fPendingMax: 40, fComparedActual: 12, fComparedMax: 15 })
  })
})
