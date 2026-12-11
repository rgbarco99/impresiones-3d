/* Prints on the printer as Inicio and the quick menu show them, and closing a
   finished one in one tap (with undo) when its spools and grams are already known. */

import { computed, reactive, ref } from 'vue'
import { finishPrint } from './useQuickActions'
import { withFrozenRates } from '../domain/calc'
import { finishPatch } from '../domain/finish'
import { touch } from '../domain/records'
import { canCloseAtOnce, closingDate, runningState } from '../domain/running'
import type { Print } from '../domain/types'
import { formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const TICK_MS = 30_000
const dNow = ref(new Date())
let iTimer: ReturnType<typeof setInterval> | undefined

/** Last print closed in one tap, so it can be undone or reviewed. */
export const oClosedNotice = reactive({ bShow: false, sText: '', oPrevious: null as Print | null, sPrintId: '' })

export function useRunning() {
  const oDataStore = useDataStore()
  iTimer ??= setInterval(() => (dNow.value = new Date()), TICK_MS)

  const aRunning = computed(() =>
    (oDataStore.oData?.prints ?? [])
      .filter((oPrint) => oPrint.status === 'En curso')
      .map((oPrint) => ({ oPrint, oState: runningState(oPrint, dNow.value) }))
      .sort((oLeft, oRight) => (oLeft.oState.dEnd?.getTime() ?? Infinity) - (oRight.oState.dEnd?.getTime() ?? Infinity)),
  )

  /** Done: saved at once when nothing is missing, otherwise the editor opens with the proposal. */
  async function closeDone(oPrint: Print): Promise<void> {
    const oData = oDataStore.oData
    if (!oData) return
    const dMoment = new Date()
    const oPatch = finishPatch(oPrint, oData.projects, oData.filaments, 'OK', closingDate(runningState(oPrint, dMoment), dMoment))
    const aUsage = oPatch.usage ?? oPrint.usage
    if (!canCloseAtOnce(aUsage)) return finishPrint(oPrint, 'OK')
    await oDataStore.upsert('prints', withFrozenRates(touch<Print>({ ...oPrint, ...oPatch }), oData))
    const fGrams = aUsage.reduce((fSum, oUsage) => fSum + oUsage.grams, 0)
    const sSpools = aUsage.length === 1 ? '1 bobina' : `${aUsage.length} bobinas`
    Object.assign(oClosedNotice, {
      bShow: true,
      sText: `«${oPrint.title}» cerrada como correcta: ${formatNumber(Math.round(fGrams * 10) / 10)} g de ${sSpools}.`,
      oPrevious: oPrint,
      sPrintId: oPrint.id,
    })
  }

  async function undoClose(): Promise<void> {
    if (oClosedNotice.oPrevious) await oDataStore.upsert('prints', touch<Print>({ ...oClosedNotice.oPrevious }), { bRestore: true })
    oClosedNotice.bShow = false
  }

  return { dNow, aRunning, closeDone, undoClose }
}
