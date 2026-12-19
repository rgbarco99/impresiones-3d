"""Proyectos, grouping prints already done, photo preview/viewer, gallery link and Compras."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])

ROOT = DATA_ROOT
seed = {f'data/{p.name}': p.read_text(encoding='utf-8') for p in (ROOT / 'data').glob('*.json')}
seed.update({f'photos/{p.name}': p.read_bytes() for p in (ROOT / 'photos').glob('*')})
prints = json.loads(seed['data/prints.json'])['items']
busto = [x for x in prints if x['title'] == 'Busto Spider-Man'][0]
seed['data/gallery.json'] = json.dumps({'schemaVersion': 1, 'items': [{
    'id': 'g-busto', 'createdAt': '2026-12-10T00:00:00Z', 'updatedAt': '2026-12-10T00:00:00Z',
    'title': 'Busto Spider-Man', 'printId': busto['id'], 'photos': [], 'showPrintTime': True, 'published': True}]})
seed['README.md'] = '# data'
gh.heads['impresiones-3d-data'] = gh._new_commit(seed, None)
TEST_3MF = SCRIPTS / 'test-plates.3mf'

def data(name):
    return json.loads(gh.files('impresiones-3d-data')[f'data/{name}.json'])['items']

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

def context(browser, w, h, scheme='dark'):
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if w < 600 else 1,
                              service_workers='block', locale='es-ES', color_scheme=scheme)
    ctx.route('https://api.github.com/**', github_route)
    ctx.route(re.compile(r'.*/config/auth\.json.*'), auth_route)
    return ctx

def dialog(page):
    return page.locator('.v-overlay--active .v-card').last

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1887, 937)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. Photo: bigger on hover, alone in a viewer on click
    page.goto(BASE + '#/impresiones')
    # (MakerWorld covers cannot load here: use a part with a plate image from the repo)
    row = page.locator('tr').filter(has_text='Soporte mando PS5 GTA VI').first
    row.wait_for()
    row.get_by_role('button', name='Desplegar partes').click()
    thumb = page.locator('tr.part-row .thumb--zoom').first
    thumb.wait_for(timeout=10000)
    thumb.hover()
    page.locator('.thumb-preview').wait_for(timeout=5000); assert page.locator('.thumb-preview').count() == 1
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/30-foto-hover.png')
    thumb.click()
    page.locator('.lightbox__image').wait_for(timeout=5000)
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/31-foto-visor.png')
    assert page.locator('.v-overlay--active .editor').count() == 0, 'editor opened instead of the viewer'
    page.keyboard.press('Escape')
    page.wait_for_timeout(400)
    print('photo: preview on hover, viewer on click (editor not opened)')

    # 2. Gallery button only where there is an entry
    gallery_rows = page.locator('tr').filter(has=page.get_by_role('button', name='Ver en la galería'))
    assert gallery_rows.count() == 1 and 'Busto Spider-Man' in gallery_rows.first.inner_text()
    gallery_rows.first.get_by_role('button', name='Ver en la galería').click()
    page.wait_for_url(re.compile(r'.*#/galeria\?ficha=g-busto'))
    print('gallery: button on Busto Spider-Man only, goes to /galeria?ficha=g-busto')

    # 3. Group prints already done: name proposed, several at once
    page.goto(BASE + '#/impresiones')
    page.get_by_role('button', name='Por partes').click()
    page.get_by_text('Agrupar impresiones ya hechas').click()
    dialog(page).locator('.pick').filter(has_text=re.compile(r'^Llavero Ghostface\s*\d')).first.click()
    dialog(page).locator('.pick').filter(has_text='Llavero Ghostface (x4)').click()
    page.wait_for_timeout(300)
    assert dialog(page).get_by_label('Nombre de la pieza').input_value() == 'Llavero Ghostface'
    page.screenshot(path=f'{OUT}/32-agrupar.png')
    dialog(page).get_by_role('button', name='Agrupar 2').click()
    page.wait_for_timeout(2500)
    piece = [x for x in data('projects') if x['name'] == 'Llavero Ghostface']
    parts = sorted(x['title'] for x in data('prints') if piece and x.get('projectId') == piece[0]['id'])
    assert parts == ['Llavero Ghostface', 'Llavero Ghostface (x4)'], parts
    page.screenshot(path=f'{OUT}/33-agrupado.png')
    print('group: "Llavero Ghostface" proposed, 2 prints joined')

    # 4. Proyectos: new piece from a .3mf with spools proposed from the slice
    page.goto(BASE + '#/proyectos')
    page.get_by_role('button', name='Nueva por partes').click()
    dialog(page).get_by_placeholder('Nombre de la pieza').fill('Piranha Plant')
    with page.expect_file_chooser() as fc:
        dialog(page).get_by_role('button', name='Partes desde .3mf').click()
    fc.value.set_files(TEST_3MF)
    page.get_by_text('Placa 1 · Head Upper').wait_for(timeout=20000)
    for i in range(3, 18):
        tile = page.locator('.plate').filter(has_text=re.compile(rf'^Placa {i} '))
        if tile.count():
            tile.first.click()
    page.get_by_role('button', name='Añadir 2 partes').click()
    page.wait_for_timeout(2500)
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(800)
    piranha = [x for x in data('projects') if x['name'] == 'Piranha Plant'][0]
    assert len(piranha['plates']) == 2 and piranha['plates'][0]['filaments'][0]['colorHex'] == '#FF1776', piranha.get('plates')
    head = [x for x in data('prints') if x.get('projectId') == piranha['id'] and x['plateIndex'] == 1][0]
    spools = {x['id']: x['name'] for x in data('filaments')}
    assert head['usage'] and abs(head['usage'][0]['grams'] - 199.61) < 0.01, head['usage']
    print(f"proyectos: plates stored; Head Upper proposes {spools[head['usage'][0]['filamentId']]} {head['usage'][0]['grams']} g")

    page.get_by_text('Piranha Plant').first.wait_for()
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/34-proyectos.png')
    card = page.locator('.piece').filter(has_text='Piranha Plant')
    card.locator('.plate').filter(has_text='Head Upper').get_by_role('button', name='Empezar').click()
    page.wait_for_timeout(2000)
    head = [x for x in data('prints') if x['id'] == head['id']][0]
    assert head['status'] == 'En curso', head['status']
    card.locator('.plate').filter(has_text='Head Upper').get_by_role('button', name='Hecha').click()
    dialog(page).get_by_text('Resultado del corte').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/35-marcar-hecha.png')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    head = [x for x in data('prints') if x['id'] == head['id']][0]
    assert head['status'] == 'OK' and 'rates' in head, head
    page.screenshot(path=f'{OUT}/36-proyectos-tras-marcar.png')
    print('proyectos: plate started (En curso) and marked as printed (OK, rates frozen)')

    # 5. Compras
    page.goto(BASE + '#/compras')
    page.get_by_text('Masilla Vallejo').wait_for()
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/37-compras.png')
    row = page.locator('.shop-row').filter(has_text='Masilla Vallejo')
    row.get_by_role('checkbox').click()
    dialog(page).get_by_label('Coste real (€)').fill('6.4')
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/38-compra-editor.png')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    masilla = [x for x in data('shopping') if x['item'] == 'Masilla Vallejo'][0]
    assert masilla['bought'] and masilla['actualCost'] == 6.4 and masilla.get('purchaseDate'), masilla
    print('compras: ticking an item without cost opens the editor; saved as bought, 6,40 €, dated')
    page.get_by_role('button', name='Todos').click()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/39-compras-todos.png', full_page=False)
    ctx.close()

    # 6. Phone
    phone = context(browser, 390, 844)
    pg = phone.new_page(); watch(pg, 'phone')
    login(pg, False)
    pg.goto(BASE + '#/proyectos')
    pg.get_by_text('Piranha Plant').first.wait_for()
    pg.wait_for_timeout(800)
    pg.screenshot(path=f'{OUT}/40-proyectos-movil.png')
    pg.goto(BASE + '#/compras')
    pg.get_by_text('Purificador HEPA + carbón activo').wait_for()
    pg.wait_for_timeout(500)
    pg.screenshot(path=f'{OUT}/41-compras-movil.png')
    browser.close()

print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
