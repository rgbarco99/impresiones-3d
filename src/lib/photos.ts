/* Images kept in the private data repo (photos/<uuid>.<ext>).
   Saving: the image is cached locally at once and kept aside until the record that
   points to it is saved; then both go up in the same commit (an image picked in a
   dialog that is cancelled never reaches the repo).
   Showing: local cache first, then GitHub with the token (the repo is private,
   so a plain <img src> cannot load it). Names never repeat, so a cached copy is
   always valid. */

import { ref, watch, type Ref } from 'vue'
import { photoCache } from './cache'
import { blobToBase64, prepareImage } from './images'
import { DATA_REF, useAuthStore } from '../stores/auth'

/** Web addresses are used as they are; anything else is a path in the data repo. */
export const isRepoPhoto = (sPhoto: string | undefined): sPhoto is string => !!sPhoto && !/^(https?:|data:|blob:)/i.test(sPhoto)

const mObjectUrls = new Map<string, string>()
const mUnsent = new Map<string, string>() // path -> base64, waiting for its record to be saved
const mLoading = new Map<string, Promise<string | null>>()

async function load(sPath: string): Promise<string | null> {
  let oBlob = await photoCache.get(sPath)
  if (!oBlob) {
    const oClient = useAuthStore().oClient
    if (!oClient) return null
    oBlob = (await oClient.readBlob(DATA_REF, sPath)) ?? undefined
    if (!oBlob) return null
    await photoCache.put(sPath, oBlob)
  }
  const sUrl = URL.createObjectURL(oBlob)
  mObjectUrls.set(sPath, sUrl)
  return sUrl
}

/** Object URL for a repo image (null if it does not exist or cannot be fetched now). */
export function resolvePhoto(sPath: string): Promise<string | null> {
  const sKnown = mObjectUrls.get(sPath)
  if (sKnown) return Promise.resolve(sKnown)
  let oPending = mLoading.get(sPath)
  if (!oPending) {
    oPending = load(sPath).catch(() => null)
    mLoading.set(sPath, oPending)
    // A failed fetch (offline, not pushed yet from another device) can be retried later
    void oPending.then((sUrl) => sUrl === null && mLoading.delete(sPath))
  }
  return oPending
}

/** Reactive src for any photo value: web addresses pass through, repo paths are fetched. */
export function usePhotoSrc(fnPhoto: () => string | undefined): Ref<string> {
  const sSrc = ref('')
  watch(
    fnPhoto,
    async (sPhoto) => {
      if (!sPhoto) return void (sSrc.value = '')
      if (!isRepoPhoto(sPhoto)) return void (sSrc.value = sPhoto)
      sSrc.value = mObjectUrls.get(sPhoto) ?? ''
      const sUrl = await resolvePhoto(sPhoto)
      if (fnPhoto() === sPhoto) sSrc.value = sUrl ?? ''
    },
    { immediate: true },
  )
  return sSrc
}

/** Prepares and caches an image; returns the path to store in the record. */
export async function savePhoto(oSource: Blob): Promise<string> {
  const { oBlob, sExtension } = await prepareImage(oSource)
  const sPath = `photos/${crypto.randomUUID()}.${sExtension}`
  await photoCache.put(sPath, oBlob)
  mObjectUrls.set(sPath, URL.createObjectURL(oBlob))
  mUnsent.set(sPath, await blobToBase64(oBlob))
  return sPath
}

/** Content of an image not uploaded yet (once: the caller queues it). */
export function takeUnsentPhoto(sPath: string | undefined): string | undefined {
  if (!sPath) return undefined
  const sBase64 = mUnsent.get(sPath)
  mUnsent.delete(sPath)
  return sBase64
}

/** MakerWorld's CDN resizes on request: same picture, at the width needed. Other addresses pass through. */
export function sizedPhotoUrl(sUrl: string, iWidth: number): string {
  if (!/bblmw\.com\//.test(sUrl)) return sUrl
  const sBase = sUrl.split('?')[0]
  return `${sBase}?x-oss-process=image/resize,w_${Math.min(2000, Math.round(iWidth))}/format,webp`
}
