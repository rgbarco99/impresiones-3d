import { describe, expect, it } from 'vitest'
import { printCosts } from './calc'
import { defaultSettings } from './defaults'
import {
  averagePricePerGram,
  commissionBasis,
  basisFromManual,
  basisFromPlates,
  basisFromPrint,
  basisFromProject,
  DEFAULT_PRICING,
  failureRate,
  pricingOf,
  quoteAll,
  quoteCircle,
  roundUp,
  orderFee,
  tierLabel,
  tierPrices,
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
  // 14 hands-on min per unit (3 piece + 5 plate + 6 of this piece), 15 min per order, 2 printer hours
  const oInput = { oBasis, iUnits: 4, fHandMinutes: 6, fFailureRate: 0.1 }
  // Four tiers since 12/12/2026: T2 Familia (Amigo's old rule), T3 Amigo (Amigo de un amigo's), T4 Cliente, T5 Plataforma
  const [oFamily, oFriend, oCustomer, oPlatform] = quoteAll(DEFAULT_PRICING, oInput)

  it('family pays the machine cost and 40 % of your time', () => {
    expect(DEFAULT_PRICING.circles.map((oCircle) => oCircle.publicName)).toEqual(['T2', 'T3', 'T4', 'T5'])
    // 1,5 + 14 min at 6 €/h = 2,90 → 3; order 15 min at 6 €/h = 1,50
    expect(oFamily.fUnitBase).toBeCloseTo(2.9, 6)
    expect(oFamily.fPrice).toBe(3)
    expect(oFamily.fFee).toBe(1.5)
    expect(oFamily.fTotal).toBe(13.5)
    expect(oFamily.fHandHours).toBeCloseTo(71 / 60, 6)
    expect(oFamily.fHourly).toBeCloseTo((13.5 - 6.6) / (71 / 60), 6)
  })
  it('a friend adds failures, printer time and a margin on the price', () => {
    // printer 0,2 €/h × 2 h = 0,4 on top of its amortization: (1,65 + 2,45 + 0,4) / 0,9 = 5 → 5; order 2,625 / 0,9 = 2,92 → 3
    expect(oFriend.fUnitBase).toBeCloseTo(4.5, 6)
    expect(oFriend.fPrice).toBe(5)
    expect(oFriend.fFee).toBe(3)
    expect(oFriend.fTotal).toBe(23)
    const oPrinter = oFriend.aUnitLines.find((oLine) => oLine.sKey === 'printer')!
    expect(oPrinter.sLabel).toBe('Impresora')
    expect(oPrinter.fValue).toBeCloseTo(0.4 + 0.4, 6) // amortization 0,4 + 2 h × 0,2
  })
  it('a customer pays all your time, the printer, packing and the margin', () => {
    // (1,65 + 3,5 + 0,4) / 0,75 = 7,4 → 8; order (3,75 + 0,5) / 0,75 = 5,67 → 6
    expect(oCustomer.fPrice).toBe(8)
    expect(oCustomer.fFee).toBe(6)
    expect(oCustomer.fTotal).toBe(38)
    expect(oCustomer.fRealCost).toBeCloseTo(4 * 1.65 + 0.5, 6)
    expect(oCustomer.fMarginPct).toBeCloseTo((38 - 7.1) / 38, 6)
  })
  it('a platform price covers its commission and the same margin', () => {
    // 5,55 / 0,63 = 8,81 → 9; 4,25 / 0,63 = 6,75 → 7
    expect(oPlatform.fPrice).toBe(9)
    expect(oPlatform.fFee).toBe(7)
    expect(oPlatform.fCommission).toBeCloseTo(43 * 0.12, 6)
    expect(oPlatform.fProfit).toBeCloseTo(43 - 5.16 - 7.1, 6)
  })
  it('raises the order fee to reach the minimum order', () => {
    const oCircle = { ...DEFAULT_PRICING.circles[2], minOrder: 20 }
    const oTiny = quoteCircle(oCircle, { oBasis: { ...oBasis, fFilament: 0.2, fAmortization: 0.05, fElectricity: 0.01, fMinutes: 10 }, iUnits: 1, fHandMinutes: 0, fFailureRate: 0 }, DEFAULT_PRICING)
    expect(oTiny.fPrice).toBe(4)
    expect(oTiny.bAtMinimum).toBe(true)
    expect(oTiny.fTopUp).toBe(10)
    expect(oTiny.fFee).toBe(16)
    expect(oTiny.fTotal).toBe(20)
  })
  it('spreads plate changes over the pieces of a plate', () => {
    const oShared = quoteCircle(DEFAULT_PRICING.circles[2], { ...oInput, oBasis: { ...oBasis, fPlates: 0.25 } }, DEFAULT_PRICING)
    expect(oShared.aUnitLines.find((oLine) => oLine.sKey === 'labor')!.fValue).toBeCloseTo(((3 + 1.25 + 6) / 60) * 15, 6)
  })
  it('keeps a typed price and works out the rest from it', () => {
    const oTyped = quoteCircle(DEFAULT_PRICING.circles[0], oInput, DEFAULT_PRICING, 5)
    expect(oTyped.fSuggested).toBe(3)
    expect(oTyped.fPrice).toBe(5)
    expect(oTyped.fTotal).toBe(21.5)
  })
  it('does not add the failure surcharge when the piece already carries its failures', () => {
    const oPiece = quoteCircle(DEFAULT_PRICING.circles[1], { ...oInput, oBasis: { ...oBasis, bFailuresIncluded: true } }, DEFAULT_PRICING)
    expect(oPiece.aUnitLines.some((oLine) => oLine.sKey === 'failures')).toBe(false)
    expect(oPiece.fUnitRealCost).toBeCloseTo(1.5, 6)
  })
  it('works out the order fee of a tier on its own', () => {
    expect(orderFee(DEFAULT_PRICING.circles[2], DEFAULT_PRICING)).toBe(6)
    expect(orderFee(DEFAULT_PRICING.circles[0], DEFAULT_PRICING)).toBe(1.5)
  })
})

describe('pricingOf', () => {
  it('fills missing tiers and fields with the defaults', () => {
    const oRules = pricingOf({ pricing: { ...DEFAULT_PRICING, laborRate: 20, minutes: { order: 30 } as never, circles: [{ ...DEFAULT_PRICING.circles[1], marginPct: 10 }] } })
    expect(oRules.laborRate).toBe(20)
    expect(oRules.minutes).toEqual({ ...DEFAULT_PRICING.minutes, order: 30 })
    expect(oRules.circles).toHaveLength(4)
    expect(oRules.circles[1].marginPct).toBe(10)
    expect(pricingOf({}).circles[0].name).toBe('Familia')
  })
  it('keeps only the names of rules saved with the old formula', () => {
    const oOld = { finishingRate: 8, circles: [{ key: 'friend', name: 'Colegas', publicName: 'B', marginPct: 300 }] }
    const oRules = pricingOf({ pricing: oOld as never })
    expect(oRules.version).toBe(3)
    expect(oRules.circles[1]).toMatchObject({ name: 'Colegas', publicName: 'B', marginPct: 10, laborPct: 70 })
  })
  it('moves rules saved with five tiers one step: Familia takes Amigo, Amigo takes Amigo de un amigo', () => {
    const aOld = [
      { key: 'family', name: 'Familia', publicName: 'T1', laborPct: 0 },
      { key: 'friend', name: 'Amigo', publicName: 'T2', laborPct: 35, rounding: 0.5 },
      { key: 'friendOfFriend', name: 'Amigo de un amigo', publicName: 'T3', laborPct: 65, marginPct: 8 },
      { key: 'customer', name: 'Cliente', publicName: 'T4', laborPct: 90 },
    ]
    const oRules = pricingOf({ pricing: { ...DEFAULT_PRICING, version: 2, circles: aOld } as never })
    expect(oRules.circles.map((oCircle) => [oCircle.key, oCircle.publicName, oCircle.name, oCircle.laborPct])).toEqual([
      ['family', 'T2', 'Familia', 35],
      ['friend', 'T3', 'Amigo', 65],
      ['customer', 'T4', 'Cliente', 90],
      ['platform', 'T5', 'Tienda o plataforma', 100],
    ])
    expect(oRules.circles[1].marginPct).toBe(8)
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
  it('sums a piece in parts, failed attempts and parts still to print included, over the complete pieces', () => {
    const aPrints: Print[] = [
      { id: 'a', createdAt: '', updatedAt: '', title: 'a', date: '2026-12-01', status: 'OK', units: 1, minutes: 60, usage: [{ filamentId: 'negro', grams: 30 }], projectId: 'p' },
      { id: 'b', createdAt: '', updatedAt: '', title: 'b', date: '2026-12-02', status: 'Fallida', completedPct: 50, units: 1, minutes: 60, usage: [{ filamentId: 'negro', grams: 30 }], projectId: 'p' },
      { id: 'c', createdAt: '', updatedAt: '', title: 'c', date: '2026-12-03', status: 'Pendiente', units: 1, minutes: 60, usage: [{ filamentId: 'negro', grams: 30 }], projectId: 'p' },
    ]
    const mFilaments = new Map(aFilaments.map((oFilament) => [oFilament.id, oFilament]))
    const mCosts = new Map(aPrints.map((oPrint) => [oPrint.id, printCosts(oPrint, oData, mFilaments)]))
    const oPiece = basisFromProject('p', 2, aPrints, mCosts)
    // Done part, half of the failed attempt and the pending part with its sliced grams
    expect(oPiece.fFilament).toBeCloseTo((30 * 0.02 + 15 * 0.02 + 30 * 0.02) / 2, 6)
    expect(oPiece.fMinutes).toBe((60 + 30 + 60) / 2)
    expect(oPiece.fPlates).toBe(3 / 2)
    expect(oPiece.bFailuresIncluded).toBe(true)
    expect(oPiece.bEstimated).toBe(true)
    expect(oPiece.iOpenParts).toBe(1)
    const oFinished = basisFromProject('p', 2, aPrints.slice(0, 2), mCosts)
    expect(oFinished.bEstimated).toBe(false)
    expect(oFinished).not.toHaveProperty('iOpenParts')
    expect(basisFromPrint(aPrints[2]!, mCosts.get('c')!).bEstimated).toBe(true)
    expect(basisFromPrint(aPrints[0]!, mCosts.get('a')!).bEstimated).toBe(false)
    expect(failureRate(aPrints, mCosts, TODAY, 90).iFailed).toBe(1)
    expect(failureRate(aPrints, mCosts, TODAY, 90).fRate).toBeCloseTo(mCosts.get('b')!.fTotal / mCosts.get('a')!.fTotal, 6)
  })
})

describe('tiers', () => {
  const oItem = { basis: oBasis, units: 2, handMinutes: 0, failureRate: 0 }

  it('labels tiers with their public and private names', () => {
    expect(tierLabel(DEFAULT_PRICING.circles[1])).toBe('T3 · Amigo')
    expect(tierLabel({ name: 'T1', publicName: 'T1' })).toBe('T1')
  })

  it('uses the rule unless a price was typed for that tier', () => {
    const aRule = tierPrices(oItem, DEFAULT_PRICING)
    const aTyped = tierPrices({ ...oItem, prices: { friend: 4 } }, DEFAULT_PRICING)
    const oFriend = aTyped.find((oTier) => oTier.oCircle.key === 'friend')!
    expect(oFriend.bFixed).toBe(true)
    expect(oFriend.oQuote.fPrice).toBe(4)
    expect(oFriend.oQuote.fTotal).toBe(8 + oFriend.oQuote.fFee)
    expect(oFriend.fSuggested).toBe(aRule.find((oTier) => oTier.oCircle.key === 'friend')!.oQuote.fPrice)
    expect(aTyped.filter((oTier) => oTier.oCircle.key !== 'friend').map((oTier) => oTier.oQuote.fPrice)).toEqual(
      aRule.filter((oTier) => oTier.oCircle.key !== 'friend').map((oTier) => oTier.oQuote.fPrice),
    )
  })

  it('takes the commission out of a typed price', () => {
    const oPlatform = tierPrices({ ...oItem, prices: { platform: 10 } }, DEFAULT_PRICING).find((oTier) => oTier.oCircle.key === 'platform')!
    expect(oPlatform.oQuote.fCommission).toBeCloseTo(oPlatform.oQuote.fTotal * 0.12, 6)
  })
})

describe('commission with a fixed price', () => {
  it('charges the price typed, with no filament, light or printer behind it', () => {
    const oBasis = commissionBasis()
    expect(oBasis).toMatchObject({ fFilament: 0, fElectricity: 0, fAmortization: 0, fMinutes: 0, fGrams: 0, bFailuresIncluded: true })
    const aTiers = tierPrices({ basis: oBasis, units: 1, handMinutes: 30, failureRate: 0.2, prices: { friend: 25, customer: 25 } }, DEFAULT_PRICING)
    for (const oTier of aTiers.filter((oCandidate) => oCandidate.oCircle.key === 'friend' || oCandidate.oCircle.key === 'customer')) {
      expect(oTier.bFixed).toBe(true)
      expect(oTier.oQuote.fPrice).toBe(25)
      expect(oTier.oQuote.fUnitRealCost).toBe(0) // nothing printed yet
    }
    // The hands-on time is still counted: it is what the rule would charge
    expect(aTiers[0].fSuggested).toBeGreaterThan(0)
  })
})
