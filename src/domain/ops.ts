/* Every change is an operation. Operations are queued locally and replayed
   on top of the latest remote data when saving, which makes offline edits
   and concurrent devices safe without a server. */

import type { BaseRecord, CollectionKey, DataSet, ListCollectionKey, Settings } from './types'

export type Op =
  | { kind: 'upsert'; collection: ListCollectionKey; record: BaseRecord }
  | { kind: 'delete'; collection: ListCollectionKey; id: string }
  | { kind: 'settings'; settings: Settings }

/** Pure function: returns a new DataSet; untouched collections keep their reference. */
export function applyOps(oData: DataSet, aOps: Op[]): DataSet {
  const oResult: DataSet = { ...oData }
  const oCopied = new Set<CollectionKey>()

  const editable = (sKey: ListCollectionKey): BaseRecord[] => {
    if (!oCopied.has(sKey)) {
      ;(oResult[sKey] as BaseRecord[]) = [...(oData[sKey] as BaseRecord[])]
      oCopied.add(sKey)
    }
    return oResult[sKey] as BaseRecord[]
  }

  for (const oOp of aOps) {
    if (oOp.kind === 'settings') {
      oResult.settings = oOp.settings
      continue
    }
    const aList = editable(oOp.collection)
    const iIndex = aList.findIndex((oRecord) => oRecord.id === (oOp.kind === 'upsert' ? oOp.record.id : oOp.id))
    if (oOp.kind === 'upsert') {
      if (iIndex >= 0) aList[iIndex] = oOp.record
      else aList.push(oOp.record)
    } else if (iIndex >= 0) {
      aList.splice(iIndex, 1)
    }
  }
  return oResult
}

export function touchedCollections(aOps: Op[]): Set<CollectionKey> {
  return new Set(aOps.map((oOp) => (oOp.kind === 'settings' ? 'settings' : oOp.collection)))
}

/** Human-readable commit message, e.g. "app: 3 cambios (prints, filaments)". */
export function describeOps(aOps: Op[]): string {
  const aKeys = [...touchedCollections(aOps)]
  const sCount = aOps.length === 1 ? '1 cambio' : `${aOps.length} cambios`
  return `app: ${sCount} (${aKeys.join(', ')})`
}
