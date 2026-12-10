/* Quick actions available from any screen (Inicio and the floating button on
   the phone). One host component, mounted once in App.vue, owns the dialogs;
   callers only say what to open. */

import { reactive } from 'vue'
import type { Print, PrintStatus } from '../domain/types'

export type QuickAction = 'newPrint' | 'fromSliced' | 'weigh' | 'loadSpool' | 'finish'

export const oQuick = reactive({
  sAction: '' as QuickAction | '',
  iRequest: 0, // bumps on every request so the same action can be asked twice
  oPrint: null as Print | null,
  sStatus: 'OK' as PrintStatus,
  sFilamentId: '',
})

export function runQuick(sAction: Exclude<QuickAction, 'finish'>, sFilamentId = ''): void {
  oQuick.sAction = sAction
  oQuick.oPrint = null
  oQuick.sFilamentId = sFilamentId
  oQuick.iRequest++
}

/** Marks a running print as finished or failed: opens its editor with the result proposed. */
export function finishPrint(oPrint: Print, sStatus: PrintStatus): void {
  oQuick.sAction = 'finish'
  oQuick.oPrint = oPrint
  oQuick.sStatus = sStatus
  oQuick.iRequest++
}
