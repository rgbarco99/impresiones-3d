import { describe, expect, it } from 'vitest'
import { searchQuery } from './useSearch'

describe('searchQuery', () => {
  it('treats a cleared box (null) like an empty one', () => {
    expect(searchQuery(null)).toBe('')
    expect(searchQuery(undefined)).toBe('')
    expect(searchQuery('   ')).toBe('')
  })
  it('trims and lowercases with Spanish rules', () => {
    expect(searchQuery('  Busto ÁNGEL ')).toBe('busto ángel')
  })
})
