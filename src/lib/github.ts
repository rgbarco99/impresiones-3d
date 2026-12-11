/* Minimal GitHub REST client for a static app.
   Reads use the raw media type (no 1 MB base64 limit).
   Writes create ONE commit with any number of files through the Git Data API
   and move the branch with force=false: if another device pushed in between,
   GitHub refuses the update and we throw ConflictError instead of overwriting. */

export interface RepoRef {
  owner: string
  repo: string
  branch: string
}

export interface FileWrite {
  path: string
  content: string
  encoding?: 'utf-8' | 'base64' // base64 = binary file (images)
  delete?: boolean // remove the path in this commit (content is ignored)
}

export class GitHubError extends Error {
  iStatus: number
  constructor(sMessage: string, iStatus: number) {
    super(sMessage)
    this.name = 'GitHubError'
    this.iStatus = iStatus
  }
}

/** The branch moved since the parent commit we built on. */
export class ConflictError extends GitHubError {
  constructor() {
    super('La rama ha cambiado desde la última lectura.', 409)
    this.name = 'ConflictError'
  }
}

const API_ROOT = 'https://api.github.com'

export class GitHubClient {
  private sToken: string
  /** Value of the token-expiration header, when GitHub exposes it to the browser. */
  sTokenExpiration: string | null = null

  constructor(sToken: string) {
    this.sToken = sToken
  }

  private async request(sPath: string, oInit: RequestInit = {}, sAccept = 'application/vnd.github+json'): Promise<Response> {
    const oResponse = await fetch(API_ROOT + sPath, {
      ...oInit,
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${this.sToken}`,
        Accept: sAccept,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(oInit.body ? { 'Content-Type': 'application/json' } : {}),
      },
    })
    const sExpiration = oResponse.headers.get('github-authentication-token-expiration')
    if (sExpiration) this.sTokenExpiration = sExpiration
    return oResponse
  }

  private async json<T>(sPath: string, oInit: RequestInit = {}): Promise<T> {
    const oResponse = await this.request(sPath, oInit)
    if (!oResponse.ok) throw await toError(oResponse)
    return (await oResponse.json()) as T
  }

  private static base(oRef: RepoRef): string {
    return `/repos/${oRef.owner}/${oRef.repo}`
  }

  /** Throws a readable error if the token cannot write to the repo. */
  async assertWriteAccess(oRef: RepoRef): Promise<void> {
    const oResponse = await this.request(GitHubClient.base(oRef))
    if (oResponse.status === 401) throw new GitHubError('El token no es válido o ha sido revocado.', 401)
    if (oResponse.status === 404) {
      throw new GitHubError(`Repositorio ${oRef.repo} no encontrado o sin acceso con este token.`, 404)
    }
    if (!oResponse.ok) throw await toError(oResponse)
    const oRepo = (await oResponse.json()) as { permissions?: { push?: boolean } }
    if (!oRepo.permissions?.push) {
      throw new GitHubError(`El token no tiene permiso de escritura en ${oRef.repo} (se necesita Contents: read and write).`, 403)
    }
  }

  /** SHA of the commit the branch points to. */
  async getHead(oRef: RepoRef): Promise<string> {
    const oResponse = await this.request(`${GitHubClient.base(oRef)}/git/ref/heads/${oRef.branch}`)
    if (oResponse.status === 409) {
      throw new GitHubError(`El repositorio ${oRef.repo} está vacío: necesita un primer commit (por ejemplo, un README).`, 409)
    }
    if (!oResponse.ok) throw await toError(oResponse)
    const oRefJson = (await oResponse.json()) as { object: { sha: string } }
    return oRefJson.object.sha
  }

  /** Every file path present at a given commit. */
  async listPaths(oRef: RepoRef, sCommitSha: string): Promise<Set<string>> {
    const oTree = await this.json<{ tree: { path: string; type: string }[] }>(
      `${GitHubClient.base(oRef)}/git/trees/${sCommitSha}?recursive=1`,
    )
    return new Set(oTree.tree.filter((oItem) => oItem.type === 'blob').map((oItem) => oItem.path))
  }

  /** File content at a given commit, or null if it does not exist. */
  async readText(oRef: RepoRef, sPath: string, sCommitSha: string): Promise<string | null> {
    const oResponse = await this.request(
      `${GitHubClient.base(oRef)}/contents/${encodePath(sPath)}?ref=${sCommitSha}`,
      {},
      'application/vnd.github.raw+json',
    )
    if (oResponse.status === 404) return null
    if (!oResponse.ok) throw await toError(oResponse)
    return oResponse.text()
  }

  /** Binary file at the branch head (files written by the app are immutable), or null if missing. */
  async readBlob(oRef: RepoRef, sPath: string): Promise<Blob | null> {
    const oResponse = await this.request(
      `${GitHubClient.base(oRef)}/contents/${encodePath(sPath)}?ref=${oRef.branch}`,
      {},
      'application/vnd.github.raw+json',
    )
    if (oResponse.status === 404) return null
    if (!oResponse.ok) throw await toError(oResponse)
    return oResponse.blob()
  }

  /** Creates one commit on top of sParentSha and moves the branch to it (no force). Returns the new commit SHA. */
  async commit(oRef: RepoRef, sParentSha: string, aFiles: FileWrite[], sMessage: string): Promise<string> {
    const sBase = GitHubClient.base(oRef)
    const oParent = await this.json<{ tree: { sha: string } }>(`${sBase}/git/commits/${sParentSha}`)
    // Inline tree content must be text: binary files are uploaded as blobs first
    const aEntries = await Promise.all(
      aFiles.map(async (oFile) => {
        if (oFile.delete) return { path: oFile.path, mode: '100644', type: 'blob', sha: null }
        if (oFile.encoding !== 'base64') return { path: oFile.path, mode: '100644', type: 'blob', content: oFile.content }
        const oBlob = await this.json<{ sha: string }>(`${sBase}/git/blobs`, {
          method: 'POST',
          body: JSON.stringify({ content: oFile.content, encoding: 'base64' }),
        })
        return { path: oFile.path, mode: '100644', type: 'blob', sha: oBlob.sha }
      }),
    )
    const oTree = await this.json<{ sha: string }>(`${sBase}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({ base_tree: oParent.tree.sha, tree: aEntries }),
    })
    const oCommit = await this.json<{ sha: string }>(`${sBase}/git/commits`, {
      method: 'POST',
      body: JSON.stringify({ message: sMessage, tree: oTree.sha, parents: [sParentSha] }),
    })
    const oResponse = await this.request(`${sBase}/git/refs/heads/${oRef.branch}`, {
      method: 'PATCH',
      body: JSON.stringify({ sha: oCommit.sha, force: false }),
    })
    // 422 "Update is not a fast forward" = someone else moved the branch
    if (oResponse.status === 422 || oResponse.status === 409) throw new ConflictError()
    if (!oResponse.ok) throw await toError(oResponse)
    return oCommit.sha
  }
}

const encodePath = (sPath: string): string => sPath.split('/').map(encodeURIComponent).join('/')

async function toError(oResponse: Response): Promise<GitHubError> {
  let sMessage = `GitHub respondió ${oResponse.status}`
  try {
    const oBody = (await oResponse.json()) as { message?: string }
    if (oBody.message) sMessage += `: ${oBody.message}`
  } catch {
    /* body was not JSON */
  }
  if (oResponse.status === 401) sMessage = 'El token no es válido o ha caducado.'
  return new GitHubError(sMessage, oResponse.status)
}
