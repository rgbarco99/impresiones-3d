/* Reads a Bambu Studio .3mf in the browser. Only the small metadata files and the
   plate renders are decompressed: the meshes (most of the file) are skipped. */

import { unzip, type UnzipFileInfo } from 'fflate'
import type { Plate } from '../domain/types'

export interface ThreeMfFilament {
  slot: number
  materialCode?: string
  type: string
  colorHex: string
  grams: number
  meters?: number
}

export interface ThreeMfPlate {
  index: number
  name: string // "Head Upper", or empty when the plate has no name
  objects: string[]
  oImage?: Blob // Metadata/plate_N.png: the plate rendered by Bambu Studio
  iPredictedMinutes?: number // only in sliced files
  fWeightG?: number
  aFilaments: ThreeMfFilament[]
}

export interface ThreeMfFile {
  sFileName: string
  sPrinterModel?: string
  sSlicerVersion?: string
  aPlates: ThreeMfPlate[]
}

/* printer_model_id → name (Bambu Studio machine profiles) */
const PRINTER_MODELS: Record<string, string> = {
  'BL-P001': 'X1 Carbon',
  'BL-P002': 'X1',
  C11: 'P1P',
  C12: 'P1S',
  C13: 'X1E',
  N1: 'A1 mini',
  N2S: 'A1',
  N6: 'X2D',
  N7: 'P2S',
  N9: 'A2L',
  N10: 'H3C',
  N11: 'P3C',
  O1C2: 'H2C',
  O1D: 'H2D',
  O1E: 'H2D Pro',
  O1S: 'H2S',
}
export const OWN_PRINTER_MODEL = 'N6' // Bambu Lab X2D
export const printerName = (sModelId: string): string => PRINTER_MODELS[sModelId] ?? sModelId

const WANTED = /^Metadata\/(model_settings\.config|slice_info\.config|plate_\d+\.png)$/

function unzipMetadata(aBytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((fnResolve, fnReject) => {
    unzip(aBytes, { filter: (oFile: UnzipFileInfo) => WANTED.test(oFile.name) }, (oError, mFiles) =>
      oError ? fnReject(oError) : fnResolve(mFiles),
    )
  })
}

const oDecoder = new TextDecoder()
const parseXml = (aBytes: Uint8Array | undefined): Document | null =>
  aBytes ? new DOMParser().parseFromString(oDecoder.decode(aBytes), 'application/xml') : null

/** Value of <metadata key="…" value="…"/> among the direct children of an element. */
function meta(oElement: Element, sKey: string): string | undefined {
  for (const oChild of Array.from(oElement.children)) {
    if (oChild.tagName === 'metadata' && oChild.getAttribute('key') === sKey) return oChild.getAttribute('value') ?? undefined
  }
  return undefined
}

export async function readThreeMf(oFile: File): Promise<ThreeMfFile> {
  let mFiles: Record<string, Uint8Array>
  try {
    mFiles = await unzipMetadata(new Uint8Array(await oFile.arrayBuffer()))
  } catch {
    throw new Error('El fichero no es un .3mf válido.')
  }

  const mPlates = new Map<number, ThreeMfPlate>()
  const plateAt = (iIndex: number): ThreeMfPlate => {
    let oPlate = mPlates.get(iIndex)
    if (!oPlate) {
      oPlate = { index: iIndex, name: '', objects: [], aFilaments: [] }
      mPlates.set(iIndex, oPlate)
    }
    return oPlate
  }

  // Plate names and the objects on each plate
  const oSettings = parseXml(mFiles['Metadata/model_settings.config'])
  if (oSettings) {
    const mObjectNames = new Map<string, string>()
    for (const oObject of Array.from(oSettings.getElementsByTagName('object'))) {
      const sName = meta(oObject, 'name')
      const sId = oObject.getAttribute('id')
      if (sId && sName) mObjectNames.set(sId, sName)
    }
    for (const oPlateXml of Array.from(oSettings.getElementsByTagName('plate'))) {
      const iIndex = Number(meta(oPlateXml, 'plater_id'))
      if (!iIndex) continue
      const oPlate = plateAt(iIndex)
      oPlate.name = (meta(oPlateXml, 'plater_name') ?? '').trim()
      for (const oInstance of Array.from(oPlateXml.getElementsByTagName('model_instance'))) {
        const sName = mObjectNames.get(meta(oInstance, 'object_id') ?? '')
        if (sName) oPlate.objects.push(sName)
      }
    }
  }

  // Slicing results (sliced files only): time, weight and filaments per plate
  let sPrinterModel: string | undefined
  let sSlicerVersion: string | undefined
  const oSlice = parseXml(mFiles['Metadata/slice_info.config'])
  if (oSlice) {
    for (const oItem of Array.from(oSlice.getElementsByTagName('header_item'))) {
      if (oItem.getAttribute('key') === 'X-BBL-Client-Version') sSlicerVersion = oItem.getAttribute('value') ?? undefined
    }
    for (const oPlateXml of Array.from(oSlice.getElementsByTagName('plate'))) {
      const iIndex = Number(meta(oPlateXml, 'index'))
      if (!iIndex) continue
      const oPlate = plateAt(iIndex)
      const fSeconds = Number(meta(oPlateXml, 'prediction'))
      const fWeight = Number(meta(oPlateXml, 'weight'))
      if (fSeconds > 0) oPlate.iPredictedMinutes = Math.round(fSeconds / 60)
      if (fWeight > 0) oPlate.fWeightG = fWeight
      sPrinterModel ??= meta(oPlateXml, 'printer_model_id')
      oPlate.aFilaments = Array.from(oPlateXml.getElementsByTagName('filament')).map((oFilament) => ({
        slot: Number(oFilament.getAttribute('id')) || 0,
        materialCode: oFilament.getAttribute('tray_info_idx') ?? undefined,
        type: oFilament.getAttribute('type') ?? '',
        colorHex: (oFilament.getAttribute('color') ?? '').slice(0, 7).toUpperCase(),
        grams: Number(oFilament.getAttribute('used_g')) || 0,
        meters: Number(oFilament.getAttribute('used_m')) || undefined,
      }))
      if (oPlate.objects.length === 0) {
        oPlate.objects = Array.from(oPlateXml.getElementsByTagName('object'))
          .filter((oObject) => oObject.getAttribute('skipped') !== 'true')
          .map((oObject) => oObject.getAttribute('name') ?? '')
          .filter(Boolean)
      }
    }
  }

  // Plate renders
  for (const [sPath, aBytes] of Object.entries(mFiles)) {
    const oMatch = /plate_(\d+)\.png$/.exec(sPath)
    if (oMatch) plateAt(Number(oMatch[1])).oImage = new Blob([aBytes as BlobPart], { type: 'image/png' })
  }

  const aPlates = [...mPlates.values()].filter((oPlate) => oPlate.oImage || oPlate.objects.length > 0).sort((oLeft, oRight) => oLeft.index - oRight.index)
  if (aPlates.length === 0) throw new Error('El .3mf no contiene placas con imagen. Guardarlo desde Bambu Studio las incluye.')
  return { sFileName: oFile.name, sPrinterModel, sSlicerVersion, aPlates }
}

/** "Placa 3 · Head Upper" */
export const plateLabel = (oPlate: Pick<ThreeMfPlate, 'index' | 'name'>): string =>
  oPlate.name ? `Placa ${oPlate.index} · ${oPlate.name}` : `Placa ${oPlate.index}`

/** Prediction of a plate as stored with the piece. */
export const toPlate = (oPlate: ThreeMfPlate): Plate => ({
  index: oPlate.index,
  name: oPlate.name,
  ...(oPlate.iPredictedMinutes ? { predictedMinutes: oPlate.iPredictedMinutes } : {}),
  ...(oPlate.fWeightG ? { predictedG: oPlate.fWeightG } : {}),
  filaments: oPlate.aFilaments.map(({ slot, materialCode, type, colorHex, grams, meters }) => ({
    slot,
    type,
    colorHex,
    grams,
    ...(materialCode ? { materialCode } : {}),
    ...(meters ? { meters } : {}),
  })),
  objects: oPlate.objects,
})
