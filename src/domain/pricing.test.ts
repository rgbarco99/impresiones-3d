import { describe, expect, it } from 'vitest'
import { printCosts } from './calc'
import { defaultSettings } from './defaults'
import {
  averagePricePerGram,
  basisFromManual,
  basisFromPlates,
  basisFromProject,
  DEFAULT_PRICING,
  failureRate,
  pricingOf,
  quoteAll,
  quoteCircle,
  roundUp,
  tierLabel,
  tierPrices,
  withShareKeys,
  type CostBasis,
} from './pricing'
import type { Filament, Print } from './types'

const spool = (sId: string, sMaterial: string, sHex: string, fPrice: number): Filament => ({
  id: sId, createdAt: '', updatedAt: '', name: `${sMaterial} ${sId}`, brand: 'Bambu Lab', material: sMaterial, color: sId, colorHex: sHex,
  status: 'En uso', nominalWeightG: 1000, price: fPrice, usedBeforeG: 0, notify: false, amsSlot: 'A1',
})
const aFilaments = [spool('negro', 'PLA Basic', '#000000', 20), spool('blanco', 'PLA Basic', '#FFFFFF', 18), spool('oro', 'PLA Silk+', '#E4BD68', 30)]
const oSettings = defaultSettings() // 0,156 €/kWh · 0,047 kWh + 0,110 kW · 870 € / 5.000 h = 0,174 €/h
const oData = { settings: oSettings, shopping: [], prints: [] as Print[], filaments: aFilaments }
const TODAY = '2026-12-11'

const oBasis: CostBasis = { fFilament: 1, fElectricity: 0.1, fAmortization: 0.4, fMinutes: 120, fGrams: 50, bFailuresIncluded: false, bEstimated: false }

describe('roundUp', () => {
  it('never rounds down', () => {
    expect(roundUp(2.01, 0.5)).toBe(2.5)
    expect(roundUp(2.5, 0.5)).toBe(2.5)
    expect(roundUp(3.2, 1)).toBe(4)
    expect(roundUp(1.234, 0)).toBe(1.24)
  })
})

describe('quoteCircle', () => {
  const oInput = { oBasis, iUnits: 4, fFinishingHours: 0.5, fFailureRate: 0.1 }
  const [oFamily, oFriend, oFriendOfFriend, oCustomer, oPlatform] = quoteAll(DEFAULT_PRICING, oInput)

  it('family pays the filament only', () => {
    expect(oFamily.aLines.map((oLine) => oLine.sKey)).toEqual(['filament'])
    expect(oFamily.fPrice).toBe(1)
    expect(oFamily.fProfit).toBeCloseTo(1 - 1.5 - 0.15, 6) // electricity, amortization and expected failures are given away
  })
  it('a friend pays the full machine cost, rounded to 0,50', () => {
    expect(oFriend.fPassedOn).toBeCloseTo(1.5, 6)
    expect(oFriend.fPrice).toBe(1.5)
  })
  it('a friend of a friend adds failures, finishing and margin, with a minimum', () => {
    // (1,5 + 0,15 failures + 0,5 h × 8 €/h) × 1,3 = 7,345 → 7,50
    expect(oFriendOfFriend.fPassedOn).toBeCloseTo(5.65, 6)
    expect(oFriendOfFriend.fPrice).toBe(7.5)
    expect(oFriendOfFriend.fTotal).toBe(30)
  })
  it('a platform price covers its commission', () => {
    // (5,65 + 0,5 packaging) × 1,6 / 0,88 = 11,18 → 12
    expect(oCustomer.fPrice).toBe(10) // 6,15 × 1,6 = 9,84 → 10
    expect(oPlatform.fPrice).toBe(12)
    expect(oPlatform.fCommission).toBeCloseTo(1.44, 6)
    expect(oPlatform.fProfit).toBeCloseTo(12 - 1.44 - (1.5 + 0.15 + 0.5), 6)
  })
  it('applies the minimum price', () => {
    const oTiny = quoteCircle(DEFAULT_PRICING.circles[3], { oBasis: { ...oBasis, fFilament: 0.2, fAmortization: 0.05, fElectricity: 0.01 }, iUnits: 1, fFinishingHours: 0, fFailureRate: 0 }, DEFAULT_PRICING)
    expect(oTiny.bAtMinimum).toBe(true)
    expect(oTiny.fPrice).toBe(5)
  })
  it('does not add the failure surcharge when the piece already carries its failures', () => {
    const oPiece = quoteCircle(DEFAULT_PRICING.circles[2], { ...oInput, oBasis: { ...oBasis, bFailuresIncluded: true } }, DEFAULT_PRICING)
    expect(oPiece.aLines.some((oLine) => oLine.sKey === 'failures')).toBe(false)
  })
})

describe('pricingOf', () => {
  it('fills missing circles and fields with the defaults', () => {
    const oRules = pricingOf({ pricing: { ...DEFAULT_PRICING, finishingRate: 12, circles: [{ ...DEFAULT_PRICING.circles[1], marginPct: 10 }] } })
    expect(oRules.finishingRate).toBe(12)
    expect(oRules.circles).toHaveLength(5)
    expect(oRules.circles[1].marginPct).toBe(10)
    expect(pricingOf({}).circles[0].name).toBe('Familia')
  })
})

describe('cost basis', () => {
  it('prices sliced filaments with the matching spool and machine time at today rates', () => {
    const oPlates = basisFromPlates(
      [
        { minutes: 120, filaments: [{ slot: 1, type: 'PLA', colorHex: '#000000', grams: 40 }, { slot: 2, type: 'PLA', colorHex: '#FFFFFF', grams: 10 }] },
        { minutes: 60, filaments: [{ slot: 1, type: 'PETG', colorHex: '#FF0000', grams: 20 }] }, // no PETG spool: average of all
      ],
      2,
      oData,
      TODAY,
    )
    const fAverage = averagePricePerGram(aFilaments)
    expect(oPlates.fFilament).toBeCloseTo((40 * 0.02 + 10 * 0.018 + 20 * fAverage) / 2, 6)
    expect(oPlates.fElectricity).toBeCloseTo(((0.047 + 0.11 * 2) + (0.047 + 0.11 * 1)) * 0.156 / 2, 6)
    expect(oPlates.fAmortization).toBeCloseTo((3 * 870 / 5000) / 2, 6)
    expect(oPlates.fMinutes).toBe(90)
    expect(oPlates.bEstimated).toBe(true)
  })
  it('takes typed values', () => {
    const oManual = basisFromManual({ fGrams: 100, fPricePerKg: 20, fMinutes: 60, iPlates: 1 }, 1, oData, TODAY)
    expect(oManual.fFilament).toBeCloseTo(2, 6)
    expect(oManual.fElectricity).toBeCloseTo((0.047 + 0.11) * 0.156, 6)
  })
  it('sums a piece in parts, failed attempts included, over the complete pieces', () => {
    const aPrints: Print[] = [
      { id: 'a', createdAt: '', updatedAt: '', title: 'a', date: '2026-12-01', status: 'OK', units: 1, minutes: 60, usage: [{ filamentId: 'negro', grams: 30 }], projectId: 'p' },
      { id: 'b', createdAt: '', updatedAt: '', title: 'b', date: '2026-12-02', status: 'Fallida', completedPct: 50, units: 1, minutes: 60, usage: [{ filamentId: 'negro', grams: 30 }], projectId: 'p' },
      { id: 'c', createdAt: '', updatedAt: '', title: 'c', date: '2026-12-03', status: 'Pendiente', units: 1, minutes: 60, usage: [{ filamentId: 'negro', grams: 30 }], projectId: 'p' },
    ]
    const mFilaments = new Map(aFilaments.map((oFilament) => [oFilament.id, oFilament]))
    const mCosts = new Map(aPrints.map((oPrint) => [oPrint.id, printCosts(oPrint, oData, mFilaments)]))
    const oPiece = basisFromProject('p', 2, aPrints, mCosts)
    expect(oPiece.fFilament).toBeCloseTo((30 * 0.02 + 15 * 0.02) / 2, 6)
    expect(oPiece.bFailuresIncluded).toBe(true)
    expect(failureRate(aPrints, mCosts, TODAY, 90).iFailed).toBe(1)
    expect(failureRate(aPrints, mCosts, TODAY, 90).fRate).toBeCloseTo(mCosts.get('b')!.fTotal / mCosts.get('a')!.fTotal, 6)
  })
})

describe('tiers', () => {
  const oItem = { basis: oBasis, units: 2, finishingHours: 0, failureRate: 0 }

  it('labels tiers with their public and private names', () => {
    expect(tierLabel(DEFAULT_PRICING.circles[2])).toBe('T3 · Amigo de un amigo')
    expect(tierLabel({ name: 'T1', publicName: 'T1' })).toBe('T1')
  })

  it('uses the rule unless a price was typed for that tier', () => {
    const aRule = tierPrices(oItem, DEFAULT_PRICING)
    const aTyped = tierPrices({ ...oItem, prices: { friend: 4 } }, DEFAULT_PRICING)
    const oFriend = aTyped.find((oTier) => oTier.oCircle.key === 'friend')!
    expect(oFriend.bFixed).toBe(true)
    expect(oFriend.oQuote.fPrice).toBe(4)
    expect(oFriend.oQuote.fTotal).toBe(8)
    expect(oFriend.oQuote.fProfit).toBeCloseTo(4 - oFriend.oQuote.fRealCost, 6)
    expect(oFriend.fSuggested).toBe(aRule.find((oTier) => oTier.oCircle.key === 'friend')!.oQuote.fPrice)
    // the other tiers are untouched
    expect(aTyped.filter((oTier) => oTier.oCircle.key !== 'friend').map((oTier) => oTier.oQuote.fPrice)).toEqual(
      aRule.filter((oTier) => oTier.oCircle.key !== 'friend').map((oTier) => oTier.oQuote.fPrice),
    )
  })

  it('takes the commission out of a typed price', () => {
    const oPlatform = tierPrices({ ...oItem, prices: { platform: 10 } }, DEFAULT_PRICING).find((oTier) => oTier.oCircle.key === 'platform')!
    expect(oPlatform.oQuote.fCommission).toBeCloseTo(10 * (oPlatform.oCircle.commissionPct / 100), 6)
  })

  it('adds share keys only where missing', () => {
    const oWithKeys = withShareKeys(DEFAULT_PRICING)!
    expect(oWithKeys.circles.every((oCircle) => /^[a-z0-9]{6}$/.test(oCircle.shareKey!))).toBe(true)
    expect(new Set(oWithKeys.circles.map((oCircle) => oCircle.shareKey)).size).toBe(oWithKeys.circles.length)
    expect(withShareKeys(oWithKeys)).toBeNull()
    const oOneMissing = { ...oWithKeys, circles: oWithKeys.circles.map((oCircle, iIndex) => (iIndex === 0 ? { ...oCircle, shareKey: undefined } : oCircle)) }
    const oFixed = withShareKeys(oOneMissing)!
    expect(oFixed.circles.slice(1).map((oCircle) => oCircle.shareKey)).toEqual(oWithKeys.circles.slice(1).map((oCircle) => oCircle.shareKey))
    expect(oFixed.circles[0].shareKey).toMatch(/^[a-z0-9]{6}$/)
  })
})
