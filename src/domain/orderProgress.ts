/* How far the prints of a sale made to order are (shared with the order inbox: no other imports). */

import type { Print } from './types'

const bLost = (oPrint: Pick<Print, 'status'>) => oPrint.status === 'Fallida' || oPrint.status === 'Cancelada'

export interface OrderProgress {
  iDone: number
  iTotal: number
  bRunning: boolean
}

/**
 * How far the prints of a sale are. A failed print counts as still to do unless
 * another attempt of the same part (or print) for the sale replaced it.
 */
export function orderProgress(sSaleId: string, aPrints: Pick<Print, 'id' | 'saleId' | 'status' | 'projectId' | 'plateIndex' | 'title' | 'createdAt'>[]): OrderProgress {
  const aLinked = aPrints.filter((oPrint) => oPrint.saleId === sSaleId)
  const sPart = (oPrint: (typeof aLinked)[number]) => `${oPrint.projectId ?? ''}|${oPrint.plateIndex ?? oPrint.title}`
  const aCounted = aLinked.filter(
    (oPrint) => !bLost(oPrint) || !aLinked.some((oOther) => oOther.id !== oPrint.id && !bLost(oOther) && sPart(oOther) === sPart(oPrint) && oOther.createdAt > oPrint.createdAt),
  )
  return {
    iDone: aCounted.filter((oPrint) => oPrint.status === 'OK').length,
    iTotal: aCounted.length,
    bRunning: aCounted.some((oPrint) => oPrint.status === 'En curso'),
  }
}
