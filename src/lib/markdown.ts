/* Markdown of the maintenance guides (bold, lists, links) to safe HTML. */

import DOMPurify from 'dompurify'
import { marked } from 'marked'

marked.setOptions({ gfm: true, breaks: true })

// Links open in a new tab, without access to this page
DOMPurify.addHook('afterSanitizeAttributes', (oNode) => {
  if (oNode.tagName === 'A') {
    oNode.setAttribute('target', '_blank')
    oNode.setAttribute('rel', 'noopener noreferrer')
  }
})

export function renderMarkdown(sText: string | undefined): string {
  if (!sText?.trim()) return ''
  return DOMPurify.sanitize(marked.parse(sText, { async: false }))
}
