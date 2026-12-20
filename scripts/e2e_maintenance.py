"""Mantenimiento, alerts, counter adjustment, templates, amortization card, scenario comparison and shop links."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])

ROOT = DATA_ROOT
import base64 as _b64
BLANK_PNG = _b64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=')
seed = {f'data/{p.name}': p.read_text(encoding='utf-8') for p in (ROOT / 'data').glob('*.json')}
seed.update({f'photos/{p.name}': p.read_bytes() for p in (ROOT / 'photos').glob('*')})
seed['README.md'] = '# data'
gh.heads['impresiones-3d-data'] = gh._new_commit(seed, None)

def undo_real_orders():
    """The tests were written before real shop orders made work for customers: leave the pieces as they were
    (no pieces or prints made for a sale, no piece holding an order), keeping the sales and orders themselves."""
    sales_file = json.loads(seed['data/sales.json'])
    sales = sales_file['items']
    prints = json.loads(seed['data/prints.json'])
    projects = json.loads(seed['data/projects.json'])
    made_units, made_pieces, linked = {}, set(), set()
    for sale in sales:
        for item in sale.get('madeToOrder') or []:  # before 14/12/2026
            made_units[item['projectId']] = made_units.get(item['projectId'], 0) + item['units']
        made_pieces.update(sale.get('madePieces') or [])
        linked.update(sale.get('linkedPrints') or [])
    projects['items'] = [x for x in projects['items'] if x['id'] not in made_pieces]
    prints['items'] = [x for x in prints['items'] if x.get('projectId') not in made_pieces and (not x.get('saleId') or x.get('projectId') or x['id'] in linked)]
    for x in prints['items'] + projects['items']:
        x.pop('saleId', None); x.pop('saleLine', None)
    for project in projects['items']:
        if project['id'] in made_units: project['units'] = max(1, project['units'] - made_units[project['id']])
    # Done once: a second call finds nothing to undo
    for sale in sales:
        for key in ('madeToOrder', 'linkedPrints', 'madePieces'): sale.pop(key, None)
        for line in sale['lines']: line.pop('fromStock', None)
    seed['data/sales.json'] = json.dumps(sales_file, indent=2, ensure_ascii=False)
    seed['data/prints.json'] = json.dumps(prints, indent=2, ensure_ascii=False)
    seed['data/projects.json'] = json.dumps(projects, indent=2, ensure_ascii=False)
    gh.heads['impresiones-3d-data'] = gh._new_commit(seed, None)

def use_gallery_fixture():
    """The cards the tests were written against (Rubén later moved the Busto card to his piece in parts), with
    their links to quotes that still exist."""
    cards = json.loads(fixture('gallery-e2e.json').read_text(encoding='utf-8'))
    quotes = {q['id'] for q in json.loads(seed['data/quotes.json'])['items']}
    for card in cards['items']:
        if card.get('quoteId') not in quotes: card.pop('quoteId', None)
    seed['data/gallery.json'] = json.dumps(cards, indent=2, ensure_ascii=False)
    gh.heads['impresiones-3d-data'] = gh._new_commit(seed, None)

def reset_shop_data(keep_cards=False):
    """Start from the real data but with no shop yet: no quotes, customers, sales, orders or codes, and no
    cards (or the real ones as unpublished drafts with keep_cards)."""
    undo_real_orders()  # their sales go now
    for name in ('gallery', 'quotes', 'customers', 'sales', 'orders', 'discounts'):
        seed[f'data/{name}.json'] = json.dumps({'schemaVersion': 1, 'items': []}, indent=2)
    if keep_cards:
        # The cards the shop tests were written against (Rubén later removed some from the real data)
        oCards = fixture('gallery-e2e.json')
        cards = json.loads((oCards if oCards.exists() else ROOT / 'data' / 'gallery.json').read_text(encoding='utf-8'))
        for card in cards['items']:
            card['published'] = False
            for key in ('publishedHash', 'publishedAt', 'quoteId', 'privateCode', 'privateFor', 'unavailable'):
                card.pop(key, None)
        seed['data/gallery.json'] = json.dumps(cards, indent=2, ensure_ascii=False)
    settings = json.loads(seed['data/settings.json'])
    settings.pop('shop', None)
    settings.pop('pricing', None)  # default price rules, which the expected figures use
    seed['data/settings.json'] = json.dumps(settings, indent=2, ensure_ascii=False)
    gh.heads['impresiones-3d-data'] = gh._new_commit(seed, None)

def data(name):
    raw = gh.files('impresiones-3d-data')[f'data/{name}.json']
    return json.loads(raw) if name == 'settings' else json.loads(raw)['items']

def context(browser, w, h, scheme='dark'):
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if w < 600 else 1,
                              service_workers='block', locale='es-ES', color_scheme=scheme)
    ctx.route('https://api.github.com/**', github_route)
    ctx.route(re.compile(r'https://[^/]*(makerworld|bblmw)\.com/.*'), lambda r: r.fulfill(status=200, content_type='image/png', body=BLANK_PNG))  # never reach MakerWorld from tests
    ctx.route(re.compile(r'.*/config/auth\.json.*'), auth_route)
    ctx.route('https://www.amazon.es/**', lambda r: r.fulfill(status=200, body='<html>shop</html>', content_type='text/html'))
    return ctx

def dialog(page):
    return page.locator('.v-overlay--active .v-card').last

def show_parts(d):
    """The parts of a piece come folded in its editor: unfolds them and waits for the list."""
    oToggle = d.locator('.parts-toggle')
    oToggle.wait_for(timeout=20000)
    if oToggle.get_attribute('aria-expanded') != 'true':
        oToggle.click()
    d.locator('.part').first.wait_for(timeout=10000)

def login(page, first):
    page.goto(BASE)
    if first:
        page.get_by_text('Configuración inicial').wait_for()
        page.get_by_label('Contraseña de la app (mín. 12)').fill('contraseña-de-prueba-1')
        page.get_by_label('Repetir contraseña').fill('contraseña-de-prueba-1')
        page.get_by_label('Token de GitHub').fill('github_pat_TEST')
        page.get_by_role('button', name='Configurar').click()
    else:
        page.get_by_text('Acceso con contraseña').wait_for()
        page.get_by_label('Contraseña', exact=True).fill('contraseña-de-prueba-1')
        page.get_by_role('button', name='Entrar').click()
    page.get_by_text('Parámetros vigentes').wait_for(timeout=20000)

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1887, 937)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. Inicio: maintenance alert and amortization card
    page.get_by_text('Mantenimiento vencido: Lubricar varillas roscadas (eje Z)').wait_for()
    page.get_by_text('Amortización de la impresora').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/50-inicio.png')
    print('inicio: overdue maintenance alert and amortization card shown')

    # 2. Mantenimiento
    page.get_by_text('Mantenimiento vencido: Lubricar varillas roscadas (eje Z)').click()
    page.wait_for_url(re.compile(r'.*#/mantenimiento'))
    page.get_by_text('Lubricar varillas roscadas (eje Z)').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/51-mantenimiento.png')

    # 3. Counter adjustment
    page.get_by_role('button', name='Ajustar al contador de la impresora').click()
    registered = None
    dialog(page).get_by_label('Horas que marca la impresora').fill('120')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    offset = data('settings').get('printerHoursOffset')
    assert offset and 30 < offset < 40, offset
    print(f'counter: printer at 120 h -> adjustment {offset} h saved in settings')

    # 4. Register the overdue task as done
    page.locator('.task').filter(has_text='Lubricar varillas roscadas').get_by_role('button', name='Hecha').click()
    dialog(page).get_by_label('Coste (€)').fill('3')
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/52-registrar.png')
    dialog(page).get_by_role('button', name='Registrar').click()
    page.wait_for_timeout(2500)
    task = [x for x in data('maintenance') if 'varillas' in x['task']][0]
    assert len(task['log']) == 2 and task['log'][-1]['cost'] == 3 and abs(task['log'][-1]['printerHours'] - 120) < 0.2, task['log']
    assert page.locator('.task').filter(has_text='Lubricar varillas roscadas').get_by_text('Al día').count() == 1
    print('register: log with 120 h and 3 € saved; task now Al día')

    # 5. Recommended X2D tasks (the Z one already exists)
    page.get_by_role('button', name='Tareas recomendadas X2D').click()
    dialog(page).get_by_text('Ya existe una parecida').wait_for()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/53-recomendadas.png')
    n_before = len(data('maintenance'))
    dialog(page).get_by_role('button', name=re.compile(r'^Añadir \d')).click()
    page.wait_for_timeout(2500)
    tasks = data('maintenance')
    assert len(tasks) == n_before + 5, len(tasks)
    print(f'templates: {len(tasks) - n_before} tasks added, the Z axis one left out')
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/54-mantenimiento-lista.png', full_page=True)

    # 6. Task editor: guide rendered, new task with hours and last time
    page.locator('.task').filter(has_text='Lubricar varillas roscadas').locator('.task__name').click()
    dialog(page).get_by_role('link', name=re.compile('Lead screws lubrication')).wait_for()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/55-tarea-editor.png')
    dialog(page).get_by_role('button', name='Cancelar').click()
    page.wait_for_timeout(300)
    page.get_by_role('button', name='Nueva tarea').click()
    dialog(page).get_by_placeholder('Nombre de la tarea').fill('Cambiar la boquilla')
    dialog(page).get_by_label('Cada (horas de impresión)').fill('200')
    dialog(page).get_by_label('Hecha por última vez', exact=True).fill('2026-11-01')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    nozzle = [x for x in data('maintenance') if x['task'] == 'Cambiar la boquilla'][0]
    assert nozzle['everyHours'] == 200 and nozzle['log'][0]['date'] == '2026-11-01', nozzle
    print('new task: every 200 h, last done 01/11/26')

    # 7. Shop link
    page.goto(BASE + '#/compras')
    page.locator('.shop-row').filter(has_text='Masilla Vallejo').locator('.shop-row__name').click()
    dialog(page).get_by_label('Enlace del artículo').fill('https://www.amazon.es/dp/B000TEST')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    assert [x for x in data('shopping') if x['item'] == 'Masilla Vallejo'][0]['link'] == 'https://www.amazon.es/dp/B000TEST'
    with ctx.expect_page(timeout=5000) as popup:
        page.locator('.shop-row').filter(has_text='Masilla Vallejo').get_by_role('button', name=re.compile('amazon.es')).click()
    assert 'amazon.es' in popup.value.url
    popup.value.close()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/56-compras-enlace.png')
    print('compras: link saved, shown as "amazon.es" and opens in a new tab')

    # 8. Scenario comparison in a print
    page.goto(BASE + '#/impresiones')
    page.get_by_text('Busto Spider-Man').first.click()
    dialog(page).get_by_role('button', name='Comparar escenarios de amortización').click()
    dialog(page).get_by_text('500 h', exact=True).wait_for()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/57-comparar-escenarios.png')
    print('print editor: scenarios compared')
    ctx.close()

    phone = context(browser, 390, 844)
    pg = phone.new_page(); watch(pg, 'phone')
    login(pg, False)
    pg.goto(BASE + '#/mantenimiento')
    pg.get_by_text('Lubricar varillas roscadas (eje Z)').wait_for()
    pg.wait_for_timeout(500)
    pg.screenshot(path=f'{OUT}/58-mantenimiento-movil.png')
    pg.goto(BASE + '#/')
    pg.get_by_text('Amortización de la impresora').wait_for()
    pg.get_by_text('Amortización de la impresora').scroll_into_view_if_needed()
    pg.wait_for_timeout(400)
    pg.screenshot(path=f'{OUT}/59-inicio-movil.png')
    browser.close()

print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
