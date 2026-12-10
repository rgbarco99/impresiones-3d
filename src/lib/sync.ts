/* Sync engine between the local cache and the private data repo.

   base   = last data set confirmed on GitHub (+ the commit it came from)
   queue  = local operations not yet on GitHub
   view   = base + queue (what the UI shows)

   pull(): one cheap request (branch head). Only if the head changed are the
           JSON files downloaded, all from that exact commit.
   push(): replays the queue on top of base and writes ONE commit. If another
           device pushed first, GitHub rejects it (ConflictError): we pull the
           new base, replay the queue again and retry. Nothing is overwritten
           blindly and offline edits simply wait in the queue. */

import { COLLECTION_FILES, parseDataSet, serializeCollection } from '../domain/defaults'
import { applyOps, describeOps, touchedCollections, type Op } from '../domain/ops'
import type { CollectionKey, DataSet } from '../domain/types'
import { ConflictError, type FileWrite } from './github'

export interface Snapshot {
  headSha: string
  data: DataSet
  loadedAt: string
}

/** What the engine needs from GitHub (implemented with GitHubClient, faked in tests). */
export interface RepoApi {
  getHead(): Promise<string>
  readFiles(sCommitSha: string, aPaths: string[]): Promise<Record<string, string | null>>
  commit(sParentSha: string, aFiles: FileWrite[], sMessage: string): Promise<string>
}

/** Local persistence (IndexedDB in the app, memory in tests). */
export interface SyncCache {
  loadSnapshot(): Promise<Snapshot | null>
  saveSnapshot(oSnapshot: Snapshot): Promise<void>
  loadQueue(): Promise<Op[]>
  saveQueue(aOps: Op[]): Promise<void>
}

const MAX_PUSH_ATTEMPTS = 4

export class SyncEngine {
  private oApi: RepoApi
  private oCache: SyncCache
  private oBase: Snapshot | null = null
  private aQueue: Op[] = []

  constructor(oApi: RepoApi, oCache: SyncCache) {
    this.oApi = oApi
    this.oCache = oCache
  }

  get hasData(): boolean {
    return this.oBase !== null
  }

  get pendingCount(): number {
    return this.aQueue.length
  }

  get headSha(): string | null {
    return this.oBase?.headSha ?? null
  }

  get view(): DataSet | null {
    return this.oBase ? applyOps(this.oBase.data, this.aQueue) : null
  }

  /** Loads cached base + pending queue so the UI works before (or without) network. */
  async restore(): Promise<void> {
    this.oBase = await this.oCache.loadSnapshot()
    this.aQueue = await this.oCache.loadQueue()
  }

  /* pull and push never overlap: a slow pull finishing after a push would
     otherwise put an older base back in place. */
  private oLock: Promise<unknown> = Promise.resolve()

  private exclusive<T>(fnTask: () => Promise<T>): Promise<T> {
    const oRun = this.oLock.then(fnTask, fnTask)
    this.oLock = oRun.catch(() => undefined)
    return oRun
  }

  /** Returns true if new remote data was downloaded. */
  pull(): Promise<boolean> {
    return this.exclusive(() => this.pullUnlocked())
  }

  /** Writes the queue to GitHub. Returns the new head SHA, or null if there was nothing to send. */
  push(): Promise<string | null> {
    return this.exclusive(() => this.pushUnlocked())
  }

  private async pullUnlocked(): Promise<boolean> {
    const sHead = await this.oApi.getHead()
    if (this.oBase && this.oBase.headSha === sHead) return false
    const aKeys = Object.keys(COLLECTION_FILES) as CollectionKey[]
    const mByPath = await this.oApi.readFiles(sHead, aKeys.map((sKey) => COLLECTION_FILES[sKey]))
    const mByKey: Partial<Record<CollectionKey, string | null>> = {}
    for (const sKey of aKeys) mByKey[sKey] = mByPath[COLLECTION_FILES[sKey]] ?? null
    this.oBase = { headSha: sHead, data: parseDataSet(mByKey), loadedAt: new Date().toISOString() }
    await this.oCache.saveSnapshot(this.oBase)
    return true
  }

  async enqueue(oOp: Op): Promise<void> {
    this.aQueue = [...this.aQueue, oOp]
    await this.oCache.saveQueue(this.aQueue)
  }

  private async pushUnlocked(): Promise<string | null> {
    if (this.aQueue.length === 0) return null
    if (!this.oBase) await this.pullUnlocked()

    for (let iAttempt = 1; iAttempt <= MAX_PUSH_ATTEMPTS; iAttempt++) {
      const oBase = this.oBase as Snapshot
      const aOps = this.aQueue
      const oNextData = applyOps(oBase.data, aOps)
      const aFiles: FileWrite[] = [...touchedCollections(aOps)].map((sKey) => ({
        path: COLLECTION_FILES[sKey],
        content: serializeCollection(sKey, oNextData),
      }))
      for (const oOp of aOps) {
        if (oOp.kind === 'file') aFiles.push({ path: oOp.path, content: oOp.base64, encoding: 'base64' })
      }
      try {
        const sNewHead = await this.oApi.commit(oBase.headSha, aFiles, describeOps(aOps))
        this.oBase = { headSha: sNewHead, data: oNextData, loadedAt: new Date().toISOString() }
        // Ops added while the commit was in flight stay queued for the next push
        this.aQueue = this.aQueue.slice(aOps.length)
        await this.oCache.saveSnapshot(this.oBase)
        await this.oCache.saveQueue(this.aQueue)
        return sNewHead
      } catch (oError) {
        if (!(oError instanceof ConflictError) || iAttempt === MAX_PUSH_ATTEMPTS) throw oError
        await this.pullUnlocked()
      }
    }
    return null
  }
}
