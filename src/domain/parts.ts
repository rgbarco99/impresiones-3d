/* Naming helpers for prints in several parts. */

const SEPARATOR = /\s+[·\-–—:|]\s+|\s*·\s*/

/** "Soporte mando · bases (x4)" in piece "Soporte mando" becomes part "Bases (x4)". */
export function partTitle(sTitle: string, sPieceName: string): string {
  const sPrefix = sPieceName.trim().toLocaleLowerCase('es')
  const sLower = sTitle.toLocaleLowerCase('es')
  if (sPrefix && sLower.startsWith(sPrefix)) {
    const sRest = sTitle.slice(sPrefix.length).replace(/^[\s·:\-–—|]+/, '').trim()
    // "Llavero (x4)" in piece "Llavero": a bare "(x4)" says nothing, keep the whole title
    if (sRest && !/^\(.*\)$/.test(sRest)) return sRest.charAt(0).toUpperCase() + sRest.slice(1)
  }
  return sTitle
}

/**
 * Name the selected prints have in common, to propose as the piece name:
 * "Gato de Schrödinger · placa negra" + "Gato de Schrödinger · placa blanca" → "Gato de Schrödinger".
 */
export function commonTitlePrefix(aTitles: string[]): string {
  const aClean = aTitles.map((sTitle) => sTitle.trim()).filter(Boolean)
  if (aClean.length === 0) return ''
  if (aClean.length === 1) return aClean[0].split(SEPARATOR)[0].trim()
  // Same text before the first separator in every title
  const aHeads = aClean.map((sTitle) => sTitle.split(SEPARATOR)[0].trim())
  if (aHeads.every((sHead) => sHead.toLocaleLowerCase('es') === aHeads[0].toLocaleLowerCase('es'))) return aHeads[0]
  // Otherwise the longest common run of whole words
  const aWordLists = aClean.map((sTitle) => sTitle.split(/\s+/))
  const aCommon: string[] = []
  for (let iIndex = 0; iIndex < aWordLists[0].length; iIndex++) {
    const sWord = aWordLists[0][iIndex]
    if (!aWordLists.every((aWords) => aWords[iIndex]?.toLocaleLowerCase('es') === sWord.toLocaleLowerCase('es'))) break
    aCommon.push(sWord)
  }
  return aCommon.join(' ').replace(/[\s·:\-–—|]+$/, '').trim()
}

/** Model link without the profile fragment, to compare prints of the same model. */
export const modelKey = (sUrl: string | undefined): string => (sUrl ?? '').split('#')[0].split('?')[0].replace(/\/+$/, '')
