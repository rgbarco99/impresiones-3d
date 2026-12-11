// Runs the bundled order inbox (worker/buzon.js) as a local HTTP server for end-to-end tests.
// Usage: node scripts/worker_server.mjs <port> <github api base> <allowed origins>
import { createServer } from 'node:http'
import worker from '../worker/buzon.js'

const [iPort, sGithubApi, sOrigins] = [Number(process.argv[2] ?? 4281), process.argv[3] ?? 'http://127.0.0.1:4280', process.argv[4] ?? 'http://localhost:4173']
const oEnv = { GITHUB_TOKEN: 'github_pat_TEST', GITHUB_REPO: 'rgbarco99/impresiones-3d-data', GITHUB_API: sGithubApi, ALLOWED_ORIGINS: sOrigins }

createServer(async (oReq, oRes) => {
  const aChunks = []
  for await (const oChunk of oReq) aChunks.push(oChunk)
  const sBody = Buffer.concat(aChunks).toString('utf8')
  const oRequest = new Request(`http://127.0.0.1:${iPort}${oReq.url}`, {
    method: oReq.method,
    headers: Object.fromEntries(Object.entries(oReq.headers).map(([sKey, oValue]) => [sKey, String(oValue)])),
    body: ['GET', 'HEAD', 'OPTIONS'].includes(oReq.method) ? undefined : sBody,
  })
  const oResponse = await worker.fetch(oRequest, oEnv)
  oRes.writeHead(oResponse.status, Object.fromEntries(oResponse.headers))
  oRes.end(await oResponse.text())
}).listen(iPort, '127.0.0.1', () => console.log(`buzón en http://127.0.0.1:${iPort}`))
