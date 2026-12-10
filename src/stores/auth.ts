/* Access model (same idea as the portfolio's admin-auth.js):
   - The only public piece is public/config/auth.json in the app repo, holding the
     GitHub token encrypted with the app password (AES-256-GCM + PBKDF2).
   - The password is right if and only if it decrypts the token.
   - Each device only types the password; "remember this device" keeps it in localStorage. */

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { APP_REPO, AUTH_CONFIG_SOURCE_PATH, AUTH_CONFIG_URL, BRANCH, DATA_REPO, GITHUB_OWNER } from '../config'
import { COLLECTION_FILES, emptyDataSet, serializeCollection } from '../domain/defaults'
import type { CollectionKey } from '../domain/types'
import { encrypt, tryDecrypt, type EncryptedBlob } from '../lib/crypto'
import { GitHubClient, type RepoRef } from '../lib/github'

export interface AuthConfig {
  tokenEnc: EncryptedBlob
  updated: number
  tokenExpires?: string // YYYY-MM-DD, typed at setup (fallback when the header is not readable)
}

export const APP_REF: RepoRef = { owner: GITHUB_OWNER, repo: APP_REPO, branch: BRANCH }
export const DATA_REF: RepoRef = { owner: GITHUB_OWNER, repo: DATA_REPO, branch: BRANCH }

/* Local copy of a just-published config while Pages redeploys (~1 min). */
const LS_PENDING_CONFIG = 'i3d:auth-config-pending'
const LS_REMEMBERED_PASSWORD = 'i3d:password'
const SS_SESSION_PASSWORD = 'i3d:password'

const readJson = <T>(oStorage: Storage, sKey: string): T | null => {
  try {
    return JSON.parse(oStorage.getItem(sKey) ?? 'null') as T | null
  } catch {
    return null
  }
}

export const useAuthStore = defineStore('auth', () => {
  const oConfig = ref<AuthConfig | null>(null)
  const bConfigLoaded = ref(false)
  const sToken = ref<string | null>(null)
  const sHeaderExpiration = ref<string | null>(null)

  const bLoggedIn = computed(() => sToken.value !== null)
  const bNeedsSetup = computed(() => bConfigLoaded.value && !oConfig.value?.tokenEnc)
  const oClient = computed(() => (sToken.value ? new GitHubClient(sToken.value) : null))

  /** Best known token expiry: the date GitHub reports, else the one typed at setup. */
  const dTokenExpires = computed<Date | null>(() => {
    const sValue = sHeaderExpiration.value ?? oConfig.value?.tokenExpires
    if (!sValue) return null
    const dParsed = new Date(sValue)
    return Number.isNaN(dParsed.getTime()) ? null : dParsed
  })

  async function loadConfig(): Promise<void> {
    let oRemote: AuthConfig | null = null
    try {
      const oResponse = await fetch(`${AUTH_CONFIG_URL}?t=${Date.now()}`, { cache: 'no-store' })
      if (oResponse.ok) oRemote = (await oResponse.json()) as AuthConfig
    } catch {
      /* offline, missing file, or the dev server returned HTML */
    }
    const oPending = readJson<AuthConfig>(localStorage, LS_PENDING_CONFIG)
    if (oPending && oPending.updated > (oRemote?.updated ?? 0)) {
      oConfig.value = oPending
    } else {
      oConfig.value = oRemote
      localStorage.removeItem(LS_PENDING_CONFIG)
    }
    bConfigLoaded.value = true
  }

  function startSession(sNewToken: string, sPassword: string, bRemember: boolean): void {
    sToken.value = sNewToken
    sessionStorage.setItem(SS_SESSION_PASSWORD, sPassword)
    if (bRemember) localStorage.setItem(LS_REMEMBERED_PASSWORD, sPassword)
  }

  async function login(sPassword: string, bRemember: boolean): Promise<boolean> {
    if (!bConfigLoaded.value) await loadConfig()
    const sDecrypted = await tryDecrypt(oConfig.value?.tokenEnc, sPassword)
    if (!sDecrypted) return false
    if (!bRemember) localStorage.removeItem(LS_REMEMBERED_PASSWORD)
    startSession(sDecrypted, sPassword, bRemember)
    return true
  }

  /** Re-opens the session from the stored password (also detects a password changed on another device). */
  async function restore(): Promise<boolean> {
    if (sToken.value) return true
    if (!bConfigLoaded.value) await loadConfig()
    const sPassword = sessionStorage.getItem(SS_SESSION_PASSWORD) ?? localStorage.getItem(LS_REMEMBERED_PASSWORD)
    if (!sPassword) return false
    const sDecrypted = await tryDecrypt(oConfig.value?.tokenEnc, sPassword)
    if (!sDecrypted) {
      logout()
      return false
    }
    sToken.value = sDecrypted
    return true
  }

  function logout(): void {
    sToken.value = null
    sessionStorage.removeItem(SS_SESSION_PASSWORD)
    localStorage.removeItem(LS_REMEMBERED_PASSWORD)
  }

  /** Creates the data files that do not exist yet (first run). */
  async function initializeDataRepo(oNewClient: GitHubClient): Promise<void> {
    const sHead = await oNewClient.getHead(DATA_REF)
    const oExisting = await oNewClient.listPaths(DATA_REF, sHead)
    const oEmpty = emptyDataSet()
    const aMissing = (Object.keys(COLLECTION_FILES) as CollectionKey[])
      .filter((sKey) => !oExisting.has(COLLECTION_FILES[sKey]))
      .map((sKey) => ({ path: COLLECTION_FILES[sKey], content: serializeCollection(sKey, oEmpty) }))
    if (aMissing.length > 0) await oNewClient.commit(DATA_REF, sHead, aMissing, 'app: initialize data files')
  }

  /** Encrypts the token with the password and commits auth.json to the app repo. */
  async function publishConfig(sNewToken: string, sPassword: string, sTokenExpires: string | undefined, sMessage: string) {
    const oNewClient = new GitHubClient(sNewToken)
    const oNewConfig: AuthConfig = {
      tokenEnc: await encrypt(sNewToken, sPassword),
      updated: Date.now(),
      ...(sTokenExpires ? { tokenExpires: sTokenExpires } : {}),
    }
    const sAppHead = await oNewClient.getHead(APP_REF)
    await oNewClient.commit(
      APP_REF,
      sAppHead,
      [{ path: AUTH_CONFIG_SOURCE_PATH, content: JSON.stringify(oNewConfig, null, 2) + '\n' }],
      sMessage,
    )
    localStorage.setItem(LS_PENDING_CONFIG, JSON.stringify(oNewConfig))
    oConfig.value = oNewConfig
  }

  /** First run: checks access to both repos, creates the data files and publishes the encrypted token. */
  async function setup(sPassword: string, sNewToken: string, sTokenExpires?: string): Promise<void> {
    const oNewClient = new GitHubClient(sNewToken)
    await oNewClient.assertWriteAccess(DATA_REF)
    await oNewClient.assertWriteAccess(APP_REF)
    await initializeDataRepo(oNewClient)
    await publishConfig(sNewToken, sPassword, sTokenExpires, 'app: encrypted access config')
    startSession(sNewToken, sPassword, true)
  }

  /** Swaps the GitHub token keeping the password (e.g. when it is about to expire). */
  async function replaceToken(sNewToken: string, sTokenExpires?: string): Promise<void> {
    const sPassword = sessionStorage.getItem(SS_SESSION_PASSWORD)
    if (!sPassword) throw new Error('Sesión caducada. Es necesario volver a entrar.')
    const oNewClient = new GitHubClient(sNewToken)
    await oNewClient.assertWriteAccess(DATA_REF)
    await oNewClient.assertWriteAccess(APP_REF)
    await publishConfig(sNewToken, sPassword, sTokenExpires, 'app: rotate GitHub token')
    sHeaderExpiration.value = null
    startSession(sNewToken, sPassword, localStorage.getItem(LS_REMEMBERED_PASSWORD) !== null)
  }

  async function changePassword(sOldPassword: string, sNewPassword: string): Promise<void> {
    const sDecrypted = await tryDecrypt(oConfig.value?.tokenEnc, sOldPassword)
    if (!sDecrypted) throw new Error('La contraseña actual no es correcta.')
    await publishConfig(sDecrypted, sNewPassword, oConfig.value?.tokenExpires, 'app: change password')
    startSession(sDecrypted, sNewPassword, localStorage.getItem(LS_REMEMBERED_PASSWORD) !== null)
  }

  return {
    oConfig,
    bConfigLoaded,
    sToken,
    sHeaderExpiration,
    bLoggedIn,
    bNeedsSetup,
    oClient,
    dTokenExpires,
    loadConfig,
    login,
    restore,
    logout,
    setup,
    replaceToken,
    changePassword,
  }
})
