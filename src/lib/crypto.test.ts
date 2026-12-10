import { describe, expect, it } from 'vitest'
import { decrypt, encrypt, tryDecrypt } from './crypto'

describe('crypto', () => {
  it('round-trips with the right password', async () => {
    const oBlob = await encrypt('github_pat_example', 'una contraseña larga')
    expect(await decrypt(oBlob, 'una contraseña larga')).toBe('github_pat_example')
  })

  it('never decrypts with a wrong password', async () => {
    const oBlob = await encrypt('github_pat_example', 'una contraseña larga')
    expect(await tryDecrypt(oBlob, 'otra contraseña')).toBeNull()
  })

  it('uses a fresh salt and IV every time', async () => {
    const oFirst = await encrypt('same', 'same password!')
    const oSecond = await encrypt('same', 'same password!')
    expect(oFirst.salt).not.toBe(oSecond.salt)
    expect(oFirst.iv).not.toBe(oSecond.iv)
  })
})
