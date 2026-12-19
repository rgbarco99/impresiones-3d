"""Prints in parts, plate images from a .3mf, colours and the model link, on the fake GitHub."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e.py').read_text(encoding='utf-8').split("with sync_playwright() as p:")[0])

DATA = DATA_ROOT / 'data'
seed = {f'data/{p.name}': p.read_text(encoding='utf-8') for p in DATA.glob('*.json')}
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
    ctx.route('https://makerworld.com/**', lambda r: r.fulfill(status=200, body='<html>mw</html>', content_type='text/html'))
    return ctx

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1887, 937)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. Print in parts: one row, unfolds into its parts
    page.goto(BASE + '#/impresiones')
    page.get_by_text('Soporte mando PS5 GTA VI').first.wait_for()
    page.get_by_role('button', name='Desplegar partes').first.click()
    page.locator('tr.part-row').filter(has_text='Bases').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/20-partes-tabla.png')
    body = page.inner_text('body')
    assert '8,89' in body, 'piece total (6,70 + 2,19) not shown'
    assert '2,22' in body, 'cost per complete stand not shown'
    print('parts: PS5 stand is one row, 8,89 € total, 2,22 € per stand, unfolds into Bases and Logos')

    # 2. Piece editor
    page.get_by_text('Soporte mando PS5 GTA VI').first.click()
    page.get_by_text('Partes desde .3mf').wait_for()
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/21-partes-editor.png')

    # 3. Plate image for a part from a .3mf
    page.locator('.part').filter(has_text='Bases').click()
    page.get_by_text('Parte de «Soporte mando PS5 GTA VI»').wait_for()
    with page.expect_file_chooser() as fc:
        page.get_by_role('button', name='Placa del .3mf').last.click()
    fc.value.set_files(TEST_3MF)
    page.wait_for_timeout(1500); page.screenshot(path=f'{OUT}/22-debug.png'); page.get_by_text('Placa 7 · Leaf Parts 1').wait_for(timeout=20000)
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/22-placas.png')
    page.get_by_text('Placa 7 · Leaf Parts 1').click()
    page.get_by_text('Imagen guardada junto a los datos').wait_for(timeout=15000)
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/23-parte-con-placa.png')
    page.get_by_role('button', name='Guardar').last.click()
    page.wait_for_timeout(3000)
    bases = [x for x in data('prints') if x['title'] == 'Bases'][0]
    files = gh.files('impresiones-3d-data')
    assert bases['photo'].startswith('photos/') and bases['plateIndex'] == 7, bases
    assert bases['photo'] in files and isinstance(files[bases['photo']], bytes) and len(files[bases['photo']]) > 1000, 'image not committed'
    print(f"plate image: committed as {bases['photo']} ({len(files[bases['photo']])} bytes) with plateIndex 7")

    # 4. New piece with parts from a .3mf (2 plates)
    page.get_by_role('button', name='Cancelar').last.click()
    page.wait_for_timeout(400)
    page.get_by_role('button', name='Por partes').click()
    page.get_by_text('Nueva pieza por partes').click()
    page.locator('.v-overlay--active .v-card').last.get_by_placeholder('Nombre de la pieza').fill('Piranha Plant')
    with page.expect_file_chooser() as fc:
        page.get_by_role('button', name='Partes desde .3mf').click()
    fc.value.set_files(TEST_3MF)
    page.get_by_text('Placa 1 · Head Upper').wait_for(timeout=20000)
    # keep only plates 1 and 2
    for i in range(3, 18):
        tile = page.locator('.plate').filter(has_text=re.compile(rf'^Placa {i} '))
        if tile.count():
            tile.first.click()
    page.get_by_role('button', name='Añadir 2 partes').click()
    page.locator('.part').filter(has_text='Head Upper').wait_for(timeout=20000)
    page.wait_for_timeout(2500)
    page.screenshot(path=f'{OUT}/24-pieza-nueva.png')
    piranha = [x for x in data('projects') if x['name'] == 'Piranha Plant']
    parts = [x for x in data('prints') if piranha and x.get('projectId') == piranha[0]['id']]
    assert len(parts) == 2 and all(x['status'] == 'Pendiente' and x['photo'].startswith('photos/') for x in parts), parts
    assert sorted(x['minutes'] for x in parts) == sorted([round(21233 / 60), round(15099 / 60)]), [x['minutes'] for x in parts]
    print('new piece: 2 pending parts with plate images and predicted minutes')
    page.get_by_role('button', name='Guardar').last.click()
    page.wait_for_timeout(600)

    # 5. Model link opens; colours show swatches
    page.get_by_text('Pokéball 1:1').click()
    page.get_by_text('Modelo y notas').wait_for()
    with ctx.expect_page(timeout=5000) as oPopup:
        page.locator('.v-overlay--active .v-card').last.get_by_role('button', name='Abrir enlace').click()
    assert 'makerworld.com' in oPopup.value.url
    oPopup.value.close()
    page.locator('.v-overlay--active .v-card').last.get_by_label('Colores', exact=True).click()
    page.get_by_role('option').first.wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/25-colores.png')
    page.keyboard.press('Escape')
    print('model link: opens in a new tab')
    page.get_by_role('button', name='Cancelar').last.click()

    page.goto(BASE + '#/filamentos')
    page.get_by_text('Cargado en la impresora').wait_for()
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/26-filamentos.png')
    ctx.close()

    # 6. Second device: the plate image comes from the repo
    phone = context(browser, 390, 844)
    pg = phone.new_page(); watch(pg, 'phone')
    login(pg, False)
    pg.goto(BASE + '#/impresiones')
    pg.get_by_text('Soporte mando PS5 GTA VI').first.wait_for()
    pg.get_by_role('button', name='Desplegar partes').first.click()
    pg.wait_for_timeout(1200)
    pg.screenshot(path=f'{OUT}/27-partes-movil.png')
    loaded = pg.evaluate("Array.from(document.images).filter(i => i.src.startsWith('blob:') && i.complete && i.naturalWidth > 0).length")
    assert loaded >= 1, 'plate image not loaded on second device'
    print(f'second device: {loaded} repo images loaded')
    browser.close()

print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
