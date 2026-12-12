/* Small pictures for a sale or an order: what was sold, up to four, so a row
   can be recognised at a glance. Each picture lists its candidate photos in
   order (the piece's own, then the cover of its gallery card…) so one that
   does not load gives way to the next; without any, the colours of the spools
   it used still tell pieces apart. */

import type { DataSet, GalleryEntry, Order, Print, Project, Sale } from './types'

export interface SalePicture {
  sKey: string // distinct per picture, so the same piece twice shows once
  sTitle: string
  aPhotos: string[] // candidates, best first
  aColors: string[]
}

export const MAX_SALE_PICTURES = 4

type PictureData = Pick<DataSet, 'prints' | 'projects' | 'quotes' | 'gallery' | 'filaments'>

const photoList = (aPhotos: (string | undefined)[]) => [...new Set(aPhotos.map((sPhoto) => sPhoto?.trim()).filter((sPhoto): sPhoto is string => !!sPhoto))]

function colorsOf(oData: PictureData, aPrints: Print[]): string[] {
  const aColors: string[] = []
  for (const oPrint of aPrints)
    for (const oUsage of oPrint.usage) {
      const sColor = oData.filaments.find((oFilament) => oFilament.id === oUsage.filamentId)?.colorHex
      if (sColor && !aColors.includes(sColor)) aColors.push(sColor)
    }
  return aColors.slice(0, 4)
}

/** The card of a print, or of the print it was copied from (same model link or title), as prints made for an order are. */
function cardOfPrint(oData: PictureData, oPrint: Print): GalleryEntry | undefined {
  return (
    oData.gallery.find((oCandidate) => oCandidate.printId === oPrint.id) ??
    oData.gallery.find((oCandidate) => {
      const oCardPrint = oCandidate.printId ? oData.prints.find((oOther) => oOther.id === oCandidate.printId) : undefined
      return !!oCardPrint && (oCardPrint.title === oPrint.title || (!!oPrint.modelUrl && oCardPrint.modelUrl === oPrint.modelUrl))
    })
  )
}

function ofPrint(oData: PictureData, oPrint: Print, oEntry?: GalleryEntry): SalePicture {
  const oCard = oEntry ?? cardOfPrint(oData, oPrint)
  return { sKey: `print:${oPrint.id}`, sTitle: oPrint.title, aPhotos: photoList([oPrint.photo, oCard?.photos[0]]), aColors: colorsOf(oData, [oPrint]) }
}

function ofProject(oData: PictureData, oProject: Project, oEntry?: GalleryEntry): SalePicture {
  const oCard = oEntry ?? oData.gallery.find((oCandidate) => oCandidate.projectId === oProject.id)
  const aParts = oData.prints.filter((oPrint) => oPrint.projectId === oProject.id)
  return {
    sKey: `project:${oProject.id}`,
    sTitle: oProject.name,
    aPhotos: photoList([oProject.photo, oCard?.photos[0], ...aParts.map((oPart) => oPart.photo)]),
    aColors: colorsOf(oData, aParts),
  }
}

function ofEntry(oData: PictureData, oEntry: GalleryEntry): SalePicture | null {
  const oPrint = oEntry.printId ? oData.prints.find((oCandidate) => oCandidate.id === oEntry.printId) : undefined
  const oProject = oEntry.projectId ? oData.projects.find((oCandidate) => oCandidate.id === oEntry.projectId) : undefined
  const oBase = oProject ? ofProject(oData, oProject, oEntry) : oPrint ? ofPrint(oData, oPrint, oEntry) : null
  const aPhotos = photoList([oEntry.photos[0], ...(oBase?.aPhotos ?? [])])
  if (!aPhotos.length && !oBase) return null
  return { sKey: oBase?.sKey ?? `entry:${oEntry.id}`, sTitle: oEntry.title, aPhotos, aColors: oBase?.aColors ?? [] }
}

function ofQuote(oData: PictureData, sQuoteId: string): SalePicture | null {
  const oQuote = oData.quotes.find((oCandidate) => oCandidate.id === sQuoteId)
  const oProject = oQuote?.projectId ? oData.projects.find((oCandidate) => oCandidate.id === oQuote.projectId) : undefined
  if (oProject) return ofProject(oData, oProject)
  const oPrint = oQuote?.printId ? oData.prints.find((oCandidate) => oCandidate.id === oQuote.printId) : undefined
  if (oPrint) return ofPrint(oData, oPrint)
  const oEntry = oData.gallery.find((oCandidate) => oCandidate.quoteId === sQuoteId)
  return oEntry ? ofEntry(oData, oEntry) : null
}

function collect(aPictures: (SalePicture | null)[]): SalePicture[] {
  const aDistinct: SalePicture[] = []
  for (const oPicture of aPictures) {
    if (!oPicture || aDistinct.some((oKnown) => oKnown.sKey === oPicture.sKey || (!!oPicture.aPhotos[0] && oKnown.aPhotos[0] === oPicture.aPhotos[0]))) continue
    aDistinct.push(oPicture)
    if (aDistinct.length === MAX_SALE_PICTURES) break
  }
  return aDistinct
}

/** Pictures of the pieces in a sale, in line order. */
export function salePictures(oSale: Pick<Sale, 'lines'>, oData: PictureData): SalePicture[] {
  return collect(
    oSale.lines.map((oLine) => {
      if (oLine.projectId) {
        const oProject = oData.projects.find((oCandidate) => oCandidate.id === oLine.projectId)
        if (oProject) return ofProject(oData, oProject)
      }
      if (oLine.printId) {
        const oPrint = oData.prints.find((oCandidate) => oCandidate.id === oLine.printId)
        if (oPrint) return ofPrint(oData, oPrint)
      }
      return oLine.quoteId ? ofQuote(oData, oLine.quoteId) : null
    }),
  )
}

/** Pictures of the pieces in a shop order (each item is a gallery card). */
export function orderPictures(oOrder: Pick<Order, 'items'>, oData: PictureData): SalePicture[] {
  return collect(
    oOrder.items.map((oItem) => {
      const oEntry = oData.gallery.find((oCandidate) => oCandidate.id === oItem.itemId)
      return oEntry ? ofEntry(oData, oEntry) : null
    }),
  )
}
