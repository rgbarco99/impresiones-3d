import { describe, expect, it } from 'vitest'
import { cartTotals, checkDiscount, checkOrder, checkRequest, customerOfCode, customerOrders, discountUses, formatCode, newCode, normalizeCode, normalizeLink, phoneOnFile, savedDetails, type OrderContext, type ShopSnapshot } from './shop'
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
  it('takes the saved phone and address when the form leaves them empty, and never replaces typed ones', () => {
    const aSaved = [customer('ana', { invite: { code: 'ABCDEFGHJKMN', createdAt: '' }, contact: '611 22 33 44', address: ' Calle Mayor 1, Madrid ' })]
    const oCheck = checkOrder({ ...oRequest, phone: '', delivery: 'envio', address: '' }, context({ aCustomers: aSaved }))
    expect(oCheck.bOk && oCheck.oOrder).toMatchObject({ phone: '611 22 33 44', address: 'Calle Mayor 1, Madrid' })
    const oTyped = checkOrder({ ...oRequest, delivery: 'envio', address: 'Otra calle 2' }, context({ aCustomers: aSaved }))
    expect(oTyped.bOk && oTyped.oOrder).toMatchObject({ phone: '600 11 22 33', address: 'Otra calle 2' })
    expect(checkOrder({ ...oRequest, phone: '' }, context())).toMatchObject({ bOk: false, sMessage: 'Falta el teléfono.' })
    // A typed number that is too short is an error, not a reason to use the saved one
    expect(checkOrder({ ...oRequest, phone: '12' }, context({ aCustomers: aSaved }))).toMatchObject({ bOk: false, sMessage: 'El teléfono no parece correcto.' })
  })
  it('merges repeated items', () => {
    const oCheck = checkOrder({ ...oRequest, items: [{ id: 'soporte', qty: 1 }, { id: 'soporte', qty: 1 }] }, context())
    expect(oCheck.bOk && oCheck.oOrder.items).toEqual([{ itemId: 'soporte', title: 'Soporte', qty: 2, unitPrice: 3.5 }])
  })
})

describe('saved phone and address', () => {
  it('reads a phone only when the record holds one', () => {
    expect(phoneOnFile({ contact: ' +34 611-22-33-44 ' })).toBe('+34 611-22-33-44')
    expect(phoneOnFile({ contact: '(91) 123 45 67' })).toBe('(91) 123 45 67')
    expect(phoneOnFile({ contact: 'ruben123456@correo.es' })).toBe('')
    expect(phoneOnFile({ contact: '@prisma' })).toBe('')
    expect(phoneOnFile({ contact: '12 34' })).toBe('')
    expect(phoneOnFile({})).toBe('')
  })
  it('tells the shop only the last two digits and whether there is an address', () => {
    expect(savedDetails({ contact: '611 22 33 44', address: 'Calle Mayor 1' })).toEqual({ phoneEnd: '44', address: true })
    expect(savedDetails({ contact: '@prisma', address: '  ' })).toEqual({})
  })
})

describe('requests («Solicitar pieza»)', () => {
  it('accepts a link without scheme and refuses what is not a web address', () => {
    expect(normalizeLink('makerworld.com/es/models/525704')).toBe('https://makerworld.com/es/models/525704')
    expect(normalizeLink('  https://www.printables.com/model/1-x ')).toBe('https://www.printables.com/model/1-x')
    expect(normalizeLink('una planta piraña')).toBeNull()
    expect(normalizeLink('')).toBeNull()
  })
  it('needs a valid invitation and a link or a text, and files it without prices', () => {
    const oContext = { aCustomers: [customer('ana', { invite: { code: 'ABCDEFGHJKMN', createdAt: '' }, contact: '600 11 22 33' })], sNow: 'now', sId: 'r1' }
    expect(checkRequest({ code: 'abcd-efgh-jkmn' }, oContext)).toMatchObject({ bOk: false, iStatus: 400 })
    expect(checkRequest({ code: 'NOPE', text: 'algo' }, oContext)).toMatchObject({ bOk: false, iStatus: 403 })
    expect(checkRequest({ code: 'abcd-efgh-jkmn', link: 'nada' }, oContext)).toMatchObject({ bOk: false, sMessage: 'El enlace no parece una dirección web.' })
    const oCheck = checkRequest({ code: 'abcd-efgh-jkmn', text: '  Un soporte en rosa  ' }, oContext)
    expect(oCheck.bOk && oCheck.oOrder).toMatchObject({ kind: 'request', comment: 'Un soporte en rosa', items: [], total: 0, status: 'Nuevo', name: 'ana', phone: '600 11 22 33' })
    expect(oCheck.bOk && oCheck.oOrder.number).toMatch(/^S-[A-Z0-9]{5}$/)
  })
  it('asks for a commission of the catalogue with its piece, units and details', () => {
    const oContext = { aCustomers, oSnapshot, sNow: 'now', sId: 'r2' }
    const oCheck = checkRequest({ code: 'abcd-efgh-jkmn', itemId: 'soporte', qty: 2, name: 'Ana', phone: '600 11 22 33', text: 'En rosa' }, oContext)
    expect(oCheck.bOk && oCheck.oOrder).toMatchObject({
      kind: 'request',
      name: 'Ana',
      phone: '600 11 22 33',
      comment: 'En rosa',
      items: [{ itemId: 'soporte', title: 'Soporte', qty: 2, unitPrice: 3.5 }],
      subtotal: 7,
      fee: 0,
      total: 7,
      status: 'Nuevo',
    })
    // The piece and the details are checked, and a commission for someone else is refused
    expect(checkRequest({ code: 'abcd-efgh-jkmn', itemId: 'nada', name: 'Ana', phone: '600112233' }, oContext)).toMatchObject({ bOk: false, iStatus: 409 })
    expect(checkRequest({ code: 'abcd-efgh-jkmn', itemId: 'soporte', qty: 0, name: 'Ana', phone: '600112233' }, oContext)).toMatchObject({ bOk: false, iStatus: 400 })
    expect(checkRequest({ code: 'abcd-efgh-jkmn', itemId: 'soporte', name: 'Ana', phone: '12' }, oContext)).toMatchObject({ bOk: false, sMessage: 'El teléfono no parece correcto.' })
    const oOnlyLuis = { ...oSnapshot, items: { ...oSnapshot.items, planta: { title: 'Planta', prices: { friend: 40 }, only: 'luis' } } }
    expect(checkRequest({ code: 'abcd-efgh-jkmn', itemId: 'planta', name: 'Ana', phone: '600112233' }, { ...oContext, oSnapshot: oOnlyLuis })).toMatchObject({ bOk: false, iStatus: 403 })
  })
  it('shows a commission request in «Tus pedidos» with its piece and what it would cost', () => {
    const aMine = customerOrders('ABCDEFGHJKMN', aCustomers, [
      order({ id: 'D', number: 'S-D', kind: 'request', status: 'Nuevo', items: [{ itemId: 'soporte', title: 'Soporte', qty: 2, unitPrice: 3.5 }], subtotal: 7, total: 7 }),
    ], [])!
    expect(aMine[0]).toMatchObject({ kind: 'request', state: 'received', total: 7, items: [{ itemId: 'soporte', title: 'Soporte', qty: 2 }] })
  })
  it('shows in «Tus pedidos» as received, answered with the code, or rejected with the reason', () => {
    const request = (sId: string, oFields: Partial<Order>) => order({ id: sId, number: `S-${sId}`, kind: 'request', items: [], total: 0, link: 'https://x.test/p', comment: 'Pieza', ...oFields })
    const aMine = customerOrders('ABCDEFGHJKMN', aCustomers, [
      request('A', { createdAt: '2026-12-01', status: 'Nuevo', reply: 'borrador' }),
      request('B', { createdAt: '2026-12-02', status: 'Aceptado', reply: 'Hecho', answerCode: 'ABCDEFGH' }),
      request('C', { createdAt: '2026-12-03', status: 'Rechazado', reply: 'No' }),
    ], [])!
    expect(aMine.map((oMine) => [oMine.number, oMine.state, oMine.reply, oMine.code])).toEqual([
      ['S-C', 'rejected', 'No', undefined],
      ['S-B', 'answered', 'Hecho', 'ABCDEFGH'],
      ['S-A', 'received', undefined, undefined],
    ])
    expect(aMine[0]).toMatchObject({ kind: 'request', link: 'https://x.test/p', text: 'Pieza', items: [] })
  })
})

describe('commissions for one person', () => {
  it('take the order only from that customer', () => {
    const oPrivate: ShopSnapshot = { ...oSnapshot, items: { ...oSnapshot.items, planta: { title: 'Planta', prices: { friend: 40 }, only: 'luis' } } }
    const oRequest = { code: 'abcd-efgh-jkmn', items: [{ id: 'planta', qty: 1 }], name: 'Ana', phone: '600112233', delivery: 'mano' as const }
    expect(checkOrder(oRequest, context({ oSnapshot: oPrivate }))).toMatchObject({ bOk: false, iStatus: 403, sMessage: '«Planta» es un encargo para otra persona.' })
    const oForAna: ShopSnapshot = { ...oPrivate, items: { ...oPrivate.items, planta: { ...oPrivate.items.planta!, only: 'ana' } } }
    expect(checkOrder(oRequest, context({ oSnapshot: oForAna })).bOk).toBe(true)
  })
})
