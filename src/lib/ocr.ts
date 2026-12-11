/* OCR in the browser for screenshots of slice results. tesseract.js and its
   files (worker, engine, English data; about 7 MB) are served by the app itself
   from /ocr/ and only downloaded the first time a screenshot is read. */

import { engineFromWorker } from './ocrEngine'
import { readSliceShot, type OcrEngine, type Raster, type SliceShot } from './sliceShot'

let oEngine: Promise<OcrEngine> | null = null

function getEngine(): Promise<OcrEngine> {
  oEngine ??= (async () => {
    const { createWorker, OEM } = await import('tesseract.js')
    const sBase = `${import.meta.env.BASE_URL}ocr/`
    const oWorker = await createWorker('eng', OEM.LSTM_ONLY, { workerPath: `${sBase}worker.min.js`, corePath: sBase, langPath: sBase, gzip: true, workerBlobURL: false })
    return engineFromWorker(oWorker, toCanvas)
  })().catch((oError: unknown) => {
    oEngine = null // a failed download is tried again next time
    throw oError
  })
  return oEngine
}

function toCanvas(oRaster: Raster): HTMLCanvasElement {
  const oCanvas = document.createElement('canvas')
  oCanvas.width = oRaster.width
  oCanvas.height = oRaster.height
  oCanvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(oRaster.data), oRaster.width, oRaster.height), 0, 0)
  return oCanvas
}

/** Pixels of an image file; very big screenshots are scaled down to a readable size. */
async function rasterOf(oBlob: Blob): Promise<Raster> {
  const oBitmap = await createImageBitmap(oBlob)
  const fScale = Math.min(1, 1400 / oBitmap.width)
  const iWidth = Math.round(oBitmap.width * fScale)
  const iHeight = Math.round(oBitmap.height * fScale)
  const oCanvas = document.createElement('canvas')
  oCanvas.width = iWidth
  oCanvas.height = iHeight
  const oContext = oCanvas.getContext('2d', { willReadFrequently: true })!
  oContext.drawImage(oBitmap, 0, 0, iWidth, iHeight)
  oBitmap.close()
  const oImage = oContext.getImageData(0, 0, iWidth, iHeight)
  return { data: oImage.data, width: iWidth, height: iHeight }
}

/** Reads a screenshot of Bambu Studio («Resultado del corte») or Bambu Handy («Detalles de impresión»). */
export async function readShot(oBlob: Blob): Promise<SliceShot | null> {
  const [oRaster, oReady] = await Promise.all([rasterOf(oBlob), getEngine()])
  return readSliceShot(oRaster, oReady)
}

/** Image in the clipboard, or null when there is none or it cannot be read. */
export async function clipboardImage(): Promise<Blob | null> {
  try {
    if (!navigator.clipboard?.read) return null
    for (const oItem of await navigator.clipboard.read()) {
      const sType = oItem.types.find((sCandidate) => sCandidate.startsWith('image/'))
      if (sType) return await oItem.getType(sType)
    }
  } catch {
    /* permission refused or nothing readable */
  }
  return null
}
