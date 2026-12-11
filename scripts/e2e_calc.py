"""Calculadora v2: real cost of a piece, prices per tier, quote saved as a draft (double click included),
editing a quote with a typed price, publishing tier price lists, share menu, public price list without
sign-in, sliced .3mf estimate with licence warning, typed values, pricing rules, print editor link, phone."""
import json, re, sys
OUT = sys.argv[1]
sys.argv = ['x', OUT]
exec(open('/home/claude/scripts/e2e_maintenance.py').read().split("\nwith sync_playwright() as p:")[0])
PIRANHA = '/home/claude/inspect/piranha.3mf'

def gallery_route(route):
    path = 'public/galeria/' + route.request.url.split('/galeria/', 1)[1].split('?')[0]
    content = gh.files('impresiones-3d').get(path)
    if content is None:
        return route.fulfill(status=404, body='not found')
    ctype = 'application/json' if path.endswith('.json') else 'image/webp' if path.endswith('.webp') else 'image/jpeg' if path.endswith('.jpg') else 'text/html'
    route.fulfill(status=200, body=content, headers={'Content-Type': ctype})

def quotes():
    try: return data('quotes')
    except KeyError: return []

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    ctx.route(re.compile(r'.*/impresiones-3d/galeria/.*'), gallery_route)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. Piece in parts: real cost per piece, rows per tier
    page.goto(BASE + '#/calculadora')
    page.get_by_role('combobox', name='Impresión correcta o pieza por partes').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Soporte mando PS5 GTA VI').first.click()
    page.get_by_text('Coste real por unidad').wait_for()
    cost = page.locator('.cost__value').inner_text()
    rows = page.locator('div.circle:not(.circle--head)').all_inner_texts()
    print('PS5 stand cost per piece:', cost)
    for r in rows: print('  ', ' | '.join(x.strip() for x in r.split('\n') if x.strip()))
    assert cost.replace('\xa0', ' ') == '2,22 €', cost
    assert rows[1].startswith('T2 · Amigo'), rows[1]
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/100-calc-pieza.png')

    # 2. Save as draft: no dialog; a double click must not open or close anything nor save twice
    page.get_by_role('button', name='Guardar presupuesto').dblclick()
    page.get_by_text(re.compile(r'Borrador guardado')).wait_for()
    page.wait_for_timeout(700)
    assert page.locator('.v-overlay--active .v-dialog').count() == 0, 'a dialog opened'
    page.wait_for_timeout(2000)
    q = quotes()
    assert len(q) == 1 and q[0]['published'] is False and not q[0].get('prices'), q
    print(f"draft saved once: {q[0]['title']} · units {q[0]['units']} · published={q[0]['published']}")
    page.get_by_text('Borrador', exact=True).first.wait_for()
    page.screenshot(path=f'{OUT}/101-borrador.png')

    # 3. Open it from the snackbar, set 4 units, type the T2 price, mark it for publishing
    page.get_by_role('button', name='Abrir').click()
    dialog(page).get_by_role('spinbutton', name='Unidades').fill('4')
    dialog(page).get_by_label('Precio T2').fill('3')
    dialog(page).get_by_label('Publicar en las listas de precios').check()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/102-presupuesto.png')
    dialog(page).get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    q = quotes()[0]
    assert q['units'] == 4 and q['prices'] == {'friend': 3} and q['published'] is True, q
    print('quote edited: 4 units, T2 fixed at 3 €, marked for publishing')

    # 4. Publish: one price list per tier, share keys stored, no costs or private names online
    page.get_by_role('button', name=re.compile(r'^Publicar')).click()
    page.get_by_text(re.compile(r'^Publicado:')).wait_for(timeout=20000)
    page.wait_for_timeout(2500)
    rules = data('settings')['pricing']
    keys = {c['key']: c['shareKey'] for c in rules['circles']}
    assert all(re.fullmatch(r'[a-z0-9]{6}', k) for k in keys.values()), keys
    files = {k: v for k, v in gh.files('impresiones-3d').items() if k.startswith('public/galeria/precios/')}
    print('published files:', sorted(files))
    t2 = json.loads(files[f"public/galeria/precios/{keys['friend']}.json"])
    assert t2['tier'] == 'T2' and t2['items'][0]['price'] == 3, t2
    raw = ''.join(v if isinstance(v, str) else v.decode('utf-8', 'ignore') for v in files.values())
    for private in ['Amigo', 'Familia', 'fFilament', 'realCost', 'Cliente']:
        assert private not in raw, private
    assert '../../../#/g/precios/' in files[f"public/galeria/precios/{keys['friend']}/index.html"]
    assert quotes()[0].get('publishedHash')
    page.get_by_text('Publicado', exact=True).first.wait_for()
    print('T2 list:', t2['items'])

    # 5. Share menu: copies the T2 address
    page.get_by_role('button', name='Compartir precios').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='T2 · Amigo').click()
    page.get_by_text('Enlace de precios T2 copiado.').wait_for()
    url = page.evaluate('navigator.clipboard.readText()')
    assert url.endswith(f"/galeria/precios/{keys['friend']}/"), url
    print('copied:', url)
    page.screenshot(path=f'{OUT}/103-compartir.png')

    # 6. Rules: public tier name and margin
    page.get_by_role('button', name='Reglas de precio').click()
    amigo = dialog(page).locator('.circle').nth(1)
    amigo.get_by_label('Margen').fill('10')
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/104-reglas.png')
    dialog(page).get_by_role('button', name='Guardar reglas').click()
    page.wait_for_timeout(2500)
    rules = data('settings')['pricing']
    friend = [c for c in rules['circles'] if c['key'] == 'friend'][0]
    assert friend['marginPct'] == 10 and friend['shareKey'] == keys['friend'], friend
    print('rules saved: T2 margin 10 %, share key kept')
    page.goto(BASE + '#/ajustes')
    page.get_by_text('Precios de venta').wait_for()
    assert 'T2 · Amigo' in page.locator('.v-card').filter(has_text='Precios de venta').inner_text()

    # 7. Sliced .3mf from MakerWorld: estimate + licence warning
    page.goto(BASE + '#/calculadora')
    page.get_by_role('button', name='Fichero .3mf').click()
    with page.expect_file_chooser() as fc:
        page.get_by_text('Seleccionar o arrastrar un .3mf laminado').click()
    fc.value.set_files(PIRANHA)
    page.get_by_text('Coste estimado por unidad').wait_for(timeout=20000)
    page.get_by_text('No permite vender las impresiones del modelo').wait_for()
    print('file: estimate', page.locator('.cost__value').inner_text(), '| licence warning shown')

    # 8. Typed values
    page.get_by_role('button', name='A mano').click()
    page.get_by_role('spinbutton', name='Filamento').fill('100')
    page.get_by_role('spinbutton', name='Horas').fill('3')
    page.wait_for_timeout(300)
    print('manual: 100 g, 3 h ->', page.locator('.cost__value').inner_text())

    # 9. From the print editor
    page.goto(BASE + '#/impresiones')
    page.locator('tr').filter(has_text='Llavero Ghostface').first.click()
    dialog(page).get_by_role('button', name='Calcular precio de venta').click()
    page.wait_for_url(re.compile(r'.*#/calculadora.*'))
    page.get_by_text('Coste real por unidad').wait_for()
    print('print editor link -> calculator with', page.get_by_role('combobox', name='Impresión correcta o pieza por partes').input_value())
    ctx.close()

    # 10. Public price list, no sign-in, no API calls
    pub = browser.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block', locale='es-ES', color_scheme='dark')
    api_calls = []
    pub.route('https://api.github.com/**', lambda r: (api_calls.append(r.request.url), r.abort()))
    pub.route(re.compile(r'.*/impresiones-3d/galeria/.*'), gallery_route)
    page = pub.new_page(); watch(page, 'public')
    page.goto(BASE + f"#/g/precios/{keys['friend']}")
    page.locator('.piece').first.wait_for()
    text = page.locator('.public').inner_text()
    assert 'T2' in text and '3,00' in text and 'Amigo' not in text, text
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/105-precios-publicos.png')
    page.goto(BASE + '#/g/precios/noexiste')
    page.get_by_text('Esta lista de precios no existe').wait_for()
    assert not api_calls, api_calls
    print('public list ok:', ' | '.join(x for x in text.split('\n') if x.strip())[:160])
    pub.close()

    # 11. Phone
    ctx = context(browser, 390, 844)
    ctx.route(re.compile(r'.*/impresiones-3d/galeria/.*'), gallery_route)
    page = ctx.new_page(); watch(page, 'phone')
    login(page, False)
    page.goto(BASE + '#/calculadora')
    page.get_by_role('combobox', name='Impresión correcta o pieza por partes').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Soporte mando PS5 GTA VI').first.click()
    page.get_by_text('Coste real por unidad').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/106-calc-movil.png', full_page=True)
    page.goto(BASE + f"#/g/precios/{keys['friend']}")
    page.locator('.piece').first.wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/107-precios-movil.png')
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
