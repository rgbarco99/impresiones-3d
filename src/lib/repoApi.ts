import type { GitHubClient, RepoRef } from './github'
import type { RepoApi } from './sync'

/** Binds a GitHubClient to one repository for the sync engine. */
export function createRepoApi(oClient: GitHubClient, oRef: RepoRef): RepoApi {
  return {
    getHead: () => oClient.getHead(oRef),

    async readFiles(sCommitSha, aPaths) {
      // One tree request tells us which files exist, so we never ask for missing ones
      const oExisting = await oClient.listPaths(oRef, sCommitSha)
      const aEntries = await Promise.all(
        aPaths.map(async (sPath) => [sPath, oExisting.has(sPath) ? await oClient.readText(oRef, sPath, sCommitSha) : null] as const),
      )
      return Object.fromEntries(aEntries)
    },

    commit: (sParentSha, aFiles, sMessage) => oClient.commit(oRef, sParentSha, aFiles, sMessage),
  }
}
