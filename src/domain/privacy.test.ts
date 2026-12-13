import { describe, expect, it } from 'vitest'
import { customerData, privacyBasic, privacyOwner, staleOrders } from './privacy'
import type { Customer, Order } from './types'

const order = (sId: string, oFields: Partial<Order>): Order =>
  ({ id: sId, createdAt: '2025-01-10T10:00:00Z', updatedAt: '2025-01-10T10:00:00Z', number: `P-${sId}`, customerId: 'ana', name: 'Ana', phone: '600 11 22 33', delivery: 'mano', items: [{ itemId: 'x', title: 'Llavero', qty: 2, unitPrice: 3 }], status: 'Aceptado', ...oFields }) as Order

describe('privacy', () => {
  it('names the owner only with name and e-mail', () => {
    expect(privacyOwner({ owner: ' Rubén ', ownerEmail: 'r@x.es' })).toEqual({ owner: 'Rubén', email: 'r@x.es' })
    expect(privacyOwner({ owner: 'Rubén' })).toBeNull()
    expect(privacyBasic({ owner: 'Rubén', email: 'r@x.es' }).map((oRow) => oRow.sLabel)).toEqual(['Responsable', 'Finalidad', 'Legitimación', 'Destinatarios', 'Derechos'])
  })
  it('finds closed orders past twelve months that still keep a phone or an address', () => {
    const aOrders = [
      order('old', { saleId: 's-old' }),
      order('recent', { saleId: 's-new' }),
      order('open', { saleId: 's-open' }),
      order('rejected', { status: 'Rechazado', updatedAt: '2025-02-01T00:00:00Z' }),
      order('clean', { saleId: 's-old', phone: '' }),
    ]
    const mClosed = new Map([
      ['s-old', '2025-03-01'],
      ['s-new', '2026-11-01'],
      ['s-open', undefined],
    ])
    expect(staleOrders(aOrders, mClosed, '2026-12-13T12:00:00Z').map((oOrder) => oOrder.id)).toEqual(['old', 'rejected'])
  })
  it('gathers what is kept about a customer', () => {
    const oAna = { id: 'ana', name: 'Ana', contact: '600', address: 'Calle 1' } as Customer
    expect(customerData(oAna, [order('a', {}), order('b', { customerId: 'otro' })])).toMatchObject({
      nombre: 'Ana',
      contacto: '600',
      direccion: 'Calle 1',
      pedidos: [{ numero: 'P-a', telefono: '600 11 22 33', piezas: ['2 × Llavero'] }],
    })
  })
})
