/* OcrEngine (sliceShot.ts) on top of a tesseract.js worker. The image handed to
   tesseract is built by the caller: a canvas in the browser, a PNG in tests. */

import type { Worker } from 'tesseract.js'
import type { OcrEngine, OcrLine, Raster } from './sliceShot'

// tesseract page segmentation modes used here (PSM.AUTO and PSM.SINGLE_LINE); debug_file
// silences its diagnostics («Estimating resolution as…»), printed as console errors
const PSM_AUTO = '3'
const PSM_SINGLE_LINE = '7'

export function engineFromWorker(oWorker: Worker, fnImage: (oRaster: Raster) => unknown): OcrEngine {
  return {
    async lines(oImage: Raster): Promise<OcrLine[]> {
      await oWorker.setParameters({ tessedit_pageseg_mode: PSM_AUTO as never, tessedit_char_whitelist: '', debug_file: '/dev/null' })
      const { data } = await oWorker.recognize(fnImage(oImage) as never, {}, { blocks: true, text: false })
      const aLines: OcrLine[] = []
      for (const oBlock of data.blocks ?? [])
        for (const oParagraph of oBlock.paragraphs)
          for (const oLine of oParagraph.lines) {
            const aWords = oLine.words.map((oWord) => ({ text: oWord.text, ...oWord.bbox }))
            if (aWords.length) aLines.push({ text: oLine.text.trim(), ...oLine.bbox, words: aWords })
          }
      return aLines.sort((oLeft, oRight) => oLeft.y0 - oRight.y0)
    },
    async line(oImage: Raster, sWhitelist = ''): Promise<string> {
      await oWorker.setParameters({ tessedit_pageseg_mode: PSM_SINGLE_LINE as never, tessedit_char_whitelist: sWhitelist, debug_file: '/dev/null' })
      const { data } = await oWorker.recognize(fnImage(oImage) as never, {}, { text: true })
      return (data.text ?? '').trim()
    },
  }
}
