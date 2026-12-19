/* Order inbox of the private shop: a Cloudflare Worker.
   The shop page is static and cannot write anywhere, so it sends each order
   here. The inbox checks it against the private data repo (invitation still
   valid, prices of that person's tier as last published, discount code and its
   uses) and appends it to data/orders.json with its own GitHub token, kept as
   a secret in Cloudflare and never sent to the browser.

   Settings (Cloudflare → Workers → this worker → Settings → Variables):
     GITHUB_TOKEN    secret: fine-grained token, only impresiones-3d-data, Contents read and write
     GITHUB_REPO     rgbarco99/impresiones-3d-data
     ALLOWED_ORIGINS https://rgbarco99.github.io (several separated by commas) */

import { checkOrder, checkRequest, customerOfCode, customerOrders, savedDetails, type OrderRequest, type PieceRequest } from '../../src/domain/shop'
import type { Customer, DiscountCode, Order, Print, Project, Sale, Settings } from '../../src/domain/types'

interface Env {
  GITHUB_TOKEN: string
  GITHUB_REPO: string
  ALLOWED_ORIGINS?: string
  GITHUB_API?: string // only for local tests
}

const VERSION = '8' // 8: commissions with a fixed price («Por encargo»: the request carries its piece, name and phone); 2: «Tus pedidos» (POST /mis-pedidos); 3: preparation, assembly and item ids; 4: requests (POST /solicitud), commissions for one person; 5: saved phone and address (POST /mis-datos); 6: «Tus pedidos» item by item (units ready, plates of the unit under way); 7: the order belongs to the parent piece (reads projects.json)
const MAX_BODY = 20_000
const ORDERS_PATH = 'data/orders.json'

/* ── Small helpers ──────────────────────────────────────────────────── */

const oEncoder = new TextEncoder()
const oDecoder = new TextDecoder()

function base64Utf8(sText: string): string {
  const aBytes = oEncoder.encode(sText)
  let sBinary = ''
  for (let iIndex = 0; iIndex < aBytes.length; iIndex += 0x8000) sBinary += String.fromCharCode(...aBytes.subarray(iIndex, iIndex + 0x8000))
  return btoa(sBinary)
}

function utf8Base64(sBase64: string): string {
  const sBinary = atob(sBase64.replace(/\s/g, ''))
  const aBytes = new Uint8Array(sBinary.length)
  for (let iIndex = 0; iIndex < sBinary.length; iIndex++) aBytes[iIndex] = sBinary.charCodeAt(iIndex)
  return oDecoder.decode(aBytes)
}

/** Today in Spain, as the app counts dates. */
const todayMadrid = (): string => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date())

function corsHeaders(oRequest: Request, oEnv: Env): Record<string, string> {
  const aAllowed = (oEnv.ALLOWED_ORIGINS ?? 'https://rgbarco99.github.io').split(',').map((sOrigin) => sOrigin.trim()).filter(Boolean)
  const sOrigin = oRequest.headers.get('Origin') ?? ''
  return {
    'Access-Control-Allow-Origin': aAllowed.includes(sOrigin) ? sOrigin : aAllowed[0] ?? '',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

const reply = (oRequest: Request, oEnv: Env, iStatus: number, oBody: unknown) =>
  new Response(JSON.stringify(oBody), { status: iStatus, headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(oRequest, oEnv) } })

/* A few orders per address and minute are plenty for a shop among friends */
const mHits = new Map<string, { iCount: number; iReset: number }>()
function tooMany(sKey: string, iLimit = 5, iWindowMs = 10 * 60_000): boolean {
  const iNow = Date.now()
  const oHit = mHits.get(sKey)
  if (!oHit || oHit.iReset < iNow) {
    mHits.set(sKey, { iCount: 1, iReset: iNow + iWindowMs })
    return false
  }
  oHit.iCount++
  return oHit.iCount > iLimit
}

/* ── GitHub contents ────────────────────────────────────────────────── */

interface Stored<T> {
  value: T | null
  sha?: string
}

function github(oEnv: Env, sPath: string, oInit: RequestInit = {}): Promise<Response> {
  const sBase = (oEnv.GITHUB_API ?? 'https://api.github.com').replace(/\/+$/, '')
  return fetch(`${sBase}/repos/${oEnv.GITHUB_REPO}/${sPath}`, {
    ...oInit,
    headers: {
      Authorization: `Bearer ${oEnv.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'impresiones-3d-buzon',
      ...(oInit.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
}

async function readJson<T>(oEnv: Env, sPath: string): Promise<Stored<T>> {
  const oResponse = await github(oEnv, `contents/${sPath}?ref=main`)
  if (oResponse.status === 404) return { value: null }
  if (!oResponse.ok) throw new Error(`GitHub ${oResponse.status} al leer ${sPath}`)
  const oFile = (await oResponse.json()) as { content: string; sha: string }
  return { value: JSON.parse(utf8Base64(oFile.content)) as T, sha: oFile.sha }
}

/** Writes a file if nobody changed it since it was read; false on a conflict. */
async function writeJson(oEnv: Env, sPath: string, oValue: unknown, sSha: string | undefined, sMessage: string): Promise<boolean> {
  const oResponse = await github(oEnv, `contents/${sPath}`, {
    method: 'PUT',
    body: JSON.stringify({ message: sMessage, content: base64Utf8(`${JSON.stringify(oValue, null, 2)}\n`), branch: 'main', ...(sSha ? { sha: sSha } : {}) }),
  })
  if (oResponse.status === 409 || oResponse.status === 422) return false
  if (!oResponse.ok) throw new Error(`GitHub ${oResponse.status} al guardar ${sPath}`)
  return true
}

interface ListFile<T> {
  schemaVersion: number
  items: T[]
}

/* ── Routes ─────────────────────────────────────────────────────────── */

async function placeOrder(oRequest: Request, oEnv: Env): Promise<Response> {
  const sIp = oRequest.headers.get('CF-Connecting-IP') ?? 'local'
  if (tooMany(sIp)) return reply(oRequest, oEnv, 429, { error: 'Demasiados pedidos seguidos. Volver a intentarlo en unos minutos.' })
  const sBody = await oRequest.text()
  if (sBody.length > MAX_BODY) return reply(oRequest, oEnv, 413, { error: 'Pedido demasiado grande.' })
  let oBody: Partial<OrderRequest>
  try {
    oBody = JSON.parse(sBody) as Partial<OrderRequest>
  } catch {
    return reply(oRequest, oEnv, 400, { error: 'Pedido no válido.' })
  }

  for (let iAttempt = 0; iAttempt < 4; iAttempt++) {
    const [oSettings, oCustomers, oDiscounts, oOrders] = await Promise.all([
      readJson<Settings>(oEnv, 'data/settings.json'),
      readJson<ListFile<Customer>>(oEnv, 'data/customers.json'),
      readJson<ListFile<DiscountCode>>(oEnv, 'data/discounts.json'),
      readJson<ListFile<Order>>(oEnv, ORDERS_PATH),
    ])
    const aOrders = oOrders.value?.items ?? []
    const sNow = new Date().toISOString()
    const oCheck = checkOrder(oBody, {
      aCustomers: oCustomers.value?.items ?? [],
      aDiscounts: oDiscounts.value?.items ?? [],
      aOrders,
      oSnapshot: oSettings.value?.shop?.snapshot,
      sToday: todayMadrid(),
      sNow,
      sId: crypto.randomUUID(),
    })
    if (!oCheck.bOk) return reply(oRequest, oEnv, oCheck.iStatus, { error: oCheck.sMessage })
    const oFile: ListFile<Order> = { schemaVersion: oOrders.value?.schemaVersion ?? 1, items: [...aOrders, oCheck.oOrder] }
    const bSaved = await writeJson(oEnv, ORDERS_PATH, oFile, oOrders.sha, `tienda: pedido ${oCheck.oOrder.number} de ${oCheck.oCustomer.name}`)
    if (bSaved) return reply(oRequest, oEnv, 201, { number: oCheck.oOrder.number, total: oCheck.oOrder.total })
  }
  return reply(oRequest, oEnv, 503, { error: 'El buzón está ocupado. Volver a intentarlo en unos segundos.' })
}

/** «Por encargo»: a piece of the catalogue, or a link and/or a text, filed with the orders as a request. */
async function placeRequest(oRequest: Request, oEnv: Env): Promise<Response> {
  const sIp = oRequest.headers.get('CF-Connecting-IP') ?? 'local'
  // Their own quota: asking for a piece does not use up the orders of the same connection
  if (tooMany(`request:${sIp}`)) return reply(oRequest, oEnv, 429, { error: 'Demasiadas solicitudes seguidas. Volver a intentarlo en unos minutos.' })
  const sBody = await oRequest.text()
  if (sBody.length > 4000) return reply(oRequest, oEnv, 413, { error: 'Solicitud demasiado larga.' })
  let oBody: Partial<PieceRequest>
  try {
    oBody = JSON.parse(sBody) as Partial<PieceRequest>
  } catch {
    return reply(oRequest, oEnv, 400, { error: 'Solicitud no válida.' })
  }
  for (let iAttempt = 0; iAttempt < 4; iAttempt++) {
    // The prices of the catalogue: a commission is asked for with the price of its tier
    const [oSettings, oCustomers, oOrders] = await Promise.all([
      readJson<Settings>(oEnv, 'data/settings.json'),
      readJson<ListFile<Customer>>(oEnv, 'data/customers.json'),
      readJson<ListFile<Order>>(oEnv, ORDERS_PATH),
    ])
    const oCheck = checkRequest(oBody, {
      aCustomers: oCustomers.value?.items ?? [],
      oSnapshot: oSettings.value?.shop?.snapshot,
      sNow: new Date().toISOString(),
      sId: crypto.randomUUID(),
    })
    if (!oCheck.bOk) return reply(oRequest, oEnv, oCheck.iStatus, { error: oCheck.sMessage })
    const aOrders = oOrders.value?.items ?? []
    const oFile: ListFile<Order> = { schemaVersion: oOrders.value?.schemaVersion ?? 1, items: [...aOrders, oCheck.oOrder] }
    const bSaved = await writeJson(oEnv, ORDERS_PATH, oFile, oOrders.sha, `tienda: solicitud ${oCheck.oOrder.number} de ${oCheck.oCustomer.name}`)
    if (bSaved) return reply(oRequest, oEnv, 201, { number: oCheck.oOrder.number })
  }
  return reply(oRequest, oEnv, 503, { error: 'El buzón está ocupado. Volver a intentarlo en unos segundos.' })
}

/** «Tus pedidos» in the shop: the orders of the invitation holder and where they are. */
async function myOrders(oRequest: Request, oEnv: Env): Promise<Response> {
  const sIp = oRequest.headers.get('CF-Connecting-IP') ?? 'local'
  if (tooMany(`orders:${sIp}`, 30)) return reply(oRequest, oEnv, 429, { error: 'Demasiadas consultas seguidas. Volver a intentarlo en unos minutos.' })
  const sBody = await oRequest.text()
  if (sBody.length > 500) return reply(oRequest, oEnv, 413, { error: 'Consulta no válida.' })
  let sCode = ''
  try {
    sCode = String((JSON.parse(sBody) as { code?: unknown }).code ?? '')
  } catch {
    return reply(oRequest, oEnv, 400, { error: 'Consulta no válida.' })
  }
  const [oCustomers, oOrders, oSales, oPrints, oProjects] = await Promise.all([
    readJson<ListFile<Customer>>(oEnv, 'data/customers.json'),
    readJson<ListFile<Order>>(oEnv, ORDERS_PATH),
    readJson<ListFile<Sale>>(oEnv, 'data/sales.json'),
    readJson<ListFile<Print>>(oEnv, 'data/prints.json'), // pieces and prints made for an order give its progress
    readJson<ListFile<Project>>(oEnv, 'data/projects.json'),
  ])
  const aOrders = customerOrders(sCode, oCustomers.value?.items ?? [], oOrders.value?.items ?? [], oSales.value?.items ?? [], {
    prints: oPrints.value?.items ?? [],
    projects: oProjects.value?.items ?? [],
  })
  if (!aOrders) return reply(oRequest, oEnv, 403, { error: 'Invitación no válida.' })
  return reply(oRequest, oEnv, 200, { orders: aOrders })
}

/** Order form: whether a phone and an address are saved for the invitation holder. Only the last two
    digits of the phone go out; the order takes the saved ones here, when the form leaves them empty. */
async function myDetails(oRequest: Request, oEnv: Env): Promise<Response> {
  const sIp = oRequest.headers.get('CF-Connecting-IP') ?? 'local'
  if (tooMany(`details:${sIp}`, 30)) return reply(oRequest, oEnv, 429, { error: 'Demasiadas consultas seguidas. Volver a intentarlo en unos minutos.' })
  const sBody = await oRequest.text()
  if (sBody.length > 500) return reply(oRequest, oEnv, 413, { error: 'Consulta no válida.' })
  let sCode = ''
  try {
    sCode = String((JSON.parse(sBody) as { code?: unknown }).code ?? '').slice(0, 40)
  } catch {
    return reply(oRequest, oEnv, 400, { error: 'Consulta no válida.' })
  }
  const oCustomers = await readJson<ListFile<Customer>>(oEnv, 'data/customers.json')
  const oCustomer = customerOfCode(sCode, oCustomers.value?.items ?? [])
  if (!oCustomer) return reply(oRequest, oEnv, 403, { error: 'Invitación no válida.' })
  return reply(oRequest, oEnv, 200, savedDetails(oCustomer))
}

/** For «Probar» in Ajustes: the token can read the data repo and the shop is published. */
async function health(oRequest: Request, oEnv: Env): Promise<Response> {
  const oSettings = await readJson<Settings>(oEnv, 'data/settings.json')
  return reply(oRequest, oEnv, 200, { ok: true, version: VERSION, repo: oEnv.GITHUB_REPO, published: oSettings.value?.shop?.snapshot?.generatedAt ?? null })
}

export default {
  async fetch(oRequest: Request, oEnv: Env): Promise<Response> {
    const sPath = new URL(oRequest.url).pathname.replace(/\/+$/, '')
    try {
      if (oRequest.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(oRequest, oEnv) })
      if (!oEnv.GITHUB_TOKEN || !oEnv.GITHUB_REPO) return reply(oRequest, oEnv, 500, { error: 'El buzón no está configurado: faltan GITHUB_TOKEN o GITHUB_REPO.' })
      if (oRequest.method === 'POST' && sPath === '/pedido') return await placeOrder(oRequest, oEnv)
      if (oRequest.method === 'POST' && sPath === '/mis-pedidos') return await myOrders(oRequest, oEnv)
      if (oRequest.method === 'POST' && sPath === '/solicitud') return await placeRequest(oRequest, oEnv)
      if (oRequest.method === 'POST' && sPath === '/mis-datos') return await myDetails(oRequest, oEnv)
      if (oRequest.method === 'GET' && sPath === '/salud') return await health(oRequest, oEnv)
      return reply(oRequest, oEnv, 404, { error: 'No encontrado.' })
    } catch (oError) {
      return reply(oRequest, oEnv, 502, { error: `El buzón no pudo hablar con GitHub. ${oError instanceof Error ? oError.message : ''}`.trim() })
    }
  },
}
