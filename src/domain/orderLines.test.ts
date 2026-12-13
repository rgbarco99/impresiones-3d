import { describe, expect, it } from 'vitest'
import { isTracked, lineLabel, lineWork, orderChoices, orderFields, orderValue, saleWork, type WorkPiece } from './orderLines'
import { quoteStock } from './sales'
import type { Print, Quote, Sale, SaleLine } from './types'

const sNow = '2026-12-13T10:00:00Z'
const print = (sId: string, oFields: Partial<Print>): Print =>
  ({ id: sId, createdAt: sNow, updatedAt: sNow, title: sId, date: '2026-12-13', status: 'Pendiente', units: 1, minutes: 60, usage: [], ...oFields }) as Print
const piece = (sId: string, oFields: Partial<WorkPiece> = {}): WorkPiece => ({ id: sId, name: sId, units: 1, saleId: 's1', saleLine: 'l0', ...oFields })
const line = (oFields: Partial<SaleLine>): SaleLine => ({ id: 'l0', source: 'project', title: 'Planta', units: 1, price: 40, suggestedPrice: 40, unitCost: 10, handMinutes: 0, ...oFields })
const sale = (aLines: SaleLine[], oFields: Partial<Sale> = {}): Sale => ({ id: 's1', createdAt: sNow, updatedAt: sNow, orderId: 'o1', lines: aLines, ...oFields }) as Sale

/* Three plates of a piece: the parts hold no order, the piece does */
const plates = (sPiece: string, aStatus: Print['status'][]) => aStatus.map((sStatus, iPlate) => print(`${sPiece}-p${iPlate + 1}`, { projectId: sPiece, plateIndex: iPlate + 1, status: sStatus }))

describe('work behind an order line', () => {
  const oLine = line({ projectId: 'planta', units: 2, fromStock: 0 })
  it('counts the pieces made for the line: a piece is done when every plate has a correct print', () => {
    const oWork = lineWork(sale([oLine]), oLine, {
      projects: [piece('planta-1'), piece('planta-2')],
      prints: [...plates('planta-1', ['OK', 'OK', 'OK']), ...plates('planta-2', ['OK', 'Pendiente', 'Pendiente'])],
    })
    expect(oWork).toMatchObject({ iUnits: 2, iReady: 1, iMake: 2, oCurrent: { sId: 'planta-2', iDone: 1, iTotal: 3, bRunning: false } })
    expect(lineLabel(oWork)).toBe('1 de 2 listas · la siguiente: 1 de 3 placas')
  })
  it('a failed plate waits for its next attempt; a plate done twice counts once', () => {
    const oOne = line({ projectId: 'planta', fromStock: 0 })
    const aPrints = [...plates('planta-1', ['OK', 'Fallida']), print('retry', { projectId: 'planta-1', plateIndex: 2 }), print('again', { projectId: 'planta-1', plateIndex: 1, status: 'OK' })]
    expect(lineWork(sale([oOne]), oOne, { projects: [piece('planta-1')], prints: aPrints })).toMatchObject({ iReady: 0, oCurrent: { iDone: 1, iTotal: 2 } })
  })
  it('a failed attempt without a retry is no plate to make (split into others)', () => {
    const oOne = line({ projectId: 'planta', fromStock: 0 })
    const aPrints = plates('planta-1', ['OK', 'Fallida', 'Pendiente'])
    expect(lineWork(sale([oOne]), oOne, { projects: [piece('planta-1')], prints: aPrints })).toMatchObject({ oCurrent: { iDone: 1, iTotal: 2 } })
  })
  it('the parts never count for the order, only their piece', () => {
    const oOne = line({ projectId: 'planta', fromStock: 0 })
    const aParts = plates('planta-1', ['OK']).map((oPart) => ({ ...oPart, saleId: 's1', saleLine: 'l0' }))
    expect(lineWork(sale([oOne]), oOne, { projects: [piece('planta-1', { saleId: undefined, saleLine: undefined })], prints: aParts })).toMatchObject({ aItems: [], iReady: 0 })
  })
  it('units from stock are ready from the start; extra units of a piece are surplus', () => {
    const oSoporte = line({ title: 'Soporte', projectId: 'soporte', units: 3, fromStock: 1 })
    const oPiece = piece('soporte-2', { units: 4 })
    const oWork = lineWork(sale([oSoporte]), oSoporte, { projects: [oPiece], prints: plates('soporte-2', ['OK', 'Pendiente']) })
    expect(oWork).toMatchObject({ iReady: 1, iSurplus: 2, iSurplusReady: 0 })
    expect(lineWork(sale([oSoporte]), oSoporte, { projects: [oPiece], prints: plates('soporte-2', ['OK', 'OK']) })).toMatchObject({ iReady: 3, iSurplus: 2, iSurplusReady: 2 })
  })
  it('a single unit says how it goes', () => {
    const oOne = line({ projectId: 'planta', fromStock: 0 })
    expect(lineLabel(lineWork(sale([oOne]), oOne, { projects: [piece('planta-1')], prints: plates('planta-1', ['OK', 'En curso']) }))).toBe('En marcha · 1 de 2 placas')
    expect(lineLabel(lineWork(sale([oOne]), oOne, { projects: [piece('planta-1')], prints: plates('planta-1', ['OK', 'OK']) }))).toBe('Lista')
  })
  it('a single print made for the line counts on its own', () => {
    const oPrintLine = line({ source: 'print', printId: 'llavero', title: 'Llavero', units: 2, fromStock: 0 })
    const aPrints = [print('copy', { saleId: 's1', saleLine: 'l0', units: 2, status: 'En curso' })]
    const oWork = lineWork(sale([oPrintLine]), oPrintLine, { projects: [], prints: aPrints })
    expect(oWork).toMatchObject({ iMake: 2, iReady: 0, oCurrent: { bPiece: false, bRunning: true } })
    expect(lineLabel(oWork)).toBe('0 de 2 listas · imprimiéndose')
  })
  it('keeps two pieces of the same order apart by their line', () => {
    const oPlanta = line({ id: 'l0', projectId: 'planta', fromStock: 0 })
    const oBusto = line({ id: 'l1', projectId: 'busto', title: 'Busto', fromStock: 0 })
    const aWork = saleWork(sale([oPlanta, oBusto]), {
      projects: [piece('planta-1'), piece('busto-1', { saleLine: 'l1' })],
      prints: [...plates('planta-1', ['OK']), ...plates('busto-1', ['Pendiente'])],
    })
    expect(aWork.map((oWork) => [oWork.sTitle, oWork.iReady, oWork.aItems.map((oItem) => oItem.sId)])).toEqual([
      ['Planta', 1, ['planta-1']],
      ['Busto', 0, ['busto-1']],
    ])
  })
})

describe('lines accepted before fromStock', () => {
  it('what nothing was made for came from stock', () => {
    const oLine = line({ units: 2 })
    expect(lineWork(sale([oLine]), oLine, { projects: [], prints: [] })).toMatchObject({ iFromStock: 2, iReady: 2 })
    expect(lineWork(sale([oLine]), oLine, { projects: [piece('planta-1')], prints: [] })).toMatchObject({ iFromStock: 1, iReady: 1 })
  })
  it('an older sale with one line has no line on its piece', () => {
    const oLine = line({ fromStock: 0 })
    expect(lineWork(sale([oLine]), oLine, { projects: [piece('planta-1', { saleLine: undefined })], prints: [] }).aItems).toHaveLength(1)
  })
  it('sales from Ventas without an order or anything made for them have no work to show', () => {
    expect(saleWork({ ...sale([line({})]), orderId: undefined }, { projects: [], prints: [] })).toEqual([])
  })
})

describe('units ready for sale', () => {
  const oQuote = { id: 'q1', createdAt: '2026-12-01T00:00:00Z', source: 'project', projectId: 'soporte', forSale: 1 } as Quote
  const oOrderSale = sale([line({ title: 'Soporte', projectId: 'soporte', units: 3, fromStock: 1 })])
  const aProjects = [piece('soporte-2', { units: 4 })]
  it('an order takes what it uses from stock', () => {
    expect(quoteStock(oQuote, [oOrderSale], { projects: aProjects, prints: plates('soporte-2', ['Pendiente']) })).toBe(0)
  })
  it('the units a piece makes beyond the order become stock once made', () => {
    expect(quoteStock(oQuote, [oOrderSale], { projects: aProjects, prints: plates('soporte-2', ['OK']) })).toBe(2)
  })
  it('a sale from Ventas takes all its units, as before', () => {
    expect(quoteStock({ ...oQuote, forSale: 3 }, [sale([line({ projectId: 'soporte', units: 2 })], { orderId: undefined })])).toBe(1)
  })
})

describe('projects', () => {
  const aParts = [print('a', { projectId: 'busto' })]
  it('a piece is a project when marked or made for an order, or (before the mark) once started', () => {
    expect(isTracked({ id: 'busto' }, aParts)).toBe(false)
    expect(isTracked({ id: 'busto' }, [{ ...aParts[0], status: 'En curso' }])).toBe(true)
    expect(isTracked({ id: 'busto', saleId: 's1', tracked: false }, aParts)).toBe(true)
    expect(isTracked({ id: 'busto', tracked: true }, aParts)).toBe(true)
    expect(isTracked({ id: 'busto', tracked: false }, [{ ...aParts[0], status: 'OK' }])).toBe(false)
  })
})

describe('choosing the order of a piece', () => {
  const oData = {
    sales: [
      sale([line({ id: 'l0', title: 'Planta' }), line({ id: 'l1', title: 'Busto', units: 2 })], { id: 's1', status: 'Encargada', date: '2026-12-12', customerId: 'c1' }),
      sale([line({ id: 'l0' })], { id: 's2', status: 'Entregada', date: '2026-12-01', customerId: 'c1', orderId: undefined }),
      sale([line({ id: 'l0' })], { id: 's3', status: 'Encargada', date: '2026-12-13', customerId: 'c2', orderId: 'o3' }),
    ],
    orders: [
      { id: 'o1', number: 'P-AAAA' },
      { id: 'o3', number: 'P-BBBB' },
    ],
    customers: [
      { id: 'c1', name: 'Ivan Pérez' },
      { id: 'c2', name: 'Cucho' },
    ],
  }
  it('offers the open orders line by line, newest first, and none', () => {
    expect(orderChoices(oData).map((oChoice) => [oChoice.sValue, oChoice.sTitle])).toEqual([
      ['', 'Sin pedido'],
      ['s3|l0', 'P-BBBB · Cucho'],
      ['s1|l0', 'P-AAAA · Ivan · Planta'],
      ['s1|l1', 'P-AAAA · Ivan · Busto'],
    ])
  })
  it('keeps the current order even when it is no longer open', () => {
    expect(orderChoices(oData, { saleId: 's2', saleLine: 'l0' }).map((oChoice) => oChoice.sValue)).toContain('s2|l0')
  })
  it('stores both fields or neither', () => {
    expect(orderValue({ saleId: 's3' }, oData.sales)).toBe('s3|l0')
    expect(orderValue({}, oData.sales)).toBe('')
    expect(orderFields('s1|l1')).toEqual({ saleId: 's1', saleLine: 'l1' })
    expect(orderFields('')).toEqual({})
  })
})
