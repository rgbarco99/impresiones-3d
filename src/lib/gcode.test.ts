import { describe, expect, it } from 'vitest'
import { analyzeGcode, breakdownFrom, GcodeAnalyzer, roleOf } from './gcode'

/* Two filaments, relative extrusion: model and support on T0, a filament
   change with flushing, prime tower and model on T1, end G-code. */
const SAMPLE = `; HEADER_BLOCK_START
; BambuStudio 02.03.00.70
; filament_density: 1.26,1.24
; filament_diameter: 1.75,1.75
; HEADER_BLOCK_END
M83
G1 X10 Y10 E5 ; purge line before any feature
; FEATURE: Outer wall
G1 X20 Y10 E10
G1 E-0.8 F1800
G1 E0.8 F1800
G1 X30 Y10 E5
; FEATURE: Support interface
G1 X40 Y10 E4
M620 S1A
T1
M621 S1A
; FLUSH_START
G1 E20 F523
G1 E2 F50
; FLUSH_END
G1 E-2 F1800
G1 E2 F300
; FEATURE: Prime tower
G1 X200 Y200 E6
; FEATURE: Sparse infill
G1 X50 Y50 E10
T1000
G1 X60 Y50 E1
; FEATURE: Custom
G1 X0 Y0 E3
T255
`

describe('roleOf', () => {
  it('groups features the way Bambu Studio reports them', () => {
    expect(roleOf('Prime tower')).toBe('tower')
    expect(roleOf('Support transition')).toBe('support')
    expect(roleOf('Custom')).toBe('other')
    expect(roleOf('Overhang wall')).toBe('model')
  })
})

describe('GcodeAnalyzer', () => {
  it('splits millimetres by filament and group', () => {
    const oAnalyzer = new GcodeAnalyzer()
    oAnalyzer.push(SAMPLE)
    const mMm = oAnalyzer.finish()
    expect(mMm.get(0)).toEqual({ model: 15, support: 4, tower: 0, flush: 0, other: 5 })
    // T1000 is a firmware tool: the next extrusion stays on T1
    expect(mMm.get(1)).toEqual({ model: 11, support: 0, tower: 6, flush: 22, other: 3 })
    expect(mMm.has(1000)).toBe(false)
  })

  it('reads lines split across chunks', () => {
    const oAnalyzer = new GcodeAnalyzer()
    for (let iIndex = 0; iIndex < SAMPLE.length; iIndex += 7) oAnalyzer.push(SAMPLE.slice(iIndex, iIndex + 7))
    expect(oAnalyzer.finish().get(1)?.flush).toBe(22)
  })

  it('follows absolute extrusion and G92 resets', () => {
    const oAnalyzer = new GcodeAnalyzer()
    oAnalyzer.push('M82\nG92 E0\n; FEATURE: Inner wall\nG1 X1 Y1 E2\nG1 X2 Y1 E5\nG1 E4\nG1 E5\nG92 E0\nG1 X3 Y1 E1.5\n')
    expect(oAnalyzer.finish().get(0)?.model).toBe(6.5)
  })

  it('uses the header density when there is no slice data', () => {
    const oAnalyzer = new GcodeAnalyzer()
    oAnalyzer.push(SAMPLE)
    const fArea = Math.PI * 0.875 ** 2
    expect(oAnalyzer.gramsPerMm(0)).toBeCloseTo((fArea * 1.26) / 1000, 8)
    expect(oAnalyzer.gramsPerMm(1)).toBeCloseTo((fArea * 1.24) / 1000, 8)
  })
})

describe('breakdownFrom', () => {
  it('scales each filament to its sliced grams', () => {
    const oAnalyzer = new GcodeAnalyzer()
    oAnalyzer.push(SAMPLE)
    // 19 mm counted on slot 1 and 39 mm on slot 2 (other excluded)
    const oResult = breakdownFrom(oAnalyzer, [
      { slot: 1, grams: 1.9, meters: 0.019 },
      { slot: 2, grams: 3.9, meters: 0.039 },
    ])
    expect(oResult.aFilaments).toEqual([
      { slot: 1, modelG: 1.5, supportG: 0.4, flushG: 0, towerG: 0 },
      { slot: 2, modelG: 1.1, supportG: 0, flushG: 2.2, towerG: 0.6 },
    ])
    expect(oResult.fModelG).toBe(2.6)
    expect(oResult.fFlushG + oResult.fTowerG).toBeCloseTo(2.8, 6)
    expect(oResult.fScale).toBeCloseTo(1, 6)
    expect(oResult.fOtherG).toBeCloseTo(0.8, 6)
  })

  it('analyses bytes in slices', async () => {
    const aBytes = new TextEncoder().encode(SAMPLE.repeat(3))
    const aShares: number[] = []
    const oResult = await analyzeGcode(aBytes, [], (fShare) => aShares.push(fShare))
    expect(aShares.at(-1)).toBe(1)
    expect(oResult.aFilaments.map((oFilament) => oFilament.slot)).toEqual([1, 2])
    expect(oResult.fScale).toBe(1)
  })
})
