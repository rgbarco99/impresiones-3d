/* Quick actions available from any screen (Inicio and the floating button on
   the phone). One host component, mounted once in App.vue, owns the dialogs;
   callers only say what to open. */

import { reactive } from 'vue'
import type { AmsSlot, Print, PrintStatus, Sale } from '../domain/types'

export type QuickAction = 'newPrint' | 'fromSliced' | 'weigh' | 'loadSpool' | 'finish' | 'sell'

/** What a new sale starts from: a print, a piece in parts or a quote (nothing = choose in the dialog). */
export interface SellFrom {
  printId?: string
  projectId?: string
  quoteId?: string
}

export const oQuick = reactive({
  sAction: '' as QuickAction | '',
  iRequest: 0, // bumps on every request so the same action can be asked twice
  oPrint: null as Print | null,
  sStatus: 'OK' as PrintStatus,
  sFilamentId: '',
  sSlot: undefined as AmsSlot | undefined, // slot a spool is loaded into
  oSale: null as Sale | null, // sale to edit
  oSellFrom: null as SellFrom | null,
})

export function runQuick(sAction: Exclude<QuickAction, 'finish'>, sFilamentId = ''): void {
  oQuick.sAction = sAction
  oQuick.oPrint = null
  oQuick.oSale = null
  oQuick.oSellFrom = null
  oQuick.sFilamentId = sFilamentId
  oQuick.sSlot = undefined
  oQuick.iRequest++
}

/** Loads a spool, into a given slot when it is asked for from «Cargado en la impresora». */
export function loadSpool(sSlot?: AmsSlot): void {
  oQuick.sAction = 'loadSpool'
  oQuick.sFilamentId = ''
  oQuick.sSlot = sSlot
  oQuick.iRequest++
}

/** Marks a running print as finished or failed: opens its editor with the result proposed. */
export function finishPrint(oPrint: Print, sStatus: PrintStatus): void {
  oQuick.sAction = 'finish'
  oQuick.oPrint = oPrint
  oQuick.sStatus = sStatus
  oQuick.iRequest++
}

/** New sale, optionally of a print, a piece or a quote, from any screen. */
export function sell(oFrom: SellFrom = {}): void {
  oQuick.sAction = 'sell'
  oQuick.oSale = null
  oQuick.oSellFrom = oFrom
  oQuick.iRequest++
}

/** Opens a saved sale (or a copy of one, with no id yet). */
export function editSale(oSale: Sale): void {
  oQuick.sAction = 'sell'
  oQuick.oSale = oSale
  oQuick.oSellFrom = null
  oQuick.iRequest++
}
