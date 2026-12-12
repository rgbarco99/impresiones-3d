import { describe, expect, it } from 'vitest'
import { saleFromOrder, whatsappNumber } from './orders'
import { DEFAULT_PRICING } from './pricing'
import { saleTotals } from './sales'
import type { PrintCosts } from './calc'
import type { GalleryEntry, Order, Print } from './types'

const oPrint: Print = { id: 'p1', createdAt: '', updatedAt: '', title: 'Llaveros', date: '2026-12-01', status: 'OK', units: 4, minutes: 60, usage: [] }
const mCosts = new Map<string, PrintCosts>([['p1', { fFilament: 2, fElectricity: 0.2, fAmortization: 0.6, fHours: 1, fGrams: 40, fTotal: 2.8 } as PrintCosts]])
const oEntry: GalleryEntry = { id: 'g1', createdAt: '', updatedAt: '', title: 'Llavero', printId: 'p1', photos: [], showPrintTime: false, published: true }
const oOrder: Order = {
  id: 'o1', createdAt: '2026-12-11T10:00:00Z', updatedAt: '', number: 'P-ABCDE', customerId: 'ana', name: 'Ana', phone: '600 11 22 33', delivery: 'envio', address: 'Calle Mayor 1',
  comment: 'En rojo', items: [{ itemId: 'g1', title: 'Llavero', qty: 2, unitPrice: 3 }], subtotal: 6, fee: 1.5, discountCode: 'AMIGOS', discountPct: 10, discount: 0.75, total: 6.75, status: 'Nuevo',
}
const oData = {
  gallery: [oEntry], prints: [oPrint], projects: [], quotes: [], sales: [],
  customers: [{ id: 'ana', createdAt: '', updatedAt: '', name: 'Ana', circle: 'friend' as const }],
}

describe('orders', () => {
  it('turns an order into a sale with the prices the customer saw', () => {
    const oSale = saleFromOrder(oOrder, oData, mCosts, DEFAULT_PRICING, 0)
    // Printed but nothing set aside for sale in a quote: to print
    expect(oSale).toMatchObject({ customerId: 'ana', circle: 'friend', status: 'Encargada', paid: false, orderFee: 1.5, discount: 0.75, discountCode: 'AMIGOS', orderId: 'o1', orderedAt: '2026-12-11', date: '2026-12-11' })
    expect(oSale.lines[0]).toMatchObject({ source: 'print', printId: 'p1', units: 2, price: 3 })
    expect(oSale.lines[0].unitCost).toBeCloseTo(0.7, 4) // 2,80 € over 4 units
    expect(saleTotals(oSale).fCharged).toBe(6.75)
    expect(oSale.notes).toContain('Calle Mayor 1')
  })
  it('is ready when the card quote set enough units aside, and to print otherwise', () => {
    const oQuote = { id: 'q1', createdAt: '2026-12-10T00:00:00Z', updatedAt: '', title: 'Llavero', date: '2026-12-10', source: 'print' as const, printId: 'p1', units: 1, handMinutes: 0, basis: { fFilament: 0.5, fElectricity: 0.05, fAmortization: 0.15, fMinutes: 15, fGrams: 10, bFailuresIncluded: false, bEstimated: false }, failureRate: 0, forSale: 3 }
    const oWithQuote = { ...oData, gallery: [{ ...oEntry, quoteId: 'q1' }], quotes: [oQuote] }
    expect(saleFromOrder(oOrder, oWithQuote, mCosts, DEFAULT_PRICING, 0).status).toBe('Lista')
    expect(saleFromOrder({ ...oOrder, items: [{ ...oOrder.items[0], qty: 5 }] }, oWithQuote, mCosts, DEFAULT_PRICING, 0).status).toBe('Encargada')
  })
  it('writes phone numbers for WhatsApp', () => {
    expect(whatsappNumber('600 11 22 33')).toBe('34600112233')
    expect(whatsappNumber('+34 600-11-22-33')).toBe('34600112233')
    expect(whatsappNumber('0044 7700 900123')).toBe('447700900123')
  })
})
