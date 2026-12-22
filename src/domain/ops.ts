/* Every change is an operation. Operations are queued locally and replayed
   on top of the latest remote data when saving, which makes offline edits
   and concurrent devices safe without a server.

   Replaying is not blind: a queued upsert whose record is OLDER than the one
   already in the data set is dropped, because another device changed that same
   record afterwards. Without this a queue kept in IndexedDB (a failed push, a
   tab closed before sending, a session closed) would put its own old copy back
   over the newer one, both on screen and in the next commit. */

import type { BaseRecord, CollectionKey, DataSet, ListCollectionKey, Settings } from './types'

export type Op =
  | { kind: 'upsert'; collection: ListCollectionKey; record: BaseRecord }
  | { kind: 'delete'; collection: ListCollectionKey; id: string }
  | { kind: 'settings'; settings: Settings }
  | { kind: 'file'; path: string; base64: string } // binary file for the data repo (plate images, photos)

/** Pure function: returns a new DataSet; untouched collections keep their reference. */
export function applyOps(oData: DataSet, aOps: Op[]): DataSet {
  return replay(oData, aOps).oData
}

/**
 * Queued operations that another device already overtook: replaying them would
 * undo newer changes, so they are dropped instead (same references as in aOps).
 */
export function staleOps(oData: DataSet, aOps: Op[]): Op[] {
  return replay(oData, aOps).aStale
}

/** Older than what is already stored: the other side wrote it later. */
const isOlder = (sOpTime: string | undefined, sStoredTime: string | undefined): boolean =>
  !!sOpTime && !!sStoredTime && sOpTime < sStoredTime

function replay(oData: DataSet, aOps: Op[]): { oData: DataSet; aStale: Op[] } {
  const oResult: DataSet = { ...oData }
  const oCopied = new Set<CollectionKey>()
  const aStale: Op[] = []

  const editable = (sKey: ListCollectionKey): BaseRecord[] => {
    if (!oCopied.has(sKey)) {
      ;(oResult[sKey] as BaseRecord[]) = [...(oData[sKey] as BaseRecord[])]
      oCopied.add(sKey)
    }
    return oResult[sKey] as BaseRecord[]
  }

  for (const oOp of aOps) {
    if (oOp.kind === 'file') continue // files live outside the data set
    if (oOp.kind === 'settings') {
      // Settings saved before this field existed carry no time: they are applied as before
      if (isOlder(oOp.settings.updatedAt, oResult.settings.updatedAt)) aStale.push(oOp)
      else oResult.settings = oOp.settings
      continue
    }
    const aList = editable(oOp.collection)
    const iIndex = aList.findIndex((oRecord) => oRecord.id === (oOp.kind === 'upsert' ? oOp.record.id : oOp.id))
    if (oOp.kind === 'upsert') {
      // A record nobody else has (a new one, or one not uploaded yet) always goes in
      if (iIndex < 0) aList.push(oOp.record)
      else if (isOlder(oOp.record.updatedAt, aList[iIndex].updatedAt)) aStale.push(oOp)
      else aList[iIndex] = oOp.record
    } else if (iIndex >= 0) {
      // Deleting is an explicit intention: it is never dropped
      aList.splice(iIndex, 1)
    }
  }
  return { oData: oResult, aStale }
}

export function touchedCollections(aOps: Op[]): Set<CollectionKey> {
  const oKeys = new Set<CollectionKey>()
  for (const oOp of aOps) {
    if (oOp.kind === 'settings') oKeys.add('settings')
    else if (oOp.kind !== 'file') oKeys.add(oOp.collection)
  }
  return oKeys
}

/** Human-readable commit message, e.g. "app: 3 cambios (prints, filaments)". */
export function describeOps(aOps: Op[]): string {
  const aKeys: string[] = [...touchedCollections(aOps)]
  if (aOps.some((oOp) => oOp.kind === 'file')) aKeys.push('imágenes')
  const sCount = aOps.length === 1 ? '1 cambio' : `${aOps.length} cambios`
  return `app: ${sCount} (${aKeys.join(', ')})`
}
