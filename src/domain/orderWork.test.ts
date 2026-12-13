import { describe, expect, it } from 'vitest'
import { lineWork } from './orderLines'
import { workForOrder } from './orderWork'
import type { GalleryEntry, Order, Print, Project, Quote, Sale } from './types'

const sNow = '2026-12-12T10:00:00Z'
const makePrint = (oFields: Partial<Print>): Print =>
  ({ id: 'p', createdAt: sNow, updatedAt: sNow, title: 'x', date: '2026-12-01', status: 'OK', units: 1, minutes: 30, usage: [{ filamentId: 'negro', grams: 12 }], ...oFields }) as Print
const card = (sId: string, oFields: Partial<GalleryEntry>): GalleryEntry => ({ id: sId, createdAt: sNow, updatedAt: sNow, title: sId, photos: [], showPrintTime: false, published: true, ...oFields })
const order = (aItems: Order['items']): Order => ({ id: 'o1', createdAt: sNow, updatedAt: sNow, number: 'P-ABCDE', items: aItems }) as Order
const sale = (aLines: Partial<Sale['lines'][number]>[]): Sale =>
  ({ id: 's1', createdAt: sNow, updatedAt: sNow, lines: aLines.map((oLine, iIndex) => ({ id: `l${iIndex}`, source: 'print', title: 'x', units: 1, price: 5, suggestedPrice: 5, unitCost: 1, handMinutes: 0, ...oLine })) }) as Sale

const aPrints = [
  makePrint({ id: 'llavero', title: 'Llavero Ghostface (x4)', units: 4, rates: { kwhPrice: 0.156 } as never, startedAt: sNow }),
  makePrint({ id: 'cabeza', title: 'Cabeza', projectId: 'busto', plateIndex: 1, createdAt: '2026-12-01T00:00:00Z' }),
  makePrint({ id: 'cuerpo-1', title: 'Cuerpo', projectId: 'busto', plateIndex: 2, status: 'Fallida', createdAt: '2026-12-01T00:00:00Z' }),
  makePrint({ id: 'cuerpo-2', title: 'Cuerpo', projectId: 'busto', plateIndex: 2, createdAt: '2026-12-02T00:00:00Z' }),
]
const oBusto = { id: 'busto', createdAt: sNow, updatedAt: sNow, name: 'Busto', units: 1 } as Project
const oData = {
  prints: aPrints,
  projects: [oBusto],
  gallery: [card('g-llavero', { printId: 'llavero' }), card('g-busto', { projectId: 'busto' }), card('g-ready', { printId: 'llavero', quoteId: 'q1' })],
  quotes: [{ id: 'q1', createdAt: sNow, source: 'print', printId: 'llavero', forSale: 3 } as Quote],
  sales: [] as Sale[],
}

describe('work for an order made to order', () => {
  it('copies the print as pending for the sale, and the sale counts against the new print', () => {
    const oWork = workForOrder(order([{ itemId: 'g-llavero', title: 'Llavero', qty: 2, unitPrice: 3 }]), sale([{ printId: 'llavero', units: 2 }]), oData, '2026-12-12')
    expect(oWork.aPrints).toHaveLength(1)
    expect(oWork.aPrints[0]).toMatchObject({ title: 'Llavero Ghostface (x4)', status: 'Pendiente', units: 4, saleId: 's1', date: '2026-12-12', notes: 'Para el pedido P-ABCDE' })
    expect(oWork.aPrints[0]).not.toHaveProperty('rates')
    expect(oWork.aPrints[0]).not.toHaveProperty('startedAt')
    expect(oWork.oSale.lines[0].printId).toBe(oWork.aPrints[0].id)
  })
  it('prints as many plates as the units need', () => {
    const oWork = workForOrder(order([{ itemId: 'g-llavero', title: 'Llavero', qty: 9, unitPrice: 3 }]), sale([{ printId: 'llavero', units: 9 }]), oData, '2026-12-12')
    expect(oWork.aPrints).toHaveLength(3)
    // 3 plates of 4 for 9: 3 more than ordered
    expect(oWork.oSale.lines[0].plan).toEqual({ stock: 0, make: 12, perSet: 4 })
  })
  it('takes what is ready and makes the rest, line by line', () => {
    const oWork = workForOrder(
      order([
        { itemId: 'g-ready', title: 'Llavero', qty: 5, unitPrice: 3 },
        { itemId: 'g-busto', title: 'Busto', qty: 2, unitPrice: 20 },
      ]),
      sale([{ printId: 'llavero', units: 5 }, { source: 'project', projectId: 'busto', units: 2 }]),
      oData,
      '2026-12-12',
    )
    expect(oWork.oSale.lines.map((oLine) => oLine.plan)).toEqual([
      { stock: 3, make: 4, perSet: 4 },
      { stock: 0, make: 2, perSet: 1 },
    ])
    expect(oWork.aPrints.map((oPrint) => [oPrint.saleLine, oPrint.projectId ?? '', oPrint.title])).toEqual([
      ['l0', '', 'Llavero Ghostface (x4)'],
      ['l1', 'busto', 'Cabeza'],
      ['l1', 'busto', 'Cuerpo'],
      ['l1', 'busto', 'Cabeza'],
      ['l1', 'busto', 'Cuerpo'],
    ])
  })
  it('makes a new set of parts for a piece and adds its complete units', () => {
    const oWork = workForOrder(order([{ itemId: 'g-busto', title: 'Busto', qty: 1, unitPrice: 20 }]), sale([{ source: 'project', projectId: 'busto' }]), oData, '2026-12-12')
    expect(oWork.aPrints.map((oPrint) => [oPrint.title, oPrint.plateIndex, oPrint.projectId])).toEqual([
      ['Cabeza', 1, 'busto'],
      ['Cuerpo', 2, 'busto'],
    ])
    expect(oWork.aProjects).toEqual([{ ...oBusto, units: 2, tracked: true }])
    expect(oWork.oSale.madeToOrder).toEqual([{ projectId: 'busto', units: 1 }])
    expect(oWork.oSale.lines[0].plan).toEqual({ stock: 0, make: 1, perSet: 1 })
    expect(oWork.aPrints.every((oPrint) => oPrint.saleLine === 'l0')).toBe(true)
  })
  it('creates nothing for the units ready in the quote', () => {
    const oWork = workForOrder(order([{ itemId: 'g-ready', title: 'Llavero', qty: 3, unitPrice: 3 }]), sale([{ printId: 'llavero', units: 3 }]), oData, '2026-12-12')
    expect(oWork.aPrints).toHaveLength(0)
    expect(oWork.oSale.lines[0].printId).toBe('llavero')
    expect(oWork.oSale.lines[0].plan).toEqual({ stock: 3, make: 0, perSet: 1 })
  })
})

describe('a piece being made when its order arrives', () => {
  const aPlant = [
    makePrint({ id: 'cabeza', title: 'Cabeza', projectId: 'planta', plateIndex: 1 }),
    makePrint({ id: 'hojas-fallo', title: 'Hojas', projectId: 'planta', plateIndex: 2, status: 'Fallida' }),
    makePrint({ id: 'hojas', title: 'Hojas', projectId: 'planta', plateIndex: 2, status: 'En curso' }),
    makePrint({ id: 'maceta', title: 'Maceta', projectId: 'planta', plateIndex: 3, status: 'Pendiente' }),
  ]
  const oPlant = { id: 'planta', createdAt: sNow, updatedAt: sNow, name: 'Planta', units: 1 } as Project
  const oPlantData = { ...oData, prints: aPlant, projects: [oPlant], gallery: [card('g-planta', { projectId: 'planta', published: false, privateCode: 'ABCDEFGH' })] }
  const plantOrder = (iQty: number) => order([{ itemId: 'g-planta', title: 'Planta', qty: iQty, unitPrice: 40 }])
  it('takes its parts for the order instead of printing another set', () => {
    const oWork = workForOrder(plantOrder(1), sale([{ source: 'project', projectId: 'planta' }]), oPlantData, '2026-12-12')
    expect(oWork.aPrints.map((oPrint) => [oPrint.id, oPrint.saleId])).toEqual([
      ['cabeza', 's1'],
      ['hojas', 's1'],
      ['maceta', 's1'],
    ])
    expect(oWork.aProjects).toEqual([{ ...oPlant, tracked: true }])
    expect(oWork.oSale.linkedPrints).toEqual(['cabeza', 'hojas', 'maceta'])
    expect(oWork.oSale.lines[0].plan).toEqual({ stock: 0, make: 1, perSet: 1 })
    expect(oWork.oSale.madeToOrder).toBeUndefined()
    // One plant: the parts it already had, one of three done and one printing
    expect(lineWork(oWork.oSale, oWork.oSale.lines[0], oWork.aPrints)).toMatchObject({ iUnits: 1, iReady: 0, oCurrent: { iDone: 1, iTotal: 3, bRunning: true } })
  })
  it('adds a new set for the units beyond the piece being made', () => {
    const oWork = workForOrder(plantOrder(2), sale([{ source: 'project', projectId: 'planta' }]), oPlantData, '2026-12-12')
    expect(oWork.aPrints.filter((oPrint) => oPrint.status === 'Pendiente' && !aPlant.some((oOld) => oOld.id === oPrint.id))).toHaveLength(3)
    expect(oWork.oSale.madeToOrder).toEqual([{ projectId: 'planta', units: 1 }])
  })
  it('leaves alone a piece already sold to someone', () => {
    const oSold = { ...oPlantData, prints: aPlant.map((oPrint) => (oPrint.id === 'cabeza' ? { ...oPrint, saleId: 'other' } : oPrint)) }
    expect(workForOrder(plantOrder(1), sale([{ source: 'project', projectId: 'planta' }]), oSold, '2026-12-12').oSale.linkedPrints).toBeUndefined()
  })
  it('takes a pending print for its order', () => {
    const oPending = { ...oData, prints: [makePrint({ id: 'llavero', title: 'Llavero', units: 4, status: 'Pendiente' })] }
    const oWork = workForOrder(order([{ itemId: 'g-llavero', title: 'Llavero', qty: 2, unitPrice: 3 }]), sale([{ printId: 'llavero', units: 2 }]), oPending, '2026-12-12')
    expect(oWork.aPrints.map((oPrint) => [oPrint.id, oPrint.saleId])).toEqual([['llavero', 's1']])
    expect(oWork.oSale.lines[0].printId).toBe('llavero')
  })
})
