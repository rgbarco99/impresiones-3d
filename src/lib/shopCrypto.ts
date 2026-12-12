/* Encryption of the private shop, done in the browser with Web Crypto.
   The public repo only ever holds ciphertext:
   - the catalogue (pieces, photos' keys) is sealed with a content key,
   - each tier's prices with that tier's key, both new at every publish,
   - each invitation wraps those keys with a key derived from its code
     (PBKDF2), found by a hash of the code without revealing it,
   - each photo is sealed once with a key derived from a private secret, so
     its file never has to be uploaded again. */

const oEncoder = new TextEncoder()
const oDecoder = new TextDecoder()

export const PBKDF2_ITERATIONS = 200_000

export function toBase64(aBytes: Uint8Array): string {
  let sBinary = ''
  for (let iIndex = 0; iIndex < aBytes.length; iIndex += 0x8000) sBinary += String.fromCharCode(...aBytes.subarray(iIndex, iIndex + 0x8000))
  return btoa(sBinary)
}

export function fromBase64(sBase64: string): Uint8Array<ArrayBuffer> {
  const sBinary = atob(sBase64)
  const aBytes = new Uint8Array(sBinary.length)
  for (let iIndex = 0; iIndex < sBinary.length; iIndex++) aBytes[iIndex] = sBinary.charCodeAt(iIndex)
  return aBytes
}

const toHex = (aBytes: Uint8Array) => Array.from(aBytes, (iByte) => iByte.toString(16).padStart(2, '0')).join('')

export async function sha256Hex(sText: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', oEncoder.encode(sText))))
}

export function randomBytes(iLength: number): Uint8Array<ArrayBuffer> {
  const aBytes = new Uint8Array(iLength)
  // getRandomValues fills at most 64 KiB at a time
  for (let iIndex = 0; iIndex < iLength; iIndex += 65536) crypto.getRandomValues(aBytes.subarray(iIndex, Math.min(iLength, iIndex + 65536)))
  return aBytes
}

/** Sealed data: AES-256-GCM with its nonce, both in base64. */
export interface Sealed {
  iv: string
  data: string
}

const aesKey = (aRaw: Uint8Array<ArrayBuffer>, aUses: KeyUsage[]) => crypto.subtle.importKey('raw', aRaw, 'AES-GCM', false, aUses)

export async function sealBytes(aKey: Uint8Array<ArrayBuffer>, aPlain: Uint8Array<ArrayBuffer>, aIv: Uint8Array<ArrayBuffer> = randomBytes(12)): Promise<Sealed> {
  const aCipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: aIv }, await aesKey(aKey, ['encrypt']), aPlain)
  return { iv: toBase64(aIv), data: toBase64(new Uint8Array(aCipher)) }
}

export async function openBytes(aKey: Uint8Array<ArrayBuffer>, oSealed: Sealed): Promise<Uint8Array<ArrayBuffer>> {
  const aPlain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(oSealed.iv) }, await aesKey(aKey, ['decrypt']), fromBase64(oSealed.data))
  return new Uint8Array(aPlain)
}

export const sealJson = (aKey: Uint8Array<ArrayBuffer>, oValue: unknown): Promise<Sealed> => sealBytes(aKey, oEncoder.encode(JSON.stringify(oValue)))
export const openJson = async <T>(aKey: Uint8Array<ArrayBuffer>, oSealed: Sealed): Promise<T> => JSON.parse(oDecoder.decode(await openBytes(aKey, oSealed))) as T

/** Key derived from an invitation code. */
export async function codeKey(sCode: string, aSalt: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const oBase = await crypto.subtle.importKey('raw', oEncoder.encode(sCode), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: aSalt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' }, oBase, 256))
}

/** Where an invitation is filed in the catalogue: a hash of its code, not the code. */
export const inviteLookup = async (sNormalizedCode: string): Promise<string> => (await sha256Hex(`tienda:invitacion:${sNormalizedCode}`)).slice(0, 24)

/** Where a commission («Por encargo») is filed: a hash of its code, unrelated to the invitations. */
export const privateLookup = async (sNormalizedCode: string): Promise<string> => (await sha256Hex(`tienda:encargo:${sNormalizedCode}`)).slice(0, 24)

/** Discount codes are published only as salted hashes. */
export const discountHash = async (sNormalizedCode: string, sSalt: string): Promise<string> => (await sha256Hex(`${sSalt}:${sNormalizedCode}`)).slice(0, 24)

/** HMAC-SHA-256 of a label with the shop secret. */
export async function hmac(sSecret: string, sLabel: string): Promise<Uint8Array<ArrayBuffer>> {
  const oKey = await crypto.subtle.importKey('raw', fromBase64(sSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', oKey, oEncoder.encode(sLabel)))
}

/** Stable key, nonce and file name of a photo: same photo, same file, uploaded once. */
export async function photoSecrets(sSecret: string, sPath: string): Promise<{ aKey: Uint8Array<ArrayBuffer>; aIv: Uint8Array<ArrayBuffer>; sName: string }> {
  const [aKey, aIv, aName] = await Promise.all([hmac(sSecret, `foto:clave:${sPath}`), hmac(sSecret, `foto:iv:${sPath}`), hmac(sSecret, `foto:nombre:${sPath}`)])
  return { aKey, aIv: aIv.slice(0, 12), sName: toHex(aName.slice(0, 12)) }
}
