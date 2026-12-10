/* IndexedDB persistence (Dexie) for the sync engine: the last confirmed
   snapshot and the queue of pending operations survive reloads and offline use. */

import Dexie, { type EntityTable } from 'dexie'
import type { Op } from '../domain/ops'
import type { Snapshot, SyncCache } from './sync'

interface KeyValueRow {
  key: string
  value: unknown
}

interface PhotoRow {
  path: string // path in the data repo, e.g. photos/<uuid>.webp
  blob: Blob
}

// Dexie 4 pattern: typed table on the instance (avoids class-field shadowing issues)
const oDb = new Dexie('impresiones-3d') as Dexie & {
  kv: EntityTable<KeyValueRow, 'key'>
  photos: EntityTable<PhotoRow, 'path'>
}
oDb.version(1).stores({ kv: 'key' })
oDb.version(2).stores({ kv: 'key', photos: 'path' })

/* Images are immutable (new name per upload), so a cached copy never goes stale */
export const photoCache = {
  get: async (sPath: string): Promise<Blob | undefined> => (await oDb.photos.get(sPath))?.blob,
  put: async (sPath: string, oBlob: Blob): Promise<void> => {
    await oDb.photos.put({ path: sPath, blob: oBlob })
  },
}

export function createIndexedDbCache(sScope: string): SyncCache {
  const sSnapshotKey = `${sScope}:snapshot`
  const sQueueKey = `${sScope}:queue`
  return {
    async loadSnapshot() {
      return ((await oDb.kv.get(sSnapshotKey))?.value as Snapshot | undefined) ?? null
    },
    async saveSnapshot(oSnapshot) {
      // Plain JSON copy: IndexedDB cannot store Vue proxies
      await oDb.kv.put({ key: sSnapshotKey, value: JSON.parse(JSON.stringify(oSnapshot)) })
    },
    async loadQueue() {
      return ((await oDb.kv.get(sQueueKey))?.value as Op[] | undefined) ?? []
    },
    async saveQueue(aOps) {
      await oDb.kv.put({ key: sQueueKey, value: JSON.parse(JSON.stringify(aOps)) })
    },
  }
}

export async function clearLocalCache(): Promise<void> {
  await oDb.kv.clear()
  await oDb.photos.clear()
}
