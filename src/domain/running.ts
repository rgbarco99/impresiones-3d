/* Prints on the printer: when they started, when they should end, and whether
   closing one can skip the editor because everything it needs is already known. */

import type { IsoDate, Print } from './types'

export interface RunningState {
  dStart: Date
  dEnd: Date | null // null when the print has no sliced time
  fProgress: number | null // 0..1 of the sliced time
  iLeftMinutes: number | null
  bOverdue: boolean // the sliced time is over: it should have finished
}

/** Start of a print in progress; older records without startedAt fall back to their last change. */
export function startOf(oPrint: Print): Date {
  return new Date(oPrint.startedAt ?? oPrint.updatedAt ?? `${oPrint.date}T00:00:00`)
}

export function runningState(oPrint: Print, dNow: Date): RunningState {
  const dStart = startOf(oPrint)
  if (!(oPrint.minutes > 0)) return { dStart, dEnd: null, fProgress: null, iLeftMinutes: null, bOverdue: false }
  const dEnd = new Date(dStart.getTime() + oPrint.minutes * 60_000)
  // The screen clock ticks every 30 s and can lag behind a start stamped just now
  const fElapsed = Math.max(0, (dNow.getTime() - dStart.getTime()) / 60_000)
  return {
    dStart,
    dEnd,
    fProgress: Math.min(1, Math.max(0, fElapsed / oPrint.minutes)),
    iLeftMinutes: Math.max(0, Math.ceil(oPrint.minutes - fElapsed)),
    bOverdue: dNow.getTime() >= dEnd.getTime(),
  }
}

/** Sets startedAt when a print goes to the printer; keeps it while it stays there. */
export function stampStart(oPrevious: Print | undefined, oNext: Print, sNow: string): Print {
  if (oNext.status !== 'En curso') return oNext
  if (!oPrevious || oPrevious.status !== 'En curso') return { ...oNext, startedAt: sNow }
  if (oNext.startedAt) return oNext
  return { ...oNext, startedAt: oPrevious.startedAt ?? oPrevious.updatedAt }
}

/** Local calendar date of a moment. */
export const localIsoDate = (dMoment: Date): IsoDate => new Date(dMoment.getTime() - dMoment.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)

/** Date a finished print is recorded with: when it should have ended, or now if it ended early. */
export function closingDate(oState: RunningState, dNow: Date): IsoDate {
  return localIsoDate(oState.dEnd && oState.dEnd.getTime() < dNow.getTime() ? oState.dEnd : dNow)
}

/** Closing can skip the editor when every spool and its grams are known. */
export function canCloseAtOnce(aUsage: Print['usage']): boolean {
  return aUsage.length > 0 && aUsage.every((oUsage) => !!oUsage.filamentId && oUsage.grams > 0)
}

/** «1 h 05 min», «45 min». */
export function formatMinutes(iMinutes: number): string {
  const iWhole = Math.max(0, Math.round(iMinutes))
  return iWhole >= 60 ? `${Math.floor(iWhole / 60)} h ${String(iWhole % 60).padStart(2, '0')} min` : `${iWhole} min`
}

/** «a las 18:40», «mañana a las 02:10», «ayer a las 23:15», «el 09/12 a las 10:00». */
export function formatWhen(dMoment: Date, dNow: Date): string {
  const sTime = dMoment.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
  const iDays = Math.round((Date.parse(localIsoDate(dMoment)) - Date.parse(localIsoDate(dNow))) / 86_400_000)
  if (iDays === 0) return `a las ${sTime}`
  if (iDays === 1) return `mañana a las ${sTime}`
  if (iDays === -1) return `ayer a las ${sTime}`
  return `el ${dMoment.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })} a las ${sTime}`
}
