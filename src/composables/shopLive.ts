/* Whether the shop online is the last one published. GitHub Pages takes a minute
   or two to serve a new commit: the published catalogue is fetched (no cache)
   until its date is the one saved when publishing. Shared by every screen. */

import { reactive } from 'vue'
import { SHOP_URL } from '../config'
import type { ShopFile } from '../domain/shopCatalog'
import { inviteLookup } from '../lib/shopCrypto'
import { normalizeCode } from '../domain/shop'

export type ShopLiveState = 'none' | 'publishing' | 'deploying' | 'live' | 'slow' | 'error'

export const oShopLive = reactive({
  sState: 'none' as ShopLiveState,
  sError: '',
  oFile: null as ShopFile | null, // the catalogue being served, once it is the last one
  sLiveAt: '',
  aLookups: [] as string[], // invitations it opens
})

const POLL_MS = 10_000
const SLOW_AFTER_MS = 6 * 60_000
let iPoll: ReturnType<typeof setTimeout> | undefined
let iStarted = 0

async function fetchServed(): Promise<ShopFile | null> {
  try {
    const oResponse = await fetch(`${SHOP_URL}catalogo.json?t=${Date.now()}`, { cache: 'no-store' })
    return oResponse.ok ? ((await oResponse.json()) as ShopFile) : null
  } catch {
    return null
  }
}

/** Follows the deploy of the catalogue published at sPublishedAt until it is served. */
export function watchDeploy(sPublishedAt: string | undefined): void {
  clearTimeout(iPoll)
  if (!sPublishedAt) {
    oShopLive.sState = 'none'
    return
  }
  iStarted = Date.now()
  const tick = async () => {
    const oFile = await fetchServed()
    if (oFile?.generatedAt === sPublishedAt) {
      Object.assign(oShopLive, { sState: 'live', oFile, sLiveAt: new Date().toISOString(), aLookups: Object.keys(oFile.invites) })
      return
    }
    oShopLive.sState = Date.now() - iStarted > SLOW_AFTER_MS ? 'slow' : 'deploying'
    iPoll = setTimeout(() => void tick(), POLL_MS)
  }
  void tick()
}

export function markPublishing(): void {
  clearTimeout(iPoll)
  Object.assign(oShopLive, { sState: 'publishing', sError: '' })
}

export function markPublishError(sError: string): void {
  Object.assign(oShopLive, { sState: 'error', sError })
}

/** Whether an invitation code opens the shop being served now. */
export async function inviteIsServed(sCode: string): Promise<boolean> {
  if (oShopLive.sState !== 'live') return false
  return oShopLive.aLookups.includes(await inviteLookup(normalizeCode(sCode)))
}

/** Short status line for the screens that change the shop. */
export function shopLiveText(): string {
  switch (oShopLive.sState) {
    case 'publishing':
      return 'Publicando la tienda…'
    case 'deploying':
      return 'Tienda publicada: en línea en 1–2 min'
    case 'slow':
      return 'La tienda publicada aún no está en línea: GitHub Pages va lento'
    case 'live':
      return 'Tienda en línea y al día'
    case 'error':
      return `La tienda no se ha publicado: ${oShopLive.sError}`
    default:
      return 'Tienda sin publicar'
  }
}
