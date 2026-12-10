/* Derived values. Phase 0 only needs the settings helpers; print and
   spool calculations are added in phase 1. */

import type { AmortScenario, DataSet, IsoDate, Print, PrintStatus } from './types'

/** Built-in scenario: real hours printed so far instead of an estimated lifetime. */
export const ACTUAL_SCENARIO_ID = 'actual'

/** Statuses that count as machine time (same rule as Notion: no Pending, no In progress). */
const CLOSED_STATUSES: PrintStatus[] = ['OK', 'Fallida', 'Cancelada']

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

/** Machine hours of one print; failed or cancelled prints count up to the % they reached. */
export function effectiveHours(oPrint: Print): number {
  const fShare = oPrint.status === 'OK' ? 1 : (oPrint.completedPct ?? 100) / 100
  return (oPrint.minutes / 60) * fShare
}

/** Hours actually printed, from every closed print registered. */
export function realPrinterHours(aPrints: Print[]): number {
  return aPrints
    .filter((oPrint) => CLOSED_STATUSES.includes(oPrint.status))
    .reduce((fSum, oPrint) => fSum + effectiveHours(oPrint), 0)
}

export interface ResolvedScenario extends AmortScenario {
  bActual: boolean
}

export function actualScenario(oData: Pick<DataSet, 'prints'>): ResolvedScenario {
  return { id: ACTUAL_SCENARIO_ID, name: 'Actual', lifeHours: realPrinterHours(oData.prints), bActual: true }
}

/** Active scenario, including the built-in "Actual" one (life hours = real hours). */
export function resolveActiveScenario(oData: Pick<DataSet, 'settings' | 'prints'>): ResolvedScenario | undefined {
  const oAmort = oData.settings.amortization
  if (oAmort.activeScenarioId === ACTUAL_SCENARIO_ID) return actualScenario(oData)
  const oScenario = oAmort.scenarios.find((oCandidate) => oCandidate.id === oAmort.activeScenarioId) ?? oAmort.scenarios[0]
  return oScenario ? { ...oScenario, bActual: false } : undefined
}
