import { describe, expect, it } from 'vitest'
import { codeKey, discountHash, fromBase64, inviteLookup, openBytes, openJson, photoSecrets, randomBytes, sealBytes, sealJson, toBase64 } from './shopCrypto'

describe('shop encryption', () => {
  it('round-trips base64, also for large data', () => {
    const aData = randomBytes(100_000)
    expect(fromBase64(toBase64(aData))).toEqual(aData)
  })

  it('seals and opens with the same key only', async () => {
    const aKey = randomBytes(32)
    const oSealed = await sealJson(aKey, { precio: 9, nombre: 'Soporte' })
    expect(oSealed.data).not.toContain('Soporte')
    expect(await openJson(aKey, oSealed)).toEqual({ precio: 9, nombre: 'Soporte' })
    await expect(openJson(randomBytes(32), oSealed)).rejects.toThrow()
  })

  it('derives the same key from the same code and salt', async () => {
    const aSalt = randomBytes(16)
    const [aOne, aTwo, aOther] = await Promise.all([codeKey('ABCDEFGHJKMN', aSalt), codeKey('ABCDEFGHJKMN', aSalt), codeKey('ABCDEFGHJKMP', aSalt)])
    expect(aOne).toEqual(aTwo)
    expect(aOne).not.toEqual(aOther)
  })

  it('files invitations and discount codes under hashes that do not show them', async () => {
    const sLookup = await inviteLookup('ABCDEFGHJKMN')
    expect(sLookup).toMatch(/^[0-9a-f]{24}$/)
    expect(sLookup).not.toContain('ABCD')
    expect(await discountHash('AMIGOS', 'sal1')).not.toBe(await discountHash('AMIGOS', 'sal2'))
  })

  it('gives a photo the same key, nonce and name every time', async () => {
    const sSecret = toBase64(randomBytes(32))
    const oFirst = await photoSecrets(sSecret, 'photos/a.webp')
    const oAgain = await photoSecrets(sSecret, 'photos/a.webp')
    const oOther = await photoSecrets(sSecret, 'photos/b.webp')
    expect(oAgain).toEqual(oFirst)
    expect(oOther.sName).not.toBe(oFirst.sName)
    expect(oFirst.aIv).toHaveLength(12)
    const aPhoto = randomBytes(500)
    const oSealed = await sealBytes(oFirst.aKey, aPhoto, oFirst.aIv)
    expect(await openBytes(oAgain.aKey, oSealed)).toEqual(aPhoto)
  })
})
