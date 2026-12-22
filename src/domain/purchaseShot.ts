/* Reads the text lines of a screenshot of a purchase and turns them into shopping
   list items: a ticket or an invoice (already bought) and the basket of a shop
   (still to buy). Everything here is pure: the OCR engine lives in lib/ocr.ts.

   A line is an article when it ends in an amount: «Boquilla 0.4 hardened 12,90 €».
   The amount is the LAST one of the line, because a basket often prints the unit
   price first and the line total after it. Headers, taxes and totals are thrown
   away by their own words, and the total is kept apart to be compared with the
   sum of the articles: OCR drops a line now and then, and that is how it shows. */

/** Lines that are never an article, however they end. */
const NOISE =
  /^(total|subtotal|base imponible|base|iva|i\.v\.a|impuestos?|cuota|importe|suma|a pagar|entrega|env[ií]o|gastos de env[ií]o|portes|descuento|cup[oó]n|ahorro|efectivo|tarjeta|cambio|devoluci[oó]n|propina|redondeo|n\.?º|num|factura|ticket|pedido|fecha|hora|cliente|caja|gracias|precio|cantidad|unidad|art[ií]culos?|producto|resumen|cesta|carrito|subtotal del pedido|total del pedido|m[ée]todo de pago|direcci[oó]n|entrega estimada|a[ñn]adir|eliminar|guardar para|comprar ahora|tramitar|finalizar|cambiar|cuenta|cesta de la compra)\b/i

/** An amount: 12,90 · 1.234,56 · €12.90 · 12.90 € */
const AMOUNT = /(?:€\s*)?(\d{1,3}(?:[.\s]\d{3})+|\d+)[.,](\d{2})(?!\d)(?:\s*€)?/g
/** Units in front of the article: «2 x Boquilla», «3× Tornillo» */
const UNITS_PREFIX = /^(\d{1,3})\s*[x×*]\s*/i
/** Units behind it, as a basket shows them: «Boquilla x2», «Cantidad: 2» */
const UNITS_SUFFIX = /\b(?:x|×|ud\.?|uds\.?|cantidad:?)\s*(\d{1,3})\b/i

export interface PurchaseLine {
  sName: string
  fPrice: number // what the line costs in all (units included, as the ticket prints it)
  iUnits: number
}

export interface PurchaseShot {
  aLines: PurchaseLine[]
  /** Total printed by the ticket or the basket, when it says one. */
  fTotal?: number
}

const toNumber = (sWhole: string, sCents: string): number => Number(`${sWhole.replace(/[.\s]/g, '')}.${sCents}`)

/** Last amount of a line, and where it starts. */
function lastAmount(sText: string): { fValue: number; iAt: number } | null {
  let oLast: RegExpExecArray | null = null
  AMOUNT.lastIndex = 0
  for (let oMatch = AMOUNT.exec(sText); oMatch; oMatch = AMOUNT.exec(sText)) oLast = oMatch
  return oLast ? { fValue: toNumber(oLast[1], oLast[2]), iAt: oLast.index } : null
}

/** What is left once the amount, the units and the stray symbols are taken out. */
function cleanName(sText: string): { sName: string; iUnits: number } {
  // A basket prints the unit price before the line total: it is not part of the name
  let sName = sText.replace(AMOUNT, ' ').replace(/[|·•:;>«»]+/g, ' ').replace(/€/g, ' ').replace(/\s{2,}/g, ' ').trim()
  let iUnits = 1
  const oPrefix = UNITS_PREFIX.exec(sName)
  if (oPrefix) {
    iUnits = Number(oPrefix[1])
    sName = sName.slice(oPrefix[0].length)
  } else {
    const oSuffix = UNITS_SUFFIX.exec(sName)
    if (oSuffix) {
      iUnits = Number(oSuffix[1])
      sName = (sName.slice(0, oSuffix.index) + sName.slice(oSuffix.index + oSuffix[0].length)).trim()
    }
  }
  return { sName: sName.replace(/[-–—,.\s]+$/, '').trim(), iUnits: iUnits > 0 ? iUnits : 1 }
}

/** At least three letters: «12,90» or «—» alone is not an article. */
const looksLikeName = (sName: string): boolean => (sName.match(/\p{L}/gu) ?? []).length >= 3

export function readPurchaseShot(aText: string[]): PurchaseShot {
  const aLines: PurchaseLine[] = []
  let fTotal: number | undefined

  for (const sRaw of aText) {
    const sText = sRaw.replace(/\s{2,}/g, ' ').trim()
    if (!sText) continue
    const oAmount = lastAmount(sText)
    const bNoise = NOISE.test(sText)
    // «Total 48,35»: kept apart, to be compared with the sum
    if (bNoise) {
      if (oAmount && /^total\b/i.test(sText) && fTotal === undefined) fTotal = oAmount.fValue
      continue
    }
    if (!oAmount || oAmount.fValue <= 0) continue
    const { sName, iUnits } = cleanName(sText.slice(0, oAmount.iAt))
    if (!looksLikeName(sName)) continue
    aLines.push({ sName, fPrice: oAmount.fValue, iUnits })
  }

  return { aLines, ...(fTotal !== undefined ? { fTotal } : {}) }
}

/** Sum of what was read, to set against the total the screenshot prints. */
export const purchaseSum = (aLines: PurchaseLine[]): number => Math.round(aLines.reduce((fSum, oLine) => fSum + oLine.fPrice, 0) * 100) / 100
