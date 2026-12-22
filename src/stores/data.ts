/* Reactive wrapper around the sync engine. Components read oData and call
   upsert / remove / saveSettings; saving to GitHub happens in the background. */

import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { touchedCollections, type Op } from '../domain/ops'
import { stampStart } from '../domain/running'
import type { DataSet, ListCollectionKey, Print, RecordOf, Settings } from '../domain/types'
import { COLLECTION_NAMES } from '../domain/defaults'
import { createIndexedDbCache } from '../lib/cache'
import { GitHubError } from '../lib/github'
import { takeUnsentPhoto } from '../lib/photos'
import { createRepoApi } from '../lib/repoApi'
import { SyncEngine } from '../lib/sync'
import { DATA_REF, useAuthStore } from './auth'
import { withCurrentCircles } from '../domain/legacy'

export type SyncStatus = 'idle' | 'loading' | 'saving' | 'offline' | 'error'

const PUSH_DELAY_MS = 800
/* With the app open, changes from another device arrive on their own: a pull
   whose head has not moved is a single cheap request. */
const POLL_MS = 60_000

export const useDataStore = defineStore('data', () => {
  const oAuth = useAuthStore()

  const oData = shallowRef<DataSet | null>(null)
  const sStatus = ref<SyncStatus>('idle')
  const sError = ref<string | null>(null)
  const iPending = ref(0)
  const sLastSync = ref<string | null>(null)
  const sHeadSha = ref<string | null>(null)
  /* Local changes dropped because another device changed the same record later */
  const sDiscarded = ref<string | null>(null)
  const bReady = computed(() => oData.value !== null)

  let oEngine: SyncEngine | null = null
  let iPushTimer: ReturnType<typeof setTimeout> | undefined

  function refreshView(): void {
    const oView = oEngine?.view ?? null
    oData.value = oView && withCurrentCircles(oView)
    iPending.value = oEngine?.pendingCount ?? 0
    sHeadSha.value = oEngine?.headSha ?? null
    const aDropped = oEngine?.drainDiscarded() ?? []
    if (aDropped.length > 0) {
      const sWhat = [...touchedCollections(aDropped)].map((sKey) => COLLECTION_NAMES[sKey] ?? sKey).join(', ')
      sDiscarded.value =
        aDropped.length === 1
          ? `Un cambio de este equipo (${sWhat}) no se ha enviado: otro dispositivo cambió lo mismo después.`
          : `${aDropped.length} cambios de este equipo (${sWhat}) no se han enviado: otro dispositivo cambió lo mismo después.`
    }
  }

  function handleError(oError: unknown): void {
    // fetch() rejects with TypeError when there is no network
    if (!navigator.onLine || oError instanceof TypeError) {
      sStatus.value = 'offline'
      return
    }
    sStatus.value = 'error'
    sError.value = oError instanceof Error ? oError.message : String(oError)
    if (oError instanceof GitHubError && oError.iStatus === 401) {
      sError.value = 'Token de GitHub no válido o caducado. Sustitución en Ajustes → Acceso.'
    }
  }

  function markSynced(): void {
    sStatus.value = 'idle'
    sError.value = null
    sLastSync.value = new Date().toISOString()
    oAuth.sHeaderExpiration = oAuth.oClient?.sTokenExpiration ?? oAuth.sHeaderExpiration
  }

  async function init(): Promise<void> {
    const oClient = oAuth.oClient
    if (!oClient) throw new Error('No hay sesión iniciada.')
    oEngine = new SyncEngine(
      createRepoApi(oClient, DATA_REF),
      createIndexedDbCache(`${DATA_REF.owner}/${DATA_REF.repo}`),
    )
    await oEngine.restore()
    refreshView()
    await sync()
  }

  /** Downloads remote changes (if any) and uploads pending ones. bQuiet: the routine
      check every minute, which only shows itself when it brings or sends something. */
  async function sync(oOptions: { bQuiet?: boolean } = {}): Promise<void> {
    if (!oEngine) return
    if (!navigator.onLine) {
      if (!oOptions.bQuiet) sStatus.value = 'offline'
      return
    }
    try {
      if (!oOptions.bQuiet) sStatus.value = 'loading'
      await oEngine.pull()
      refreshView()
      if (oEngine.pendingCount > 0) {
        sStatus.value = 'saving'
        await oEngine.push()
        refreshView()
      }
      markSynced()
    } catch (oError) {
      refreshView()
      handleError(oError)
    }
  }

  async function flush(): Promise<void> {
    if (!oEngine || oEngine.pendingCount === 0) return
    if (!navigator.onLine) {
      sStatus.value = 'offline'
      return
    }
    try {
      sStatus.value = 'saving'
      await oEngine.push()
      refreshView()
      markSynced()
    } catch (oError) {
      refreshView()
      handleError(oError)
    }
  }

  async function apply(oOp: Op): Promise<void> {
    if (!oEngine) throw new Error('Los datos aún no están cargados.')
    // Plain copy: strips Vue proxies before queuing/persisting
    await oEngine.enqueue(JSON.parse(JSON.stringify(oOp)) as Op)
    refreshView()
    clearTimeout(iPushTimer)
    iPushTimer = setTimeout(() => void flush(), PUSH_DELAY_MS)
  }

  /** Saves a record (bRestore: put back an earlier version as it was); images it points to (photo, photos[]) that are not uploaded yet go in the same commit. */
  async function upsert<K extends ListCollectionKey>(sCollection: K, oRecord: RecordOf<K>, oOptions: { bRestore?: boolean } = {}): Promise<void> {
    // A print that goes to the printer gets its start time here, whatever screen saved it
    if (sCollection === 'prints' && !oOptions.bRestore) {
      const oPrevious = oData.value?.prints.find((oCandidate) => oCandidate.id === oRecord.id)
      oRecord = stampStart(oPrevious, oRecord as Print, new Date().toISOString()) as RecordOf<K>
    }
    const oWithPhotos = oRecord as { photo?: string; photos?: string[] }
    for (const sPhoto of [oWithPhotos.photo, ...(oWithPhotos.photos ?? [])]) {
      const sBase64 = takeUnsentPhoto(sPhoto)
      if (sPhoto && sBase64) await apply({ kind: 'file', path: sPhoto, base64: sBase64 })
    }
    await apply({ kind: 'upsert', collection: sCollection, record: oRecord })
  }

  const remove = (sCollection: ListCollectionKey, sId: string) => apply({ kind: 'delete', collection: sCollection, id: sId })

  // Stamped here, whatever screen saved them: it is what tells an old copy from a newer one
  const saveSettings = (oSettings: Settings) => apply({ kind: 'settings', settings: { ...oSettings, updatedAt: new Date().toISOString() } })

  function reset(): void {
    clearTimeout(iPushTimer)
    oEngine = null
    refreshView()
    sStatus.value = 'idle'
    sError.value = null
    sDiscarded.value = null
  }

  window.addEventListener('online', () => void sync())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void sync()
  })
  // Closing with changes still queued is how they end up overtaken by another device
  window.addEventListener('beforeunload', (oEvent) => {
    if (iPending.value === 0) return
    oEvent.preventDefault()
    oEvent.returnValue = ''
  })
  setInterval(() => {
    if (document.visibilityState === 'visible') void sync({ bQuiet: true })
  }, POLL_MS)

  return { oData, sStatus, sError, iPending, sLastSync, sHeadSha, sDiscarded, bReady, init, sync, flush, upsert, remove, saveSettings, reset }
})
