/* Spools for what a screenshot says was used. Handy names the AMS slot: the spool
   loaded there wins when its colour agrees (Ext is the auxiliary spool). Otherwise,
   and always for Bambu Studio, the closest colour among the spools (same material
   when known), as with a sliced .3mf. */

import { bestSpool, colorDistance } from './colors'
import type { Filament, FilamentUsage } from './types'
import type { ShotFilament } from '../lib/sliceShot'

export interface ShotSpool {
  oShot: ShotFilament
  oSpool?: Filament
  sBy: 'slot' | 'color' | 'none'
}

const SLOT_NAME: Record<string, string> = { Ext: 'Auxiliar' }
const SAME_COLOR = 35 // ΔE: the slot is trusted below this

export function spoolsForShot(aShot: ShotFilament[], aFilaments: Filament[]): ShotSpool[] {
  return aShot.map((oShot) => {
    if (oShot.slot) {
      const sSlot = SLOT_NAME[oShot.slot] ?? oShot.slot
      const oLoaded = aFilaments.find((oFilament) => oFilament.amsSlot === sSlot && oFilament.status !== 'Agotado')
      if (oLoaded && (!oShot.colorHex || !oLoaded.colorHex || colorDistance(oShot.colorHex, oLoaded.colorHex) < SAME_COLOR)) return { oShot, oSpool: oLoaded, sBy: 'slot' }
    }
    if (!oShot.colorHex) return { oShot, sBy: 'none' }
    const oSpool = bestSpool({ type: oShot.material ?? '', colorHex: oShot.colorHex }, aFilaments)
    return oSpool ? { oShot, oSpool, sBy: 'color' } : { oShot, sBy: 'none' }
  })
}

/** Grams per spool (two filaments on the same spool add up); unmatched ones stay without spool to pick. */
export function usageFromShot(aMatches: ShotSpool[]): FilamentUsage[] {
  const aUsage: FilamentUsage[] = []
  for (const { oShot, oSpool } of aMatches) {
    const oSame = oSpool ? aUsage.find((oUsage) => oUsage.filamentId === oSpool.id) : undefined
    if (oSame) oSame.grams = Math.round((oSame.grams + oShot.grams) * 100) / 100
    else aUsage.push({ filamentId: oSpool?.id ?? '', grams: oShot.grams })
  }
  return aUsage
}
