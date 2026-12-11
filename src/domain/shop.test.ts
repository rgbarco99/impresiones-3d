import { describe, expect, it } from 'vitest'
import { cartTotals, checkDiscount, checkOrder, customerOfCode, discountUses, formatCode, newCode, normalizeCode, type OrderContext, type ShopSnapshot } from './shop'
import type { Customer, DiscountCode, Order } from './types'

const customer = (sId: string, oFields: Partial<Customer> = {}): Customer => ({ id: sId, createdAt: '', updatedAt: '', name: sId, circle: 'friend', ...oFields })
const code = (oFields: Partial<DiscountCode>): DiscountCode => ({ id: 'd', createdAt: '', updatedAt: '', code: 'AMIGOS', pct: 50, maxUses: null, active: true, ...oFields })
const order = (oFields: Partial<Order>): Order => ({
  id: 'o', createdAt: '', updatedAt: '', number: 'P-1', customerId: 'ana', name: 'Ana', phone: '600', delivery: 'mano', items: [], subtotal: 0, fee: 0, discountPct: 0, discount: 0, total: 0, status: 'Nuevo', ...oFields,
})
const oSnapshot: ShopSnapshot = {
  generatedAt: '',
  items: { soporte: { title: 'Soporte', prices: { friend: 3.5, customer: 9 } }, gato: { title: 'Gato', prices: { customer: 20 } } },
  tiers: { friend: { fee: 1.5, minOrder: 0 }, customer: { fee: 6, minOrder: 10 } },
}
const aCustomers = [customer('ana', { invite: { code: 'ABCDEFGHJKMN', createdAt: '' } }), customer('luis', { circle: 'customer', invite: { code: 'ZZZZYYYYXXXX', createdAt: '', revoked: true } })]
const context = (oFields: Partial<OrderContext> = {}): OrderContext => ({ aCustomers, aDiscounts: [], aOrders: [], oSnapshot, sToday: '2026-12-11', sNow: 'now', sId: 'new', ...oFields })

describe('codes', () => {
  it('makes readable codes and accepts them typed loosely', () => {
    const sCode = newCode()
    expect(sCode).toMatch(/^[A-HJ-NP-Z2-9]{12}$/)
    expect(formatCode('abcdefghjkmn')).toBe('ABCD-EFGH-JKMN')
    expect(normalizeCode(' abcd-efgh jkmn ')).toBe('ABCDEFGHJKMN')
    expect(customerOfCode('abcd-efgh-jkmn', aCustomers)?.id).toBe('ana')
    expect(customerOfCode('ZZZZ-YYYY-XXXX', aCustomers)).toBeUndefined() // revoked
  })
})

describe('cartTotals', () => {
  it('adds the order fee once and raises it to the minimum order', () => {
    expect(cartTotals([{ qty: 2, unitPrice: 3.5 }], { fee: 1.5, minOrder: 0 })).toEqual({ iUnits: 2, fSubtotal: 7, fFee: 1.5, fTopUp: 0, fDiscount: 0, fTotal: 8.5 })
    expect(cartTotals([{ qty: 1, unitPrice: 2 }], { fee: 6, minOrder: 10 })).toMatchObject({ fFee: 8, fTopUp: 2, fTotal: 10 })
    expect(cartTotals([], { fee: 6, minOrder: 10 }).fTotal).toBe(0)
  })
  it('takes the discount off everything; 100 % is free', () => {
    expect(cartTotals([{ qty: 2, unitPrice: 3.5 }], { fee: 1.5, minOrder: 0 }, 10)).toMatchObject({ fDiscount: 0.85, fTotal: 7.65 })
    expect(cartTotals([{ qty: 2, unitPrice: 3.5 }], { fee: 1.5, minOrder: 0 }, 100).fTotal).toBe(0)
  })
})

describe('discount codes', () => {
  const aOrders = [order({ discountCode: 'UNA' }), order({ discountCode: 'una', status: 'Rechazado' })]
  it('counts uses, giving back the rejected ones', () => {
    expect(discountUses('UNA', aOrders)).toBe(1)
  })
  it('accepts valid codes and says why the rest are not', () => {
    expect(checkDiscount('amigos', [code({})], [], 'ana', '2026-12-11')).toMatchObject({ bOk: true, fPct: 50 })
    expect(checkDiscount('UNA', [code({ code: 'UNA', maxUses: 1 })], aOrders, 'ana', '2026-12-11').sReason).toBe('El código de descuento ya se ha usado.')
    expect(checkDiscount('UNA', [code({ code: 'UNA', maxUses: 2 })], aOrders, 'ana', '2026-12-11').bOk).toBe(true)
    expect(checkDiscount('AMIGOS', [code({ validUntil: '2026-12-01' })], [], 'ana', '2026-12-11').sReason).toBe('El código de descuento ha caducado.')
    expect(checkDiscount('AMIGOS', [code({ customerId: 'luis' })], [], 'ana', '2026-12-11').bOk).toBe(false)
    expect(checkDiscount('AMIGOS', [code({ active: false })], [], 'ana', '2026-12-11').bOk).toBe(false)
    expect(checkDiscount('OTRO', [code({})], [], 'ana', '2026-12-11').bOk).toBe(false)
  })
})

describe('checkOrder', () => {
  const oRequest = { code: 'abcd-efgh-jkmn', items: [{ id: 'soporte', qty: 2 }], name: ' Ana ', phone: '600 11 22 33', delivery: 'mano' as const, expectedTotal: 8.5 }

  it('builds the order with the prices of the customer tier', () => {
    const oCheck = checkOrder(oRequest, context())
    expect(oCheck.bOk).toBe(true)
    if (!oCheck.bOk) return
    expect(oCheck.oOrder).toMatchObject({ id: 'new', customerId: 'ana', name: 'Ana', subtotal: 7, fee: 1.5, total: 8.5, status: 'Nuevo', items: [{ itemId: 'soporte', title: 'Soporte', qty: 2, unitPrice: 3.5 }] })
    expect(oCheck.oOrder.number).toMatch(/^P-[A-Z2-9]{5}$/)
  })
  it('applies a discount code and records it', () => {
    const oCheck = checkOrder({ ...oRequest, discount: 'amigos', expectedTotal: 4.25 }, context({ aDiscounts: [code({})] }))
    expect(oCheck.bOk && oCheck.oOrder).toMatchObject({ discountCode: 'AMIGOS', discountPct: 50, discount: 4.25, total: 4.25 })
  })
  it('refuses what the customer cannot order or did not see', () => {
    const reason = (oCheck: ReturnType<typeof checkOrder>) => (oCheck.bOk ? '' : `${oCheck.iStatus} ${oCheck.sMessage}`)
    expect(reason(checkOrder({ ...oRequest, code: 'ZZZZYYYYXXXX' }, context()))).toMatch(/^403/)
    expect(reason(checkOrder({ ...oRequest, items: [{ id: 'gato', qty: 1 }] }, context()))).toMatch(/^409 Un producto/) // no price for her tier
    expect(reason(checkOrder({ ...oRequest, expectedTotal: 7 }, context()))).toMatch(/^409 Los precios/)
    expect(reason(checkOrder({ ...oRequest, phone: '12' }, context()))).toMatch(/^400/)
    expect(reason(checkOrder({ ...oRequest, delivery: 'envio' }, context()))).toMatch(/dirección/)
    expect(reason(checkOrder({ ...oRequest, items: [{ id: 'soporte', qty: 0 }] }, context()))).toMatch(/^400/)
    expect(reason(checkOrder({ ...oRequest, discount: 'NOPE' }, context()))).toMatch(/^409 Código/)
    expect(reason(checkOrder(oRequest, context({ oSnapshot: undefined })))).toMatch(/^503/)
  })
  it('merges repeated items', () => {
    const oCheck = checkOrder({ ...oRequest, items: [{ id: 'soporte', qty: 1 }, { id: 'soporte', qty: 1 }] }, context())
    expect(oCheck.bOk && oCheck.oOrder.items).toEqual([{ itemId: 'soporte', title: 'Soporte', qty: 2, unitPrice: 3.5 }])
  })
})
