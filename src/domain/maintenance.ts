/* Maintenance: when each task is due, by days and/or by printer hours
   (whichever comes first), and how many hours the printer has. */

import { isClosed, realPrinterHours, effectiveHours } from './calc'
import type { DataSet, IsoDate, MaintenanceLog, MaintenanceTask } from './types'

export type DueLevel = 'overdue' | 'soon' | 'ok' | 'never' | 'none'

export const DUE_LEVEL_COLOR: Record<DueLevel, string> = {
  overdue: 'error',
  soon: 'warning',
  ok: 'success',
  never: 'warning',
  none: 'pending',
}

/* "Soon": the last 15 % of the interval, and never less than 3 days or 5 hours */
const SOON_FRACTION = 0.15
const SOON_MIN_DAYS = 3
const SOON_MIN_HOURS = 5

export interface TaskState {
  oTask: MaintenanceTask
  oLast?: MaintenanceLog
  sLevel: DueLevel
  fProgress: number // share of the interval used (by the most advanced of days/hours); 1 = due
  iDaysLeft?: number // negative = overdue
  sDueDate?: IsoDate
  fHoursLeft?: number
  fDueHours?: number
  fSpent: number // cost of every time it was done
}

const DAY_MS = 86_400_000
const toDay = (sDate: IsoDate) => Date.parse(`${sDate}T00:00:00Z`)
const addDays = (sDate: IsoDate, iDays: number): IsoDate => new Date(toDay(sDate) + iDays * DAY_MS).toISOString().slice(0, 10)
const daysBetween = (sFrom: IsoDate, sTo: IsoDate) => Math.round((toDay(sTo) - toDay(sFrom)) / DAY_MS)

/** Printer hours: registered closed prints plus the adjustment to the printer's counter. */
export function printerHours(oData: Pick<DataSet, 'prints' | 'settings'>): number {
  return realPrinterHours(oData.prints) + (oData.settings.printerHoursOffset ?? 0)
}

/** Average printed hours per day over the last N days (closed prints only). */
export function dailyPrintHours(aPrints: DataSet['prints'], sToday: IsoDate, iDays = 90): number {
  const sFrom = addDays(sToday, -iDays)
  const fHours = aPrints.filter((oPrint) => isClosed(oPrint) && oPrint.date > sFrom && oPrint.date <= sToday).reduce((fSum, oPrint) => fSum + effectiveHours(oPrint), 0)
  return fHours / iDays
}

/** Latest time the task was done (by date, then by hours). */
export function lastLog(oTask: Pick<MaintenanceTask, 'log'>): MaintenanceLog | undefined {
  return [...oTask.log].sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date) || oRight.printerHours - oLeft.printerHours)[0]
}

export function taskState(oTask: MaintenanceTask, fNowHours: number, sToday: IsoDate): TaskState {
  const oLast = lastLog(oTask)
  const fSpent = oTask.log.reduce((fSum, oLog) => fSum + (oLog.cost ?? 0), 0)
  const iEveryDays = oTask.everyDays && oTask.everyDays > 0 ? oTask.everyDays : undefined
  const iEveryHours = oTask.everyHours && oTask.everyHours > 0 ? oTask.everyHours : undefined
  if (!iEveryDays && !iEveryHours) return { oTask, oLast, sLevel: 'none', fProgress: 0, fSpent }
  if (!oLast) return { oTask, sLevel: 'never', fProgress: 1, fSpent }

  const oState: TaskState = { oTask, oLast, sLevel: 'ok', fProgress: 0, fSpent }
  let bSoon = false
  if (iEveryDays) {
    oState.sDueDate = addDays(oLast.date, iEveryDays)
    oState.iDaysLeft = daysBetween(sToday, oState.sDueDate)
    oState.fProgress = Math.max(oState.fProgress, daysBetween(oLast.date, sToday) / iEveryDays)
    bSoon ||= oState.iDaysLeft <= Math.max(SOON_MIN_DAYS, Math.round(iEveryDays * SOON_FRACTION))
  }
  if (iEveryHours) {
    oState.fDueHours = oLast.printerHours + iEveryHours
    oState.fHoursLeft = oState.fDueHours - fNowHours
    oState.fProgress = Math.max(oState.fProgress, (fNowHours - oLast.printerHours) / iEveryHours)
    bSoon ||= oState.fHoursLeft <= Math.max(SOON_MIN_HOURS, iEveryHours * SOON_FRACTION)
  }
  const bOverdue = (oState.iDaysLeft !== undefined && oState.iDaysLeft <= 0) || (oState.fHoursLeft !== undefined && oState.fHoursLeft <= 0)
  oState.sLevel = bOverdue ? 'overdue' : bSoon ? 'soon' : 'ok'
  return oState
}

const LEVEL_ORDER: Record<DueLevel, number> = { overdue: 0, never: 1, soon: 2, ok: 3, none: 4 }

/** Every task, most urgent first. */
export function maintenanceStates(oData: Pick<DataSet, 'maintenance' | 'prints' | 'settings'>, sToday: IsoDate): TaskState[] {
  const fHours = printerHours(oData)
  return oData.maintenance
    .map((oTask) => taskState(oTask, fHours, sToday))
    .sort((oLeft, oRight) => LEVEL_ORDER[oLeft.sLevel] - LEVEL_ORDER[oRight.sLevel] || oRight.fProgress - oLeft.fProgress || oLeft.oTask.task.localeCompare(oRight.oTask.task, 'es'))
}

/** "cada 90 días o 200 h" */
export function intervalLabel(oTask: Pick<MaintenanceTask, 'everyDays' | 'everyHours'>): string {
  const aParts: string[] = []
  if (oTask.everyDays) aParts.push(oTask.everyDays === 1 ? 'cada día' : `cada ${oTask.everyDays} días`)
  if (oTask.everyHours) aParts.push(`${aParts.length ? '' : 'cada '}${oTask.everyHours} h de impresión`)
  return aParts.length ? aParts.join(' o ') : 'cuando haga falta'
}
