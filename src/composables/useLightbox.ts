/* One photo viewer for the whole app: any thumbnail can open it. */

import { reactive } from 'vue'

export const oLightbox = reactive({ bOpen: false, sPhoto: '', sTitle: '' })

export function openLightbox(sPhoto: string, sTitle: string): void {
  oLightbox.sPhoto = sPhoto
  oLightbox.sTitle = sTitle
  oLightbox.bOpen = true
}

/* One hover preview for every thumbnail (a tooltip per thumbnail would add a
   hidden overlay per row). */
export const oPreview = reactive({ bOpen: false, sPhoto: '', sTitle: '', fLeft: 0, fTop: 0, fRight: 0, fBottom: 0 })

let iTimer = 0
export function showPreview(sPhoto: string, sTitle: string, oRect: DOMRect): void {
  window.clearTimeout(iTimer)
  iTimer = window.setTimeout(() => {
    Object.assign(oPreview, { sPhoto, sTitle, fLeft: oRect.left, fTop: oRect.top, fRight: oRect.right, fBottom: oRect.bottom, bOpen: true })
  }, 150)
}
export function hidePreview(): void {
  window.clearTimeout(iTimer)
  oPreview.bOpen = false
}
