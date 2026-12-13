import { describe, expect, it } from 'vitest'
import { isTracked, lineLabel, lineWork, linePlan, saleWork } from './orderLines'
import { quoteStock } from './sales'
import type { Print, Quote, Sale, SaleLine } from './types'

const sNow = '2026-12-13T10:00:00Z'
const print = (sId: string, oFields: Partial<Print>): Print =>
  ({ id: sId, createdAt: sNow, updatedAt: sNow, title: sId, date: '2026-12-13', status: 'Pendiente', units: 1, minutes: 60, usage: [], saleId: 's1', ...oFields }) as Print
const line = (oFields: Partial<SaleLine>): SaleLine => ({ id: 'l0', source: 'project', title: 'Planta', units: 1, price: 40, suggestedPrice: 40, unitCost: 10, handMinutes: 0, ...oFields })
const sale = (aLines: SaleLine[], oFields: Partial<Sale> = {}): Sale => ({ id: 's1', createdAt: sNow, updatedAt: sNow, orderId: 'o1', lines: aLines, ...oFields }) as Sale

/* Two plants of three plates each, made for one line */
const plates = (sStatus: (iSet: number, iPlate: number) => Print['status']) =>
  [0, 1].flatMap((iSet) => [1, 2, 3].map((iPlate) => print(`set${iSet}-p${iPlate}`, { projectId: 'planta', plateIndex: iPlate, saleLine: 'l0', status: sStatus(iSet, iPlate) })))

describe('work behind an order line', () => {
  const oLine = line({ projectId: 'planta', units: 2, plan: { stock: 0, make: 2, perSet: 1 } })
  it('counts whole units: a set is done when every plate has one more correct print', () => {
    const oWork = lineWork(sale([oLine]), oLine, plates((iSet, iPlate) => (iSet === 0 || iPlate === 1 ? 'OK' : 'Pendiente')))
    expect(oWork).toMatchObject({ iUnits: 2, iReady: 1, iSets: 2, iSetsDone: 1, iPlates: 3, oCurrent: { iDone: 1, iTotal: 3, bRunning: false } })
    expect(lineLabel(oWork)).toBe('1 de 2 listas · la siguiente: 1 de 3 placas')
  })
  it('a plate done twice in one set does not finish another unit', () => {
    const aPrints = plates((_iSet, iPlate) => (iPlate === 1 ? 'OK' : 'Pendiente'))
    expect(lineWork(sale([oLine]), oLine, aPrints)).toMatchObject({ iReady: 0, iSetsDone: 0, oCurrent: { iDone: 1, iTotal: 3 } })
    expect(lineLabel(lineWork(sale([oLine]), oLine, aPrints))).toBe('0 de 2 listas · la primera: 1 de 3 placas')
  })
  it('a failed plate waits for its next attempt', () => {
    const aPrints = [...plates(() => 'OK').slice(0, 3), print('retry', { projectId: 'planta', plateIndex: 1, saleLine: 'l0', status: 'Fallida' })]
    const oOne = line({ projectId: 'planta', units: 1, plan: { stock: 0, make: 1, perSet: 1 } })
    expect(lineWork(sale([oOne]), oOne, aPrints)).toMatchObject({ iReady: 1, iSetsDone: 1 })
  })
  it('units from stock are ready from the start; extra units of a set are surplus', () => {
    const oSoporte = line({ title: 'Soporte', projectId: 'soporte', units: 3, plan: { stock: 1, make: 4, perSet: 4 } })
    const aPrints = [print('logos', { projectId: 'soporte', plateIndex: 1, saleLine: 'l0', status: 'OK' }), print('bases', { projectId: 'soporte', plateIndex: 2, saleLine: 'l0' })]
    expect(lineWork(sale([oSoporte]), oSoporte, aPrints)).toMatchObject({ iReady: 1, iSurplus: 2, iSurplusReady: 0 })
    const aDone = aPrints.map((oPrint) => ({ ...oPrint, status: 'OK' as const }))
    expect(lineWork(sale([oSoporte]), oSoporte, aDone)).toMatchObject({ iReady: 3, iSurplus: 2, iSurplusReady: 2 })
  })
  it('a single unit says how it goes', () => {
    const oOne = line({ projectId: 'planta', units: 1, plan: { stock: 0, make: 1, perSet: 1 } })
    const aPrints = [print('a', { projectId: 'planta', plateIndex: 1, saleLine: 'l0', status: 'OK' }), print('b', { projectId: 'planta', plateIndex: 2, saleLine: 'l0', status: 'En curso' })]
    expect(lineLabel(lineWork(sale([oOne]), oOne, aPrints))).toBe('En marcha · 1 de 2 placas')
  })
  it('keeps two pieces of the same order apart by their line', () => {
    const oPlanta = line({ id: 'l0', projectId: 'planta', units: 1, plan: { stock: 0, make: 1, perSet: 1 } })
    const oBusto = line({ id: 'l1', projectId: 'busto', title: 'Busto', units: 1, plan: { stock: 0, make: 1, perSet: 1 } })
    const aPrints = [print('a', { projectId: 'planta', plateIndex: 1, saleLine: 'l0', status: 'OK' }), print('b', { projectId: 'busto', plateIndex: 1, saleLine: 'l1' })]
    const aWork = saleWork(sale([oPlanta, oBusto]), aPrints)
    expect(aWork.map((oWork) => [oWork.sTitle, oWork.iReady, oWork.aPrints.map((oPrint) => oPrint.id)])).toEqual([
      ['Planta', 1, ['a']],
      ['Busto', 0, ['b']],
    ])
  })
})

describe('lines accepted before plans', () => {
  it('a new set of 4 for an order of 2 (madeToOrder)', () => {
    const oLine = line({ title: 'Soporte', units: 2, projectId: 'soporte' })
    const aPrints = [print('logos', { projectId: 'soporte', plateIndex: 2, units: 4 }), print('bases', { projectId: 'soporte', plateIndex: 1, units: 4 })]
    expect(linePlan(sale([oLine], { madeToOrder: [{ projectId: 'soporte', units: 4 }] }), oLine, aPrints)).toEqual({ stock: 0, make: 4, perSet: 4 })
  })
  it('the set the piece already had (linkedPrints)', () => {
    const oLine = line({ projectId: 'planta' })
    const aPrints = [print('a', { projectId: 'planta', plateIndex: 1 }), print('b', { projectId: 'planta', plateIndex: 2 })]
    expect(linePlan(sale([oLine], { linkedPrints: ['a', 'b'] }), oLine, aPrints)).toEqual({ stock: 0, make: 1, perSet: 1 })
  })
  it('nothing made for it: served from stock', () => {
    expect(linePlan(sale([line({ units: 2 })]), line({ units: 2 }), [])).toEqual({ stock: 2, make: 0, perSet: 1 })
  })
  it('sales from Ventas without an order or prints have no work to show', () => {
    expect(saleWork({ ...sale([line({})]), orderId: undefined }, [])).toEqual([])
  })
})

describe('units ready for sale', () => {
  const oQuote = { id: 'q1', createdAt: '2026-12-01T00:00:00Z', source: 'project', projectId: 'soporte', forSale: 1 } as Quote
  const oOrderSale = sale([line({ title: 'Soporte', projectId: 'soporte', units: 3, plan: { stock: 1, make: 4, perSet: 4 } })])
  const aPending = [print('logos', { projectId: 'soporte', plateIndex: 1, saleLine: 'l0' }), print('bases', { projectId: 'soporte', plateIndex: 2, saleLine: 'l0' })]
  it('an order takes what it uses from stock', () => {
    expect(quoteStock(oQuote, [oOrderSale], aPending)).toBe(0)
  })
  it('the units a set makes beyond the order become stock once made', () => {
    expect(quoteStock(oQuote, [oOrderSale], aPending.map((oPrint) => ({ ...oPrint, status: 'OK' as const })))).toBe(2)
  })
  it('a sale from Ventas takes all its units, as before', () => {
    expect(quoteStock({ ...oQuote, forSale: 3 }, [sale([line({ projectId: 'soporte', units: 2 })], { orderId: undefined })])).toBe(1)
  })
})

describe('projects', () => {
  const aParts = [print('a', { projectId: 'busto', saleId: undefined })]
  it('a piece is a project when marked, or (before the mark) once started or made for an order', () => {
    expect(isTracked({ id: 'busto' }, aParts)).toBe(false)
    expect(isTracked({ id: 'busto' }, [{ ...aParts[0], status: 'En curso' }])).toBe(true)
    expect(isTracked({ id: 'busto' }, [{ ...aParts[0], saleId: 's1' }])).toBe(true)
    expect(isTracked({ id: 'busto', tracked: true }, aParts)).toBe(true)
    expect(isTracked({ id: 'busto', tracked: false }, [{ ...aParts[0], status: 'OK' }])).toBe(false)
  })
})
