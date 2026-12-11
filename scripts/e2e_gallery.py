"""Galería: card from a print, photo upload, publish to the public app repo (no costs),
public page without sign-in, share page, take down."""
import json, re, sys
OUT = sys.argv[1]
sys.argv = ['x', OUT]
exec(open('/home/claude/scripts/e2e_maintenance.py').read().split("\nwith sync_playwright() as p:")[0])
PHOTO = '/home/claude/scripts/fixtures/foto-pieza.png'
# Start without the gallery cards of the real data
seed.pop('data/gallery.json', None)
gh.heads['impresiones-3d-data'] = gh._new_commit(seed, None)

def app_files():
    return {k: v for k, v in gh.files('impresiones-3d').items() if k.startswith('public/galeria/')}

def gallery_route(route):
    path = 'public/galeria/' + route.request.url.split('/galeria/', 1)[1].split('?')[0]
    content = gh.files('impresiones-3d').get(path)
    if content is None:
        return route.fulfill(status=404, body='not found')
    ctype = 'application/json' if path.endswith('.json') else 'image/webp' if path.endswith('.webp') else 'image/jpeg' if path.endswith('.jpg') else 'text/html'
    route.fulfill(status=200, body=content, headers={'Content-Type': ctype})

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    ctx.route(re.compile(r'.*/impresiones-3d/galeria/.*'), gallery_route)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. From Impresiones: create a card for an OK print
    page.goto(BASE + '#/impresiones')
    row = page.locator('tr').filter(has_text='Busto Spider-Man').first
    row.hover()
    row.get_by_role('button', name='Crear ficha de galería').click()
    dialog(page).get_by_text('Nueva ficha de galería').wait_for()
    assert dialog(page).get_by_placeholder('Título de la ficha').input_value() == 'Busto Spider-Man'
    dialog(page).get_by_label('Descripción').fill('Busto pintado a mano después de imprimir.')
    with page.expect_file_chooser() as fc:
        dialog(page).get_by_text('Subir o arrastrar fotos').click()
    fc.value.set_files(PHOTO)
    page.wait_for_timeout(1200)
    dialog(page).get_by_label('Diseño de').fill('Autor de prueba')
    dialog(page).get_by_role('combobox', name='Licencia').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text=re.compile(r'^CC BY-NC 4\.0$')).first.click()
    dialog(page).get_by_label('Publicar en la galería').check()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/80-ficha-editor.png')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    entry = [x for x in data('gallery')][0]
    assert entry['published'] and len(entry['photos']) >= 1 and entry['commercialUse'] is False, entry
    print(f"card saved: {entry['title']}, {len(entry['photos'])} photos, commercialUse={entry['commercialUse']}, license={entry.get('license')}")

    # 2. Galería: pending change, publish
    page.wait_for_url(re.compile(r'.*#/galeria'))
    page.get_by_text('Cambios sin publicar').first.wait_for()
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/81-galeria-privada.png')
    page.get_by_role('button', name=re.compile(r'^Publicar')).click()
    page.get_by_text(re.compile(r'^Publicado:')).wait_for(timeout=20000)
    page.wait_for_timeout(2500)
    files = app_files()
    gal = json.loads(files['public/galeria/galeria.json'])
    card = gal['entries'][0]
    print('public files:', sorted(k.replace('public/galeria/', '') for k in files))
    print('public card:', json.dumps(card, ensure_ascii=False))
    assert not re.search(r'cost|price|commercial|notes|€', files['public/galeria/galeria.json'], re.I)
    assert f"public/galeria/{card['slug']}/index.html" in files and any(k.endswith('.og.jpg') for k in files)
    share_html = files[f"public/galeria/{card['slug']}/index.html"]
    assert 'og:image' in share_html and f"#/g/{card['slug']}" in share_html
    entry = data('gallery')[0]
    assert entry['slug'] == card['slug'] and entry.get('publishedHash'), entry
    page.get_by_text('Publicada', exact=True).first.wait_for()
    print('published: card online, status Publicada, slug', card['slug'])

    # 3. Impresiones row links to the card now
    page.goto(BASE + '#/impresiones')
    page.locator('tr').filter(has_text='Busto Spider-Man').first.get_by_role('button', name='Ver en la galería').wait_for()
    ctx.close()

    # 4. Public page, no sign-in, desktop and phone
    for (w, h, tag) in [(1440, 960, 'desk'), (390, 844, 'phone')]:
        pub = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if w < 600 else 1, service_workers='block', locale='es-ES', color_scheme='dark')
        pub.route(re.compile(r'.*/impresiones-3d/galeria/.*'), gallery_route)
        pub.route(re.compile(r'.*/config/auth\.json.*'), auth_route)
        pub.route('https://api.github.com/**', lambda r: (_ for _ in ()).throw(AssertionError('public page must not call the API')))
        pg = pub.new_page(); watch(pg, f'public-{tag}')
        pg.goto(BASE + '#/g')
        pg.get_by_text('Busto Spider-Man').first.wait_for(timeout=15000)
        pg.wait_for_timeout(700)
        pg.screenshot(path=f'{OUT}/82-publica-{tag}.png')
        pg.get_by_text('Busto Spider-Man').first.click()
        pg.locator('.detail').get_by_role('button', name='Compartir').wait_for()
        assert 'Autor de prueba' in pg.locator('.detail').inner_text()
        pg.wait_for_timeout(500)
        pg.screenshot(path=f'{OUT}/83-publica-ficha-{tag}.png')
        assert pg.locator('text=Iniciar sesión').count() == 0 and pg.locator('.v-navigation-drawer').count() == 0
        pub.close()
    print('public page: grid and card render without sign-in or API calls')

    # 5. Take it down
    ctx = context(browser, 1600, 1000)
    ctx.route(re.compile(r'.*/impresiones-3d/galeria/.*'), gallery_route)
    page = ctx.new_page(); watch(page, 'desk2')
    login(page, False)
    page.goto(BASE + '#/galeria')
    page.locator('.card').first.click()
    dialog(page).get_by_label('Publicar en la galería').uncheck()
    dialog(page).get_by_role('button', name='Guardar').click()
    page.get_by_text('Se retira al publicar').wait_for()
    page.get_by_role('button', name=re.compile(r'^Publicar')).click()
    page.get_by_text(re.compile(r'^Publicado:')).wait_for(timeout=20000)
    page.wait_for_timeout(2500)
    files = app_files()
    gal = json.loads(files['public/galeria/galeria.json'])
    assert gal['entries'] == [] and not any('/fotos/' in k for k in files) and not any(k.count('/') == 3 and k.endswith('index.html') for k in files), sorted(files)
    page.get_by_text('Borrador', exact=True).first.wait_for()
    print('take down: card and its photos removed from the public repo; status Borrador')
    browser.close()

print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
