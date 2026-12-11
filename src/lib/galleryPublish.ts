/* Publishing the gallery: one commit to the public app repo with everything
   under public/galeria/ (galeria.json, the photos and a share page per card).
   Files no longer needed are deleted in the same commit, so a card taken down
   disappears with its photos. GitHub Pages serves it after the next deploy. */

import { GALLERY_SOURCE_DIR, PUBLIC_SITE_URL } from '../config'
import { publicEntry, publicHash, publicPhotoPath, sharePage, uniqueSlug, type PublicGallery, type PublicGalleryEntry } from '../domain/gallery'
import type { DataSet, Filament, GalleryEntry } from '../domain/types'
import { ConflictError, type FileWrite } from './github'
import { photoCache } from './cache'
import { blobToBase64 } from './images'
import { APP_REF, DATA_REF, useAuthStore } from '../stores/auth'

export interface PublishResult {
  aEntries: GalleryEntry[] // entries with slug and fingerprint updated, to be saved
  iCards: number
  iFiles: number
}

/** Slug of every published entry: kept once set, new ones unique among the rest. */
export function assignSlugs(aEntries: GalleryEntry[]): Map<string, string> {
  const mSlugs = new Map<string, string>()
  const aTaken = aEntries.map((oEntry) => oEntry.slug).filter((sSlug): sSlug is string => !!sSlug)
  for (const oEntry of aEntries) {
    const sSlug = oEntry.slug ?? uniqueSlug(oEntry.title, aTaken)
    if (!oEntry.slug) aTaken.push(sSlug)
    mSlugs.set(oEntry.id, sSlug)
  }
  return mSlugs
}

/** JPEG copy of the cover for link previews (messaging apps read JPEG everywhere). */
async function previewJpeg(oBlob: Blob): Promise<Blob | null> {
  try {
    const oBitmap = await createImageBitmap(oBlob)
    const oCanvas = document.createElement('canvas')
    oCanvas.width = oBitmap.width
    oCanvas.height = oBitmap.height
    const oContext = oCanvas.getContext('2d') as CanvasRenderingContext2D
    oContext.fillStyle = '#181B20' // app background behind transparent renders
    oContext.fillRect(0, 0, oCanvas.width, oCanvas.height)
    oContext.drawImage(oBitmap, 0, 0)
    oBitmap.close()
    return await new Promise((fnResolve) => oCanvas.toBlob(fnResolve, 'image/jpeg', 0.86))
  } catch {
    return null
  }
}

async function photoBlob(sPath: string): Promise<Blob | null> {
  const oCached = await photoCache.get(sPath)
  if (oCached) return oCached
  const oClient = useAuthStore().oClient
  const oBlob = oClient ? await oClient.readBlob(DATA_REF, sPath) : null
  if (oBlob) await photoCache.put(sPath, oBlob)
  return oBlob
}

/** Publishes the gallery in one commit to the public app repo. Costs never leave the app. */
export async function publishGallery(oData: DataSet, mFilaments: Map<string, Filament>): Promise<PublishResult> {
  const oClient = useAuthStore().oClient
  if (!oClient) throw new Error('Sin sesión: no se puede publicar.')

  const aPublished = oData.gallery.filter((oEntry) => oEntry.published)
  const mSlugs = assignSlugs(aPublished)
  const aCards: { oEntry: GalleryEntry; oPublic: PublicGalleryEntry }[] = aPublished
    .map((oEntry) => ({ oEntry, oPublic: publicEntry(oEntry, oData, mFilaments, mSlugs.get(oEntry.id)!) }))
    .sort((oLeft, oRight) => oRight.oPublic.date.localeCompare(oLeft.oPublic.date) || oLeft.oPublic.title.localeCompare(oRight.oPublic.title, 'es'))

  for (let iAttempt = 0; ; iAttempt++) {
    const sHead = await oClient.getHead(APP_REF)
    const aExisting = [...(await oClient.listPaths(APP_REF, sHead))].filter((sPath) => sPath.startsWith(`${GALLERY_SOURCE_DIR}/`))
    const oExisting = new Set(aExisting)
    const aFiles: FileWrite[] = []
    const oWanted = new Set<string>()
    const want = (oFile: FileWrite) => {
      oWanted.add(oFile.path)
      aFiles.push(oFile)
    }

    for (const { oEntry, oPublic } of aCards) {
      // Photos: copied once (names never repeat, so an existing copy is the same picture)
      const aRepoPhotos = oEntry.photos.filter((sPhoto) => !/^https?:/i.test(sPhoto))
      for (const sPhoto of aRepoPhotos) {
        const sTarget = `${GALLERY_SOURCE_DIR}/${publicPhotoPath(sPhoto)}`
        oWanted.add(sTarget)
        if (oExisting.has(sTarget)) continue
        const oBlob = await photoBlob(sPhoto)
        if (!oBlob) throw new Error(`No se encuentra la imagen ${sPhoto} de «${oEntry.title}».`)
        aFiles.push({ path: sTarget, content: await blobToBase64(oBlob), encoding: 'base64' })
      }
      // Share page with a JPEG preview of the cover
      let sImageUrl: string | undefined
      const sCover = oEntry.photos[0]
      if (sCover && /^https?:/i.test(sCover)) sImageUrl = sCover
      else if (sCover) {
        const sJpeg = `${GALLERY_SOURCE_DIR}/fotos/${sCover.split('/').pop()!.replace(/\.\w+$/, '')}.og.jpg`
        oWanted.add(sJpeg)
        if (!oExisting.has(sJpeg)) {
          const oBlob = await photoBlob(sCover)
          const oJpeg = oBlob ? await previewJpeg(oBlob) : null
          if (oJpeg) aFiles.push({ path: sJpeg, content: await blobToBase64(oJpeg), encoding: 'base64' })
          else oWanted.delete(sJpeg)
        }
        if (oWanted.has(sJpeg)) sImageUrl = `${PUBLIC_SITE_URL}galeria/fotos/${sJpeg.split('/').pop()}`
      }
      want({ path: `${GALLERY_SOURCE_DIR}/${oPublic.slug}/index.html`, content: sharePage(oPublic, PUBLIC_SITE_URL, sImageUrl) })
    }

    const oGallery: PublicGallery = { generatedAt: new Date().toISOString(), entries: aCards.map(({ oPublic }) => oPublic) }
    want({ path: `${GALLERY_SOURCE_DIR}/galeria.json`, content: `${JSON.stringify(oGallery, null, 2)}\n` })
    // Gallery page preview: the cover of the newest card
    const sFirstCover = aCards.find(({ oEntry }) => oEntry.photos[0] && !/^https?:/i.test(oEntry.photos[0]))?.oEntry.photos[0]
    const sCoverName = sFirstCover?.split('/').pop()!.replace(/\.\w+$/, '')
    const bIndexImage = !!sCoverName && oWanted.has(`${GALLERY_SOURCE_DIR}/fotos/${sCoverName}.og.jpg`)
    want({ path: `${GALLERY_SOURCE_DIR}/index.html`, content: sharePage(null, PUBLIC_SITE_URL, bIndexImage ? `${PUBLIC_SITE_URL}galeria/fotos/${sCoverName}.og.jpg` : undefined) })

    for (const sPath of aExisting) if (!oWanted.has(sPath)) aFiles.push({ path: sPath, content: '', delete: true })

    try {
      const sCards = aCards.length === 1 ? '1 ficha' : `${aCards.length} fichas`
      await oClient.commit(APP_REF, sHead, aFiles, `galería: ${sCards} publicadas`)
    } catch (oError) {
      if (oError instanceof ConflictError && iAttempt < 2) continue
      throw oError
    }

    const sNow = new Date().toISOString()
    const aEntries = oData.gallery
      .map((oEntry): GalleryEntry | null => {
        const oCard = aCards.find(({ oEntry: oCandidate }) => oCandidate.id === oEntry.id)
        if (oCard) {
          const sHash = publicHash(oCard.oPublic)
          if (oEntry.slug === oCard.oPublic.slug && oEntry.publishedHash === sHash) return null
          return { ...oEntry, slug: oCard.oPublic.slug, publishedHash: sHash, publishedAt: sNow }
        }
        if (!oEntry.publishedHash) return null
        const { publishedHash: _sHash, publishedAt: _sAt, ...oRest } = oEntry
        return oRest
      })
      .filter((oEntry): oEntry is GalleryEntry => !!oEntry)
    return { aEntries, iCards: aCards.length, iFiles: aFiles.length }
  }
}
