/* How far the printer is paid off by the prints: what has been charged to them,
   what the hobby really costs per hour, and when each scenario would be reached
   at the pace of the last 90 days. */

import { actualScenario, amortizationBase, effectiveHours, eurPerHour, isClosed, resolveActiveScenario, type ResolvedScenario } from './calc'
import { dailyPrintHours, printerHours } from './maintenance'
import type { DataSet, IsoDate } from './types'

export interface ScenarioOutlook {
  oScenario: ResolvedScenario
  fEurPerHour: number
  fHoursLeft: number
  sDate: IsoDate | null // null: no recent printing to project from
  bActive: boolean
}

export interface AmortizationSummary {
  fBase: number
  fCharged: number // amortization already included in the cost of closed prints
  fCoveredPct: number
  fHours: number // printer hours (registered + counter adjustment)
  fRealEurPerHour: number // base / hours so far
  fDailyHours: number
  aOutlook: ScenarioOutlook[]
}

const DAY_MS = 86_400_000
const addDays = (sDate: IsoDate, fDays: number): IsoDate => new Date(Date.parse(`${sDate}T00:00:00Z`) + Math.round(fDays) * DAY_MS).toISOString().slice(0, 10)

export function amortizationSummary(oData: Pick<DataSet, 'settings' | 'shopping' | 'prints'>, sToday: IsoDate): AmortizationSummary {
  const fBase = amortizationBase(oData)
  const oActive = resolveActiveScenario(oData)
  const fActiveRate = oActive ? eurPerHour(fBase, oActive.lifeHours) : 0
  // What each closed print carried, at the rate frozen when it was closed
  const fCharged = oData.prints.filter(isClosed).reduce((fSum, oPrint) => fSum + effectiveHours(oPrint) * (oPrint.rates?.amortEurPerHour ?? fActiveRate), 0)
  const fHours = printerHours(oData)
  const fDailyHours = dailyPrintHours(oData.prints, sToday)

  const aScenarios: ResolvedScenario[] = [...oData.settings.amortization.scenarios.map((oScenario) => ({ ...oScenario, bActual: false })), actualScenario(oData)]
  const aOutlook = aScenarios.map((oScenario) => {
    const fHoursLeft = oScenario.bActual ? 0 : Math.max(0, oScenario.lifeHours - fHours)
    return {
      oScenario,
      fEurPerHour: eurPerHour(fBase, oScenario.lifeHours),
      fHoursLeft,
      sDate: fHoursLeft === 0 ? sToday : fDailyHours > 0 ? addDays(sToday, fHoursLeft / fDailyHours) : null,
      bActive: oScenario.id === oActive?.id,
    }
  })

  return {
    fBase,
    fCharged,
    fCoveredPct: fBase > 0 ? fCharged / fBase : 0,
    fHours,
    fRealEurPerHour: fHours > 0 ? fBase / fHours : 0,
    fDailyHours,
    aOutlook,
  }
}
