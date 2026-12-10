/* Shared derived data for the screens: filament index, stock per spool and costs per print.
   Computed once per data change and reused by lists, dialogs and alerts. */

import { computed } from 'vue'
import { printCosts, spoolStock, type PrintCosts, type SpoolStock } from '../domain/calc'
import type { Filament } from '../domain/types'
import { useDataStore } from '../stores/data'

export function useLookups() {
  const oDataStore = useDataStore()

  const mFilaments = computed(() => new Map((oDataStore.oData?.filaments ?? []).map((oFilament) => [oFilament.id, oFilament])))

  const mStock = computed(() => {
    const oData = oDataStore.oData
    const mResult = new Map<string, SpoolStock>()
    if (!oData) return mResult
    for (const oFilament of oData.filaments) mResult.set(oFilament.id, spoolStock(oFilament, oData))
    return mResult
  })

  const mCosts = computed(() => {
    const oData = oDataStore.oData
    const mResult = new Map<string, PrintCosts>()
    if (!oData) return mResult
    for (const oPrint of oData.prints) mResult.set(oPrint.id, printCosts(oPrint, oData, mFilaments.value))
    return mResult
  })

  const filamentLabel = (oFilament: Filament | undefined): string =>
    oFilament ? `${oFilament.name}${oFilament.amsSlot && oFilament.amsSlot !== 'Guardado' ? ` · ${oFilament.amsSlot}` : ''}` : 'Bobina eliminada'

  return { mFilaments, mStock, mCosts, filamentLabel }
}
