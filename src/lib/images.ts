/* Prepares an image before it goes to the data repo: transparent margins are
   cropped (plate renders have a lot), the size is capped and it is encoded as
   WebP (PNG where the browser cannot encode WebP). Transparency is kept. */

export interface PreparedImage {
  oBlob: Blob
  sExtension: 'webp' | 'png' | 'jpg'
}

const ALPHA_THRESHOLD = 8

/** Bounding box of the non-transparent pixels, or null if the image is opaque everywhere at the edges. */
function opaqueBox(oContext: CanvasRenderingContext2D, iWidth: number, iHeight: number) {
  const aPixels = oContext.getImageData(0, 0, iWidth, iHeight).data
  let iLeft = iWidth
  let iTop = iHeight
  let iRight = -1
  let iBottom = -1
  for (let iY = 0; iY < iHeight; iY++) {
    const iRow = iY * iWidth * 4
    for (let iX = 0; iX < iWidth; iX++) {
      if (aPixels[iRow + iX * 4 + 3] > ALPHA_THRESHOLD) {
        if (iX < iLeft) iLeft = iX
        if (iX > iRight) iRight = iX
        if (iY < iTop) iTop = iY
        if (iY > iBottom) iBottom = iY
      }
    }
  }
  if (iRight < 0) return null
  return { iLeft, iTop, iWidth: iRight - iLeft + 1, iHeight: iBottom - iTop + 1 }
}

const toBlob = (oCanvas: HTMLCanvasElement, sType: string, fQuality: number): Promise<Blob | null> =>
  new Promise((fnResolve) => oCanvas.toBlob(fnResolve, sType, fQuality))

export async function prepareImage(oSource: Blob, iMaxSize = 640): Promise<PreparedImage> {
  let oBitmap: ImageBitmap
  try {
    oBitmap = await createImageBitmap(oSource)
  } catch {
    throw new Error('No se puede leer la imagen.')
  }

  // 1. Draw at full size to find the visible area
  const oFull = document.createElement('canvas')
  oFull.width = oBitmap.width
  oFull.height = oBitmap.height
  const oFullContext = oFull.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D
  oFullContext.drawImage(oBitmap, 0, 0)
  const oFound = opaqueBox(oFullContext, oFull.width, oFull.height)
  const bTransparentEdges = !!oFound && (oFound.iWidth < oFull.width || oFound.iHeight < oFull.height)
  const oBox = oFound ?? { iLeft: 0, iTop: 0, iWidth: oFull.width, iHeight: oFull.height }

  // 2. Renders with transparent margins: square crop around the piece so thumbnails stay
  //    centred. Photos: same framing, only scaled down.
  const fMargin = bTransparentEdges ? 1.08 : 1
  const iFrameWidth = bTransparentEdges ? Math.round(Math.max(oBox.iWidth, oBox.iHeight) * fMargin) : oBox.iWidth
  const iFrameHeight = bTransparentEdges ? iFrameWidth : oBox.iHeight
  const fScale = Math.min(1, iMaxSize / Math.max(iFrameWidth, iFrameHeight))
  const oOut = document.createElement('canvas')
  oOut.width = Math.max(1, Math.round(iFrameWidth * fScale))
  oOut.height = Math.max(1, Math.round(iFrameHeight * fScale))
  const oOutContext = oOut.getContext('2d') as CanvasRenderingContext2D
  oOutContext.imageSmoothingQuality = 'high'
  const fOffsetX = (iFrameWidth - oBox.iWidth) / 2
  const fOffsetY = (iFrameHeight - oBox.iHeight) / 2
  oOutContext.drawImage(
    oFull,
    oBox.iLeft,
    oBox.iTop,
    oBox.iWidth,
    oBox.iHeight,
    fOffsetX * fScale,
    fOffsetY * fScale,
    oBox.iWidth * fScale,
    oBox.iHeight * fScale,
  )
  oBitmap.close()

  const oWebp = await toBlob(oOut, 'image/webp', 0.86)
  if (oWebp && oWebp.type === 'image/webp') return { oBlob: oWebp, sExtension: 'webp' }
  if (!oFound || !bTransparentEdges) {
    const oJpeg = await toBlob(oOut, 'image/jpeg', 0.86)
    if (oJpeg) return { oBlob: oJpeg, sExtension: 'jpg' }
  }
  const oPng = await toBlob(oOut, 'image/png', 1)
  if (!oPng) throw new Error('No se puede convertir la imagen.')
  return { oBlob: oPng, sExtension: 'png' }
}

export function blobToBase64(oBlob: Blob): Promise<string> {
  return new Promise((fnResolve, fnReject) => {
    const oReader = new FileReader()
    oReader.onload = () => fnResolve(String(oReader.result).split(',')[1] ?? '')
    oReader.onerror = () => fnReject(oReader.error)
    oReader.readAsDataURL(oBlob)
  })
}
