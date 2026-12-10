/* Colour names → swatches. A name resolves, in order, to: one of the user's
   spools with that colour, the Bambu Lab catalogue (same product line first),
   or nothing (the UI then draws an empty, dashed swatch). */

import { BAMBU_COLORS, BAMBU_LINES, type BambuColorRow } from './bambuColors'
import type { Filament } from './types'

export interface ColorOption {
  title: string // colour name as stored
  sSwatch: string // CSS background: a hex or a gradient
  sSubtitle?: string // product lines that offer it
  sLine?: string
  aHex: string[]
}

export const normalizeName = (sName: string): string =>
  sName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** CSS background for one or more hex colours (gradients and multicolour spools). */
export function swatchBackground(aHex: string[]): string {
  if (aHex.length === 0) return ''
  if (aHex.length === 1) return aHex[0]
  return `linear-gradient(135deg, ${aHex.join(', ')})`
}

/* Lines in the order they are preferred when a name exists in several of them */
const LINE_PRIORITY = ['PLA Basic', 'PLA Matte', 'PLA Silk+', 'PLA Silk', 'PETG HF', 'PETG Basic', 'PLA Translucent']
const lineRank = (sLine: string): number => {
  const iIndex = LINE_PRIORITY.indexOf(sLine)
  return iIndex === -1 ? LINE_PRIORITY.length + BAMBU_LINES.indexOf(sLine) : iIndex
}

/* Catalogue indexed by normalized Spanish and English names */
const mByName = new Map<string, BambuColorRow[]>()
for (const oRow of BAMBU_COLORS) {
  for (const sName of [oRow[1], oRow[2]]) {
    if (!sName) continue
    const sKey = normalizeName(sName)
    const aRows = mByName.get(sKey) ?? []
    if (!aRows.includes(oRow)) aRows.push(oRow)
    mByName.set(sKey, aRows)
  }
}
for (const aRows of mByName.values()) aRows.sort((oLeft, oRight) => lineRank(oLeft[0]) - lineRank(oRight[0]))

/** Catalogue entry for a colour name, preferring the given product line. Handles "Silk Gris"-style names. */
export function findBambuColor(sName: string, sLine?: string): BambuColorRow | undefined {
  const sKey = normalizeName(sName)
  const aRows = mByName.get(sKey)
  if (aRows?.length) return (sLine && aRows.find((oRow) => oRow[0] === sLine)) || aRows[0]
  // "Silk Gris", "Matte Negro": the first word names the line
  const [sFirst, ...aRest] = sKey.split(' ')
  if (aRest.length === 0) return undefined
  const aCandidates = mByName.get(aRest.join(' ')) ?? []
  return aCandidates.find((oRow) => normalizeName(oRow[0]).includes(sFirst)) ?? aCandidates[0]
}

/** Every colour the catalogue offers for one product line (all lines if unknown). */
export function lineColorOptions(sLine: string | undefined): ColorOption[] {
  const aRows = BAMBU_COLORS.filter((oRow) => !sLine || oRow[0] === sLine)
  const aSource = aRows.length ? aRows : BAMBU_COLORS
  return aSource.map((oRow) => ({
    title: oRow[1],
    sSwatch: swatchBackground(oRow[3]),
    sSubtitle: aRows.length ? oRow[2] : oRow[0],
    sLine: oRow[0],
    aHex: oRow[3],
  }))
}

/** Resolves the swatch for a colour name used in a print. */
export function colorSwatch(sName: string, aFilaments: Filament[]): string {
  const sKey = normalizeName(sName)
  const oSpool = aFilaments.find((oFilament) => oFilament.colorHex && normalizeName(oFilament.color) === sKey)
  if (oSpool?.colorHex) return oSpool.colorHex
  const oRow = findBambuColor(sName)
  return oRow ? swatchBackground(oRow[3]) : ''
}

/**
 * Options for the "Colores" picker of a print: colours already used first
 * (spools and other prints), then every other name in the Bambu catalogue.
 */
export function printColorOptions(aFilaments: Filament[], aUsedNames: string[]): ColorOption[] {
  const mOptions = new Map<string, ColorOption>()
  const add = (sTitle: string, sSwatch: string, sSubtitle?: string, aHex: string[] = []) => {
    const sKey = normalizeName(sTitle)
    if (!sKey || mOptions.has(sKey)) return
    mOptions.set(sKey, { title: sTitle, sSwatch, sSubtitle, aHex })
  }
  for (const oFilament of aFilaments) {
    if (oFilament.color) add(oFilament.color, oFilament.colorHex ?? '', `Bobina: ${oFilament.name}`, oFilament.colorHex ? [oFilament.colorHex] : [])
  }
  for (const sName of aUsedNames) add(sName, colorSwatch(sName, aFilaments), 'Usado en impresiones')

  // Catalogue: one option per name, listing the lines that sell it
  const mLines = new Map<string, { oRow: BambuColorRow; aLines: string[] }>()
  for (const oRow of BAMBU_COLORS) {
    const sKey = normalizeName(oRow[1])
    const oEntry = mLines.get(sKey)
    if (oEntry) oEntry.aLines.push(oRow[0])
    else mLines.set(sKey, { oRow, aLines: [oRow[0]] })
  }
  const aCatalog = [...mLines.values()].sort((oLeft, oRight) => oLeft.oRow[1].localeCompare(oRight.oRow[1], 'es'))
  for (const { oRow, aLines } of aCatalog) {
    const oBest = findBambuColor(oRow[1]) ?? oRow
    const sLines = aLines.length > 3 ? `${aLines.slice(0, 3).join(', ')} y ${aLines.length - 3} más` : aLines.join(', ')
    add(oRow[1], swatchBackground(oBest[3]), sLines, oBest[3])
  }
  return [...mOptions.values()]
}
