import { describe, expect, it } from 'vitest'
import oRecorded from './fixtures/studio-ocr.json'
import {
  binarizeAgainstBackground,
  checkWithMetres,
  findChips,
  mergeRows,
  parseChipTop,
  parseDuration,
  parseGrams,
  parseHandyRange,
  parseMetres,
  parseSlot,
  readSliceShot,
  markSumRow,
  squareTable,
  type OcrEngine,
  type OcrLine,
  type Raster,
} from './sliceShot'

const blank = (iWidth: number, iHeight: number, aColor = [67, 67, 67]): Raster => {
  const aData = new Uint8ClampedArray(iWidth * iHeight * 4)
  for (let iPixel = 0; iPixel < iWidth * iHeight; iPixel++) aData.set([...aColor, 255], iPixel * 4)
  return { data: aData, width: iWidth, height: iHeight }
}
const paint = (oRaster: Raster, iX0: number, iY0: number, iX1: number, iY1: number, aColor: number[]) => {
  for (let iY = iY0; iY < iY1; iY++) for (let iX = iX0; iX < iX1; iX++) oRaster.data.set([...aColor, 255], (iY * oRaster.width + iX) * 4)
}

describe('reading numbers as OCR returns them', () => {
  it('grams with lost commas and a «g» read as 9', () => {
    expect(parseGrams('114,42 g', 2)).toBe(114.42)
    expect(parseGrams('114429', 2)).toBe(114.42)
    expect(parseGrams('3579', 2)).toBe(3.57)
    expect(parseGrams('5,559', 2)).toBe(5.55)
    expect(parseGrams('000g', 2)).toBe(0)
    expect(parseGrams('32245¢', 2)).toBe(322.45)
    expect(parseGrams('16,209g', 2)).toBe(16.2)
    expect(parseGrams('679', 0)).toBe(67)
    expect(parseGrams('7g', 0)).toBe(7)
    expect(parseGrams('—', 2)).toBeNull()
  })
  it('metres, durations, Handy dates, chips and slots', () => {
    expect(parseMetres('3775m')).toBe(37.75)
    expect(parseMetres('0,00m')).toBe(0)
    expect(parseDuration('6h38m')).toBe(398)
    expect(parseDuration('21h44m')).toBe(1304)
    expect(parseDuration('1d2h')).toBe(1560)
    expect(parseDuration('45m30s')).toBe(46)
    expect(parseDuration('Th27m')).toBe(87) // OCR reads the 1 as a T
    expect(parseDuration('1hOm')).toBe(60)
    expect(parseDuration('Tiempo Total: 1h27m')).toBe(87)
    expect(parseDuration('Total:')).toBeNull()
    expect(parseDuration('Soporte')).toBeNull()
    expect(parseHandyRange('10/26/2026 19:26-10/27/2026 02:36')).toEqual({ sStart: '2026-10-26T19:26', sEnd: '2026-10-27T02:36', fMinutes: 430 })
    expect(parseHandyRange('23/10/2026 15:01 - 23/10/2026 17:27')?.sStart).toBe('2026-10-23T15:01')
    expect(parseChipTop('PLA| 679')).toEqual({ sMaterial: 'PLA', fGrams: 67 })
    expect(parseChipTop('PETG HF | 12g')).toEqual({ sMaterial: 'PETG HF', fGrams: 12 })
    expect(parseSlot('Al')).toBe('A1')
    expect(parseSlot('A3')).toBe('A3')
    expect(parseSlot('Ext')).toBe('Ext')
    expect(parseSlot('}')).toBeUndefined()
  })
})

describe('squaring the Studio table', () => {
  it('rebuilds a gram cell from its metres', () => {
    const oRow = {
      mMetres: new Map([['model', 62.02], ['support', 2.69], ['total', 64.71]] as const),
      mCells: new Map([['model', 1879.64], ['support', 8.16], ['total', 196.12]] as const),
    } as Parameters<typeof checkWithMetres>[0]
    expect(checkWithMetres(oRow)).toEqual(['model'])
    expect(oRow.mCells.get('model')).toBeCloseTo(187.96, 1)
  })
  it('fixes the cell that breaks both its row and its column', () => {
    const row = (aValues: (number | null)[], bTotal = false) => ({
      bTotal,
      mCells: new Map(['model', 'support', 'flushed', 'tower', 'total'].map((sKey, iIndex) => [sKey, aValues[iIndex]] as const)),
    })
    const aRows = [row([26.53, 0.02, 72.94, 5.58, 105.07]), row([71.68, 0.59, 729.64, 6.04, 151.27]), row([14.14, 3.02, 32.75, 16.2, 66.11]), row([112.35, 3.63, 178.65, 27.82, 322.45], true)]
    expect(squareTable(aRows as never, ['model', 'support', 'flushed', 'tower'])).toBe(1)
    expect(aRows[1].mCells.get('flushed')).toBe(72.96)
  })
  it('puts rows split by OCR back together', () => {
    const word = (sText: string, iX: number, iY: number) => ({ text: sText, x0: iX, x1: iX + 40, y0: iY, y1: iY + 30 })
    const aLines: OcrLine[] = [
      { text: 'Filamento Modelo Soporte', x0: 0, x1: 700, y0: 182, y1: 212, words: [word('Filamento', 38, 182), word('Modelo', 353, 182), word('Soporte', 706, 182)] },
      { text: 'Total', x0: 1058, x1: 1100, y0: 186, y1: 216, words: [word('Total', 1058, 186)] },
    ]
    expect(mergeRows(aLines).map((oLine) => oLine.text)).toEqual(['Filamento Modelo Soporte Total'])
  })
})

describe('Studio screenshots (recorded OCR)', () => {
  const engineFor = (sName: keyof typeof oRecorded): OcrEngine => ({
    lines: async () => structuredClone(oRecorded[sName].lines) as OcrLine[],
    line: async () => '',
  })
  it('two filaments with purge', async () => {
    const oShot = await readSliceShot(blank(oRecorded.studio1.width, oRecorded.studio1.height), engineFor('studio1'))
    expect(oShot).toMatchObject({ kind: 'studio', minutes: 398, modelG: 122.86, purgeG: 16.91 })
    expect(oShot?.filaments.map((oFilament) => oFilament.grams)).toEqual([10.16, 129.6])
  })
  it('one filament', async () => {
    const oShot = await readSliceShot(blank(oRecorded.studio2.width, oRecorded.studio2.height), engineFor('studio2'))
    expect(oShot).toMatchObject({ minutes: 345, modelG: 196.12, purgeG: 0 })
  })
  it('one black filament without support: only «Modelo», metres and grams on one line', async () => {
    const oPixels = blank(oRecorded.studio4.width, oRecorded.studio4.height)
    paint(oPixels, 13, 87, 21, 95, [51, 51, 51]) // Studio's dark grey for a black filament
    const oShot = await readSliceShot(oPixels, engineFor('studio4'))
    expect(oShot).toMatchObject({ kind: 'studio', minutes: 34, modelG: 15.8, purgeG: 0, warnings: [] })
    expect(oShot?.filaments).toEqual([{ grams: 15.8, modelG: 15.8, purgeG: 0, colorHex: '#000000', label: '4' }])
  })
  it('a white filament stays white: the number next to its square is thin text, not the colour', async () => {
    const oPixels = blank(oRecorded.studio5.width, oRecorded.studio5.height)
    paint(oPixels, 14, 96, 22, 104, [255, 255, 255]) // white square
    paint(oPixels, 33, 95, 35, 104, [229, 229, 229]) // the «1», light grey and two pixels wide
    paint(oPixels, 14, 132, 22, 140, [51, 51, 51]) // black, painted dark grey by Studio
    const oShot = await readSliceShot(oPixels, engineFor('studio5'))
    expect(oShot).toMatchObject({ kind: 'studio', minutes: 58, warnings: [] })
    expect(oShot?.filaments.map((oFilament) => [oFilament.grams, oFilament.modelG, oFilament.purgeG, oFilament.colorHex])).toEqual([
      [5.28, 4.56, 0.72, '#FFFFFF'],
      [19.3, 17.82, 1.47, '#000000'],
    ])
  })
  it('three filaments, one cell rebuilt', async () => {
    const oShot = await readSliceShot(blank(oRecorded.studio3.width, oRecorded.studio3.height), engineFor('studio3'))
    expect(oShot?.filaments.map((oFilament) => [oFilament.grams, oFilament.modelG, oFilament.purgeG])).toEqual([
      [105.07, 26.55, 78.52],
      [151.27, 72.27, 79],
      [66.11, 17.16, 48.95],
    ])
    expect(oShot?.warnings).toContain('Una cifra se ha corregido con los totales de la tabla.')
  })
})

describe('pixels', () => {
  it('finds the chips of Handy and where each splits', () => {
    const oRaster = blank(240, 120, [36, 36, 36])
    paint(oRaster, 16, 20, 98, 47, [118, 118, 118]) // grey top
    paint(oRaster, 16, 47, 98, 74, [247, 35, 34]) // red bottom
    paint(oRaster, 111, 20, 192, 74, [0, 0, 0])
    paint(oRaster, 111, 45, 192, 46, [90, 90, 90]) // separator line
    const aChips = findChips(oRaster, 10, 90)
    expect(aChips.map((oChip) => [oChip.iX0, oChip.iX1, oChip.iY0, oChip.iY1])).toEqual([
      [16, 98, 20, 74],
      [111, 192, 20, 74],
    ])
    expect(aChips[0].iSplit).toBe(47)
    expect(aChips[1].iSplit).toBe(45)
  })
  it('turns grey on orange into black on white', () => {
    const oRaster = blank(20, 10, [249, 154, 100])
    paint(oRaster, 5, 3, 8, 7, [150, 150, 150])
    const oOut = binarizeAgainstBackground(oRaster, 2, 40)
    const iDark = [...oOut.data].filter((iValue, iIndex) => iIndex % 4 === 0 && iValue === 0).length
    expect(oOut.width).toBe(40)
    expect(iDark).toBeGreaterThan(30)
    expect(oOut.data[0]).toBe(255)
  })
})

describe('markSumRow', () => {
  const row = (aValues: number[]) => ({
    bTotal: false,
    mCells: new Map([['model', aValues[0]], ['flushed', aValues[1]], ['tower', aValues[2]], ['total', aValues[3]]] as const) as Map<never, number | null>,
  })

  it('takes the last row as the Total when it adds up the others (OCR missed «Total»)', () => {
    const aRows = [row([8.21, 0.43, 0.11, 8.76]), row([2.89, 0.88, 0.12, 3.9]), row([50.48, 0.13, 1.19, 51.8]), row([61.59, 1.44, 1.42, 64.45])]
    markSumRow(aRows)
    expect(aRows.map((oRow) => oRow.bTotal)).toEqual([false, false, false, true])
  })

  it('leaves three real filaments alone', () => {
    const aRows = [row([8.21, 0.43, 0.11, 8.76]), row([2.89, 0.88, 0.12, 3.9]), row([50.48, 0.13, 1.19, 51.8])]
    markSumRow(aRows)
    expect(aRows.some((oRow) => oRow.bTotal)).toBe(false)
  })
})
