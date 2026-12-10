import type { BaseRecord } from './types'

export const nowIso = (): string => new Date().toISOString()

/** Fills id and timestamps for a record that is about to be created. */
export function createRecord<T extends BaseRecord>(oFields: Omit<T, keyof BaseRecord>): T {
  const sNow = nowIso()
  return { ...oFields, id: crypto.randomUUID(), createdAt: sNow, updatedAt: sNow } as T
}

/** Copy of a record with a fresh updatedAt. */
export const touch = <T extends BaseRecord>(oRecord: T): T => ({ ...oRecord, updatedAt: nowIso() })

/** Deep copy without Vue proxies, for editing drafts. */
export const cloneRecord = <T>(oRecord: T): T => JSON.parse(JSON.stringify(oRecord)) as T
