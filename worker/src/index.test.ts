import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from './index'
import type { ShopSnapshot } from '../../src/domain/shop'

/* In-memory GitHub contents API: files by path, with a sha that changes on every write */
function fakeGitHub(oFiles: Record<string, unknown>) {
  const mFiles = new Map<string, { sText: string; sSha: string }>()
  let iVersion = 0
  const put = (sPath: string, sText: string) => mFiles.set(sPath, { sText, sSha: `sha${++iVersion}` })
  for (const [sPath, oValue] of Object.entries(oFiles)) put(sPath, JSON.stringify(oValue))
  let iConflicts = 0
  const fnFetch = vi.fn(async (sUrl: string, oInit: RequestInit = {}) => {
    const sPath = decodeURIComponent(new URL(sUrl).pathname.replace(/^\/repos\/[^/]+\/[^/]+\/contents\//, ''))
    expect((oInit.headers as Record<string, string>).Authorization).toBe('Bearer secreto')
    if (!oInit.method || oInit.method === 'GET') {
      const oFile = mFiles.get(sPath)
      if (!oFile) return new Response('{}', { status: 404 })
      return Response.json({ content: btoa(String.fromCharCode(...new TextEncoder().encode(oFile.sText))), sha: oFile.sSha })
    }
    const oBody = JSON.parse(oInit.body as string) as { content: string; sha?: string }
    if (iConflicts > 0) {
      iConflicts--
      put(sPath, mFiles.get(sPath)?.sText ?? '{"schemaVersion":1,"items":[]}') // someone else wrote in between
      return new Response('{}', { status: 409 })
    }
    if (mFiles.get(sPath)?.sSha !== oBody.sha) return new Response('{}', { status: 409 })
    put(sPath, new TextDecoder().decode(Uint8Array.from(atob(oBody.content), (sChar) => sChar.charCodeAt(0))))
    return Response.json({ content: { sha: 'x' } }, { status: 200 })
  })
  return { fnFetch, mFiles, conflictNext: () => iConflicts++ }
}

const oSnapshot: ShopSnapshot = { generatedAt: 'ayer', items: { soporte: { title: 'Soporte', prices: { friend: 3.5 } } }, tiers: { friend: { fee: 1.5, minOrder: 0 } } }
const oSeed = {
  'data/settings.json': { schemaVersion: 1, shop: { snapshot: oSnapshot } },
  'data/customers.json': { schemaVersion: 1, items: [{ id: 'ana', createdAt: '', updatedAt: '', name: 'Ana López', circle: 'friend', invite: { code: 'ABCDEFGHJKMN', createdAt: '' } }] },
  'data/discounts.json': { schemaVersion: 1, items: [{ id: 'd', createdAt: '', updatedAt: '', code: 'GRATIS', pct: 100, maxUses: 1, active: true }] },
}
const oEnv = { GITHUB_TOKEN: 'secreto', GITHUB_REPO: 'rgbarco99/impresiones-3d-data', ALLOWED_ORIGINS: 'https://rgbarco99.github.io', GITHUB_API: 'https://api.test' }
const order = (oBody: unknown, sIp = '1.1.1.1') =>
  worker.fetch(
    new Request('https://buzon.test/pedido', { method: 'POST', headers: { Origin: 'https://rgbarco99.github.io', 'CF-Connecting-IP': sIp, 'Content-Type': 'application/json' }, body: JSON.stringify(oBody) }),
    oEnv,
  )
const oValid = { code: 'abcd-efgh-jkmn', items: [{ id: 'soporte', qty: 2 }], name: 'Ana', phone: '600112233', delivery: 'mano', expectedTotal: 8.5 }

afterEach(() => vi.unstubAllGlobals())

describe('order inbox', () => {
  it('saves a valid order in data/orders.json and answers with its number', async () => {
    const oGitHub = fakeGitHub(oSeed)
    vi.stubGlobal('fetch', oGitHub.fnFetch)
    const oResponse = await order(oValid, '10.0.0.1')
    expect(oResponse.status).toBe(201)
    expect(oResponse.headers.get('Access-Control-Allow-Origin')).toBe('https://rgbarco99.github.io')
    const oAnswer = (await oResponse.json()) as { number: string; total: number }
    expect(oAnswer.total).toBe(8.5)
    const oSaved = JSON.parse(oGitHub.mFiles.get('data/orders.json')!.sText) as { items: { number: string; customerId: string; total: number }[] }
    expect(oSaved.items).toHaveLength(1)
    expect(oSaved.items[0]).toMatchObject({ number: oAnswer.number, customerId: 'ana', total: 8.5 })
  })

  it('tries again when the file changed while writing', async () => {
    const oGitHub = fakeGitHub({ ...oSeed, 'data/orders.json': { schemaVersion: 1, items: [] } })
    vi.stubGlobal('fetch', oGitHub.fnFetch)
    oGitHub.conflictNext()
    const oResponse = await order(oValid, '10.0.0.2')
    expect(oResponse.status).toBe(201)
    expect(JSON.parse(oGitHub.mFiles.get('data/orders.json')!.sText).items).toHaveLength(1)
  })

  it('counts a one-use discount code across orders', async () => {
    const oGitHub = fakeGitHub(oSeed)
    vi.stubGlobal('fetch', oGitHub.fnFetch)
    expect((await order({ ...oValid, discount: 'gratis', expectedTotal: 0 }, '10.0.0.3')).status).toBe(201)
    const oSecond = await order({ ...oValid, discount: 'gratis', expectedTotal: 0 }, '10.0.0.3')
    expect(oSecond.status).toBe(409)
    expect(((await oSecond.json()) as { error: string }).error).toBe('El código de descuento ya se ha usado.')
  })

  it('refuses unknown invitations, bad bodies and too many orders', async () => {
    vi.stubGlobal('fetch', fakeGitHub(oSeed).fnFetch)
    expect((await order({ ...oValid, code: 'NOPE-NOPE-NOPE' }, '10.0.0.4')).status).toBe(403)
    const oBad = await worker.fetch(new Request('https://buzon.test/pedido', { method: 'POST', body: '{nope' }), oEnv)
    expect(oBad.status).toBe(400)
    const aStatuses = []
    for (let iIndex = 0; iIndex < 6; iIndex++) aStatuses.push((await order(oValid, '10.0.0.5')).status)
    expect(aStatuses.at(-1)).toBe(429)
  })

  it('files a request with a link and/or a text, and shows it with its answer in «Tus pedidos»', async () => {
    const oGitHub = fakeGitHub({ ...oSeed, 'data/orders.json': { schemaVersion: 1, items: [] } })
    vi.stubGlobal('fetch', oGitHub.fnFetch)
    const ask = (oBody: unknown, sIp: string) =>
      worker.fetch(new Request('https://buzon.test/solicitud', { method: 'POST', headers: { 'CF-Connecting-IP': sIp }, body: JSON.stringify(oBody) }), oEnv)
    expect((await ask({ code: 'abcd-efgh-jkmn' }, '10.0.1.1')).status).toBe(400)
    expect((await ask({ code: 'abcd-efgh-jkmn', link: 'no es un enlace' }, '10.0.1.1')).status).toBe(400)
    expect((await ask({ code: 'NOPE-NOPE-NOPE', text: 'Una planta' }, '10.0.1.1')).status).toBe(403)
    const oResponse = await ask({ code: 'abcd-efgh-jkmn', link: 'makerworld.com/es/models/525704', text: 'En verde y rosa' }, '10.0.1.1')
    expect(oResponse.status).toBe(201)
    const { number: sNumber } = (await oResponse.json()) as { number: string }
    expect(sNumber).toMatch(/^S-/)
    const oSaved = JSON.parse(oGitHub.mFiles.get('data/orders.json')!.sText) as { items: Record<string, unknown>[] }
    expect(oSaved.items[0]).toMatchObject({ kind: 'request', link: 'https://makerworld.com/es/models/525704', comment: 'En verde y rosa', items: [], total: 0, status: 'Nuevo', customerId: 'ana' })
    // Answered with a commission code
    oSaved.items[0] = { ...oSaved.items[0], status: 'Aceptado', reply: 'Presupuesto listo', answerCode: 'ABCDEFGH' }
    oGitHub.mFiles.set('data/orders.json', { sText: JSON.stringify(oSaved), sSha: 'sha-x' })
    const oMine = await worker.fetch(new Request('https://buzon.test/mis-pedidos', { method: 'POST', headers: { 'CF-Connecting-IP': '10.0.1.2' }, body: JSON.stringify({ code: 'ABCDEFGHJKMN' }) }), oEnv)
    const { orders: aOrders } = (await oMine.json()) as { orders: Record<string, unknown>[] }
    expect(aOrders[0]).toEqual({ number: sNumber, createdAt: expect.any(String), total: 0, state: 'answered', kind: 'request', link: 'https://makerworld.com/es/models/525704', text: 'En verde y rosa', reply: 'Presupuesto listo', code: 'ABCDEFGH', items: [] })
  })

  it('takes an order for a commission only from the person it is for', async () => {
    const oPrivate: ShopSnapshot = { ...oSnapshot, items: { ...oSnapshot.items, planta: { title: 'Planta', prices: { friend: 40 }, only: 'luis' } } }
    vi.stubGlobal('fetch', fakeGitHub({ ...oSeed, 'data/settings.json': { schemaVersion: 1, shop: { snapshot: oPrivate } } }).fnFetch)
    const oRefused = await order({ ...oValid, items: [{ id: 'planta', qty: 1 }], expectedTotal: 41.5 }, '10.0.1.3')
    expect(oRefused.status).toBe(403)
    expect(((await oRefused.json()) as { error: string }).error).toBe('«Planta» es un encargo para otra persona.')
  })

  it('tells the order form whether a phone and an address are saved, never the data itself', async () => {
    const oCustomers = { schemaVersion: 1, items: [{ ...oSeed['data/customers.json'].items[0], contact: '611 22 33 44', address: 'Calle Mayor 1, Madrid' }] }
    const oGitHub = fakeGitHub({ ...oSeed, 'data/customers.json': oCustomers, 'data/orders.json': { schemaVersion: 1, items: [] } })
    vi.stubGlobal('fetch', oGitHub.fnFetch)
    const details = (sCode: string) =>
      worker.fetch(new Request('https://buzon.test/mis-datos', { method: 'POST', headers: { Origin: 'https://rgbarco99.github.io', 'CF-Connecting-IP': '10.0.2.1' }, body: JSON.stringify({ code: sCode }) }), oEnv)
    const oAnswer = await details('abcd-efgh-jkmn')
    expect(oAnswer.status).toBe(200)
    const sBody = await oAnswer.text()
    expect(JSON.parse(sBody)).toEqual({ phoneEnd: '44', address: true })
    expect(sBody).not.toMatch(/611|Mayor/)
    expect((await details('NOPE-NOPE-NOPE')).status).toBe(403)
    // An order with both left empty takes the saved ones
    expect((await order({ ...oValid, phone: '', delivery: 'envio' }, '10.0.2.2')).status).toBe(201)
    const oSaved = JSON.parse(oGitHub.mFiles.get('data/orders.json')!.sText) as { items: { phone: string; address?: string }[] }
    expect(oSaved.items[0]).toMatchObject({ phone: '611 22 33 44', address: 'Calle Mayor 1, Madrid' })
  })

  it('answers the preflight and the health check', async () => {
    vi.stubGlobal('fetch', fakeGitHub(oSeed).fnFetch)
    const oPreflight = await worker.fetch(new Request('https://buzon.test/pedido', { method: 'OPTIONS', headers: { Origin: 'https://rgbarco99.github.io' } }), oEnv)
    expect(oPreflight.status).toBe(204)
    expect(oPreflight.headers.get('Access-Control-Allow-Methods')).toContain('POST')
    const oHealth = await worker.fetch(new Request('https://buzon.test/salud'), oEnv)
    expect(await oHealth.json()).toEqual({ ok: true, version: '8', repo: 'rgbarco99/impresiones-3d-data', published: 'ayer' })
    const oMissing = await worker.fetch(new Request('https://buzon.test/salud'), { ...oEnv, GITHUB_TOKEN: '' })
    expect(oMissing.status).toBe(500)
  })

  it('tells the invitation holder where their orders are, and nobody else', async () => {
    const oOrder = (sId: string, sStatus: string, oFields: Record<string, unknown> = {}) => ({
      id: sId, createdAt: `2026-12-1${sId.length}T10:00:00Z`, updatedAt: '', number: `P-${sId.toUpperCase()}`, customerId: 'ana', name: 'Ana', phone: '600',
      delivery: 'mano', items: [{ itemId: 'soporte', title: 'Soporte', qty: 2, unitPrice: 3.5 }], subtotal: 7, fee: 1.5, discountPct: 0, discount: 0, total: 8.5, status: sStatus, ...oFields,
    })
    vi.stubGlobal(
      'fetch',
      fakeGitHub({
        ...oSeed,
        'data/orders.json': {
          schemaVersion: 1,
          items: [
            oOrder('a', 'Rechazado', { reply: 'Sin ese color' }),
            oOrder('bb', 'Aceptado', { saleId: 's1' }),
            oOrder('ccc', 'Nuevo'),
            { ...oOrder('dddd', 'Nuevo'), customerId: 'otro' },
            oOrder('eeeee', 'Aceptado', { saleId: 's2' }),
            oOrder('ffffff', 'Aceptado', { saleId: 's3' }),
            oOrder('ggggggg', 'Aceptado', { saleId: 's4', items: [{ itemId: 'planta', title: 'Planta', qty: 1, unitPrice: 40 }] }),
          ],
        },
        'data/sales.json': {
          schemaVersion: 1,
          items: [
            { id: 's1', status: 'Lista', lines: [] },
            // Two units, one print each (a sale from before fromStock: worked out from its prints)
            { id: 's2', status: 'Encargada', orderId: 'eeeee', lines: [{ id: 'l0', source: 'print', title: 'Soporte', units: 2 }] },
            { id: 's3', status: 'Encargada', assemblyStartedAt: '2026-12-12T09:00:00Z', lines: [] },
            // A piece in parts made for the order: the piece holds the order, its plates give the progress
            { id: 's4', status: 'Encargada', orderId: 'ggggggg', lines: [{ id: 'l0', source: 'project', projectId: 'planta', title: 'Planta', units: 1, fromStock: 0 }] },
          ],
        },
        'data/prints.json': {
          schemaVersion: 1,
          items: [
            { id: 'x1', saleId: 's2', status: 'OK', title: 'Base', createdAt: '' },
            { id: 'x2', saleId: 's2', status: 'Pendiente', title: 'Logo', createdAt: '' },
            { id: 'y1', projectId: 'planta-2', plateIndex: 1, status: 'OK', title: 'Cabeza', createdAt: '' },
            { id: 'y2', projectId: 'planta-2', plateIndex: 2, status: 'En curso', title: 'Hojas', createdAt: '' },
            { id: 'y3', projectId: 'planta-2', plateIndex: 3, status: 'Pendiente', title: 'Maceta', createdAt: '' },
          ],
        },
        'data/projects.json': { schemaVersion: 1, items: [{ id: 'planta-2', name: 'Planta', units: 1, saleId: 's4', saleLine: 'l0' }] },
      }).fnFetch,
    )
    const ask = (sCode: string) =>
      worker.fetch(new Request('https://buzon.test/mis-pedidos', { method: 'POST', headers: { 'CF-Connecting-IP': '10.0.0.9' }, body: JSON.stringify({ code: sCode }) }), oEnv)
    const oResponse = await ask('abcd-efgh-jkmn')
    expect(oResponse.status).toBe(200)
    const { orders: aOrders } = (await oResponse.json()) as { orders: { number: string; state: string; reply?: string; progress?: unknown; items: { itemId: string }[] }[] }
    expect(aOrders.map((oItem) => [oItem.number, oItem.state, oItem.reply ?? oItem.progress])).toEqual([
      ['P-GGGGGGG', 'preparing', { done: 0, total: 1 }],
      ['P-FFFFFF', 'assembling', undefined],
      ['P-EEEEE', 'preparing', { done: 1, total: 2 }],
      ['P-CCC', 'received', undefined],
      ['P-BB', 'ready', undefined],
      ['P-A', 'rejected', 'Sin ese color'],
    ])
    expect(aOrders[0].items[0]).toMatchObject({ itemId: 'planta', qty: 1, ready: 0, plates: { done: 1, total: 3 }, printing: true })
    expect(aOrders[1].items[0].itemId).toBe('soporte')
    expect(aOrders[2].items[0]).toMatchObject({ itemId: 'soporte', qty: 2, ready: 1 })
    expect((await ask('NOPE-NOPE-NOPE')).status).toBe(403)
  })
})
