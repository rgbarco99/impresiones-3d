/* Reads a screenshot of a slice result and returns time and grams per filament.

   Two layouts are understood:
   - Bambu Studio, «Resultado del corte»: a table with Modelo, Soporte, Expulsado,
     Torre and Total per filament (metres and grams on two lines), a coloured
     square per filament and «Tiempo Total: 6h38m».
   - Bambu Handy, «Detalles de impresión»: start and end, «Filamentos 74g» and one
     chip per filament («PLA | 67g» over its AMS slot, «A3», in the spool colour).

   The text comes from an OCR engine passed in (tesseract in the browser, the same
   in tests); colours come from the pixels. OCR of small UI text loses commas and
   reads «g» as «9», so grams are parsed knowing their format and the Studio table
   is squared with its own row and column totals. Everything here is pure. */

import type { PrintStatus } from '../domain/types'

export interface Raster {
  data: Uint8ClampedArray | Uint8Array // RGBA
  width: number
  height: number
}

export interface OcrWord {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface OcrLine extends OcrWord {
  words: OcrWord[]
}

export interface OcrEngine {
  /** Lines with word boxes of a prepared (binarized) image, in its own pixels. */
  lines(oImage: Raster): Promise<OcrLine[]>
  /** Text of a single line, optionally limited to some characters. */
  line(oImage: Raster, sWhitelist?: string): Promise<string>
}

export interface ShotFilament {
  grams: number // everything this filament used (model, support and purge)
  modelG?: number // model + support (Studio)
  purgeG?: number // flushed + prime tower (Studio)
  colorHex?: string
  slot?: string // AMS slot as Handy shows it: A1…A4, Ext
  material?: string // PLA, PETG… (Handy)
  label?: string // filament number in the Studio table
}

export interface SliceShot {
  kind: 'studio' | 'handy'
  minutes?: number
  filaments: ShotFilament[]
  modelG?: number
  purgeG?: number
  title?: string
  startedAt?: string // local ISO date-time
  endedAt?: string
  status?: PrintStatus
  warnings: string[]
}

export const OCR_SCALE = 3

/* ── Pixels ─────────────────────────────────────────────────────────── */

/** Luminance of the image enlarged iScale times (bilinear). */
function enlargedLuminance(oSource: Raster, iScale: number): { aBig: Float32Array; iBigWidth: number; iBigHeight: number } {
  const { width: iWidth, height: iHeight, data: aData } = oSource
  const aLum = new Float32Array(iWidth * iHeight)
  for (let iPixel = 0; iPixel < aLum.length; iPixel++) {
    const iOffset = iPixel * 4
    aLum[iPixel] = 0.299 * aData[iOffset] + 0.587 * aData[iOffset + 1] + 0.114 * aData[iOffset + 2]
  }
  const iBigWidth = iWidth * iScale
  const iBigHeight = iHeight * iScale
  const aBig = new Float32Array(iBigWidth * iBigHeight)
  for (let iY = 0; iY < iBigHeight; iY++) {
    const fY = Math.min(iHeight - 1, Math.max(0, (iY + 0.5) / iScale - 0.5))
    const iY0 = Math.floor(fY)
    const iY1 = Math.min(iHeight - 1, iY0 + 1)
    const fTy = fY - iY0
    for (let iX = 0; iX < iBigWidth; iX++) {
      const fX = Math.min(iWidth - 1, Math.max(0, (iX + 0.5) / iScale - 0.5))
      const iX0 = Math.floor(fX)
      const iX1 = Math.min(iWidth - 1, iX0 + 1)
      const fTx = fX - iX0
      const fTop = aLum[iY0 * iWidth + iX0] * (1 - fTx) + aLum[iY0 * iWidth + iX1] * fTx
      const fBottom = aLum[iY1 * iWidth + iX0] * (1 - fTx) + aLum[iY1 * iWidth + iX1] * fTx
      aBig[iY * iBigWidth + iX] = fTop * (1 - fTy) + fBottom * fTy
    }
  }
  return { aBig, iBigWidth, iBigHeight }
}

/**
 * Black text on white for OCR, whatever the theme: the image is enlarged
 * (bilinear) and each pixel is text when it stands out from its surroundings,
 * lighter or darker. Light text on dark panels and dark text on coloured chips
 * come out the same.
 */
export function binarize(oSource: Raster, iScale = OCR_SCALE, iRadius = 15, fThreshold = 38): Raster {
  const { aBig, iBigWidth, iBigHeight } = enlargedLuminance(oSource, iScale)
  // Integral image for the local mean
  const iStride = iBigWidth + 1
  const aSum = new Float64Array(iStride * (iBigHeight + 1))
  for (let iY = 0; iY < iBigHeight; iY++) {
    let fRow = 0
    for (let iX = 0; iX < iBigWidth; iX++) {
      fRow += aBig[iY * iBigWidth + iX]
      aSum[(iY + 1) * iStride + iX + 1] = aSum[iY * iStride + iX + 1] + fRow
    }
  }
  const iReach = iRadius * iScale
  const aOut = new Uint8ClampedArray(iBigWidth * iBigHeight * 4)
  for (let iY = 0; iY < iBigHeight; iY++) {
    const iTop = Math.max(0, iY - iReach)
    const iBottom = Math.min(iBigHeight, iY + iReach + 1)
    for (let iX = 0; iX < iBigWidth; iX++) {
      const iLeft = Math.max(0, iX - iReach)
      const iRight = Math.min(iBigWidth, iX + iReach + 1)
      const fMean =
        (aSum[iBottom * iStride + iRight] - aSum[iTop * iStride + iRight] - aSum[iBottom * iStride + iLeft] + aSum[iTop * iStride + iLeft]) /
        ((iRight - iLeft) * (iBottom - iTop))
      const iValue = Math.abs(aBig[iY * iBigWidth + iX] - fMean) > fThreshold ? 0 : 255
      const iOffset = (iY * iBigWidth + iX) * 4
      aOut[iOffset] = aOut[iOffset + 1] = aOut[iOffset + 2] = iValue
      aOut[iOffset + 3] = 255
    }
  }
  return { data: aOut, width: iBigWidth, height: iBigHeight }
}

/**
 * Black text on white for a crop with a flat background (a chip): text is what
 * differs in colour from the most common colour, whatever its brightness (grey
 * on orange, white on black). The mask is enlarged smoothly for OCR.
 */
export function binarizeAgainstBackground(oSource: Raster, iScale = 4, fThreshold = 60): Raster {
  const aBack = modeColor(oSource, 0, 0, oSource.width, oSource.height) ?? [0, 0, 0]
  const oMask: Raster = { data: new Uint8ClampedArray(oSource.width * oSource.height * 4), width: oSource.width, height: oSource.height }
  for (let iPixel = 0; iPixel < oSource.width * oSource.height; iPixel++) {
    const iOffset = iPixel * 4
    const bText = rgbDistance([oSource.data[iOffset], oSource.data[iOffset + 1], oSource.data[iOffset + 2]], aBack) > fThreshold
    oMask.data[iOffset] = oMask.data[iOffset + 1] = oMask.data[iOffset + 2] = bText ? 0 : 255
    oMask.data[iOffset + 3] = 255
  }
  // Enlarge smoothly and cut at the middle grey
  const { aBig, iBigWidth, iBigHeight } = enlargedLuminance(oMask, iScale)
  const aOut = new Uint8ClampedArray(iBigWidth * iBigHeight * 4)
  for (let iPixel = 0; iPixel < aBig.length; iPixel++) {
    const iValue = aBig[iPixel] < 127.5 ? 0 : 255
    aOut[iPixel * 4] = aOut[iPixel * 4 + 1] = aOut[iPixel * 4 + 2] = iValue
    aOut[iPixel * 4 + 3] = 255
  }
  return { data: aOut, width: iBigWidth, height: iBigHeight }
}

export function cropRaster(oSource: Raster, iX0: number, iY0: number, iX1: number, iY1: number): Raster {
  const iLeft = Math.max(0, Math.floor(iX0))
  const iTop = Math.max(0, Math.floor(iY0))
  const iWidth = Math.max(1, Math.min(oSource.width, Math.ceil(iX1)) - iLeft)
  const iHeight = Math.max(1, Math.min(oSource.height, Math.ceil(iY1)) - iTop)
  const aOut = new Uint8ClampedArray(iWidth * iHeight * 4)
  for (let iY = 0; iY < iHeight; iY++) {
    const iFrom = ((iTop + iY) * oSource.width + iLeft) * 4
    aOut.set(oSource.data.subarray(iFrom, iFrom + iWidth * 4), iY * iWidth * 4)
  }
  return { data: aOut, width: iWidth, height: iHeight }
}

type Rgb = [number, number, number]
const rgbAt = (oSource: Raster, iX: number, iY: number): Rgb => {
  const iOffset = (iY * oSource.width + iX) * 4
  return [oSource.data[iOffset], oSource.data[iOffset + 1], oSource.data[iOffset + 2]]
}
const rgbDistance = (aLeft: Rgb, aRight: Rgb) => Math.hypot(aLeft[0] - aRight[0], aLeft[1] - aRight[1], aLeft[2] - aRight[2])
const toHex = (aColor: Rgb) => `#${aColor.map((iChannel) => Math.round(iChannel).toString(16).padStart(2, '0')).join('').toUpperCase()}`

/** Most frequent exact colour in a box, skipping the pixels a filter rejects. */
export function modeColor(oSource: Raster, iX0: number, iY0: number, iX1: number, iY1: number, fnSkip: (aColor: Rgb) => boolean = () => false): Rgb | undefined {
  const mCount = new Map<number, number>()
  for (let iY = Math.max(0, Math.floor(iY0)); iY < Math.min(oSource.height, Math.ceil(iY1)); iY++) {
    for (let iX = Math.max(0, Math.floor(iX0)); iX < Math.min(oSource.width, Math.ceil(iX1)); iX++) {
      const aColor = rgbAt(oSource, iX, iY)
      if (fnSkip(aColor)) continue
      const iKey = (aColor[0] << 16) | (aColor[1] << 8) | aColor[2]
      mCount.set(iKey, (mCount.get(iKey) ?? 0) + 1)
    }
  }
  let iBest = -1
  let iBestCount = 0
  for (const [iKey, iCount] of mCount) {
    if (iCount > iBestCount) {
      iBest = iKey
      iBestCount = iCount
    }
  }
  return iBest < 0 ? undefined : [(iBest >> 16) & 255, (iBest >> 8) & 255, iBest & 255]
}

/**
 * Most common colour among pixels inside a solid patch: the pixel and its eight
 * neighbours alike. A filled square has them; text strokes (one or two pixels
 * wide) and antialiased edges do not, whatever their colour.
 */
export function solidColor(oSource: Raster, iX0: number, iY0: number, iX1: number, iY1: number, fnSkip: (aColor: Rgb) => boolean = () => false): Rgb | undefined {
  const mCount = new Map<number, number>()
  const iLeft = Math.max(1, Math.floor(iX0))
  const iTop = Math.max(1, Math.floor(iY0))
  const iRight = Math.min(oSource.width - 1, Math.ceil(iX1))
  const iBottom = Math.min(oSource.height - 1, Math.ceil(iY1))
  for (let iY = iTop; iY < iBottom; iY++) {
    for (let iX = iLeft; iX < iRight; iX++) {
      const aColor = rgbAt(oSource, iX, iY)
      if (fnSkip(aColor)) continue
      let bSolid = true
      for (let iDy = -1; iDy <= 1 && bSolid; iDy++) for (let iDx = -1; iDx <= 1 && bSolid; iDx++) if (rgbDistance(rgbAt(oSource, iX + iDx, iY + iDy), aColor) > 12) bSolid = false
      if (!bSolid) continue
      const iKey = (aColor[0] << 16) | (aColor[1] << 8) | aColor[2]
      mCount.set(iKey, (mCount.get(iKey) ?? 0) + 1)
    }
  }
  let iBest = -1
  let iBestCount = 0
  for (const [iKey, iCount] of mCount) {
    if (iCount > iBestCount) {
      iBest = iKey
      iBestCount = iCount
    }
  }
  return iBest < 0 ? undefined : [(iBest >> 16) & 255, (iBest >> 8) & 255, iBest & 255]
}

/* ── Text ───────────────────────────────────────────────────────────── */

/**
 * Grams as the slicer prints them, from OCR text: «114,42 g», «114429» (comma
 * lost, «g» read as 9), «5,559», «32245¢». The unit is always there on screen,
 * so when no «g» was read the last character is taken as the misread unit.
 * iDecimals: digits after the comma on screen (2 in Studio, 0 in Handy).
 */
export function parseGrams(sText: string, iDecimals: number): number | null {
  let sValue = sText.replace(/\s+/g, '')
  if (!/\d/.test(sValue)) return null
  if (/g$/i.test(sValue)) sValue = sValue.slice(0, -1)
  else if (!/g/i.test(sValue)) sValue = sValue.slice(0, -1)
  sValue = sValue.replace(/[^\d.,]/g, '')
  if (!/\d/.test(sValue)) return null
  if (iDecimals === 0) {
    const sWhole = sValue.split(/[.,]/)[0]
    return sWhole ? Number(sWhole) : null
  }
  const oMatch = sValue.match(/^(\d*)[.,](\d+)$/)
  if (oMatch) return Number(`${oMatch[1] || '0'}.${oMatch[2].slice(0, iDecimals).padEnd(iDecimals, '0')}`)
  const sDigits = sValue.replace(/\D/g, '')
  return Number(sDigits) / 10 ** iDecimals
}

/** Metres as Studio prints them: «37,75 m», «3775m», «0,00 m». A missing «m» is not dropped. */
export function parseMetres(sText: string): number | null {
  const sValue = sText.replace(/\s+/g, '').replace(/m$/i, '').replace(/[^\d.,]/g, '')
  if (!/\d/.test(sValue)) return null
  const oMatch = sValue.match(/^(\d*)[.,](\d+)$/)
  if (oMatch) return Number(`${oMatch[1] || '0'}.${oMatch[2].slice(0, 2).padEnd(2, '0')}`)
  return Number(sValue.replace(/\D/g, '')) / 100
}

/** Middle and height of a line from its words (stray marks from pictures make line boxes taller). */
const median = (aValues: number[]) => [...aValues].sort((fLeft, fRight) => fLeft - fRight)[Math.floor(aValues.length / 2)] ?? 0
const lineCenter = (oLine: OcrLine) => median(oLine.words.map((oWord) => (oWord.y0 + oWord.y1) / 2))
const lineHeight = (oLine: OcrLine) => median(oLine.words.map((oWord) => oWord.y1 - oWord.y0))

/** OCR splits a wide row into several lines: put back together the ones at the same height. */
export function mergeRows(aLines: OcrLine[]): OcrLine[] {
  const aSorted = [...aLines].sort((oLeft, oRight) => lineCenter(oLeft) - lineCenter(oRight))
  const aRows: OcrLine[] = []
  for (const oLine of aSorted) {
    const oLast = aRows[aRows.length - 1]
    if (oLast && Math.abs(lineCenter(oLine) - lineCenter(oLast)) < 0.5 * Math.min(lineHeight(oLine), lineHeight(oLast))) {
      oLast.words = [...oLast.words, ...oLine.words].sort((oLeft, oRight) => oLeft.x0 - oRight.x0)
      Object.assign(oLast, { x0: Math.min(oLast.x0, oLine.x0), x1: Math.max(oLast.x1, oLine.x1), y0: Math.min(oLast.y0, oLine.y0), y1: Math.max(oLast.y1, oLine.y1) })
      oLast.text = oLast.words.map((oWord) => oWord.text).join(' ')
    } else aRows.push({ ...oLine, words: [...oLine.words].sort((oLeft, oRight) => oLeft.x0 - oRight.x0) })
  }
  return aRows
}

/**
 * A digit read as the letter it looks like, right before its unit: «Th27m» is
 * «1h27m», «1hOm» is «1h0m». Only there, so «Total:» and the «s» of «45m30s»
 * are left alone.
 */
const LOOKALIKE: Record<string, string> = { t: '1', i: '1', l: '1', j: '1', '|': '1', '!': '1', o: '0', q: '0', s: '5', b: '8', z: '2', g: '6' }
const fixLookalikes = (sText: string): string => sText.replace(/(^|[^\d])([tiljq|!osbzg])(?=[dhms])/gi, (_sAll, sBefore: string, sDigit: string) => sBefore + (LOOKALIKE[sDigit.toLowerCase()] ?? sDigit))

/** «6h38m», «21h44m», «1d2h3m», «45m12s» → minutes. Reads it wherever it is in the text. */
export function parseDuration(sText: string): number | null {
  const sClean = fixLookalikes(sText.replace(/\s+/g, ''))
  const oToken = sClean.match(/\d+(?:d|h|m(?!m)|s)(?:\d+(?:d|h|m(?!m)|s))*/i)
  if (!oToken) return null
  const oMatch = oToken[0].match(/(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m(?!m))?(?:(\d+)s)?/i)
  if (!oMatch || !oMatch[0]) return null
  const [, sDays, sHours, sMinutes, sSeconds] = oMatch
  const fTotal = Number(sDays ?? 0) * 1440 + Number(sHours ?? 0) * 60 + Number(sMinutes ?? 0) + Number(sSeconds ?? 0) / 60
  return fTotal > 0 ? Math.round(fTotal) : null
}

/** Duration of a row: the rightmost word that reads as one («Tiempo Total: 1h27m»). */
export function durationOfLine(oLine: OcrLine): number | null {
  for (let iIndex = oLine.words.length - 1; iIndex >= 0; iIndex--) {
    const fMinutes = parseDuration(oLine.words[iIndex].text)
    if (fMinutes !== null) return fMinutes
  }
  return null
}

const lineText = (oLine: OcrLine) => oLine.words.map((oWord) => oWord.text).join(' ')

/* ── Bambu Studio ───────────────────────────────────────────────────── */

type ColumnKey = 'model' | 'support' | 'flushed' | 'tower' | 'total'
const COLUMN_OF: [RegExp, ColumnKey][] = [
  [/^mod/i, 'model'],
  [/^sop/i, 'support'],
  [/^exp/i, 'flushed'],
  [/^tor/i, 'tower'],
  [/^tot/i, 'total'],
]
const PARTS: ColumnKey[] = ['model', 'support', 'flushed', 'tower']

interface StudioRow {
  sLabel: string
  bTotal: boolean
  oMetres: OcrLine
  mMetres: Map<ColumnKey, number | null>
  mCells: Map<ColumnKey, number | null> // grams
}

/**
 * Within a filament row grams are metres times the same density: a gram cell
 * that does not follow the others is rebuilt from its metres (the Total row mixes
 * filaments and is left to the sums). Returns the cells rebuilt.
 */
export function checkWithMetres(oRow: { mMetres: Map<ColumnKey, number | null>; mCells: Map<ColumnKey, number | null> }): ColumnKey[] {
  const aRatios: number[] = []
  for (const [sKey, fMetres] of oRow.mMetres) {
    const fGrams = oRow.mCells.get(sKey)
    if (fMetres !== null && fMetres >= 0.3 && fGrams !== null && fGrams !== undefined && fGrams > 0) aRatios.push(fGrams / fMetres)
  }
  if (aRatios.length < 2) return []
  const fMedian = median(aRatios)
  // The cell with most metres among those that agree is the most precise one
  let fRatio = fMedian
  let fBiggest = 0
  for (const [sKey, fMetres] of oRow.mMetres) {
    const fGrams = oRow.mCells.get(sKey)
    if (fMetres === null || fGrams === null || fGrams === undefined || fMetres < 0.3) continue
    if (Math.abs(fGrams / fMetres - fMedian) <= fMedian * 0.02 && fMetres > fBiggest) {
      fBiggest = fMetres
      fRatio = fGrams / fMetres
    }
  }
  const aFixed: ColumnKey[] = []
  for (const [sKey, fMetres] of oRow.mMetres) {
    if (fMetres === null) continue
    const fExpected = fMetres * fRatio
    const fGrams = oRow.mCells.get(sKey)
    const fTolerance = Math.max(0.05, fExpected * 0.015) + 0.006 * fRatio
    if (fGrams === null || fGrams === undefined || Math.abs(fGrams - fExpected) > fTolerance) {
      oRow.mCells.set(sKey, round2(fExpected))
      aFixed.push(sKey)
    }
  }
  return aFixed
}

const round2 = (fValue: number) => Math.round(fValue * 100) / 100
const near = (fLeft: number, fRight: number) => Math.abs(fLeft - fRight) <= 0.03 // up to five cells rounded on screen

/**
 * Squares the table with its totals: each filament row adds up to its Total cell
 * and each column of the filaments adds up to the Total row. A cell that breaks
 * both its row and its column (or is unreadable) is rebuilt from its row.
 */
export function squareTable(aRows: { mCells: Map<ColumnKey, number | null>; bTotal: boolean }[], aParts: ColumnKey[]): number {
  let iFixed = 0
  const aFilaments = aRows.filter((oRow) => !oRow.bTotal)
  const oTotalRow = aRows.find((oRow) => oRow.bTotal)
  const value = (oRow: (typeof aRows)[number], sKey: ColumnKey) => oRow.mCells.get(sKey) ?? null
  // One filament with only «Modelo»: no Total column, its sum is filled in, not corrected
  const bTotals = aRows.some((oRow) => value(oRow, 'total') !== null)
  for (let iPass = 0; iPass < 4; iPass++) {
    let bChanged = false
    // 1. Unknown cells solved from their row, then from their column
    for (const oRow of aRows) {
      const aUnknown = aParts.filter((sKey) => value(oRow, sKey) === null)
      const fTotal = value(oRow, 'total')
      if (aUnknown.length === 1 && fTotal !== null) {
        oRow.mCells.set(aUnknown[0], round2(fTotal - aParts.filter((sKey) => sKey !== aUnknown[0]).reduce((fSum, sKey) => fSum + (value(oRow, sKey) ?? 0), 0)))
        iFixed++
        bChanged = true
      } else if (aUnknown.length === 0 && fTotal === null) {
        oRow.mCells.set('total', round2(aParts.reduce((fSum, sKey) => fSum + (value(oRow, sKey) ?? 0), 0)))
        if (bTotals) iFixed++
        bChanged = true
      }
    }
    // 2. Rows and columns that do not add up
    const rowBroken = (oRow: (typeof aRows)[number]) => {
      const fTotal = value(oRow, 'total')
      return fTotal !== null && !near(aParts.reduce((fSum, sKey) => fSum + (value(oRow, sKey) ?? 0), 0), fTotal)
    }
    const columnBroken = (sKey: ColumnKey) => {
      if (!oTotalRow || aFilaments.length < 2) return false
      const fTotal = value(oTotalRow, sKey)
      return fTotal !== null && !near(aFilaments.reduce((fSum, oRow) => fSum + (value(oRow, sKey) ?? 0), 0), fTotal)
    }
    const aBrokenColumns = [...aParts, 'total' as ColumnKey].filter(columnBroken)
    for (const oRow of aFilaments) {
      if (!rowBroken(oRow)) continue
      const aSuspects = aBrokenColumns.filter((sKey) => sKey !== 'total')
      if (aSuspects.length === 1) {
        const sKey = aSuspects[0]
        oRow.mCells.set(sKey, round2(value(oRow, 'total')! - aParts.filter((sOther) => sOther !== sKey).reduce((fSum, sOther) => fSum + (value(oRow, sOther) ?? 0), 0)))
      } else if (oTotalRow && aFilaments.length >= 2 && (aBrokenColumns.includes('total') || aBrokenColumns.length === 0)) {
        // The Total cell of the row is the odd one out
        oRow.mCells.set('total', round2(aParts.reduce((fSum, sKey) => fSum + (value(oRow, sKey) ?? 0), 0)))
      } else continue
      iFixed++
      bChanged = true
    }
    if (!bChanged) break
  }
  return iFixed
}

/** A unit read as a word of its own («5,21» «m») goes back onto its number. */
function joinUnits(oLine: OcrLine): OcrLine {
  const aWords: OcrWord[] = []
  for (const oWord of oLine.words) {
    const oPrevious = aWords[aWords.length - 1]
    if (oPrevious && /^(m|g|¢g|¢|9)$/i.test(oWord.text) && /\d$/.test(oPrevious.text)) aWords[aWords.length - 1] = { ...oPrevious, text: `${oPrevious.text}${oWord.text}`, x1: oWord.x1 }
    else aWords.push(oWord)
  }
  return { ...oLine, words: aWords }
}

/**
 * The Total row when OCR missed its label: the last row whose cells are the sums of
 * the rows above it. Without this it would count as one more filament, doubling the
 * grams and taking the grey of the separator line as its colour.
 */
export function markSumRow(aRows: { mCells: Map<ColumnKey, number | null>; bTotal: boolean }[]): void {
  if (aRows.length < 3 || aRows.some((oRow) => oRow.bTotal)) return
  const oLast = aRows[aRows.length - 1]
  const aAbove = aRows.slice(0, -1)
  const aChecked = [...oLast.mCells.entries()].filter(([sKey, fValue]) => fValue !== null && aAbove.every((oRow) => oRow.mCells.get(sKey) !== null && oRow.mCells.get(sKey) !== undefined))
  if (aChecked.length === 0) return
  const iMatches = aChecked.filter(([sKey, fValue]) => Math.abs(aAbove.reduce((fSum, oRow) => fSum + (oRow.mCells.get(sKey) ?? 0), 0) - fValue!) <= 0.02 * aAbove.length + 0.01).length
  if (iMatches * 2 > aChecked.length) oLast.bTotal = true
}

function readStudio(aAllLines: OcrLine[], oPixels: Raster): SliceShot | null {
  const aLines = aAllLines.map(joinUnits)
  // Header: «Filamento Modelo Soporte … Total»; with one filament and nothing else, only «Filamento Modelo»
  const oHeader = aLines.find(
    (oLine) => oLine.words.some((oWord) => /^modelo/i.test(oWord.text)) && (oLine.words.some((oWord) => /^total/i.test(oWord.text)) || /^filamento/i.test(oLine.words[0]?.text ?? '')),
  )
  if (!oHeader) return null
  const aColumns = oHeader.words
    .map((oWord) => ({ sKey: COLUMN_OF.find(([oPattern]) => oPattern.test(oWord.text))?.[1], fX: oWord.x0 }))
    .filter((oColumn): oColumn is { sKey: ColumnKey; fX: number } => !!oColumn.sKey)
  const oModelColumn = aColumns.find((oColumn) => oColumn.sKey === 'model')
  if (!oModelColumn) return null
  const fGap = aColumns.length > 1 ? (aColumns[aColumns.length - 1].fX - oModelColumn.fX) / (aColumns.length - 1) : 60
  const aParts = PARTS.filter((sKey) => aColumns.some((oColumn) => oColumn.sKey === sKey))

  // Rows: a line of metres (with the filament number on the left) and a line of grams
  // Lines come sorted from top to bottom: the body is what follows the header
  const iHeader = aLines.indexOf(oHeader)
  const iEnd = aLines.findIndex((oLine, iIndex) => iIndex > iHeader && /tiempo|coste|cambio/i.test(lineText(oLine)))
  const aBody = aLines.slice(iHeader + 1, iEnd < 0 ? undefined : iEnd)
  const cellsOf = (oLine: OcrLine, fnParse: (sText: string) => number | null) => {
    const mTexts = new Map<ColumnKey, string>()
    for (const oWord of oLine.words) {
      if (oWord.x1 < oModelColumn.fX - fGap * 0.15) continue
      let oClosest = aColumns[0]
      for (const oColumn of aColumns) if (Math.abs(oColumn.fX - oWord.x0) < Math.abs(oClosest.fX - oWord.x0)) oClosest = oColumn
      mTexts.set(oClosest.sKey, `${mTexts.get(oClosest.sKey) ?? ''}${oWord.text}`)
    }
    return new Map(aColumns.map((oColumn) => [oColumn.sKey, mTexts.has(oColumn.sKey) ? fnParse(mTexts.get(oColumn.sKey)!) : null] as const))
  }
  const aRows: StudioRow[] = []
  const fLabelEdge = oModelColumn.fX - fGap * 0.15
  for (const oLine of aBody) {
    const aValues = oLine.words.filter((oWord) => oWord.x1 >= fLabelEdge && /\d/.test(oWord.text))
    const aMetres = aValues.filter((oWord) => /m$/i.test(oWord.text))
    // Metres and grams on the same line («5,21 m 15,80 g»): each grams figure follows its metres
    const bPaired = aMetres.length >= 1 && aValues.length === aMetres.length * 2 && aValues.every((oWord, iIndex) => /m$/i.test(oWord.text) === (iIndex % 2 === 0))
    if (bPaired) {
      const sFirst = oLine.words.find((oWord) => oWord.x1 < fLabelEdge)?.text ?? ''
      const oMetresLine = { ...oLine, words: aValues.filter((_oWord, iIndex) => iIndex % 2 === 0) }
      const oGramsLine = { ...oLine, words: aValues.filter((_oWord, iIndex) => iIndex % 2 === 1).map((oWord, iIndex) => ({ ...oWord, x0: oMetresLine.words[iIndex].x0 })) }
      aRows.push({ sLabel: sFirst.replace(/\D/g, ''), bTotal: /^tot/i.test(sFirst), oMetres: oLine, mMetres: cellsOf(oMetresLine, parseMetres), mCells: cellsOf(oGramsLine, (sText) => parseGrams(sText, 2)) })
      continue
    }
    const bMetres = aMetres.length >= Math.min(2, aColumns.length)
    if (bMetres) {
      const sFirst = oLine.words.find((oWord) => oWord.x1 < fLabelEdge)?.text ?? ''
      const sLabel = sFirst.replace(/\D/g, '')
      aRows.push({ sLabel, bTotal: /^tot/i.test(sFirst), oMetres: oLine, mMetres: cellsOf(oLine, parseMetres), mCells: new Map() })
      continue
    }
    const oRow = aRows[aRows.length - 1]
    if (!oRow || oRow.mCells.size) continue
    oRow.mCells = cellsOf(oLine, (sText) => parseGrams(sText, 2))
  }
  markSumRow(aRows.filter((oRow) => oRow.mCells.size))
  const aFilamentRows = aRows.filter((oRow) => !oRow.bTotal && oRow.mCells.size)
  if (!aFilamentRows.length) return null
  let iFixed = 0
  for (const oRow of aFilamentRows) {
    const aRebuilt = checkWithMetres(oRow)
    iFixed += aRebuilt.length
    // Metres carry rounding: one rebuilt cell takes the exact rest of its row
    const fTotal = oRow.mCells.get('total')
    if (aRebuilt.length === 1 && aRebuilt[0] !== 'total' && fTotal !== null && fTotal !== undefined)
      oRow.mCells.set(aRebuilt[0], round2(fTotal - aParts.filter((sKey) => sKey !== aRebuilt[0]).reduce((fSum, sKey) => fSum + (oRow.mCells.get(sKey) ?? 0), 0)))
  }
  iFixed += squareTable(aRows.filter((oRow) => oRow.mCells.size), aParts)

  // Colour: the square left of the filament number, skipping panel and text
  const filamentColor = (oRow: StudioRow): string | undefined => {
    const fY0 = oRow.oMetres.y0 / OCR_SCALE
    const fY1 = oRow.oMetres.y1 / OCR_SCALE
    const fX1 = oModelColumn.fX / OCR_SCALE - 4
    const aPanel = modeColor(oPixels, 0, fY0, fX1, fY1)
    if (!aPanel) return undefined
    // The colour square is the only solid patch besides the panel: the filament number is thin text, even in white
    const bPanel = (aColor: Rgb) => rgbDistance(aColor, aPanel) < 10
    const aSquare =
      solidColor(oPixels, 0, fY0, fX1, fY1, bPanel) ??
      modeColor(oPixels, 0, fY0, fX1, fY1, (aColor) => bPanel(aColor) || (Math.max(...aColor) - Math.min(...aColor) < 10 && aColor[0] > 110))
    if (!aSquare) return undefined
    // Studio paints black filaments dark grey (#333333) to stand out on its dark panel
    const bNearBlack = Math.max(...aSquare) <= 0x40 && Math.max(...aSquare) - Math.min(...aSquare) < 10
    return bNearBlack ? '#000000' : toHex(aSquare)
  }

  const aFilaments: ShotFilament[] = aFilamentRows.map((oRow) => {
    const fModel = round2((oRow.mCells.get('model') ?? 0) + (oRow.mCells.get('support') ?? 0))
    const fPurge = round2((oRow.mCells.get('flushed') ?? 0) + (oRow.mCells.get('tower') ?? 0))
    const fTotal = oRow.mCells.get('total') ?? round2(fModel + fPurge)
    const sColor = filamentColor(oRow)
    return { grams: fTotal, modelG: fModel, purgeG: fPurge, ...(sColor ? { colorHex: sColor } : {}), ...(oRow.sLabel ? { label: oRow.sLabel } : {}) }
  })
  const oTime = aLines.find((oLine) => /tiempo/i.test(lineText(oLine)) && /total/i.test(lineText(oLine)))
  const fMinutes = oTime ? durationOfLine(oTime) : null
  const aWarnings: string[] = []
  if (iFixed) aWarnings.push(iFixed === 1 ? 'Una cifra se ha corregido con los totales de la tabla.' : `${iFixed} cifras se han corregido con los totales de la tabla.`)
  if (fMinutes === null) aWarnings.push('No se ha leído el tiempo total.')
  if (aFilaments.some((oFilament) => !oFilament.colorHex)) aWarnings.push('Algún filamento sin color: revisar la bobina.')
  return {
    kind: 'studio',
    ...(fMinutes !== null ? { minutes: fMinutes } : {}),
    filaments: aFilaments,
    modelG: round2(aFilaments.reduce((fSum, oFilament) => fSum + (oFilament.modelG ?? 0), 0)),
    purgeG: round2(aFilaments.reduce((fSum, oFilament) => fSum + (oFilament.purgeG ?? 0), 0)),
    warnings: aWarnings,
  }
}

/* ── Bambu Handy ────────────────────────────────────────────────────── */

const pad2 = (iValue: number) => String(iValue).padStart(2, '0')

/** «10/23/2026 15:01-10/23/2026 17:27»: month first as Handy shows it, unless the first number cannot be a month. */
export function parseHandyRange(sText: string): { sStart: string; sEnd: string; fMinutes: number } | null {
  const oMatch = sText.replace(/\s+/g, ' ').match(/(\d{1,2})\/(\d{1,2})\/(\d{4}) ?(\d{1,2}):(\d{2}) ?[-–] ?(\d{1,2})\/(\d{1,2})\/(\d{4}) ?(\d{1,2}):(\d{2})/)
  if (!oMatch) return null
  const aNumbers = oMatch.slice(1).map(Number)
  const bDayFirst = aNumbers[0] > 12 || aNumbers[5] > 12
  const toDate = (iFirst: number, iSecond: number, iYear: number, iHour: number, iMinute: number) => {
    const [iMonth, iDay] = bDayFirst ? [iSecond, iFirst] : [iFirst, iSecond]
    return { dDate: new Date(iYear, iMonth - 1, iDay, iHour, iMinute), sIso: `${iYear}-${pad2(iMonth)}-${pad2(iDay)}T${pad2(iHour)}:${pad2(iMinute)}` }
  }
  const oStart = toDate(aNumbers[0], aNumbers[1], aNumbers[2], aNumbers[3], aNumbers[4])
  const oEnd = toDate(aNumbers[5], aNumbers[6], aNumbers[7], aNumbers[8], aNumbers[9])
  const fMinutes = Math.round((oEnd.dDate.getTime() - oStart.dDate.getTime()) / 60_000)
  return fMinutes >= 0 ? { sStart: oStart.sIso, sEnd: oEnd.sIso, fMinutes } : null
}

/** «PLA | 67g» (bar often read as l, I or 1). */
export function parseChipTop(sText: string): { sMaterial?: string; fGrams: number | null } {
  const sClean = sText.replace(/\s+/g, ' ').trim()
  const oMatch = sClean.match(/^([A-Za-z][A-Za-z0-9+\-. ]*?)\s*[|Il1]\s*([\d.,]+\s*[g9]?.*)$/)
  if (!oMatch) return { fGrams: parseGrams(sClean, 0) }
  return { sMaterial: oMatch[1].trim().toUpperCase(), fGrams: parseGrams(oMatch[2], 0) }
}

export function parseSlot(sText: string): string | undefined {
  const sClean = sText.replace(/[^A-Za-z0-9|]/g, '').replace(/^([A-Da-d])[lI|]/, '$11')
  if (/^ext/i.test(sClean)) return 'Ext'
  const oMatch = sClean.match(/^([A-Da-d])([1-4])/)
  return oMatch ? `${oMatch[1].toUpperCase()}${oMatch[2]}` : undefined
}

interface Chip {
  iX0: number
  iX1: number
  iY0: number
  iY1: number
  iSplit: number
}

/** Coloured chips in a band of the screenshot (original pixels). */
export function findChips(oPixels: Raster, iTop: number, iBottom: number): Chip[] {
  const iY0 = Math.max(0, Math.floor(iTop))
  const iY1 = Math.min(oPixels.height, Math.ceil(iBottom))
  if (iY1 - iY0 < 8) return []
  const aBack = modeColor(oPixels, 0, iY0, oPixels.width, iY1)
  if (!aBack) return []
  const bOff = (iX: number, iY: number) => rgbDistance(rgbAt(oPixels, iX, iY), aBack) > 30
  const aBusy: boolean[] = []
  for (let iX = 0; iX < oPixels.width; iX++) {
    let iCount = 0
    for (let iY = iY0; iY < iY1; iY++) if (bOff(iX, iY)) iCount++
    aBusy.push(iCount >= Math.max(6, (iY1 - iY0) * 0.2))
  }
  const aChips: Chip[] = []
  for (let iX = 0; iX < aBusy.length; iX++) {
    if (!aBusy[iX]) continue
    let iEnd = iX
    while (iEnd + 1 < aBusy.length && aBusy[iEnd + 1]) iEnd++
    if (iEnd - iX >= 20) {
      // Rows of the chip
      const aRows: number[] = []
      for (let iY = iY0; iY < iY1; iY++) {
        let iCount = 0
        for (let iCol = iX; iCol <= iEnd; iCol++) if (bOff(iCol, iY)) iCount++
        if (iCount >= (iEnd - iX + 1) * 0.5) aRows.push(iY)
      }
      if (aRows.length >= 10) {
        const iChipTop = aRows[0]
        const iChipBottom = aRows[aRows.length - 1]
        // Split at the first change of background between rows, around the middle:
        // a separator line or the two colours of the chip; text barely moves a row's mode
        const rowColor = (iY: number) => modeColor(oPixels, iX + 4, iY, iEnd - 3, iY + 1)
        let iSplit = Math.round((iChipTop + iChipBottom) / 2)
        const iFrom = Math.round(iChipTop + (iChipBottom - iChipTop) * 0.3)
        const iTo = Math.round(iChipTop + (iChipBottom - iChipTop) * 0.7)
        let aPrevious = rowColor(iFrom - 1)
        for (let iY = iFrom; iY <= iTo; iY++) {
          const aCurrent = rowColor(iY)
          if (aPrevious && aCurrent && rgbDistance(aPrevious, aCurrent) > 30) {
            iSplit = iY
            break
          }
          aPrevious = aCurrent
        }
        aChips.push({ iX0: iX, iX1: iEnd + 1, iY0: iChipTop, iY1: iChipBottom + 1, iSplit })
      }
    }
    iX = iEnd
  }
  return aChips
}

async function readHandy(aLines: OcrLine[], oPixels: Raster, oEngine: OcrEngine): Promise<SliceShot | null> {
  const iFilaments = aLines.findIndex((oLine) => /filamentos/i.test(lineText(oLine)))
  if (iFilaments < 0) return null
  const sAll = aLines.map(lineText).join('\n')
  if (!/realizad|fallid|cancelad|detalles|impresora|boquilla/i.test(sAll)) return null
  const aWarnings: string[] = []

  const oRange = aLines.map((oLine) => parseHandyRange(lineText(oLine))).find(Boolean) ?? null
  let fMinutes = oRange?.fMinutes ?? null
  if (fMinutes === null) {
    const oHours = sAll.match(/(\d+(?:[.,]\d+)?)\s*h\b/)
    if (oHours) fMinutes = Math.round(Number(oHours[1].replace(',', '.')) * 60)
  }
  const sStatusLine = aLines.map(lineText).find((sText) => /realizad|fallid|cancelad/i.test(sText)) ?? ''
  const sStatus: PrintStatus | undefined = /realizad/i.test(sStatusLine) ? 'OK' : /fallid/i.test(sStatusLine) ? 'Fallida' : /cancelad/i.test(sStatusLine) ? 'Cancelada' : undefined

  // Title: first line with real words under the screen title, right of the thumbnail
  const oHeader = aLines.find((oLine) => /detalles|impresi/i.test(lineText(oLine)))
  const fThumbEdge = oPixels.width * OCR_SCALE * 0.16
  const fBelowBars = Math.max(oHeader ? oHeader.y1 : 0, oPixels.height * OCR_SCALE * 0.11)
  const oTitleLine = aLines.find(
    (oLine) =>
      oLine.y0 > fBelowBars &&
      oLine.y1 < aLines[iFilaments].y0 &&
      !/detalles|layer|walls|infill|realizad|fallid|cancelad|altura/i.test(lineText(oLine)) &&
      oLine.words.filter((oWord) => oWord.x0 > fThumbEdge && /[A-Za-zÀ-ÿ]{3,}/.test(oWord.text)).length >= 1,
  )
  const sTitle = oTitleLine
    ? oTitleLine.words
        .filter((oWord) => oWord.x0 > fThumbEdge && oWord.text !== '>')
        .map((oWord) => oWord.text)
        .join(' ')
        .replace(/(\s+\S)+$/, '') // the arrow at the end, read as a letter
        .trim()
    : undefined

  // Total grams «Filamentos 74g»
  const oTotalLine = aLines[iFilaments]
  const fTotal = parseGrams(oTotalLine.words[oTotalLine.words.length - 1].text, 0)

  // Chips: between the nozzle line (or the total) and «Foto impresa terminada»
  const oNozzle = aLines.find((oLine, iIndex) => iIndex > iFilaments && /boquilla|nozzle/i.test(lineText(oLine)))
  const oPhoto = aLines.find((oLine, iIndex) => iIndex > iFilaments && /foto|volver/i.test(lineText(oLine)))
  const iTop = ((oNozzle ?? oTotalLine).y1 / OCR_SCALE) + 2
  const iBottom = oPhoto ? oPhoto.y0 / OCR_SCALE - 2 : iTop + 90
  const aChips = findChips(oPixels, iTop, iBottom)
  const aFilaments: ShotFilament[] = []
  for (const oChip of aChips) {
    // Inset past the chip border; the slot is grey on the spool colour, with little contrast
    const oTop = binarizeAgainstBackground(cropRaster(oPixels, oChip.iX0 + 4, oChip.iY0 + 3, oChip.iX1 - 4, oChip.iSplit - 2))
    const oBottom = binarizeAgainstBackground(cropRaster(oPixels, oChip.iX0 + 4, oChip.iSplit + 2, oChip.iX1 - 4, oChip.iY1 - 3), 4, 40)
    const { sMaterial, fGrams } = parseChipTop(await oEngine.line(oTop, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ+-|0123456789.,g '))
    const sSlot = parseSlot(await oEngine.line(oBottom, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'))
    const aColor = modeColor(oPixels, oChip.iX0 + 3, oChip.iSplit + 2, oChip.iX1 - 3, oChip.iY1 - 3)
    if (fGrams === null) {
      aWarnings.push('Un filamento sin gramos legibles.')
      continue
    }
    aFilaments.push({ grams: fGrams, ...(aColor ? { colorHex: toHex(aColor) } : {}), ...(sSlot ? { slot: sSlot } : {}), ...(sMaterial ? { material: sMaterial } : {}) })
  }
  if (!aFilaments.length) return null
  const fSum = aFilaments.reduce((fTotalSoFar, oFilament) => fTotalSoFar + oFilament.grams, 0)
  if (fTotal !== null && aChips.length === 1 && aFilaments.length === 1 && Math.abs(fSum - fTotal) >= 1) aFilaments[0].grams = fTotal
  else if (fTotal !== null && Math.abs(fSum - fTotal) >= 1) aWarnings.push(`Los filamentos suman ${fSum} g y el total dice ${fTotal} g.`)
  if (fMinutes === null) aWarnings.push('No se ha leído la duración.')

  return {
    kind: 'handy',
    ...(fMinutes !== null ? { minutes: fMinutes } : {}),
    filaments: aFilaments,
    ...(sTitle ? { title: sTitle } : {}),
    ...(oRange ? { startedAt: oRange.sStart, endedAt: oRange.sEnd } : {}),
    ...(sStatus ? { status: sStatus } : {}),
    warnings: aWarnings,
  }
}

/* ── Entry point ────────────────────────────────────────────────────── */

export async function readSliceShot(oPixels: Raster, oEngine: OcrEngine): Promise<SliceShot | null> {
  const aLines = mergeRows(await oEngine.lines(binarize(oPixels, OCR_SCALE)))
  return readStudio(aLines, oPixels) ?? (await readHandy(aLines, oPixels, oEngine))
}
