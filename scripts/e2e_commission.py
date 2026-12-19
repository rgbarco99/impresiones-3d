"""Encargos con precio fijo («Por encargo») de punta a punta: se crea el presupuesto especial en la
calculadora (foto, precio fijo y trabajo, sin filamento ni luz), se publica en la tienda, el cliente lo ve
con la etiqueta «Por encargo», lo solicita con sus datos en vez de añadirlo al carrito, la solicitud llega
al buzón real (worker en Node contra el GitHub falso) con su pieza y su precio, y se ve en «Tus pedidos» y
en Ventas → Pedidos. Capturas en escritorio y móvil."""
import base64, hashlib, json, re, subprocess, sys, tempfile, threading, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
reset_shop_data()  # a shop with nothing in it: the commission is the only piece

# A picture for the commission: the tests never touch real photos
PHOTO = Path(tempfile.gettempdir()) / 'e2e-encargo.png'
PHOTO.write_bytes(BLANK_PNG)

# ── GitHub contents API for the inbox, over HTTP, on the same fake repo ──
def blob_sha(content):
    data = content if isinstance(content, bytes) else content.encode('utf-8')
    return hashlib.sha1(data).hexdigest()

class ContentsApi(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def _send(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(body)
    def _path(self):
        m = re.match(r'^/repos/rgbarco99/impresiones-3d-data/contents/(.+)$', urlparse(self.path).path)
        return m.group(1) if m else None
    def do_GET(self):
        path = self._path()
        content = gh.files('impresiones-3d-data').get(path) if path else None
        if content is None: return self._send(404, {'message': 'Not Found'})
        data_bytes = content if isinstance(content, bytes) else content.encode('utf-8')
        self._send(200, {'content': base64.b64encode(data_bytes).decode(), 'sha': blob_sha(content), 'encoding': 'base64'})
    def do_PUT(self):
        path = self._path()
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        current = gh.files('impresiones-3d-data').get(path)
        if current is not None and body.get('sha') != blob_sha(current): return self._send(409, {'message': 'sha mismatch'})
        files = dict(gh.files('impresiones-3d-data'))
        files[path] = base64.b64decode(body['content']).decode('utf-8')
        gh.heads['impresiones-3d-data'] = gh._new_commit(files, gh.heads['impresiones-3d-data'])
        self._send(200, {'content': {'sha': blob_sha(files[path])}})

contents = ThreadingHTTPServer(('127.0.0.1', 4290), ContentsApi)
threading.Thread(target=contents.serve_forever, daemon=True).start()
inbox = subprocess.Popen(['node', str(SCRIPTS / 'worker_server.mjs'), '4291', 'http://127.0.0.1:4290', 'http://localhost:4173'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
time.sleep(1.2)

def shop_route(route):
    path = urlparse(route.request.url).path.split('/impresiones-3d/tienda/', 1)[1] or 'index.html'
    content = gh.files('impresiones-3d').get('public/tienda/' + path)
    if content is None: return route.fulfill(status=404, body='not found')
    ctype = 'application/json' if path.endswith('.json') else 'text/html' if path.endswith('.html') else 'application/octet-stream'
    route.fulfill(status=200, body=content, headers={'Content-Type': ctype})

def coll(name):
    try: return data(name)
    except KeyError: return []

def customer_page(browser, w, h, tag):
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if w < 600 else 1, service_workers='block', locale='es-ES')
    ctx.route(re.compile(r'https://[^/]*(makerworld|bblmw)\.com/.*'), lambda r: r.fulfill(status=200, content_type='image/png', body=BLANK_PNG))
    ctx.route('https://api.github.com/**', lambda r: r.abort())  # the shop never reaches the private repo
    ctx.route(re.compile(r'.*/impresiones-3d/tienda/.*'), shop_route)
    page = ctx.new_page(); watch(page, tag)
    return ctx, page

try:
  with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    ctx.route(re.compile(r'.*/impresiones-3d/tienda/.*'), shop_route)
    page = ctx.new_page(); watch(page, 'admin')
    login(page, True)

    # ── 1. The commission: a fixed price, a photo and the hands-on time ──
    page.goto(BASE + '#/presupuestos?vista=calcular')
    page.get_by_role('button', name='Por encargo').click()
    page.get_by_label('Qué es el encargo').fill('Figura a medida de Spider-Man')
    page.get_by_label('Precio fijo').fill('25')
    with page.expect_file_chooser() as fc:
        page.get_by_role('button', name=re.compile('^Subir')).click()
    fc.value.set_files(PHOTO)
    page.get_by_label('Trabajo extra').fill('45')
    page.get_by_label('Descripción para la tienda').fill('Se acuerda el tamaño y los colores antes de imprimir.')
    page.wait_for_timeout(600)
    # The same fixed price for every tier, and nothing of filament or light behind it
    aPrices = page.locator('.tier:not(.tier--head) .tier__price').all_inner_texts()
    print('tier prices:', [t.replace('\n', ' ').strip() for t in aPrices])
    assert all('25,00' in t for t in aPrices), aPrices
    assert page.locator('.piece').count() == 0, 'a commission shows no filament or light cost'
    page.screenshot(path=f'{OUT}/720-encargo-calculadora.png')

    page.get_by_role('button', name=re.compile('^Guardar presupuesto')).click()
    page.wait_for_timeout(2500)
    quotes = coll('quotes')
    assert len(quotes) == 1, quotes
    quote = quotes[0]
    assert quote['source'] == 'commission' and quote['photo'].startswith('photos/'), quote
    assert quote['basis']['fFilament'] == 0 and quote['basis']['fElectricity'] == 0 and quote['basis']['fAmortization'] == 0, quote['basis']
    assert set(quote['prices'].values()) == {25}, quote['prices']
    assert quote['handMinutes'] == 45, quote
    print('quote saved:', quote['title'], quote['prices'])
    page.get_by_text('Por encargo').first.wait_for()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/721-encargo-guardado.png')

    # ── 2. A customer with an invitation and the inbox ──
    page.goto(BASE + '#/ventas')
    page.get_by_role('tab', name=re.compile('^Clientes')).click()
    page.get_by_role('button', name='Nuevo cliente').click()
    d = dialog(page)
    d.get_by_label('Nombre').fill('Laura Gómez')
    d.get_by_label('Contacto').fill('600 11 22 33')  # phone on file: the shop uses it without showing it
    d.get_by_role('radio', name=re.compile('^T3')).click()
    d.get_by_role('button', name='Crear invitación').click()
    share_url = d.get_by_label('Enlace').input_value()
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(1200)

    page.goto(BASE + '#/ajustes')
    page.get_by_label('Nombre de la tienda').fill('Taller de Rubén')
    page.get_by_label('Buzón de pedidos').fill('http://127.0.0.1:4291/')
    page.get_by_role('button', name='Guardar', exact=True).first.click()
    page.wait_for_timeout(2500)
    page.get_by_role('button', name='Probar').click()
    page.get_by_text(re.compile('^Buzón en marcha')).wait_for(timeout=10000)
    sProbe = page.get_by_text(re.compile('^Buzón en marcha')).inner_text()
    print('probe:', sProbe)
    assert 'Versión antigua' not in sProbe, sProbe  # the bundle in worker/ is the one of this version

    # ── 3. Publishing the commission makes its card, with its photo ──
    page.goto(BASE + '#/presupuestos')
    page.get_by_role('button', name=re.compile('^Publicar')).first.click()
    page.get_by_text(re.compile('^Tienda publicada')).wait_for(timeout=30000)
    page.wait_for_timeout(3000)
    card = [c for c in coll('gallery') if c.get('quoteId') == quote['id']][0]
    assert card['published'] and card['photos'] == [quote['photo']] and card['showPrintTime'] is False, card
    assert card['description'] == 'Se acuerda el tamaño y los colores antes de imprimir.', card
    print('card published:', card['title'], card['photos'])

    # ── 4. Laura sees it as «Por encargo» and la solicita, no la añade al carrito ──
    cctx, cpage = customer_page(browser, 390, 844, 'laura')
    cpage.goto(share_url.replace('https://rgbarco99.github.io/impresiones-3d/', BASE))
    cpage.get_by_text('Hola, Laura').wait_for(timeout=20000)
    cpage.locator('.card').first.wait_for()
    assert cpage.locator('.card .pill').inner_text() == 'Por encargo', cpage.locator('.card .pill').inner_text()
    print('shop card:', cpage.locator('.card__title').inner_text(), cpage.locator('.card .price').inner_text())
    cpage.wait_for_timeout(500)
    cpage.screenshot(path=f'{OUT}/722-tienda-por-encargo.png', full_page=True)
    cpage.locator('.card__picture').click()
    cpage.get_by_role('button', name='Una más').click()
    cpage.wait_for_timeout(400)
    cpage.screenshot(path=f'{OUT}/723-detalle-encargo.png')
    cpage.get_by_role('button', name='Solicitar por encargo').click()
    cpage.get_by_text('Solicitar por encargo').first.wait_for()
    assert cpage.get_by_role('button', name=re.compile('^Ver pedido')).count() == 0, 'the commission went to the cart'
    # The phone on file is used without ever being shown; another one can be typed
    cpage.get_by_text('Se usa el teléfono que ya tenemos').wait_for(timeout=15000)
    assert '600' not in cpage.locator('.order').inner_text(), 'the saved phone reached the shop'
    cpage.wait_for_timeout(400)
    cpage.screenshot(path=f'{OUT}/724-solicitud-encargo.png')
    cpage.get_by_role('button', name='Usar otro').click()
    cpage.get_by_label('Teléfono').fill('611 99 88 77')
    cpage.get_by_label('Comentario').fill('En rojo y azul, para Reyes.')
    cpage.wait_for_timeout(400)
    cpage.screenshot(path=f'{OUT}/724b-otro-telefono.png')
    cpage.get_by_role('button', name='Enviar solicitud').click()
    cpage.get_by_text('Solicitud enviada', exact=False).wait_for(timeout=15000)
    number = cpage.locator('.sent__number').inner_text()
    print('request sent:', number)
    cpage.wait_for_timeout(300)
    cpage.screenshot(path=f'{OUT}/725-solicitud-enviada.png')

    orders = coll('orders')
    assert len(orders) == 1, orders
    oRequest = orders[0]
    assert oRequest['kind'] == 'request' and oRequest['number'] == number, oRequest
    assert oRequest['items'] == [{'itemId': card['id'], 'title': card['title'], 'qty': 2, 'unitPrice': 25}], oRequest['items']
    assert oRequest['total'] == 50 and oRequest['fee'] == 0, oRequest
    assert oRequest['name'] == 'Laura' and oRequest['phone'] == '611 99 88 77' and oRequest['comment'] == 'En rojo y azul, para Reyes.', oRequest
    print('request stored:', {k: oRequest[k] for k in ('number', 'total', 'phone')})

    # «Tus pedidos»: la pieza con su foto y lo que costaría
    cpage.get_by_role('button', name='Cerrar').first.click()
    cpage.get_by_role('button', name='Tus pedidos').click()
    cpage.get_by_text(number).wait_for(timeout=15000)
    cpage.wait_for_timeout(800)
    sMine = cpage.locator('.mine').inner_text()
    assert 'Encargo' in sMine and '50,00' in sMine and '2 × ' in sMine, sMine
    cpage.screenshot(path=f'{OUT}/726-tus-pedidos.png')
    cctx.close()

    # ── 5. En Ventas la solicitud dice qué encargo es y por cuánto ──
    page.goto(BASE + '#/ventas?filtro=pedidos')
    page.reload()
    try:
        page.get_by_text('Acceso con contraseña').wait_for(timeout=4000)
        login(page, False)
        page.goto(BASE + '#/ventas?filtro=pedidos')
    except Exception:
        pass
    page.locator('.row').first.wait_for(timeout=20000)
    sRow = page.locator('.row').first.inner_text()
    assert '2 × Figura a medida' in sRow and '50,00' in sRow, sRow
    page.locator('.row').first.click()
    d = dialog(page)
    d.get_by_text('Encargo solicitado').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/727-solicitud-ventas.png')
    print('admin sees:', sRow.replace('\n', ' · '))

    # config/auth.json answers 404 until the app is set up: the browser logs it and it is not a fault
    aReal = [sError for sError in errors if '404' not in sError]
    print('console errors:', aReal or 'none')
    assert not aReal, aReal
finally:
    try: inbox.terminate()
    except Exception: pass
    contents.shutdown()
    PHOTO.unlink(missing_ok=True)
