/* Publishing the private shop: one commit to the public app repo with
   public/tienda/catalogo.json (all sealed), the encrypted photos and a share
   page. Photos are uploaded once; files no longer needed, and the old public
   gallery, are deleted in the same commit. GitHub Pages serves it after the
   next deploy. The prices the order inbox checks against are returned to be
   saved privately. */

import { privacyOwner } from '../domain/privacy'
import { OLD_GALLERY_SOURCE_DIR, PUBLIC_SITE_URL, SHOP_SOURCE_DIR } from '../config'
import { failureRate, pricingOf } from '../domain/pricing'
import { accessHash, buildCatalogue, liveHash, firstName, orderedOutside, shopHash, shopItem, type ShopAccess, type ShopContent, type ShopDiscount, type ShopFile, type ShopItem, type ShopOrderedItem, type ShopPhoto, type ShopTier } from '../domain/shopCatalog'
import { normalizeCode } from '../domain/shop'
import type { PrintCosts } from '../domain/calc'
import type { DataSet, DiscountCode, Filament, GalleryEntry, IsoDate, ShopSettings } from '../domain/types'
import { ConflictError, type FileWrite } from './github'
import { photoCache } from './cache'
import { codeKey, discountHash, inviteLookup, photoSecrets, privateLookup, randomBytes, sealBytes, sealJson, toBase64 } from './shopCrypto'
import { APP_REF, DATA_REF, useAuthStore } from '../stores/auth'

export interface ShopPublishResult {
  aEntries: GalleryEntry[] // cards with the fingerprint of what went online, to be saved
  oShop: ShopSettings // secret, snapshot and fingerprint, to be saved
  iItems: number
  iInvites: number
  iFiles: number
}

async function photoBlob(sPath: string): Promise<Blob | null> {
  const oCached = await photoCache.get(sPath)
  if (oCached) return oCached
  const oClient = useAuthStore().oClient
  const oBlob = oClient ? await oClient.readBlob(DATA_REF, sPath) : null
  if (oBlob) await photoCache.put(sPath, oBlob)
  return oBlob
}

/** Discount codes valid today, as salted hashes. */
async function hashedCodes(aCodes: DiscountCode[], sSalt: string, sToday: IsoDate): Promise<ShopDiscount[]> {
  const aValid = aCodes.filter((oCode) => oCode.active && (!oCode.validUntil || oCode.validUntil >= sToday))
  return Promise.all(
    aValid.map(async (oCode) => ({ h: await discountHash(normalizeCode(oCode.code), sSalt), pct: oCode.pct, ...(oCode.note?.trim() ? { note: oCode.note.trim() } : {}) })),
  )
}

/** Static page at tienda/: link previews show a neutral card; browsers go on to the shop keeping the code after #. */
export function shopSharePage(sSiteUrl: string, sName: string): string {
  const sEscaped = sName.replace(/[&<>"']/g, (sChar) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[sChar]!)
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${sEscaped} · Catálogo privado</title>
<meta name="description" content="Piezas impresas en 3D. Catálogo privado: se abre con la invitación.">
<meta name="robots" content="noindex">
<meta property="og:type" content="website">
<meta property="og:title" content="${sEscaped}">
<meta property="og:description" content="Piezas impresas en 3D. Catálogo privado: se abre con la invitación.">
<meta property="og:url" content="${sSiteUrl}tienda/">
<meta property="og:image" content="${sSiteUrl}icons/icon-512.png">
<meta name="twitter:card" content="summary">
</head>
<body>
<script>location.replace('../#/tienda' + (location.hash.length > 1 ? '/' + encodeURIComponent(location.hash.slice(1)) : ''))</script>
<noscript><a href="../#/tienda">${sEscaped}</a></noscript>
</body>
</html>
`
}

/** Publishes the shop in one commit to the public app repo. */
export async function publishShop(oData: DataSet, mFilaments: Map<string, Filament>, mCosts: Map<string, PrintCosts>, sToday: IsoDate): Promise<ShopPublishResult> {
  const oClient = useAuthStore().oClient
  if (!oClient) throw new Error('Sin sesión: no se puede publicar.')

  const oRules = pricingOf(oData.settings)
  const sNow = new Date().toISOString()
  const oShop: ShopSettings = { ...oData.settings.shop }
  oShop.secret ||= toBase64(randomBytes(32))
  const sSecret = oShop.secret
  const sName = oShop.name?.trim() || 'Impresiones 3D'
  const oCatalogue = buildCatalogue(oData, mFilaments, mCosts, oRules, failureRate(oData.prints, mCosts, sToday, oRules.failureWindowDays).fRate, sNow)

  for (let iAttempt = 0; ; iAttempt++) {
    const sHead = await oClient.getHead(APP_REF)
    const aExisting = [...(await oClient.listPaths(APP_REF, sHead))].filter((sPath) => sPath.startsWith(`${SHOP_SOURCE_DIR}/`) || sPath.startsWith(`${OLD_GALLERY_SOURCE_DIR}/`))
    const oExisting = new Set(aExisting)
    const aFiles: FileWrite[] = []
    const oWanted = new Set<string>()

    // Photos: each sealed with its own stable key, uploaded only once
    const sealPhotos = async (aPhotos: ShopPhoto[], sTitle: string): Promise<ShopPhoto[]> => {
      const aSealed: ShopPhoto[] = []
      for (const oPhoto of aPhotos) {
        if (!('local' in oPhoto)) {
          aSealed.push(oPhoto)
          continue
        }
        const { aKey, aIv, sName: sFile } = await photoSecrets(sSecret, oPhoto.local)
        const sTarget = `${SHOP_SOURCE_DIR}/f/${sFile}.bin`
        oWanted.add(sTarget)
        if (!oExisting.has(sTarget) && !aFiles.some((oFile) => oFile.path === sTarget)) {
          const oBlob = await photoBlob(oPhoto.local)
          if (!oBlob) throw new Error(`No se encuentra la imagen ${oPhoto.local} de «${sTitle}».`)
          const oSealed = await sealBytes(aKey, new Uint8Array(await oBlob.arrayBuffer()), aIv)
          aFiles.push({ path: sTarget, content: oSealed.data, encoding: 'base64' })
        }
        aSealed.push({ file: `f/${sFile}.bin`, key: toBase64(aKey), iv: toBase64(aIv) })
      }
      return aSealed
    }
    const aItems: ShopItem[] = []
    for (const { oItem } of oCatalogue.aRows) aItems.push({ ...oItem, photos: await sealPhotos(oItem.photos, oItem.title) })
    // Commissions: each piece sealed with a key from its own code, filed under a hash of it
    const oPrivates: NonNullable<ShopFile['privates']> = {}
    for (const { oEntry, oItem } of oCatalogue.aPrivate) {
      const sCode = normalizeCode(oEntry.privateCode!)
      const aSalt = randomBytes(16)
      const oSealed = await sealJson(await codeKey(sCode, aSalt), { ...oItem, photos: await sealPhotos(oItem.photos, oItem.title) })
      oPrivates[await privateLookup(sCode)] = { ...oSealed, salt: toBase64(aSalt) }
    }

    // Pieces of each person's orders that left the catalogue: title, colours and cover, only in their invitation
    const mOrdered = new Map<string, ShopOrderedItem[]>()
    for (const [sCustomerId, aEntries] of orderedOutside(oData)) {
      const aOrdered: ShopOrderedItem[] = []
      for (const oEntry of aEntries) {
        const { id, title, photos, colors } = shopItem(oEntry, oData, mFilaments)
        aOrdered.push({ id, title, colors, photos: await sealPhotos(photos.slice(0, 1), title) })
      }
      mOrdered.set(sCustomerId, aOrdered)
    }

    // Content for everyone with an invitation; general discount codes as hashes
    const aContentKey = randomBytes(32)
    const sSalt = toBase64(randomBytes(12))
    const oContent: ShopContent = {
      name: sName,
      ...(oShop.welcome?.trim() ? { welcome: oShop.welcome.trim() } : {}),
      ...(privacyOwner(oShop) ? { privacy: privacyOwner(oShop)! } : {}),
      ...(oShop.endpoint?.trim() ? { endpoint: oShop.endpoint.trim().replace(/\/+$/, '') } : {}),
      generatedAt: sNow,
      items: aItems,
      salt: sSalt,
      discounts: await hashedCodes(oData.discounts.filter((oCode) => !oCode.customerId), sSalt, sToday),
    }
    // One sealed price list per tier, under a slot name that says nothing
    const mSlots = new Map<string, { sSlot: string; aKey: Uint8Array<ArrayBuffer> }>()
    const oFile: ShopFile = { v: 1, generatedAt: sNow, content: await sealJson(aContentKey, oContent), tiers: {}, invites: {}, ...(Object.keys(oPrivates).length ? { privates: oPrivates } : {}) }
    for (const oCircle of oRules.circles) {
      const oTier: ShopTier = {
        ...oCatalogue.oTerms[oCircle.key],
        prices: Object.fromEntries(
          [...oCatalogue.aRows, ...oCatalogue.aPrivate].filter((oRow) => oRow.oPrices?.[oCircle.key] !== undefined).map((oRow) => [oRow.oEntry.id, oRow.oPrices![oCircle.key]!]),
        ),
      }
      const oSlot = { sSlot: toBase64(randomBytes(6)).replace(/[^A-Za-z0-9]/g, 'x'), aKey: randomBytes(32) }
      mSlots.set(oCircle.key, oSlot)
      oFile.tiers[oSlot.sSlot] = await sealJson(oSlot.aKey, oTier)
    }
    // One entry per invitation: the keys of the content and of its tier, sealed with its code
    let iInvites = 0
    for (const oCustomer of oData.customers) {
      if (!oCustomer.invite || oCustomer.invite.revoked) continue
      const sCode = normalizeCode(oCustomer.invite.code)
      const oSlot = mSlots.get(oCustomer.circle)!
      const oAccess: ShopAccess = {
        kc: toBase64(aContentKey),
        tier: oSlot.sSlot,
        kt: toBase64(oSlot.aKey),
        name: firstName(oCustomer.name),
        discounts: await hashedCodes(oData.discounts.filter((oCode) => oCode.customerId === oCustomer.id), sSalt, sToday),
        ...(mOrdered.get(oCustomer.id)?.length ? { ordered: mOrdered.get(oCustomer.id) } : {}),
      }
      const aSalt = randomBytes(16)
      oFile.invites[await inviteLookup(sCode)] = { ...(await sealJson(await codeKey(sCode, aSalt), oAccess)), salt: toBase64(aSalt) }
      iInvites++
    }

    const want = (oWrite: FileWrite) => {
      oWanted.add(oWrite.path)
      aFiles.push(oWrite)
    }
    want({ path: `${SHOP_SOURCE_DIR}/catalogo.json`, content: `${JSON.stringify(oFile)}\n` })
    want({ path: `${SHOP_SOURCE_DIR}/index.html`, content: shopSharePage(PUBLIC_SITE_URL, sName) })
    for (const sPath of aExisting) if (!oWanted.has(sPath)) aFiles.push({ path: sPath, content: '', delete: true })

    try {
      const sItems = aItems.length === 1 ? '1 pieza' : `${aItems.length} piezas`
      await oClient.commit(APP_REF, sHead, aFiles, `tienda: ${sItems} publicadas`)
    } catch (oError) {
      if (oError instanceof ConflictError && iAttempt < 2) continue
      throw oError
    }

    const aEntries = oData.gallery
      .map((oEntry): GalleryEntry | null => {
        const oRow = oCatalogue.aRows.find((oCandidate) => oCandidate.oEntry.id === oEntry.id)
        if (oRow) return oEntry.publishedHash === oRow.sHash ? null : { ...oEntry, publishedHash: oRow.sHash, publishedAt: sNow }
        if (!oEntry.publishedHash) return null
        const { publishedHash: _sHash, publishedAt: _sAt, ...oRest } = oEntry
        return oRest
      })
      .filter((oEntry): oEntry is GalleryEntry => !!oEntry)
    return {
      aEntries,
      oShop: { ...oShop, publishedAt: sNow, publishedHash: shopHash(oCatalogue, oData), accessHash: accessHash(oData), liveHash: liveHash(oData), snapshot: oCatalogue.oSnapshot },
      iItems: aItems.length,
      iInvites,
      iFiles: aFiles.length,
    }
  }
}
