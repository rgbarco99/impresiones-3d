import { describe, expect, it } from 'vitest'
import { COLLECTION_FILES, defaultSettings } from '../domain/defaults'
import type { Op } from '../domain/ops'
import type { Filament } from '../domain/types'
import { ConflictError, type FileWrite } from './github'
import { SyncEngine, type RepoApi, type Snapshot, type SyncCache } from './sync'

/* In-memory GitHub: a linear history of commits, refusing non fast-forward updates. */
class FakeRepo implements RepoApi {
  aCommits: { sha: string; mFiles: Record<string, string> }[] = [{ sha: 'c0', mFiles: { 'README.md': '# data' } }]
  aLastWrites: FileWrite[] = []
  iReads = 0

  get head() {
    return this.aCommits[this.aCommits.length - 1]
  }

  async getHead() {
    return this.head.sha
  }

  async readFiles(sCommitSha: string, aPaths: string[]) {
    this.iReads++
    const oCommit = this.aCommits.find((oCandidate) => oCandidate.sha === sCommitSha)
    if (!oCommit) throw new Error('unknown commit')
    return Object.fromEntries(aPaths.map((sPath) => [sPath, oCommit.mFiles[sPath] ?? null]))
  }

  async commit(sParentSha: string, aFiles: FileWrite[]) {
    if (sParentSha !== this.head.sha) throw new ConflictError()
    this.aLastWrites = aFiles
    const mFiles = { ...this.head.mFiles }
    for (const oFile of aFiles) mFiles[oFile.path] = oFile.content
    const sSha = `c${this.aCommits.length}`
    this.aCommits.push({ sha: sSha, mFiles })
    return sSha
  }
}

class MemoryCache implements SyncCache {
  oSnapshot: Snapshot | null = null
  aQueue: Op[] = []
  async loadSnapshot() {
    return this.oSnapshot
  }
  async saveSnapshot(oSnapshot: Snapshot) {
    this.oSnapshot = structuredClone(oSnapshot)
  }
  async loadQueue() {
    return this.aQueue
  }
  async saveQueue(aOps: Op[]) {
    this.aQueue = structuredClone(aOps)
  }
}

const makeFilament = (sId: string, sName: string): Filament => ({
  id: sId,
  createdAt: '2026-12-10T00:00:00Z',
  updatedAt: '2026-12-10T00:00:00Z',
  name: sName,
  brand: 'Bambu Lab',
  material: 'PLA Basic',
  color: 'Negro',
  status: 'En uso',
  nominalWeightG: 1000,
  price: 19.99,
  usedBeforeG: 0,
  notify: false,
})

describe('SyncEngine', () => {
  it('starts from defaults on an empty repo and writes one commit per push', async () => {
    const oRepo = new FakeRepo()
    const oEngine = new SyncEngine(oRepo, new MemoryCache())
    await oEngine.pull()
    expect(oEngine.view?.settings).toEqual(defaultSettings())

    await oEngine.enqueue({ kind: 'upsert', collection: 'filaments', record: makeFilament('f1', 'Negro') })
    const oSettings = { ...defaultSettings(), amortization: { ...defaultSettings().amortization, printerValue: 900 } }
    await oEngine.enqueue({ kind: 'settings', settings: oSettings })
    expect(oEngine.pendingCount).toBe(2)

    await oEngine.push()
    expect(oEngine.pendingCount).toBe(0)
    expect(oRepo.aCommits).toHaveLength(2)
    const mWritten = oRepo.head.mFiles
    expect(JSON.parse(mWritten[COLLECTION_FILES.filaments]).items).toHaveLength(1)
    expect(JSON.parse(mWritten[COLLECTION_FILES.settings]).amortization.printerValue).toBe(900)
    // Untouched collections are not written
    expect(mWritten[COLLECTION_FILES.prints]).toBeUndefined()
  })

  it('does not download anything when the head has not moved', async () => {
    const oRepo = new FakeRepo()
    const oEngine = new SyncEngine(oRepo, new MemoryCache())
    await oEngine.pull()
    const bChanged = await oEngine.pull()
    expect(bChanged).toBe(false)
    expect(oRepo.iReads).toBe(1)
  })

  it('replays its queue on top of another device’s commit instead of overwriting it', async () => {
    const oRepo = new FakeRepo()
    const oPc = new SyncEngine(oRepo, new MemoryCache())
    const oPhone = new SyncEngine(oRepo, new MemoryCache())
    await oPc.pull()
    await oPhone.pull()

    await oPc.enqueue({ kind: 'upsert', collection: 'filaments', record: makeFilament('pc', 'Rojo') })
    await oPc.push()

    // Phone still believes the old head: its first commit is rejected, then retried
    await oPhone.enqueue({ kind: 'upsert', collection: 'filaments', record: makeFilament('phone', 'Azul') })
    await oPhone.push()

    const aIds = JSON.parse(oRepo.head.mFiles[COLLECTION_FILES.filaments]).items.map((oItem: Filament) => oItem.id)
    expect(aIds.sort()).toEqual(['pc', 'phone'])
    expect(oPhone.view?.filaments).toHaveLength(2)
  })

  it('does not put its own older copy back over what another device changed later', async () => {
    // The bug of 22/12: the phone marked a part as failed and this device, with its
    // own copy of the same record still queued, reverted it on the next push.
    const oRepo = new FakeRepo()
    const oCache = new MemoryCache()
    const oPc = new SyncEngine(oRepo, oCache)
    await oPc.pull()
    await oPc.enqueue({ kind: 'upsert', collection: 'filaments', record: makeFilament('f1', 'Negro') })
    await oPc.push()

    // This device queues a change and never manages to send it
    const oOld = { ...makeFilament('f1', 'Negro (local)'), updatedAt: '2026-12-22T11:00:00.000Z' }
    await oPc.enqueue({ kind: 'upsert', collection: 'filaments', record: oOld })

    // Meanwhile the phone changes the same spool, an hour later
    const oPhone = new SyncEngine(oRepo, new MemoryCache())
    await oPhone.pull()
    await oPhone.enqueue({ kind: 'upsert', collection: 'filaments', record: { ...makeFilament('f1', 'Negro (móvil)'), updatedAt: '2026-12-22T12:00:00.000Z' } })
    await oPhone.push()

    await oPc.pull()
    expect(oPc.view?.filaments[0]?.name).toBe('Negro (móvil)') // on screen, straight away
    expect(oPc.pendingCount).toBe(0) // the overtaken operation left the queue
    expect(oPc.drainDiscarded()).toHaveLength(1)
    expect(oCache.aQueue).toEqual([])

    await oPc.push()
    const aNames = JSON.parse(oRepo.head.mFiles[COLLECTION_FILES.filaments]).items.map((oItem: Filament) => oItem.name)
    expect(aNames).toEqual(['Negro (móvil)'])
  })

  it('keeps pending operations across restarts (offline use)', async () => {
    const oRepo = new FakeRepo()
    const oCache = new MemoryCache()
    const oFirst = new SyncEngine(oRepo, oCache)
    await oFirst.pull()
    await oFirst.enqueue({ kind: 'upsert', collection: 'filaments', record: makeFilament('f1', 'Blanco') })

    const oReopened = new SyncEngine(oRepo, oCache)
    await oReopened.restore()
    expect(oReopened.pendingCount).toBe(1)
    expect(oReopened.view?.filaments[0]?.name).toBe('Blanco')
    await oReopened.push()
    expect(oReopened.pendingCount).toBe(0)
  })

  it('reads everything again when the cache was saved by an older version of the app', async () => {
    const oRepo = new FakeRepo()
    const oCache = new MemoryCache()
    const oFirst = new SyncEngine(oRepo, oCache)
    await oFirst.enqueue({ kind: 'upsert', collection: 'filaments', record: makeFilament('f1', 'Negro') })
    await oFirst.push()
    // Another device adds a sale; then this cache loses the collections it did not know
    oRepo.aCommits.push({
      sha: 'c9',
      mFiles: { ...oRepo.head.mFiles, [COLLECTION_FILES.sales]: JSON.stringify({ schemaVersion: 1, items: [{ id: 's1' }] }) },
    })
    await oFirst.pull()
    const oOld = structuredClone(oCache.oSnapshot!)
    delete (oOld.data as Partial<typeof oOld.data>).sales
    delete (oOld.data as Partial<typeof oOld.data>).orders
    oCache.oSnapshot = oOld

    const oEngine = new SyncEngine(oRepo, oCache)
    await oEngine.restore()
    expect(oEngine.view?.sales).toEqual([]) // no crash before the pull
    expect(oEngine.view?.orders).toEqual([])
    const iReads = oRepo.iReads
    expect(await oEngine.pull()).toBe(true) // same head, read again anyway
    expect(oRepo.iReads).toBe(iReads + 1)
    expect(oEngine.view?.sales.map((oSale) => oSale.id)).toEqual(['s1'])
    expect(oCache.oSnapshot?.data.orders).toEqual([])
    expect(await oEngine.pull()).toBe(false) // complete now: back to the cheap check
  })

  it('never pushes over files an older cache did not read', async () => {
    const oRepo = new FakeRepo()
    const oCache = new MemoryCache()
    const oFirst = new SyncEngine(oRepo, oCache)
    await oFirst.enqueue({ kind: 'upsert', collection: 'filaments', record: makeFilament('f1', 'Negro') })
    await oFirst.push()
    oRepo.aCommits.push({
      sha: 'c9',
      mFiles: { ...oRepo.head.mFiles, [COLLECTION_FILES.sales]: JSON.stringify({ schemaVersion: 1, items: [{ id: 's1' }] }) },
    })
    await oFirst.pull()
    const oOld = structuredClone(oCache.oSnapshot!)
    delete (oOld.data as Partial<typeof oOld.data>).sales
    oCache.oSnapshot = oOld

    const oEngine = new SyncEngine(oRepo, oCache)
    await oEngine.restore()
    await oEngine.enqueue({ kind: 'upsert', collection: 'sales', record: { id: 's2' } as never })
    await oEngine.push()
    const oFile = JSON.parse(oRepo.head.mFiles[COLLECTION_FILES.sales]) as { items: { id: string }[] }
    expect(oFile.items.map((oSale) => oSale.id)).toEqual(['s1', 's2'])
  })

  it('applies deletes and updates by id', async () => {
    const oRepo = new FakeRepo()
    const oEngine = new SyncEngine(oRepo, new MemoryCache())
    await oEngine.pull()
    await oEngine.enqueue({ kind: 'upsert', collection: 'filaments', record: makeFilament('a', 'A') })
    await oEngine.enqueue({ kind: 'upsert', collection: 'filaments', record: makeFilament('b', 'B') })
    await oEngine.enqueue({ kind: 'upsert', collection: 'filaments', record: makeFilament('a', 'A2') })
    await oEngine.enqueue({ kind: 'delete', collection: 'filaments', id: 'b' })
    expect(oEngine.view?.filaments.map((oFilament) => oFilament.name)).toEqual(['A2'])
  })

  it('sends an image in the same commit as the record that points to it', async () => {
    const oRepo = new FakeRepo()
    const oEngine = new SyncEngine(oRepo, new MemoryCache())
    await oEngine.pull()
    const oFilament = makeFilament('f1', 'PLA Basic Negro')
    await oEngine.enqueue({ kind: 'file', path: 'photos/a.webp', base64: 'UklGRg==' })
    await oEngine.enqueue({ kind: 'upsert', collection: 'filaments', record: oFilament })
    await oEngine.push()
    expect(oRepo.aCommits).toHaveLength(2)
    expect(oRepo.aLastWrites.map((oFile) => [oFile.path, oFile.encoding ?? 'utf-8'])).toEqual([
      [COLLECTION_FILES.filaments, 'utf-8'],
      ['photos/a.webp', 'base64'],
    ])
    // Images live outside the data set
    expect(oEngine.view?.filaments).toHaveLength(1)
  })
})
