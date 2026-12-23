/* Real OCR on real screenshots. Needs the screenshots, which stay out of the
   repo: OCR_SHOTS=/path/to/shots npx vitest run src/lib/sliceShot.ocr.test.ts */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { engineFromWorker } from './ocrEngine'
import { readSliceShot, type OcrEngine, type Raster } from './sliceShot'

const sDir = process.env.OCR_SHOTS ?? ''
const load = (sName: string): Raster => {
  const oPng = PNG.sync.read(readFileSync(`${sDir}/${sName}`))
  return { data: oPng.data, width: oPng.width, height: oPng.height }
}
const toPng = (oRaster: Raster) => {
  const oPng = new PNG({ width: oRaster.width, height: oRaster.height })
  oPng.data = Buffer.from(oRaster.data)
  return PNG.sync.write(oPng)
}

describe.skipIf(!sDir || !existsSync(sDir))('readSliceShot with real screenshots', () => {
  let oEngine: OcrEngine
  let fnTerminate: () => Promise<unknown>
  beforeAll(async () => {
    const { createWorker } = await import('tesseract.js')
    const sLang = createRequire(import.meta.url).resolve('@tesseract.js-data/eng/package.json').replace(/package\.json$/, '4.0.0_best_int')
    const oWorker = await createWorker('eng', 1, { langPath: sLang, gzip: true, cachePath: '/tmp/ocr-cache' })
    oEngine = engineFromWorker(oWorker, toPng)
    fnTerminate = () => oWorker.terminate()
  }, 60_000)
  afterAll(() => fnTerminate?.())

  it('Bambu Studio, two filaments with purge', async () => {
    const oShot = await readSliceShot(load('studio1.png'), oEngine)
    console.log(JSON.stringify(oShot))
    expect(oShot?.kind).toBe('studio')
    expect(oShot?.minutes).toBe(398)
    expect(oShot?.filaments.map((oFilament) => oFilament.grams)).toEqual([10.16, 129.6])
    expect(oShot?.modelG).toBeCloseTo(122.86, 2)
    expect(oShot?.purgeG).toBeCloseTo(16.91, 2) // per-row values, rounded on screen
  }, 60_000)

  it('Bambu Studio, one filament', async () => {
    const oShot = await readSliceShot(load('studio2.png'), oEngine)
    console.log(JSON.stringify(oShot))
    expect(oShot?.minutes).toBe(345)
    expect(oShot?.filaments).toHaveLength(1)
    expect(oShot?.filaments[0].grams).toBe(196.12)
    expect(oShot?.purgeG).toBe(0)
    expect(oShot?.modelG).toBe(196.12)
  }, 60_000)

  it('Bambu Studio, one black filament, only the Modelo column', async () => {
    const oShot = await readSliceShot(load('studio4.png'), oEngine)
    console.log(JSON.stringify(oShot))
    expect(oShot).toMatchObject({ kind: 'studio', minutes: 34, modelG: 15.8, purgeG: 0, warnings: [] })
    expect(oShot?.filaments[0]).toMatchObject({ grams: 15.8, colorHex: '#000000' })
  }, 60_000)

  it('Bambu Studio, one filament with support, total time read as «Th27m»', async () => {
    const oShot = await readSliceShot(load('studio6.png'), oEngine)
    console.log(JSON.stringify(oShot))
    expect(oShot).toMatchObject({ kind: 'studio', minutes: 87, modelG: 32.18, purgeG: 0, warnings: [] })
  }, 60_000)

  it('Bambu Studio, white and black filaments', async () => {
    const oShot = await readSliceShot(load('studio5.png'), oEngine)
    console.log(JSON.stringify(oShot))
    expect(oShot?.filaments.map((oFilament) => [oFilament.grams, oFilament.colorHex])).toEqual([
      [5.28, '#FFFFFF'],
      [19.3, '#000000'],
    ])
  }, 60_000)

  it('Bambu Studio, three filaments, «Total» row without a readable label', async () => {
    const oShot = await readSliceShot(load('studio7.png'), oEngine)
    console.log(JSON.stringify(oShot))
    expect(oShot?.minutes).toBe(98)
    expect(oShot?.filaments.map((oFilament) => [oFilament.grams, oFilament.colorHex])).toEqual([
      [8.76, '#FFFAFB'],
      [3.9, '#F7D959'],
      [51.8, '#000000'],
    ])
    expect(oShot?.modelG).toBeCloseTo(61.59, 2)
    expect(oShot?.purgeG).toBeCloseTo(2.86, 2)
  }, 60_000)

  it('Bambu Studio, three filaments, long print', async () => {
    const oShot = await readSliceShot(load('studio3.png'), oEngine)
    console.log(JSON.stringify(oShot))
    expect(oShot?.minutes).toBe(1304)
    expect(oShot?.filaments.map((oFilament) => oFilament.grams)).toEqual([105.07, 151.27, 66.11])
    expect(oShot?.modelG).toBeCloseTo(115.98, 2)
    expect(oShot?.purgeG).toBeCloseTo(206.47, 2) // one cell rebuilt from its metres and its row
  }, 60_000)

  it('Bambu Handy, two chips', async () => {
    const oShot = await readSliceShot(load('handy1.png'), oEngine)
    console.log(JSON.stringify(oShot))
    expect(oShot?.kind).toBe('handy')
    expect(oShot?.minutes).toBe(146)
    expect(oShot?.startedAt).toBe('2026-10-23T15:01')
    expect(oShot?.status).toBe('OK')
    expect(oShot?.filaments.map((oFilament) => [oFilament.grams, oFilament.slot])).toEqual([[67, 'A3'], [7, 'A1']])
  }, 60_000)

  it('Bambu Handy, external spool', async () => {
    const oShot = await readSliceShot(load('handy2.png'), oEngine)
    console.log(JSON.stringify(oShot))
    expect(oShot?.minutes).toBe(430)
    expect(oShot?.filaments.map((oFilament) => [oFilament.grams, oFilament.slot])).toEqual([[47, 'Ext']])
  }, 60_000)
})
