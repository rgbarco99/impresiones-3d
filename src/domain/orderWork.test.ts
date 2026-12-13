import { describe, expect, it } from 'vitest'
import { lineWork } from './orderLines'
import { undoWork, workForOrder } from './orderWork'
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
    expect(oWork.aPrints[0]).toMatchObject({ title: 'Llavero Ghostface (x4)', status: 'Pendiente', units: 4, saleId: 's1', saleLine: 'l0', date: '2026-12-12' })
    expect(oWork.aPrints[0]).not.toHaveProperty('rates')
    expect(oWork.aPrints[0]).not.toHaveProperty('startedAt')
    expect(oWork.oSale.lines[0]).toMatchObject({ printId: oWork.aPrints[0].id, fromStock: 0 })
  })
  it('prints as many plates as the units need', () => {
    const oWork = workForOrder(order([{ itemId: 'g-llavero', title: 'Llavero', qty: 9, unitPrice: 3 }]), sale([{ printId: 'llavero', units: 9 }]), oData, '2026-12-12')
    expect(oWork.aPrints).toHaveLength(3)
    // 3 plates of 4 for 9: 3 more than ordered
    expect(lineWork(oWork.oSale, oWork.oSale.lines[0], { prints: oWork.aPrints, projects: [] })).toMatchObject({ iMake: 12, iSurplus: 3 })
  })
  it('takes what is ready and makes a new piece for the rest, line by line', () => {
    const oWork = workForOrder(
      order([
        { itemId: 'g-ready', title: 'Llavero', qty: 5, unitPrice: 3 },
        { itemId: 'g-busto', title: 'Busto', qty: 2, unitPrice: 20 },
      ]),
      sale([{ printId: 'llavero', units: 5 }, { source: 'project', projectId: 'busto', units: 2 }]),
      oData,
      '2026-12-12',
    )
    expect(oWork.oSale.lines.map((oLine) => oLine.fromStock)).toEqual([3, 0])
    // Two busts, each a piece of its own made for the line; its parts hold no order
    expect(oWork.aProjects.map((oPiece) => [oPiece.name, oPiece.units, oPiece.saleId, oPiece.saleLine, oPiece.tracked])).toEqual([
      ['Busto (1 de 2)', 1, 's1', 'l1', true],
      ['Busto (2 de 2)', 1, 's1', 'l1', true],
    ])
    expect(oWork.oSale.madePieces).toEqual(oWork.aProjects.map((oPiece) => oPiece.id))
    expect(oWork.aPrints.map((oPrint) => [oPrint.projectId ?? '', oPrint.title, oPrint.saleId ?? ''])).toEqual([
      ['', 'Llavero Ghostface (x4)', 's1'],
      [oWork.aProjects[0].id, 'Cabeza', ''],
      [oWork.aProjects[0].id, 'Cuerpo', ''],
      [oWork.aProjects[1].id, 'Cabeza', ''],
      [oWork.aProjects[1].id, 'Cuerpo', ''],
    ])
  })
  it('leaves the piece of the card as it was', () => {
    const oWork = workForOrder(order([{ itemId: 'g-busto', title: 'Busto', qty: 1, unitPrice: 20 }]), sale([{ source: 'project', projectId: 'busto' }]), oData, '2026-12-12')
    expect(oWork.aProjects).toHaveLength(1)
    expect(oWork.aProjects[0]).toMatchObject({ name: 'Busto', units: 1, saleId: 's1', saleLine: 'l0' })
    expect(oWork.aProjects[0].id).not.toBe('busto')
    expect(oWork.aPrints.map((oPrint) => [oPrint.title, oPrint.plateIndex, oPrint.status])).toEqual([
      ['Cabeza', 1, 'Pendiente'],
      ['Cuerpo', 2, 'Pendiente'],
    ])
  })
  it('creates nothing for the units ready in the quote', () => {
    const oWork = workForOrder(order([{ itemId: 'g-ready', title: 'Llavero', qty: 3, unitPrice: 3 }]), sale([{ printId: 'llavero', units: 3 }]), oData, '2026-12-12')
    expect(oWork.aPrints).toHaveLength(0)
    expect(oWork.aProjects).toHaveLength(0)
    expect(oWork.oSale.lines[0]).toMatchObject({ printId: 'llavero', fromStock: 3 })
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
  it('the order takes the piece itself; its parts stay as they are', () => {
    const oWork = workForOrder(plantOrder(1), sale([{ source: 'project', projectId: 'planta' }]), oPlantData, '2026-12-12')
    expect(oWork.aPrints).toEqual([])
    expect(oWork.aProjects).toHaveLength(1)
    expect(oWork.aProjects[0]).toMatchObject({ id: 'planta', saleId: 's1', saleLine: 'l0', tracked: true })
    expect(oWork.oSale.madePieces).toBeUndefined()
    // One plant: one of three plates done and one printing
    expect(lineWork(oWork.oSale, oWork.oSale.lines[0], { prints: aPlant, projects: oWork.aProjects })).toMatchObject({ iUnits: 1, iReady: 0, oCurrent: { iDone: 1, iTotal: 3, bRunning: true } })
  })
  it('makes a new piece for the units beyond the one being made', () => {
    const oWork = workForOrder(plantOrder(2), sale([{ source: 'project', projectId: 'planta' }]), oPlantData, '2026-12-12')
    expect(oWork.aProjects.map((oPiece) => oPiece.id === 'planta')).toEqual([true, false])
    expect(oWork.aPrints.filter((oPrint) => oPrint.projectId === oWork.aProjects[1].id)).toHaveLength(3)
    expect(oWork.oSale.madePieces).toEqual([oWork.aProjects[1].id])
  })
  it('leaves alone a piece already made for someone', () => {
    const oSold = { ...oPlantData, projects: [{ ...oPlant, saleId: 'other' }] }
    const oWork = workForOrder(plantOrder(1), sale([{ source: 'project', projectId: 'planta' }]), oSold, '2026-12-12')
    expect(oWork.aProjects.map((oPiece) => oPiece.id === 'planta')).toEqual([false])
  })
  it('takes a pending print for its order', () => {
    const oPending = { ...oData, prints: [makePrint({ id: 'llavero', title: 'Llavero', units: 4, status: 'Pendiente' })] }
    const oWork = workForOrder(order([{ itemId: 'g-llavero', title: 'Llavero', qty: 2, unitPrice: 3 }]), sale([{ printId: 'llavero', units: 2 }]), oPending, '2026-12-12')
    expect(oWork.aPrints.map((oPrint) => [oPrint.id, oPrint.saleId])).toEqual([['llavero', 's1']])
    expect(oWork.oSale.lines[0].printId).toBe('llavero')
  })
})

describe('deleting the sale of an order', () => {
  it('removes new pieces with nothing printed and frees the rest', () => {
    const oWork = workForOrder(
      order([{ itemId: 'g-busto', title: 'Busto', qty: 2, unitPrice: 20 }]),
      sale([{ source: 'project', projectId: 'busto', units: 2 }]),
      oData,
      '2026-12-12',
    )
    const [oFirst, oSecond] = oWork.aProjects
    const aPrints = oWork.aPrints.map((oPrint) => (oPrint.projectId === oFirst.id ? { ...oPrint, status: 'OK' as const } : oPrint))
    const oUndo = undoWork(oWork.oSale, { prints: aPrints, projects: oWork.aProjects })
    expect(oUndo.aRemoveProjects).toEqual([oSecond.id])
    expect(oUndo.aRemovePrints).toEqual(aPrints.filter((oPrint) => oPrint.projectId === oSecond.id).map((oPrint) => oPrint.id))
    expect(oUndo.aProjects.map((oPiece) => [oPiece.id, oPiece.saleId])).toEqual([[oFirst.id, undefined]])
  })
  it('a piece the order took stays, without the order', () => {
    const oPiece = { id: 'planta', createdAt: sNow, updatedAt: sNow, name: 'Planta', units: 1, saleId: 's1', saleLine: 'l0', tracked: true } as Project
    const oUndo = undoWork({ id: 's1' }, { prints: [], projects: [oPiece] })
    expect(oUndo.aRemoveProjects).toEqual([])
    expect(oUndo.aProjects[0]).not.toHaveProperty('saleId')
    expect(oUndo.aProjects[0]).toMatchObject({ tracked: true })
  })
})
