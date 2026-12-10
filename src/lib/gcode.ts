/* Splits the filament of a Bambu Studio plate G-code into the groups Bambu
   Studio shows after slicing: model, support, flushed and prime tower, per
   filament. The G-code is fed in text chunks, so a large file never has to be
   held as one string.

   How each group is recognised:
   - "; FEATURE: <role>" (";TYPE:<role>" in other slicers) sets the role of
     the following moves: Prime tower → tower, Support* → support, Custom
     (start and end G-code) → other, anything else → model.
   - Everything extruded between "; FLUSH_START" and "; FLUSH_END" is flushed
     filament, whatever the role, including pure E moves without X/Y.
   - Outside flushing, only moves with X or Y count: a lone positive E is the
     un-retraction that follows a retraction.
   - "T<n>" selects filament n (0-based; slot n + 1 in slice_info). Firmware
     tool numbers (T255, T1000, T65535…) are internal operations and ignored.
   - M82/M83 switch absolute/relative E; G92 E resets the absolute origin. */

export type GcodeRole = 'model' | 'support' | 'tower' | 'flush' | 'other'
const ROLES: GcodeRole[] = ['model', 'support', 'tower', 'flush', 'other']

type RoleTotals = Record<GcodeRole, number>
const emptyTotals = (): RoleTotals => ({ model: 0, support: 0, tower: 0, flush: 0, other: 0 })

/** Grams of one filament of the plate, by group. */
export interface GcodeFilamentBreakdown {
  slot: number // 1-based, as slice_info.config numbers filaments
  modelG: number
  supportG: number
  flushG: number
  towerG: number
}

export interface GcodeBreakdown {
  aFilaments: GcodeFilamentBreakdown[]
  fModelG: number
  fSupportG: number
  fFlushG: number
  fTowerG: number
  fOtherG: number // start/end G-code (purge line…), outside every group
  fRawG: number // model + support + flush + tower before matching slice_info
  fScale: number // factor applied so each filament adds up to its sliced grams (1 = none)
}

const MAX_TOOL = 64 // real filaments; higher T numbers are firmware operations
const DEFAULT_DENSITY = 1.24
const DEFAULT_DIAMETER = 1.75

export function roleOf(sFeature: string): GcodeRole {
  const sName = sFeature.trim().toLowerCase()
  if (sName.includes('prime tower') || sName.includes('wipe tower')) return 'tower'
  if (sName.startsWith('support')) return 'support'
  if (sName === 'custom' || sName === '') return 'other'
  return 'model'
}

const parseList = (sValue: string): number[] =>
  sValue
    .split(',')
    .map((sPart) => Number(sPart.trim()))
    .map((fValue) => (Number.isFinite(fValue) && fValue > 0 ? fValue : 0))

const round2 = (fValue: number) => Math.round(fValue * 100) / 100

export class GcodeAnalyzer {
  private sCarry = ''
  private sRole: GcodeRole = 'other'
  private bFlushing = false
  private bRelative = false
  private fLastE = 0
  private iTool = 0
  private aDensity: number[] = []
  private aDiameter: number[] = []
  private readonly mMm = new Map<number, RoleTotals>()

  /** Feeds the next piece of text; lines may be split across chunks. */
  push(sChunk: string): void {
    const sText = this.sCarry + sChunk
    let iStart = 0
    for (;;) {
      const iEnd = sText.indexOf('\n', iStart)
      if (iEnd < 0) break
      this.line(sText.slice(iStart, iEnd))
      iStart = iEnd + 1
    }
    this.sCarry = sText.slice(iStart)
  }

  /** Millimetres of filament by tool (0-based) and group, after the last chunk. */
  finish(): Map<number, RoleTotals> {
    if (this.sCarry) this.line(this.sCarry)
    this.sCarry = ''
    return this.mMm
  }

  /** Grams per millimetre of a tool from the densities and diameters in the header. */
  gramsPerMm(iTool: number): number {
    const fDensity = this.aDensity[iTool] || this.aDensity[0] || DEFAULT_DENSITY
    const fDiameter = this.aDiameter[iTool] || this.aDiameter[0] || DEFAULT_DIAMETER
    return (Math.PI * (fDiameter / 2) ** 2 * fDensity) / 1000 // mm³ × g/cm³ → g
  }

  private add(fMm: number, sRole: GcodeRole) {
    let oTotals = this.mMm.get(this.iTool)
    if (!oTotals) {
      oTotals = emptyTotals()
      this.mMm.set(this.iTool, oTotals)
    }
    oTotals[sRole] += fMm
  }

  private comment(sComment: string) {
    const sBody = sComment.replace(/^;\s*/, '')
    if (sBody.startsWith('FLUSH_START')) this.bFlushing = true
    else if (sBody.startsWith('FLUSH_END')) this.bFlushing = false
    else if (sBody.startsWith('FEATURE:')) this.sRole = roleOf(sBody.slice(8))
    else if (sBody.startsWith('TYPE:')) this.sRole = roleOf(sBody.slice(5))
    else if (sBody.startsWith('filament_density')) this.aDensity = parseList(sBody.replace(/^filament_density\s*[:=]\s*/, ''))
    else if (sBody.startsWith('filament_diameter')) this.aDiameter = parseList(sBody.replace(/^filament_diameter\s*[:=]\s*/, ''))
  }

  private line(sRaw: string) {
    const sLine = sRaw.trim()
    if (!sLine) return
    if (sLine.charCodeAt(0) === 59 /* ; */) return this.comment(sLine)
    const iComment = sLine.indexOf(';')
    const sCode = (iComment >= 0 ? sLine.slice(0, iComment) : sLine).trim()
    if (!sCode) return
    const aWords = sCode.split(/\s+/)
    const sCommand = aWords[0].toUpperCase()

    if (sCommand === 'G1' || sCommand === 'G0' || sCommand === 'G2' || sCommand === 'G3') {
      let fE: number | undefined
      let bMoves = false
      for (let iWord = 1; iWord < aWords.length; iWord++) {
        const sLetter = aWords[iWord].charAt(0).toUpperCase()
        if (sLetter === 'E') fE = Number(aWords[iWord].slice(1))
        else if (sLetter === 'X' || sLetter === 'Y' || (sCommand !== 'G1' && sCommand !== 'G0' && (sLetter === 'I' || sLetter === 'J'))) bMoves = true
      }
      if (fE === undefined || !Number.isFinite(fE)) return
      const fDelta = this.bRelative ? fE : fE - this.fLastE
      if (!this.bRelative) this.fLastE = fE
      if (fDelta <= 0) return
      if (this.bFlushing) this.add(fDelta, 'flush')
      else if (bMoves) this.add(fDelta, this.sRole)
      return
    }
    if (sCommand === 'M83') this.bRelative = true
    else if (sCommand === 'M82') this.bRelative = false
    else if (sCommand === 'G92') {
      const sE = aWords.find((sWord) => sWord.charAt(0).toUpperCase() === 'E')
      if (sE) this.fLastE = Number(sE.slice(1)) || 0
    } else if (/^T\d+$/.test(sCommand)) {
      const iTool = Number(sCommand.slice(1))
      if (iTool < MAX_TOOL) this.iTool = iTool
    }
  }
}

/**
 * Grams by group for a plate. aSliced (slice_info.config) gives the grams and
 * metres of each filament: when present they set the grams per millimetre and
 * each filament is scaled so its groups add up to the sliced total, which is
 * what Bambu Studio reports. Without it, the densities of the G-code header
 * are used as they are.
 */
export function breakdownFrom(oAnalyzer: GcodeAnalyzer, aSliced: { slot: number; grams: number; meters?: number }[] = []): GcodeBreakdown {
  const mMm = oAnalyzer.finish()
  const mSliced = new Map(aSliced.map((oFilament) => [oFilament.slot, oFilament]))
  const aFilaments: GcodeFilamentBreakdown[] = []
  let fOtherG = 0
  let fRawG = 0
  let fScaledG = 0

  for (const [iTool, oMm] of [...mMm].sort(([iLeft], [iRight]) => iLeft - iRight)) {
    const iSlot = iTool + 1
    const oSliced = mSliced.get(iSlot)
    const fGramsPerMm = oSliced?.meters && oSliced.grams > 0 ? oSliced.grams / (oSliced.meters * 1000) : oAnalyzer.gramsPerMm(iTool)
    const oGrams = emptyTotals()
    for (const sRole of ROLES) oGrams[sRole] = oMm[sRole] * fGramsPerMm
    fOtherG += oGrams.other
    const fCounted = oGrams.model + oGrams.support + oGrams.flush + oGrams.tower
    if (fCounted <= 0) continue
    fRawG += fCounted
    const fFactor = oSliced && oSliced.grams > 0 ? oSliced.grams / fCounted : 1
    fScaledG += fCounted * fFactor
    aFilaments.push({
      slot: iSlot,
      modelG: round2(oGrams.model * fFactor),
      supportG: round2(oGrams.support * fFactor),
      flushG: round2(oGrams.flush * fFactor),
      towerG: round2(oGrams.tower * fFactor),
    })
  }

  const sum = (sKey: keyof Omit<GcodeFilamentBreakdown, 'slot'>) => round2(aFilaments.reduce((fTotal, oFilament) => fTotal + oFilament[sKey], 0))
  return {
    aFilaments,
    fModelG: sum('modelG'),
    fSupportG: sum('supportG'),
    fFlushG: sum('flushG'),
    fTowerG: sum('towerG'),
    fOtherG: round2(fOtherG),
    fRawG: round2(fRawG),
    fScale: fRawG > 0 ? fScaledG / fRawG : 1,
  }
}

/** Analyses G-code bytes in slices, yielding to the page between them so it stays responsive. */
export async function analyzeGcode(
  aBytes: Uint8Array,
  aSliced: { slot: number; grams: number; meters?: number }[] = [],
  fnProgress?: (fShare: number) => void,
): Promise<GcodeBreakdown> {
  const SLICE = 1 << 20
  const oAnalyzer = new GcodeAnalyzer()
  const oDecoder = new TextDecoder()
  for (let iOffset = 0; iOffset < aBytes.length; iOffset += SLICE) {
    const bLast = iOffset + SLICE >= aBytes.length
    oAnalyzer.push(oDecoder.decode(aBytes.subarray(iOffset, iOffset + SLICE), { stream: !bLast }))
    fnProgress?.(Math.min(1, (iOffset + SLICE) / aBytes.length))
    if (!bLast) await new Promise((fnResolve) => setTimeout(fnResolve, 0))
  }
  return breakdownFrom(oAnalyzer, aSliced)
}
