/* Reads a Bambu Studio .3mf in the browser. Only the small metadata files and the
   plate renders are decompressed: the meshes (most of the file) are skipped. */

import { unzip, type UnzipFileInfo } from 'fflate'
import type { Plate } from '../domain/types'
import { analyzeGcode, type GcodeBreakdown } from './gcode'

export interface ThreeMfFilament {
  slot: number
  materialCode?: string
  type: string
  colorHex: string
  grams: number
  meters?: number
  // From the G-code (sliced files, after analyzePlates)
  modelG?: number
  supportG?: number
  flushG?: number
  towerG?: number
}

export interface ThreeMfPlate {
  index: number
  name: string // "Head Upper", or empty when the plate has no name
  objects: string[]
  oImage?: Blob // Metadata/plate_N.png: the plate rendered by Bambu Studio
  iPredictedMinutes?: number // only in sliced files
  fWeightG?: number
  aFilaments: ThreeMfFilament[]
  bGcode: boolean // Metadata/plate_N.gcode is in the file (.gcode.3mf)
  oBreakdown?: GcodeBreakdown // filled by analyzePlates()
}

export interface ThreeMfFile {
  oSource: File
  sFileName: string
  sPrinterModel?: string
  sSlicerVersion?: string
  // Model metadata written by MakerWorld / Bambu Studio in 3D/3dmodel.model
  sTitle?: string
  sDesigner?: string
  sLicense?: string // as written in the file, e.g. "BY-NC-SA" or "Standard Digital File License"
  sModelUrl?: string // page of the model, when the metadata names it (no standard field: best effort)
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

const WANTED = /^(Metadata\/(model_settings\.config|slice_info\.config|plate_\d+\.png|thumbnail\.png)|3D\/3dmodel\.model)$/
const GCODE = /^Metadata\/plate_(\d+)\.gcode$/

const decodeXml = (sText: string) =>
  sText.replace(/&(amp|lt|gt|quot|apos|#\d+);/g, (_sEntity, sName: string) =>
    sName === 'amp' ? '&' : sName === 'lt' ? '<' : sName === 'gt' ? '>' : sName === 'quot' ? '"' : sName === 'apos' ? "'" : String.fromCharCode(Number(sName.slice(1))),
  )

/** Decompresses the entries the filter accepts; aSeen collects every entry name. */
function unzipSome(aBytes: Uint8Array, fnWanted: (sName: string) => boolean, aSeen?: string[]): Promise<Record<string, Uint8Array>> {
  return new Promise((fnResolve, fnReject) => {
    const filter = (oFile: UnzipFileInfo) => {
      aSeen?.push(oFile.name)
      return fnWanted(oFile.name)
    }
    unzip(aBytes, { filter }, (oError, mFiles) => (oError ? fnReject(oError) : fnResolve(mFiles)))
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
  const aNames: string[] = []
  try {
    mFiles = await unzipSome(new Uint8Array(await oFile.arrayBuffer()), (sName) => WANTED.test(sName), aNames)
  } catch {
    throw new Error('El fichero no es un .3mf válido.')
  }

  const mPlates = new Map<number, ThreeMfPlate>()
  const plateAt = (iIndex: number): ThreeMfPlate => {
    let oPlate = mPlates.get(iIndex)
    if (!oPlate) {
      oPlate = { index: iIndex, name: '', objects: [], aFilaments: [], bGcode: false }
      mPlates.set(iIndex, oPlate)
    }
    return oPlate
  }
  const aGcodePlates = aNames.map((sName) => GCODE.exec(sName)?.[1]).filter((sIndex): sIndex is string => !!sIndex).map(Number)

  // Model metadata: it sits at the top of the model file, before any mesh
  const oModelMeta: Record<string, string> = {}
  const aModelObjects: string[] = []
  const aModelBytes = mFiles['3D/3dmodel.model']
  if (aModelBytes) {
    const sHead = new TextDecoder().decode(aModelBytes.subarray(0, 262_144))
    for (const oMatch of sHead.matchAll(/<metadata\s+name="([^"]+)"[^>]*>([^<]*)<\/metadata>/g)) oModelMeta[oMatch[1]] = decodeXml(oMatch[2]).trim()
    // Names of the objects, for a file that carries no plate configuration
    for (const oMatch of sHead.matchAll(/<object\s[^>]*name="([^"]*)"/g)) if (oMatch[1]) aModelObjects.push(decodeXml(oMatch[1]).trim())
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

  // A plain .3mf (from a CAD or a model page, not from Bambu Studio) has no plates:
  // its package thumbnail and its objects make the single plate it stands for
  const aThumbnail = mFiles['Metadata/thumbnail.png']
  if (aThumbnail && ![...mPlates.values()].some((oPlate) => oPlate.oImage)) {
    const oPlate = plateAt(mPlates.size ? Math.min(...mPlates.keys()) : 1)
    oPlate.oImage = new Blob([aThumbnail as BlobPart], { type: 'image/png' })
    if (oPlate.objects.length === 0) oPlate.objects = aModelObjects
  }

  for (const iIndex of aGcodePlates) plateAt(iIndex).bGcode = true

  const aPlates = [...mPlates.values()]
    .filter((oPlate) => oPlate.oImage || oPlate.objects.length > 0 || oPlate.bGcode)
    .sort((oLeft, oRight) => oLeft.index - oRight.index)
  if (aPlates.length === 0) throw new Error('El .3mf no contiene placas con imagen. Guardarlo desde Bambu Studio las incluye.')
  return {
    oSource: oFile,
    sFileName: oFile.name,
    sPrinterModel,
    sSlicerVersion,
    ...(oModelMeta.Title ? { sTitle: oModelMeta.Title } : {}),
    ...(oModelMeta.Designer ? { sDesigner: oModelMeta.Designer } : {}),
    ...(oModelMeta.License ? { sLicense: oModelMeta.License } : {}),
    ...(modelUrlOf(oModelMeta) ? { sModelUrl: modelUrlOf(oModelMeta) } : {}),
    aPlates,
  }
}

/* Model pages a link may point to; image servers (MakerWorld covers on bblmw.com) are left out */
const MODEL_SITES = /^https?:\/\/(www\.)?(makerworld\.com|printables\.com|thingiverse\.com|cults3d\.com|myminifactory\.com)\//i

/* Descriptions are HTML that MakerWorld stores escaped once more (&#34; &gt; …) */
const HTML_ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }
const decodeEntities = (sText: string): string =>
  sText.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (sWhole, sCode: string) => {
    if (sCode[0] !== '#') return HTML_ENTITIES[sCode.toLowerCase()] ?? sWhole
    const iCode = sCode[1].toLowerCase() === 'x' ? parseInt(sCode.slice(2), 16) : parseInt(sCode.slice(1), 10)
    return Number.isFinite(iCode) ? String.fromCodePoint(iCode) : sWhole
  })

/* Free-text fields: their links usually point to other models (remixed original, related kits) */
const DESCRIPTION_KEYS = new Set(['Description', 'ProfileDescription'])

function modelLinkIn(sValue: string): string | undefined {
  // Entities are decoded until stable: some files escape the HTML twice
  let sText = sValue
  for (let sPrevious = ''; sPrevious !== sText; ) [sPrevious, sText] = [sText, decodeEntities(sText)]
  for (const oFound of sText.matchAll(/https?:\/\/[^\s"'<>]+/g)) {
    if (MODEL_SITES.test(oFound[0])) return oFound[0].replace(/[).,;]+$/, '')
  }
  return undefined
}

/** The model page named by the metadata: a link to a model site, MakerWorld's ids, or else a link in the description. */
export function modelUrlOf(oMeta: Record<string, string>): string | undefined {
  const aEntries = Object.entries(oMeta)
  for (const [sKey, sValue] of aEntries) {
    const sLink = DESCRIPTION_KEYS.has(sKey) ? undefined : modelLinkIn(sValue)
    if (sLink) return sLink
  }
  const sModelId = oMeta.DesignModelId ?? oMeta.ModelId
  if (sModelId && /^\d+$/.test(sModelId)) {
    const sProfileId = oMeta.DesignProfileId ?? oMeta.ProfileId
    return `https://makerworld.com/es/models/${sModelId}${sProfileId && /^\d+$/.test(sProfileId) ? `#profileId-${sProfileId}` : ''}`
  }
  for (const [sKey, sValue] of aEntries) {
    const sLink = DESCRIPTION_KEYS.has(sKey) ? modelLinkIn(sValue) : undefined
    if (sLink) return sLink
  }
  return undefined
}

/**
 * Reads the G-code of the given plates (sliced files only) and fills
 * oBreakdown, plus the per-filament groups. One plate is decompressed at a
 * time so memory stays at the size of the largest G-code.
 */
export async function analyzePlates(
  oFile: ThreeMfFile,
  aPlates: ThreeMfPlate[],
  fnProgress?: (iDone: number, iTotal: number, fShare: number) => void,
): Promise<void> {
  const aPending = aPlates.filter((oPlate) => oPlate.bGcode && !oPlate.oBreakdown)
  if (aPending.length === 0) return
  const aBytes = new Uint8Array(await oFile.oSource.arrayBuffer())
  for (const [iDone, oPlate] of aPending.entries()) {
    const sPath = `Metadata/plate_${oPlate.index}.gcode`
    const aGcode = (await unzipSome(aBytes, (sName) => sName === sPath))[sPath]
    if (!aGcode) continue
    oPlate.oBreakdown = await analyzeGcode(aGcode, oPlate.aFilaments, (fShare) => fnProgress?.(iDone, aPending.length, fShare))
    const mBySlot = new Map(oPlate.oBreakdown.aFilaments.map((oFilament) => [oFilament.slot, oFilament]))
    for (const oFilament of oPlate.aFilaments) {
      const oSplit = mBySlot.get(oFilament.slot)
      if (oSplit) Object.assign(oFilament, { modelG: oSplit.modelG, supportG: oSplit.supportG, flushG: oSplit.flushG, towerG: oSplit.towerG })
    }
  }
}

/** Model + support and flushed + prime tower of an analysed plate, as the print fields take them. */
export function plateSplit(oPlate: Pick<ThreeMfPlate, 'oBreakdown'>): { modelG: number; purgeG: number } | null {
  const oBreakdown = oPlate.oBreakdown
  if (!oBreakdown) return null
  return {
    modelG: Math.round((oBreakdown.fModelG + oBreakdown.fSupportG) * 100) / 100,
    purgeG: Math.round((oBreakdown.fFlushG + oBreakdown.fTowerG) * 100) / 100,
  }
}

/**
 * A .3mf saved as a project («Guardar proyecto») carries no time and no grams:
 * only an export of the sliced plates does. Said wherever a .3mf is opened, so
 * the figures do not end up typed by hand.
 */
export const UNSLICED_NOTICE =
  'Sin laminar: no trae tiempo ni gramos. Laminar todas las placas y guardar el proyecto, o exportarlas laminadas (.gcode.3mf), que además separa modelo y purga.'

export const isUnsliced = (oFile: Pick<ThreeMfFile, 'aPlates'>): boolean =>
  oFile.aPlates.length > 0 && oFile.aPlates.every((oPlate) => !oPlate.bGcode && !oPlate.iPredictedMinutes && !oPlate.fWeightG)

/** "Placa 3 · Head Upper" */
export const plateLabel = (oPlate: Pick<ThreeMfPlate, 'index' | 'name'>): string =>
  oPlate.name ? `Placa ${oPlate.index} · ${oPlate.name}` : `Placa ${oPlate.index}`

/** Prediction of a plate as stored with the piece. */
export const toPlate = (oPlate: ThreeMfPlate): Plate => ({
  index: oPlate.index,
  name: oPlate.name,
  ...(oPlate.iPredictedMinutes ? { predictedMinutes: oPlate.iPredictedMinutes } : {}),
  ...(oPlate.fWeightG ? { predictedG: oPlate.fWeightG } : {}),
  ...(plateSplit(oPlate) ?? {}),
  filaments: oPlate.aFilaments.map(({ slot, materialCode, type, colorHex, grams, meters, modelG, supportG, flushG, towerG }) => ({
    slot,
    type,
    colorHex,
    grams,
    ...(materialCode ? { materialCode } : {}),
    ...(meters ? { meters } : {}),
    ...(modelG !== undefined ? { modelG, supportG, flushG, towerG } : {}),
  })),
  objects: oPlate.objects,
})
