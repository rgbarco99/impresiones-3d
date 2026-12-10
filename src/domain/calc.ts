/* Derived values. Phase 0 only needs the settings helpers; print and
   spool calculations are added in phase 1. */

import type { DataSet, IsoDate, Settings } from './types'

export const todayIso = (): IsoDate => new Date().toISOString().slice(0, 10)

/** Entry of a dated history that applies on sDate (latest "from" not after it). */
export function effectiveAt<T extends { from: IsoDate }>(aHistory: T[], sDate: IsoDate = todayIso()): T | undefined {
  return [...aHistory]
    .filter((oEntry) => oEntry.from <= sDate)
    .sort((oLeft, oRight) => oRight.from.localeCompare(oLeft.from))[0]
}

/** Printer value plus bought spare parts flagged as printer spares. */
export function amortizationBase(oData: Pick<DataSet, 'settings' | 'shopping'>): number {
  const fSpares = oData.shopping
    .filter((oItem) => oItem.bought && oItem.isPrinterSpare)
    .reduce((fSum, oItem) => fSum + (oItem.actualCost ?? 0), 0)
  return oData.settings.amortization.printerValue + fSpares
}

export function eurPerHour(fBase: number, iLifeHours: number): number {
  return iLifeHours > 0 ? fBase / iLifeHours : 0
}

export function activeScenario(oSettings: Settings) {
  const oAmort = oSettings.amortization
  return oAmort.scenarios.find((oScenario) => oScenario.id === oAmort.activeScenarioId) ?? oAmort.scenarios[0]
}
