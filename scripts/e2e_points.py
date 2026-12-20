"""12/12 morning points: author and licence on the piece, ungroup or delete everything, units per order and
units for sale in the calculator, «Impresora» in the price, and no «Cambios sin publicar» for what follows by itself."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
undo_real_orders()  # pieces as they were before real orders made parts for customers
use_gallery_fixture()

def piece_card(page, name):
    page.goto(BASE + '#/proyectos'); page.wait_for_timeout(1200)
    page.get_by_role('button', name=re.compile('^Todas')).click()
    page.wait_for_timeout(400)
    return page.locator('.piece').filter(has=page.get_by_role('heading', name=name)).first

def wait_for(pred, what, timeout=30000):
    for _ in range(timeout // 500):
        if pred():
            return
        page.wait_for_timeout(500)
    raise AssertionError(f'timed out: {what}')

def changed_cards(page):
    page.goto(BASE + '#/galeria'); page.wait_for_timeout(1500)
    return page.get_by_text('Cambios sin publicar').count()

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1500, 950)
    page = ctx.new_page(); watch(page, 'desktop')
    login(page, True)
    page.get_by_text('Inicio').first.wait_for(timeout=20000)
    page.wait_for_timeout(2000)

    # 0. First load with old card fingerprints: the shop publishes itself once and nothing is left pending
    wait_for(lambda: data('settings').get('shop', {}).get('liveHash'), 'first auto-publish')
    cards = data('gallery')
    assert all((c.get('publishedHash') or '').startswith('v2:') for c in cards if c.get('published')), [c.get('publishedHash') for c in cards]
    n = changed_cards(page)
    print('first load: auto-published, cards with changes =', n)
    assert n == 0

    # 1. Author and licence live on the piece; its parts show them read-only
    card = piece_card(page, 'Gato de Schrödinger')
    card.get_by_role('button', name='Editar pieza').click()
    d = dialog(page)
    d.get_by_label('Diseño de').fill('Autor del gato')
    d.get_by_role('combobox', name='Licencia').fill('CC BY 4.0')
    page.keyboard.press('Tab')
    page.screenshot(path=f'{OUT}/400-pieza-autor.png')
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    gato = [x for x in data('projects') if x['name'] == 'Gato de Schrödinger'][0]
    parts = [x for x in data('prints') if x.get('projectId') == gato['id']]
    assert gato.get('designer') == 'Autor del gato' and 'CC BY 4.0' in gato.get('license', ''), gato
    assert all('designer' not in x and 'license' not in x for x in parts)
    card = piece_card(page, 'Gato de Schrödinger')
    card.get_by_role('button', name='Editar pieza').click()
    show_parts(dialog(page))
    page.locator('.part').first.click()
    d = dialog(page)
    d.get_by_text('Autor y licencia: los de la pieza «Gato de Schrödinger»').wait_for()
    assert d.get_by_label('Diseño de').count() == 0
    print('part editor:', d.get_by_text('Autor y licencia').inner_text())
    page.screenshot(path=f'{OUT}/401-parte-autor.png')
    for _ in range(2):
        page.keyboard.press('Escape'); page.wait_for_timeout(600)

    # 2. Deleting a grouped piece: ungroup or delete everything
    card = piece_card(page, 'Gato de Schrödinger')
    card.get_by_role('button', name='Editar pieza').click()
    d = dialog(page)
    d.get_by_role('button', name='Eliminar').click()
    d.get_by_role('button', name='Desagrupar').wait_for()
    d.get_by_text('sus gramos vuelven a las bobinas').wait_for()
    page.screenshot(path=f'{OUT}/402-borrar-pieza.png')
    d.get_by_role('button', name='Borrar todo').click()
    page.wait_for_timeout(2500)
    assert not [x for x in data('projects') if x['id'] == gato['id']]
    assert not [x for x in data('prints') if x.get('projectId') == gato['id'] or x['id'] in {pp['id'] for pp in parts}]
    print('delete everything: piece and its', len(parts), 'prints gone')

    # 2b. «Datos del .3mf» on a new piece: name, author, licence, link and picture from the file
    page.goto(BASE + '#/proyectos'); page.wait_for_timeout(1200)
    page.get_by_role('button', name=re.compile('^Nueva')).last.click()
    d = dialog(page)
    with page.expect_file_chooser() as fc:
        d.get_by_role('button', name='Datos del .3mf').click()
    fc.value.set_files(fixture('modelo-makerworld.3mf'))
    d.get_by_text(re.compile('^Del .3mf:')).wait_for(timeout=15000)
    note = d.get_by_text(re.compile('^Del .3mf:')).inner_text()
    print('3mf info:', note)
    assert 'autor' in note and 'licencia' in note and 'enlace' in note and 'imagen' in note, note
    page.screenshot(path=f'{OUT}/405-pieza-datos-3mf.png')
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    nueva = [x for x in data('projects') if x['name'] == 'Gato cuántico de prueba'][0]
    assert nueva['designer'] == 'Studio Wymr' and nueva['license'] == 'CC BY-NC-SA 4.0' and nueva['modelUrl'] == 'https://makerworld.com/es/models/3339362-schrodinger-s-cat' and nueva.get('photo'), nueva
    print('piece from .3mf data:', nueva['name'], '|', nueva['designer'], '|', nueva['license'], '|', nueva['modelUrl'])

    # 3. Calculator: units per order, units for sale, «Impresora» at 0,20 €/h
    page.goto(BASE + '#/calculadora?vista=calcular'); page.wait_for_timeout(1200)
    combo = page.get_by_role('combobox', name=re.compile('Impresión correcta'))
    combo.click()
    page.keyboard.type('Busto')
    page.wait_for_timeout(500)
    # The printed bust, not the piece in parts of the same name (Rubén's, all pending)
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Busto Spider-Man').filter(has_not_text='Pieza por partes').first.click()
    page.get_by_text('Coste real por unidad').wait_for()
    assert page.get_by_label('Unidades por pedido').count() == 1
    page.get_by_label('Listas para vender').click()
    page.get_by_text(re.compile(r'sin vender\. En la tienda')).first.wait_for()
    page.get_by_label('Listas para vender').fill('1')
    page.get_by_text('Cómo sale el precio').click()
    page.wait_for_timeout(400)
    ladder = page.locator('.ladder').inner_text()
    assert 'Impresora' in ladder and 'Uso de la impresora' not in ladder and '0,20 €/h extra' in ladder, ladder
    page.screenshot(path=f'{OUT}/403-calculadora-listas.png')
    page.get_by_role('button', name='Guardar presupuesto').click()
    page.get_by_text('Presupuesto guardado').wait_for()
    page.wait_for_timeout(2500)
    quote = sorted([q for q in data('quotes') if q['title'] == 'Busto Spider-Man'], key=lambda q: q['createdAt'])[-1]
    assert quote.get('forSale') == 1 and quote.get('forSaleAt'), quote
    row = page.locator('.saved').filter(has_text='Busto Spider-Man').first
    assert '1 lista' in row.inner_text(), row.inner_text()
    print('quote row:', row.inner_text().replace('\n', ' | '))

    # 4. Publishing that quote puts the card on it; a sale lowers the units ready and the shop republishes by itself
    row.get_by_role('button', name='Publicar').click()
    page.get_by_text(re.compile('^Tienda publicada')).wait_for(timeout=20000)
    page.wait_for_timeout(2500)
    busto = [c for c in data('gallery') if c['title'] == 'Busto Spider-Man'][0]
    assert busto['quoteId'] == quote['id']
    live_before = data('settings')['shop']['liveHash']
    page.locator('.saved').filter(has_text='Busto Spider-Man').first.click()
    dialog(page).get_by_role('button', name='Vender').click()
    page.wait_for_timeout(800)
    dialog(page).get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    wait_for(lambda: data('settings')['shop']['liveHash'] != live_before, 'auto-publish after the sale')
    print('sale recorded: shop republished by itself (units ready 1 -> 0)')
    page.goto(BASE + '#/calculadora'); page.wait_for_timeout(1200)
    assert 'lista' not in page.locator('.saved').filter(has_text='Busto Spider-Man').first.inner_text()

    # 5. Nothing pending afterwards: costs and stock moved, cards did not change
    n = changed_cards(page)
    page.screenshot(path=f'{OUT}/404-galeria-al-dia.png')
    print('after the sale, cards with changes =', n)
    assert n == 0

    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e and 'ERR_' not in e] or 'none')
