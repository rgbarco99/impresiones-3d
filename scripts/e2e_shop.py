"""Tienda privada de punta a punta: fichas publicadas, invitaciones, códigos de descuento, buzón en Ajustes,
publicación cifrada (sin textos legibles en el repo público), vista previa por tier, tienda abierta con el
enlace de invitación (código en el #), carrito, código de descuento, pedido al buzón real (worker en Node
contra el GitHub falso), código de un solo uso, aviso en Inicio, aceptar el pedido como venta, invitación
retirada, y capturas en escritorio y móvil.
12/12 01:00: estado «en línea» tras publicar, aceptar sin abrir el editor (venta de pedido en solo lectura),
«Tus pedidos» en la tienda, rechazo con motivo visible para el cliente y borrado de pedidos."""
import base64, hashlib, json, re, subprocess, sys, threading, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
reset_shop_data(keep_cards=True)  # the steps count the quotes, cards and sales they create
PHOTO = FIXTURES / 'foto-pieza.png'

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
        data = content if isinstance(content, bytes) else content.encode('utf-8')
        self._send(200, {'content': base64.b64encode(data).decode(), 'sha': blob_sha(content), 'encoding': 'base64'})
    def do_PUT(self):
        path = self._path()
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        current = gh.files('impresiones-3d-data').get(path)
        if current is not None and body.get('sha') != blob_sha(current): return self._send(409, {'message': 'sha mismatch'})
        files = dict(gh.files('impresiones-3d-data'))
        files[path] = base64.b64decode(body['content']).decode('utf-8')
        gh.heads['impresiones-3d-data'] = gh._new_commit(files, gh.heads['impresiones-3d-data'])
        self._send(200, {'content': {'sha': blob_sha(files[path])}})

contents = ThreadingHTTPServer(('127.0.0.1', 4280), ContentsApi)
threading.Thread(target=contents.serve_forever, daemon=True).start()
inbox = subprocess.Popen(['node', str(SCRIPTS / 'worker_server.mjs'), '4281', 'http://127.0.0.1:4280', 'http://localhost:4173'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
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
    api = []
    ctx.route(re.compile(r'https://[^/]*(makerworld|bblmw)\.com/.*'), lambda r: r.fulfill(status=200, content_type='image/png', body=BLANK_PNG))  # never reach MakerWorld from tests
    ctx.route('https://api.github.com/**', lambda r: (api.append(r.request.url), r.abort()))
    ctx.route(re.compile(r'.*/impresiones-3d/tienda/.*'), shop_route)
    page = ctx.new_page(); watch(page, tag)
    return ctx, page, api

try:
  with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    ctx.route(re.compile(r'.*/impresiones-3d/tienda/.*'), shop_route)  # the deployed shop, for the live status
    page = ctx.new_page(); watch(page, 'admin')
    login(page, True)

    # 1. Two pieces: Rubén's own card (two repo photos and a web cover) and a new one with an uploaded photo
    page.goto(BASE + '#/galeria')
    page.locator('.card').filter(has_text='Busto Spider-Man').click()
    d = dialog(page)
    d.get_by_text('Venta en la tienda').wait_for()
    print('card prices:', d.locator('.shop-prices').inner_text().replace('\n', ' '))
    d.get_by_label('Publicar en la tienda').check()
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(1500)
    page.goto(BASE + '#/impresiones')
    row = page.locator('tr').filter(has_text=re.compile(r'Llavero Ghostface \(x4\)')).first
    row.hover()
    row.get_by_role('button', name='Crear ficha de galería').click()
    d = dialog(page)
    d.get_by_label('Descripción').fill('Llavero de Ghostface, impreso en una pieza.')
    with page.expect_file_chooser() as fc:
        d.get_by_text('Subir o arrastrar fotos').click()
    fc.value.set_files(PHOTO)
    page.wait_for_timeout(1200)
    d.get_by_label('Publicar en la tienda').check()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/200-ficha-precio.png')
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)

    # 2. Customers with invitations
    page.goto(BASE + '#/ventas')
    page.get_by_role('tab', name=re.compile('^Clientes')).click()
    links = {}
    for name, tier in (('Laura Gómez', 'T3'), ('Pablo', 'T4')):
        page.get_by_role('button', name='Nuevo cliente').click()
        d = dialog(page)
        d.get_by_label('Nombre').fill(name)
        d.get_by_role('radio', name=re.compile(f'^{tier}')).click()
        d.get_by_role('button', name='Crear invitación').click()
        links[name] = d.get_by_label('Enlace').input_value()
        d.get_by_role('button', name='Copiar enlace').click()
        assert page.evaluate('navigator.clipboard.readText()') == links[name]
        if name == 'Laura Gómez': page.screenshot(path=f'{OUT}/201-invitacion.png')
        d.get_by_role('button', name='Guardar').click()
        page.wait_for_timeout(800)
    print('links:', links)
    code_laura = links['Laura Gómez'].split('#')[1]

    # 3. Discount codes: one use only for Laura, and 10 % for anyone
    page.get_by_role('tab', name=re.compile('^Códigos')).click()
    laura_id = [c for c in coll('customers') if c['name'] == 'Laura Gómez'][0]['id'] if coll('customers') else None
    for code, pct, uses, only in (('LAURA50', '50', 'Una vez', 'Laura Gómez'), ('AMIGOS10', '10', 'Sin límite', None)):
        page.get_by_role('button', name='Nuevo código').click()
        d = dialog(page)
        d.get_by_label('Código', exact=True).fill(code)
        d.get_by_label('Descuento', exact=True).fill(pct)
        d.get_by_role('button', name=uses, exact=True).click()
        if only:
            d.get_by_role('combobox', name='Solo para').click()
            page.locator('.v-overlay--active .v-list-item').filter(has_text=only).first.click()
        if code == 'LAURA50': page.screenshot(path=f'{OUT}/202-codigo.png')
        d.get_by_role('button', name='Guardar').click()
        page.wait_for_timeout(600)
    print('codes:', page.locator('.row').all_inner_texts())

    # 4. Inbox address in Ajustes and its check
    page.goto(BASE + '#/ajustes')
    page.get_by_label('Nombre de la tienda').fill('Taller de Rubén')
    page.get_by_label('Buzón de pedidos').fill('http://127.0.0.1:4281/')
    page.get_by_role('button', name='Guardar', exact=True).first.click()
    page.wait_for_timeout(2500)
    page.get_by_role('button', name='Probar').click()
    page.get_by_text(re.compile('^Buzón en marcha')).wait_for(timeout=10000)
    print('probe:', page.get_by_text(re.compile('^Buzón en marcha')).inner_text())
    shop = data('settings').get('shop', {})
    assert shop.get('endpoint') == 'http://127.0.0.1:4281' and shop.get('name') == 'Taller de Rubén', shop

    # 5. Publish: everything sealed, photos encrypted, old public gallery gone, snapshot saved privately
    page.goto(BASE + '#/galeria')
    # The invitations may have started an automatic publish already: wait for it, then publish what is left
    publish_btn = page.get_by_role('button', name=re.compile('^Publicar tienda'))
    publish_btn.wait_for()
    for _ in range(60):
        if 'v-btn--loading' not in (publish_btn.get_attribute('class') or ''): break
        page.wait_for_timeout(500)
    if publish_btn.is_enabled():
        publish_btn.click()
        page.get_by_text(re.compile('^Tienda publicada')).wait_for(timeout=30000)
        print(page.get_by_text(re.compile('^Tienda publicada')).inner_text())
    else:
        print('published by itself after the invitations')
    page.locator('.shop-live').get_by_text('Tienda en línea y al día').wait_for(timeout=20000)
    print('live status:', page.locator('.shop-live').inner_text())
    page.wait_for_timeout(3000)
    pub = {k: v for k, v in gh.files('impresiones-3d').items() if k.startswith('public/tienda/') or k.startswith('public/galeria/')}
    print('public files:', sorted(pub))
    raw = pub['public/tienda/catalogo.json']
    for secret in ['Busto', 'Ghostface', 'Laura', 'LAURA50', 'AMIGOS10', '127.0.0.1', 'Taller']:
        assert secret not in raw, secret
    assert not any(k.startswith('public/galeria/') for k in pub)
    # Own photos are encrypted (web covers stay as links): every repo photo of the published cards, Ghostface's upload included
    own = sum(1 for c in data('gallery') if c.get('published') for ph in c['photos'] if ph.startswith('photos/'))
    assert own >= 1 and sum(1 for k in pub if k.endswith('.bin')) == own, (own, pub.keys())
    for k, v in pub.items():
        if k.endswith('.bin'): assert b'WEBP' not in (v if isinstance(v, bytes) else v.encode('latin1'))
    snap = data('settings')['shop']['snapshot']
    print('snapshot prices:', {v['title']: v['prices'] for v in snap['items'].values()})

    # 6. Preview for any tier
    page.get_by_role('link', name='Vista previa').click()
    page.get_by_text('Vista previa con los precios de').wait_for()
    page.locator('.card').first.wait_for()
    t4 = page.locator('.card .price').all_inner_texts()
    page.get_by_role('button', name='T2', exact=True).click()
    page.wait_for_timeout(300)
    t2 = page.locator('.card .price').all_inner_texts()
    print('preview T4', t4, 'T2', t2)
    assert t4 != t2
    page.screenshot(path=f'{OUT}/203-vista-previa.png')

    # 7. Laura opens her link on the phone
    cctx, cpage, api = customer_page(browser, 390, 844, 'laura')
    share_url = links['Laura Gómez'].replace('https://rgbarco99.github.io/impresiones-3d/', BASE)
    cpage.goto(share_url)
    cpage.get_by_text('Hola, Laura').wait_for(timeout=20000)
    assert '/tienda' in cpage.url and code_laura.replace('-', '') not in cpage.url.replace('-', ''), cpage.url
    cpage.wait_for_function("document.querySelectorAll('.card img[src^=\"blob:\"]').length >= 1", timeout=15000)
    prices = cpage.locator('.card .price').all_inner_texts()
    print('Laura sees:', cpage.locator('.card__title').all_inner_texts(), prices)
    cpage.wait_for_timeout(400)
    cpage.screenshot(path=f'{OUT}/204-tienda-movil.png', full_page=True)
    # Search: case and accents ignored, every word must match, an empty result says so
    cpage.get_by_label('Buscar piezas').fill('LLAVERO ghóstface')
    cpage.wait_for_timeout(300)
    assert [t for t in cpage.locator('.card__title').all_inner_texts()] == [t for t in cpage.locator('.card__title').all_inner_texts() if 'Ghostface' in t] and cpage.locator('.card').count() == 1
    cpage.get_by_label('Buscar piezas').fill('spider zzz')
    cpage.get_by_text('Ninguna pieza coincide con «spider zzz».').wait_for()
    cpage.screenshot(path=f'{OUT}/204b-busqueda-vacia.png')
    cpage.get_by_role('button', name='Ver todas').click()
    assert cpage.get_by_label('Buscar piezas').input_value() == '' and cpage.locator('.card').count() == 2
    print('search ok')
    cpage.locator('.card').filter(has_text='Ghostface').locator('.card__picture').click()
    cpage.get_by_role('button', name='Una más').click()
    cpage.wait_for_timeout(300)
    cpage.screenshot(path=f'{OUT}/205-detalle-movil.png')
    cpage.get_by_role('button', name=re.compile('^Añadir al pedido')).click()
    cpage.locator('.card').filter(has_text='Busto').get_by_role('button', name=re.compile('^Añadir')).click()
    cpage.get_by_role('button', name=re.compile('Ver pedido')).click()
    cpage.get_by_placeholder('Código de descuento').fill('laura50')
    cpage.get_by_role('button', name='Aplicar').click()
    cpage.get_by_text(re.compile('Código LAURA50: 50 %')).wait_for()
    cpage.wait_for_timeout(300)
    cpage.screenshot(path=f'{OUT}/206-pedido-movil.png')
    total = cpage.locator('.sum--total').inner_text()
    cpage.get_by_role('button', name='Continuar').click()
    cpage.get_by_label('Teléfono').fill('600 11 22 33')
    cpage.get_by_role('radio', name='Envío').click()
    cpage.get_by_label('Dirección').fill('Calle Mayor 1, Madrid')
    cpage.get_by_label('Comentario').fill('Si puede ser, para el viernes.')
    cpage.get_by_role('button', name=re.compile('^Enviar pedido')).click()
    cpage.get_by_text('Pedido enviado').wait_for(timeout=15000)
    number = cpage.locator('.sent__number').inner_text()
    print('order sent:', number, '|', total.replace('\n', ' '))
    cpage.screenshot(path=f'{OUT}/207-enviado-movil.png')
    orders = coll('orders')
    assert len(orders) == 1 and orders[0]['number'] == number and orders[0]['discountCode'] == 'LAURA50' and orders[0]['delivery'] == 'envio', orders
    print('order stored:', {k: orders[0][k] for k in ('subtotal', 'fee', 'discount', 'total')})

    # 8. The one-use code cannot be used twice
    cpage.get_by_role('button', name='Seguir viendo piezas').click()
    cpage.locator('.card').filter(has_text='Busto').get_by_role('button', name=re.compile('^Añadir')).click()
    cpage.get_by_role('button', name=re.compile('Ver pedido')).click()
    cpage.get_by_placeholder('Código de descuento').fill('LAURA50')
    cpage.get_by_role('button', name='Aplicar').click()
    cpage.get_by_role('button', name='Continuar').click()
    cpage.get_by_label('Teléfono').fill('600 11 22 33')
    cpage.get_by_role('button', name=re.compile('^Enviar pedido')).click()
    cpage.get_by_text('El código de descuento ya se ha usado.').wait_for(timeout=15000)
    print('second use refused by the inbox')
    assert not api, api
    cctx.close()

    # 9. A wrong code, on desktop
    cctx, cpage, api = customer_page(browser, 1280, 860, 'stranger')
    cpage.goto(BASE + '#/tienda')
    cpage.get_by_label('Código de invitación').fill('ABCD-EFGH-JKMN')
    cpage.get_by_role('button', name='Entrar').click()
    cpage.get_by_text(re.compile('^No se encuentra esta invitación')).wait_for(timeout=15000)
    cpage.screenshot(path=f'{OUT}/208-acceso.png')
    cpage.get_by_label('Código de invitación').fill(links['Pablo'].split('#')[1])
    cpage.get_by_role('button', name='Entrar').click()
    cpage.get_by_text('Hola, Pablo').wait_for(timeout=20000)
    cpage.wait_for_function("document.querySelectorAll('.card img[src^=\"blob:\"]').length >= 1", timeout=15000)
    print('Pablo sees:', cpage.locator('.card .price').all_inner_texts())
    cpage.wait_for_timeout(400)
    cpage.screenshot(path=f'{OUT}/209-tienda-escritorio.png', full_page=True)
    cpage.locator('.card').filter(has_text='Busto').locator('.card__picture').click()
    cpage.wait_for_timeout(500)
    cpage.screenshot(path=f'{OUT}/210-detalle-escritorio.png')
    cctx.close()

    # 10. The order reaches the admin: alert, Pedidos, accept as a sale
    page.goto(BASE + '#/')
    page.reload()
    try:
        page.get_by_text('Acceso con contraseña').wait_for(timeout=4000)
        login(page, False)
    except Exception:
        pass
    page.get_by_text('Pedido nuevo en la tienda').wait_for(timeout=20000)
    page.get_by_text('Pedido nuevo en la tienda').click()
    page.wait_for_url(re.compile(r'.*#/ventas\?filtro=pedidos'))
    page.locator('.row').first.click()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/211-pedido-admin.png')
    dialog(page).get_by_role('button', name='Aceptar y crear la venta').click()
    page.get_by_text(re.compile(r'^Pedido P-\w+ aceptado: venta creada')).wait_for()
    page.wait_for_timeout(500)
    assert page.locator('.v-overlay--active .v-dialog').count() == 0, 'accepting opened an editor'
    page.wait_for_timeout(2000)
    sale = [s for s in coll('sales') if s.get('orderId') == orders[0]['id']][0]
    order = [o for o in coll('orders') if o['id'] == orders[0]['id']][0]
    assert order['status'] == 'Aceptado' and order['saleId'] == sale['id'] and sale['discount'] == orders[0]['discount'] and not sale['paid'], (order, sale)
    print('sale from order:', sale['status'], [(l['title'], l['units'], l['price'], round(l['unitCost'], 3)) for l in sale['lines']], 'fee', sale['orderFee'], 'discount', sale['discount'])
    # Made to order: the order belongs to the parent — single prints hold it, a piece in parts holds it and its parts never do
    toast = page.get_by_text(re.compile(r'^Pedido P-\w+ aceptado')).inner_text()
    singles = [x for x in coll('prints') if x.get('saleId') == sale['id']]
    pieces = [x for x in coll('projects') if x.get('saleId') == sale['id']]
    parts = [x for x in coll('prints') if x.get('projectId') in {y['id'] for y in pieces}]
    print('accept toast:', toast, '| single prints:', [(x['title'], x['status'], x['units']) for x in singles], '| pieces:', [(x['name'], x['units'], x.get('saleLine')) for x in pieces])
    assert sale['status'] == 'Encargada' and len(singles) >= 1 and all(x['status'] == 'Pendiente' for x in singles), singles
    assert all(x.get('tracked') for x in pieces), pieces  # this order is of single prints; pieces are covered by e2e_links and the unit tests
    assert not any(x.get('projectId') for x in singles) and not any(x.get('saleId') or x.get('saleLine') for x in parts), parts
    assert 'pendiente' in toast or 'pieza' in toast, toast
    # Each line keeps the units handed from stock, and each piece or print the line it is made for
    line_ids = [l['id'] for l in sale['lines']]
    print('units from stock by line:', [l.get('fromStock') for l in sale['lines']])
    assert all('fromStock' in l for l in sale['lines']) and all(x.get('saleLine') in line_ids for x in singles + pieces), sale['lines']
    work = singles + [x for x in parts if x['status'] != 'OK']
    units_total = sum(l['units'] for l in sale['lines'])
    units_stock = sum(min(l['units'], l['fromStock']) for l in sale['lines'])
    # The first phone and address of the order stay in her record, private, with room between the fields
    laura = [c for c in coll('customers') if c['name'] == 'Laura Gómez'][0]
    assert laura.get('contact') == '600 11 22 33' and laura.get('address') == 'Calle Mayor 1, Madrid', laura
    page.get_by_role('tab', name=re.compile('^Clientes')).click()
    page.locator('.row').filter(has_text='Laura Gómez').click()
    d = dialog(page)
    assert d.get_by_label('Dirección de envío').input_value() == 'Calle Mayor 1, Madrid'
    d.get_by_text('Los pedidos de la tienda pueden dejar el teléfono vacío').wait_for()
    boxes = [d.get_by_label(label, exact=True).bounding_box() for label in ('Presentado por', 'Contacto', 'Dirección de envío')]
    print('customer fields at', [round(b['y']) for b in boxes])
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/213-cliente-datos.png')
    d.get_by_role('button', name='Cancelar').click()
    page.wait_for_timeout(400)

    fctx, fpage, fapi = customer_page(browser, 390, 844, 'laura-follow')
    def laura_order():
        fpage.goto(BASE + '#/tienda/' + code_laura)
        fpage.get_by_text('Hola, Laura').wait_for(timeout=20000)
        fpage.get_by_role('button', name='Tus pedidos').click()
        row = fpage.locator('.mine').filter(has_text=number).first
        row.wait_for(timeout=15000)
        fpage.wait_for_timeout(600)
        text = row.inner_text().replace('\n', ' | ')
        pics = row.locator('.mine__pic img').count()
        return text, pics
    def set_status(print_id, status):
        page.goto(BASE + '#/impresiones'); page.wait_for_timeout(1200)
        x = [y for y in coll('prints') if y['id'] == print_id][0]
        page.get_by_role('textbox', name=re.compile('Buscar')).fill(x['title'])
        page.wait_for_timeout(600)
        try:
            page.locator('tr').filter(has_text=x['title']).filter(has_text=x['status']).first.click(timeout=8000)
        except Exception:
            page.screenshot(path=f'{OUT}/debug-impresiones.png'); raise
        d = dialog(page)
        # A single print shows its order next to the status; a part, only the piece it belongs to
        if x.get('projectId'):
            d.get_by_text(re.compile('Parte de')).wait_for()
            assert d.locator('.editor__order').count() == 0 and d.get_by_text(re.compile('para P-')).count() == 0
        else:
            assert f"{sale['id']}|{x['saleLine']}" in [y.input_value() for y in d.locator('.editor__order input').all()]
            d.locator('.editor__order').get_by_text(re.compile('P-')).wait_for()
        d.locator('.editor__status').click()
        page.locator('.v-overlay--active .v-list-item').filter(has_text=re.compile(f'^{status}$')).first.click()
        page.wait_for_timeout(300)
        d.get_by_role('button', name='Guardar', exact=True).click()
        page.wait_for_timeout(2500)
        assert [y for y in coll('prints') if y['id'] == print_id][0]['status'] == status

    text, pics = laura_order()
    print('Laura, accepted:', text, '| photos', pics)
    assert 'Aceptado' in text and pics >= 1, (text, pics)
    set_status(work[0]['id'], 'En curso')
    text, _ = laura_order()
    print('Laura, printing:', text)
    assert 'En preparación' in text and f'{units_stock} de {units_total}' in text and 'listas' in text.lower(), text
    for x in work:
        set_status(x['id'], 'OK')
    text, _ = laura_order()
    print('Laura, printed:', text)
    assert 'En preparación' in text and f'{units_total} de {units_total}' in text, text
    fpage.screenshot(path=f'{OUT}/214a-tus-pedidos-preparacion.png')

    page.goto(BASE + '#/ventas'); page.wait_for_timeout(1500)
    vrow = page.locator('.row').filter(has_text='Laura').first
    assert f'Listas {units_total}/{units_total}' in vrow.inner_text(), vrow.inner_text()
    vrow.get_by_role('button', name='Empezar montaje').click()
    page.wait_for_timeout(2500)
    text, _ = laura_order()
    print('Laura, assembling:', text)
    assert 'En montaje' in text, text
    page.locator('.row').filter(has_text='Laura').first.get_by_role('button', name='Terminar montaje').click()
    page.wait_for_timeout(2500)
    assert [x for x in coll('sales') if x['id'] == sale['id']][0]['status'] == 'Lista'
    text, _ = laura_order()
    print('Laura, assembled:', text)
    assert 'Listo para entregar' in text, text
    assert not fapi, fapi
    fctx.close()

    page.locator('.row').filter(has_text='Laura').first.click()
    sd = dialog(page)
    sd.get_by_text('Venta del pedido').wait_for()
    sd.locator('.line-work').first.wait_for()
    assert sd.locator('.line-work').count() == len(sale['lines']), sd.locator('.order-work').inner_text()
    print('sale work:', sd.locator('.order-work').inner_text().replace('\n', ' | '))
    assert sd.get_by_role('button', name='Añadir línea').count() == 0 and sd.get_by_role('button', name='Repetir').count() == 0
    assert not sd.get_by_label('Cliente').is_editable() and not sd.get_by_label('Cobro').is_editable() and not sd.get_by_label('Descuento').is_editable()
    sale = [x for x in coll('sales') if x['id'] == sale['id']][0]
    assert sd.locator('.fixed-line').count() == len(sale['lines'])
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/212-venta-del-pedido.png')
    sd.get_by_role('button', name='Entregada', exact=True).click()
    sd.get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    sale2 = [s for s in coll('sales') if s['id'] == sale['id']][0]
    assert sale2['status'] == 'Entregada' and sale2['lines'] == sale['lines'] and sale2['orderFee'] == sale['orderFee'], sale2
    print('order sale: delivery editable, lines and amounts kept')
    page.get_by_role('tab', name='Ventas').click()
    page.wait_for_timeout(400)
    figs = page.locator('.figures').inner_text().replace('\n', ' | ')
    print('figures:', figs)
    assert 'Beneficio a futuro' in figs
    try:
        page.locator('.row').first.locator('.collage img').first.wait_for(timeout=10000)
    except Exception:
        page.screenshot(path=f'{OUT}/debug-collage.png')
        print('row html:', page.locator('.row').first.inner_html()[:1500])
        raise
    print('sale row pictures:', page.locator('.row').first.locator('.collage__cell').count())
    page.screenshot(path=f'{OUT}/213-ventas.png')

    # 10b. Laura follows her orders in the shop; a second one is rejected with a reason, then deleted
    cctx, cpage, api = customer_page(browser, 390, 844, 'laura-orders')
    cpage.goto(BASE + '#/tienda/' + code_laura)
    cpage.get_by_text('Hola, Laura').wait_for(timeout=20000)
    assert cpage.get_by_text('Usar otro código').count() == 0
    cpage.get_by_role('button', name='Tus pedidos').click()
    mine = cpage.locator('.mine')
    mine.first.wait_for(timeout=15000)
    print('Laura, her orders:', mine.first.inner_text().replace('\n', ' | '))
    assert number in mine.first.inner_text() and 'Entregado' in mine.first.inner_text()
    cpage.get_by_role('button', name='Cerrar').click()
    cpage.locator('.card').filter(has_text='Ghostface').get_by_role('button', name=re.compile('^Añadir')).click()
    cpage.get_by_role('button', name=re.compile('Ver pedido')).click()
    cpage.get_by_role('button', name='Continuar').click()
    # Her phone is saved: the shop only learns its last two digits and the field can stay empty
    cpage.get_by_text('Vacío: se usa el teléfono guardado').wait_for(timeout=15000)
    assert cpage.get_by_label('Teléfono').get_attribute('placeholder') == 'Guardado, acabado en 33'
    assert cpage.get_by_role('button', name=re.compile('^Enviar pedido')).is_enabled()
    cpage.screenshot(path=f'{OUT}/217-telefono-guardado.png')
    cpage.get_by_role('button', name=re.compile('^Enviar pedido')).click()
    cpage.get_by_text('Pedido enviado').wait_for(timeout=15000)
    number2 = cpage.locator('.sent__number').inner_text()
    assert [o for o in coll('orders') if o['number'] == number2][0]['phone'] == '600 11 22 33'
    print('order with the saved phone:', number2)
    cpage.get_by_role('button', name='Seguir viendo piezas').click()

    page.goto(BASE + '#/ventas?filtro=pedidos')
    page.wait_for_timeout(2500)
    page.reload(); page.wait_for_timeout(2500)
    page.locator('.row').filter(has_text=number2).wait_for(timeout=20000)
    page.locator('.row').filter(has_text=number2).get_by_role('button', name=re.compile('^Rechazar el pedido')).click()
    d = dialog(page)
    d.get_by_label('Motivo para el cliente (opcional)').fill('Sin filamento de ese color hasta enero.')
    page.screenshot(path=f'{OUT}/214-rechazo-motivo.png')
    d.get_by_role('button', name='Rechazar pedido').click()
    d.get_by_text('Motivo visible en la tienda').wait_for()
    href = d.get_by_role('link', name='Avisar por WhatsApp').get_attribute('href')
    assert 'wa.me/34600112233?text=' in href and 'enero' in href, href
    page.screenshot(path=f'{OUT}/215-pedido-rechazado.png')
    page.wait_for_timeout(2500)
    rejected = [o for o in coll('orders') if o['number'] == number2][0]
    assert rejected['status'] == 'Rechazado' and rejected['reply'] == 'Sin filamento de ese color hasta enero.', rejected

    cpage.get_by_role('button', name='Tus pedidos').click()
    cpage.locator('.mine').filter(has_text=number2).wait_for(timeout=15000)
    row2 = cpage.locator('.mine').filter(has_text=number2)
    print('Laura sees the rejection:', row2.inner_text().replace('\n', ' | '))
    assert 'Rechazado' in row2.inner_text() and 'enero' in row2.inner_text()
    cpage.wait_for_timeout(300)
    cpage.screenshot(path=f'{OUT}/216-tus-pedidos-movil.png')
    cpage.get_by_role('button', name='Cerrar').click()

    d.get_by_role('button', name='Eliminar pedido').click()
    d.get_by_role('button', name='Confirmar eliminación').click()
    page.wait_for_timeout(2500)
    assert not [o for o in coll('orders') if o['number'] == number2], 'order not deleted'
    cpage.get_by_role('button', name='Tus pedidos').click()
    cpage.locator('.mine').first.wait_for(timeout=15000)
    cpage.wait_for_timeout(500)
    assert cpage.locator('.mine').filter(has_text=number2).count() == 0 and cpage.locator('.mine').count() == 1
    print('deleted order gone from the shop list')
    assert not api, api
    cctx.close()

    # 10c. Busto «No disponible», Ghostface withdrawn after being ordered; search in the shop
    page.goto(BASE + '#/galeria')
    page.locator('.card').filter(has_text='Busto Spider-Man').click()
    d = dialog(page)
    d.get_by_label('No disponible por ahora').check()
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(1500)
    page.locator('.card').filter(has_text='Ghostface').click()
    d = dialog(page)
    d.get_by_label('Publicar en la tienda').uncheck()
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(1500)
    assert 'No disponible' in page.locator('.card').filter(has_text='Busto Spider-Man').inner_text()
    page.get_by_role('button', name=re.compile('^Publicar tienda')).click()
    page.get_by_text(re.compile('^Tienda publicada')).wait_for(timeout=30000)
    page.wait_for_timeout(3000)
    busto_id = [c for c in data('gallery') if c['title'] == 'Busto Spider-Man'][0]['id']
    ghost = [c for c in data('gallery') if 'Ghostface' in c['title']][0]
    assert busto_id not in data('settings')['shop']['snapshot']['items'], 'unavailable piece still orderable'
    pub = {k for k in gh.files('impresiones-3d') if k.startswith('public/tienda/f/')}
    print('photo files after withdrawing Ghostface:', len(pub))

    cctx, cpage, api = customer_page(browser, 390, 844, 'laura-off')
    cpage.goto(BASE + '#/tienda/' + code_laura)
    cpage.get_by_text('Hola, Laura').wait_for(timeout=20000)
    titles = cpage.locator('.card__title').all_inner_texts()
    assert not any('Ghostface' in t for t in titles), titles
    off = cpage.locator('.card').filter(has_text='Busto Spider-Man')
    assert 'card--off' in off.get_attribute('class') and 'No disponible' in off.inner_text()
    assert off.locator('.price').count() == 0 and off.get_by_role('button', name=re.compile('^Añadir')).count() == 0
    cpage.wait_for_timeout(1500)
    gray = off.locator('.card__picture').evaluate("e => [...e.children].filter((c) => !c.classList.contains('pill')).map((c) => c.tagName + ' ' + c.className + ': ' + getComputedStyle(c).filter).join(' | ')")
    print('unavailable picture:', gray)
    assert 'grayscale' in gray, (gray, off.locator('.card__picture').inner_html()[:600])
    cpage.wait_for_timeout(500)
    cpage.screenshot(path=f'{OUT}/217-no-disponible-movil.png', full_page=True)
    off.locator('.card__picture').click()
    cpage.locator('.detail').get_by_text('No disponible').wait_for()
    assert cpage.get_by_role('button', name=re.compile('^Añadir al pedido')).count() == 0
    cpage.get_by_role('button', name='Cerrar').first.click()
    cpage.wait_for_timeout(400)
    assert cpage.get_by_label('Buscar piezas').count() == 0  # a single piece: no search box
    # «Tus pedidos» keeps the photo of the withdrawn Ghostface
    cpage.get_by_role('button', name='Tus pedidos').click()
    item = cpage.locator('.mine').filter(has_text=number).locator('.mine__item').filter(has_text='Ghostface')
    item.wait_for(timeout=15000)
    cpage.wait_for_function("[...document.querySelectorAll('.mine__item')].some(e => e.textContent.includes('Ghostface') && e.querySelector('img[src^=\"blob:\"]'))", timeout=15000)
    print('withdrawn piece in «Tus pedidos» with its photo:', item.inner_text())
    cpage.wait_for_timeout(300)
    cpage.screenshot(path=f'{OUT}/219-tus-pedidos-retirada.png')
    assert not api, api
    cctx.close()
    page.goto(BASE + '#/ventas'); page.wait_for_timeout(1500)

    # 10d. Commission by code: a quote outside the catalogue, only for Laura; a request answered with it
    page.goto(BASE + '#/presupuestos?vista=calcular'); page.wait_for_timeout(1500)
    page.get_by_role('combobox', name=re.compile('Impresión correcta')).click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Soporte mando PS5').first.click()
    page.wait_for_timeout(1200)
    page.get_by_role('button', name='Guardar presupuesto').click()
    page.get_by_text('Presupuesto guardado').wait_for()
    page.wait_for_timeout(800)
    row = page.locator('.saved').filter(has_text='Soporte mando').first
    row.get_by_role('button', name='Encargo por código').click()
    d = dialog(page)
    d.get_by_role('combobox', name='Solo para').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Laura').first.click()
    page.wait_for_timeout(300)
    d.get_by_role('button', name='Crear código').click()
    d.locator('.code').wait_for(timeout=10000)
    pcode = d.locator('.code').inner_text().strip()
    plink = d.get_by_label('Enlace', exact=True).input_value()
    print('commission:', pcode, plink)
    assert re.fullmatch(r'[A-Z0-9]{4}-[A-Z0-9]{4}', pcode) and plink.endswith('/tienda/#encargo-' + pcode), (pcode, plink)
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/220-encargo-codigo.png')
    page.keyboard.press('Escape'); page.wait_for_timeout(500)
    assert 'Encargo por código ' + pcode in page.locator('.saved').filter(has_text='Soporte mando').first.inner_text()
    raw = ''
    for _ in range(45):
        raw = gh.files('impresiones-3d').get('public/tienda/catalogo.json', '')
        if '"privates"' in raw: break
        page.wait_for_timeout(1000)
    else:
        raise AssertionError('the commission did not go online by itself')
    assert pcode.replace('-', '') not in raw and 'Soporte mando' not in raw
    pcard = [g for g in data('gallery') if g.get('privateCode') == pcode.replace('-', '')][0]
    laura_id = [c for c in coll('customers') if c['name'] == 'Laura Gómez'][0]['id']
    assert not pcard['published'] and pcard['privateFor'] == laura_id and pcard['id'] in data('settings')['shop']['snapshot']['items'], pcard
    print('commission online by itself, outside the catalogue')

    # Laura opens the link on a new phone: invitation first, then the piece
    cctx, cpage, api = customer_page(browser, 390, 844, 'laura-commission')
    cpage.goto(plink.replace('https://rgbarco99.github.io/impresiones-3d/', BASE))
    cpage.get_by_text('El encargo se abre después, con la tienda.').wait_for(timeout=15000)
    cpage.get_by_label('Código de invitación').fill(code_laura)
    cpage.get_by_role('button', name='Entrar').click()
    cpage.locator('.found').wait_for(timeout=20000)
    cpage.wait_for_timeout(800)
    found = cpage.locator('.found').inner_text().replace('\n', ' | ')
    print('Laura finds:', found)
    assert 'Soporte mando' in found and '€' in found
    cpage.screenshot(path=f'{OUT}/221-encargo-encontrado.png')
    cpage.get_by_role('button', name=re.compile('^Añadir al pedido')).click()
    assert not any('Soporte mando' in t for t in cpage.locator('.card__title').all_inner_texts()), 'commission shown in the catalogue'
    cpage.reload(); cpage.get_by_text('Hola, Laura').wait_for(timeout=20000)
    cpage.get_by_role('button', name=re.compile('Ver pedido')).click()  # the cart keeps it after a reload
    assert 'Soporte mando' in cpage.locator('.line').first.inner_text()
    cpage.get_by_role('button', name='Continuar').click()
    cpage.get_by_role('radio', name='Envío').click()
    cpage.get_by_text('Vacío: se usa la dirección guardada.').wait_for(timeout=15000)
    assert cpage.get_by_label('Dirección').get_attribute('placeholder') == 'Guardada'
    cpage.screenshot(path=f'{OUT}/222-direccion-guardada.png')
    cpage.get_by_role('button', name=re.compile('^Enviar pedido')).click()
    cpage.get_by_text('Pedido enviado').wait_for(timeout=15000)
    number3 = cpage.locator('.sent__number').inner_text()
    cpage.get_by_role('button', name='Seguir viendo piezas').click()
    stored = [o for o in coll('orders') if o['number'] == number3][0]
    assert stored['items'][0]['itemId'] == pcard['id'], stored
    assert stored['phone'] == '600 11 22 33' and stored['delivery'] == 'envio' and stored['address'] == 'Calle Mayor 1, Madrid', stored
    print('commission ordered:', number3)

    # A request: link and/or text
    cpage.get_by_role('button', name='Por encargo').click()
    cpage.get_by_role('tab', name='Solicitar pieza').click()
    assert cpage.get_by_role('button', name='Enviar solicitud').is_disabled()
    cpage.get_by_label('Enlace de la pieza').fill('no vale')
    cpage.get_by_text('No parece una dirección web.').wait_for()
    assert cpage.get_by_role('button', name='Enviar solicitud').is_disabled()
    cpage.get_by_label('Enlace de la pieza').fill('makerworld.com/es/models/525704')
    cpage.get_by_label('Descripción').fill('La planta piraña, en verde y rosa.')
    cpage.wait_for_timeout(300)
    cpage.screenshot(path=f'{OUT}/222-solicitud.png')
    cpage.get_by_role('button', name='Enviar solicitud').click()
    cpage.get_by_text(re.compile('^Solicitud enviada')).wait_for(timeout=15000)
    snum = cpage.locator('.sent__number').inner_text()
    cpage.locator('.v-overlay--active').get_by_role('button', name='Cerrar').first.click()
    req = [o for o in coll('orders') if o['number'] == snum][0]
    assert req['kind'] == 'request' and req['link'] == 'https://makerworld.com/es/models/525704' and req['comment'] == 'La planta piraña, en verde y rosa.' and req['total'] == 0, req
    print('request stored:', snum)

    # Pablo has the code but the commission is not for him
    pctx, ppage, papi = customer_page(browser, 1280, 860, 'pablo-commission')
    ppage.goto(BASE + '#/tienda/' + links['Pablo'].split('#')[1])
    ppage.get_by_text('Hola, Pablo').wait_for(timeout=20000)
    ppage.get_by_role('button', name='Por encargo').click()
    ppage.get_by_label('Código del encargo').fill('ZZZZ-ZZZZ')
    ppage.get_by_role('button', name='Buscar', exact=True).click()
    ppage.get_by_text(re.compile('^No hay ningún encargo con ese código')).wait_for()
    ppage.get_by_label('Código del encargo').fill(pcode.lower())
    ppage.get_by_role('button', name='Buscar', exact=True).click()
    ppage.locator('.found').wait_for(timeout=15000)
    ppage.get_by_role('button', name=re.compile('^Añadir al pedido')).click()
    ppage.get_by_role('button', name=re.compile('Ver pedido')).click()
    ppage.get_by_role('button', name='Continuar').click()
    ppage.get_by_label('Teléfono').fill('600 44 55 66')
    ppage.get_by_role('button', name=re.compile('^Enviar pedido')).click()
    try:
        ppage.get_by_text(re.compile('es un encargo para otra persona')).wait_for(timeout=15000)
    except Exception:
        ppage.screenshot(path=f'{OUT}/debug-pablo.png'); print('Pablo sees:', ppage.locator('.v-overlay--active').inner_text()[:500]); raise
    print('Pablo refused:', ppage.get_by_text(re.compile('es un encargo para otra persona')).inner_text())
    assert not papi, papi
    pctx.close()

    # The admin answers the request with the commission
    page.goto(BASE + '#/ventas?filtro=pedidos'); page.wait_for_timeout(2000)
    page.reload(); page.wait_for_timeout(2500)
    rrow = page.locator('.row').filter(has_text=snum)
    rrow.wait_for(timeout=20000)
    print('request row:', rrow.inner_text().replace('\n', ' | '))
    assert 'Solicitud: makerworld.com' in rrow.inner_text() and 'Nueva' in rrow.inner_text()
    rrow.get_by_role('button', name=re.compile('^Responder la solicitud')).click()
    d = dialog(page)
    d.get_by_label('Respuesta para el cliente').fill('Preparada en verde y rosa.')
    d.get_by_role('combobox', name=re.compile('Adjuntar un encargo')).click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text=pcode).first.click()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/223-responder-solicitud.png')
    d.get_by_role('button', name='Responder', exact=True).click()
    try:
        page.locator('.v-overlay--active .v-alert').filter(has_text=re.compile('Respondida')).wait_for(timeout=10000)
    except Exception:
        page.screenshot(path=f'{OUT}/debug-respondida.png'); raise
    page.wait_for_timeout(2500)
    req = [o for o in coll('orders') if o['number'] == snum][0]
    assert req['status'] == 'Aceptado' and req['answerCode'] == pcode.replace('-', '') and req['reply'] == 'Preparada en verde y rosa.', req
    page.keyboard.press('Escape'); page.wait_for_timeout(400)

    # Laura reads the answer and opens the commission from it
    cpage.get_by_role('button', name='Tus pedidos').click()
    mine = cpage.locator('.mine').filter(has_text=snum)
    mine.wait_for(timeout=15000)
    cpage.wait_for_timeout(500)
    print('Laura, request:', mine.inner_text().replace('\n', ' | '))
    assert 'Respondida' in mine.inner_text() and 'Preparada en verde y rosa.' in mine.inner_text() and 'makerworld.com' in mine.inner_text()
    cpage.screenshot(path=f'{OUT}/224-tus-pedidos-solicitud.png')
    mine.get_by_role('button', name='Ver el encargo').click()
    cpage.locator('.found').wait_for(timeout=15000)
    assert not api, api
    cctx.close()

    # 11. Withdrawing Pablo's invitation closes the shop to him after publishing
    page.get_by_role('tab', name=re.compile('^Clientes')).click()
    page.locator('.row').filter(has_text='Pablo').click()
    dialog(page).get_by_role('button', name='Retirar').click()
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(1500)
    page.goto(BASE + '#/galeria')
    page.get_by_role('button', name=re.compile('^Publicar tienda')).click()
    page.get_by_text(re.compile('^Tienda publicada')).wait_for(timeout=30000)
    page.wait_for_timeout(2500)
    cctx, cpage, api = customer_page(browser, 1280, 860, 'pablo-out')
    cpage.goto(BASE + '#/tienda/' + links['Pablo'].split('#')[1])
    cpage.get_by_text(re.compile('^No se encuentra esta invitación')).wait_for(timeout=15000)
    print('withdrawn invitation refused')
    cctx.close()

    # 12. An order for a piece in parts: a new piece of its own holds the order, its parts never do; deleting the order removes it
    page.goto(BASE + '#/ventas?filtro=pedidos'); page.wait_for_timeout(1500)
    page.locator('.row').filter(has_text=number3).first.click()
    dialog(page).get_by_role('button', name='Aceptar y crear la venta').click()
    toast = page.get_by_text(re.compile(r'^Pedido P-\w+ aceptado')).inner_text()
    page.wait_for_timeout(2500)
    o3 = [o for o in coll('orders') if o['number'] == number3][0]
    psale = [x for x in coll('sales') if x['id'] == o3['saleId']][0]
    made = [x for x in coll('projects') if x.get('saleId') == psale['id']]
    mparts = [x for x in coll('prints') if x.get('projectId') in {y['id'] for y in made}]
    print('piece order toast:', toast, '| pieces:', [(x['name'], x['units'], x.get('saleLine')) for x in made], '| parts:', len(mparts))
    assert len(made) == 1 and made[0]['id'] != pcard['projectId'] and psale.get('madePieces') == [made[0]['id']] and made[0]['saleLine'] == psale['lines'][0]['id'], (made, psale)
    assert mparts and all(x['status'] == 'Pendiente' and not x.get('saleId') and not x.get('saleLine') for x in mparts), mparts
    assert 'pieza' in toast, toast
    page.goto(BASE + '#/proyectos?pieza=' + made[0]['id'])
    focus = page.locator('.piece--focus'); focus.wait_for(timeout=10000)
    page.wait_for_timeout(600)
    print('new piece in Proyectos:', focus.locator('.piece__order').inner_text().replace('\n', ' | '), '|', focus.locator('.piece__surplus, .text-caption').first.inner_text() if made[0]['units'] > 1 else '')
    assert f'Para {number3}' in focus.locator('.piece__order').inner_text()
    if made[0]['units'] > 1: assert 'más de lo pedido' in focus.inner_text()
    focus.screenshot(path=f'{OUT}/225-pieza-nueva-para-pedido.png')
    page.goto(BASE + '#/ventas?filtro=pedidos'); page.wait_for_timeout(1500)
    page.locator('.row').filter(has_text=number3).first.click()
    d = dialog(page)
    d.get_by_role('button', name='Eliminar pedido').click()
    d.get_by_role('button', name='Confirmar eliminación').click()
    page.wait_for_timeout(2500)
    assert not [x for x in coll('projects') if x['id'] == made[0]['id']] and not [x for x in coll('prints') if x.get('projectId') == made[0]['id']]
    assert not [x for x in coll('sales') if x['id'] == psale['id']]
    print('deleting the order took its new piece and parts away')
    browser.close()
finally:
    inbox.terminate()
    contents.shutdown()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e and 'ERR_FAILED' not in e and '409 (Conflict)' not in e and not ('pablo-commission' in e and '403' in e)] or 'none')  # Pablo's refused order answers 403
