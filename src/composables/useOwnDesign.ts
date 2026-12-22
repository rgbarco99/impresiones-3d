/* A model designed here is always credited to its owner: the author is filled
   in and locked while the licence says «Diseño propio», and let go again (if
   nobody else wrote it) when the licence changes to somebody else's. */

import { computed, watch } from 'vue'
import { isOwnDesign, OWN_DESIGNER } from '../domain/gallery'

interface Credited {
  designer?: string
  license?: string
}

export function useOwnDesign(getRecord: () => Credited | null | undefined) {
  const bOwnDesign = computed(() => isOwnDesign(getRecord()?.license))
  watch(bOwnDesign, (bIsOwn, bWasOwn) => {
    const oRecord = getRecord()
    if (!oRecord) return
    if (bIsOwn) oRecord.designer = OWN_DESIGNER
    else if (bWasOwn && oRecord.designer === OWN_DESIGNER) oRecord.designer = ''
  })
  return { bOwnDesign }
}
