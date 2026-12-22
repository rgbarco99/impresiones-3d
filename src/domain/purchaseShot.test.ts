import { describe, expect, it } from 'vitest'
import { purchaseSum, readPurchaseShot } from './purchaseShot'

describe('readPurchaseShot', () => {
  it('reads a ticket with its units and its total', () => {
    const oShot = readPurchaseShot([
      'FERRETERIA LA LLAVE',
      'Fecha 22/12/2026  13:40',
      '2 x Tornillo M3x10 inox 1,80',
      'Boquilla 0.4 hardened 12,90 €',
      'Cinta Kapton 25 mm 4,55',
      'TOTAL 19,25',
      'Tarjeta 19,25',
      'Gracias por su visita',
    ])

    expect(oShot.aLines).toEqual([
      { sName: 'Tornillo M3x10 inox', fPrice: 1.8, iUnits: 2 },
      { sName: 'Boquilla 0.4 hardened', fPrice: 12.9, iUnits: 1 },
      { sName: 'Cinta Kapton 25 mm', fPrice: 4.55, iUnits: 1 },
    ])
    expect(oShot.fTotal).toBe(19.25)
    expect(purchaseSum(oShot.aLines)).toBe(19.25)
  })

  it('takes the line total of a basket, not the unit price', () => {
    const oShot = readPurchaseShot(['Filamento PLA Basic negro 1 kg  18,99 € x2  37,98 €', 'Subtotal del pedido 37,98 €'])
    expect(oShot.aLines).toEqual([{ sName: 'Filamento PLA Basic negro 1 kg', fPrice: 37.98, iUnits: 2 }])
  })

  it('reads units written behind the article', () => {
    const oShot = readPurchaseShot(['Placa PEI texturizada x2 29,90'])
    expect(oShot.aLines).toEqual([{ sName: 'Placa PEI texturizada', fPrice: 29.9, iUnits: 2 }])
  })

  it('throws away taxes, shipping and anything without an amount', () => {
    const oShot = readPurchaseShot(['Base imponible 15,91', 'IVA 21% 3,34', 'Gastos de envío 4,99', 'Boquilla de repuesto', 'Tubo PTFE 1 m 3,20'])
    expect(oShot.aLines).toEqual([{ sName: 'Tubo PTFE 1 m', fPrice: 3.2, iUnits: 1 }])
    expect(oShot.fTotal).toBeUndefined()
  })

  it('ignores a line that is only an amount or a symbol', () => {
    expect(readPurchaseShot(['12,90 €', '— 4,00', '0,00 Vale'])).toEqual({ aLines: [] })
  })

  it('reads amounts with a thousands separator and a leading euro sign', () => {
    const oShot = readPurchaseShot(['Impresora Bambu Lab X2D €1.299,00'])
    expect(oShot.aLines).toEqual([{ sName: 'Impresora Bambu Lab X2D', fPrice: 1299, iUnits: 1 }])
  })
})
