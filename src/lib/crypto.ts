/* AES-256-GCM + PBKDF2 (SHA-256, 310 000 iterations) using the native Web Crypto API.
   Same format and parameters as js/blog-crypto.js in the portfolio repo,
   so a blob encrypted there can be decrypted here and vice versa. */

export interface EncryptedBlob {
  encryptedBody: string
  iv: string
  salt: string
}

const PBKDF2_ITERATIONS = 310_000

export const toB64 = (oBuffer: ArrayBuffer | Uint8Array): string => {
  const aBytes = oBuffer instanceof Uint8Array ? oBuffer : new Uint8Array(oBuffer)
  let sBinary = ''
  // Chunked to avoid call-stack limits on large inputs
  for (let iOffset = 0; iOffset < aBytes.length; iOffset += 0x8000) {
    sBinary += String.fromCharCode(...aBytes.subarray(iOffset, iOffset + 0x8000))
  }
  return btoa(sBinary)
}

export const fromB64 = (sBase64: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(sBase64), (sChar) => sChar.charCodeAt(0))

async function deriveKey(sPassword: string, aSalt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const oRawKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(sPassword),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: aSalt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    oRawKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encrypt(sPlainText: string, sPassword: string): Promise<EncryptedBlob> {
  const aSalt = crypto.getRandomValues(new Uint8Array(16))
  const aIv = crypto.getRandomValues(new Uint8Array(12))
  const oKey = await deriveKey(sPassword, aSalt)
  const oCipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: aIv },
    oKey,
    new TextEncoder().encode(sPlainText),
  )
  return { encryptedBody: toB64(oCipher), iv: toB64(aIv), salt: toB64(aSalt) }
}

/** Throws if the password is wrong: AES-GCM is authenticated, so a bad key never yields garbage. */
export async function decrypt(oBlob: EncryptedBlob, sPassword: string): Promise<string> {
  const oKey = await deriveKey(sPassword, fromB64(oBlob.salt))
  const oPlain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(oBlob.iv) },
    oKey,
    fromB64(oBlob.encryptedBody),
  )
  return new TextDecoder().decode(oPlain)
}

export async function tryDecrypt(oBlob: EncryptedBlob | undefined | null, sPassword: string): Promise<string | null> {
  if (!oBlob || !sPassword) return null
  try {
    return await decrypt(oBlob, sPassword)
  } catch {
    return null
  }
}
