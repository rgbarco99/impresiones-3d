"""Calculadora 12/12 (tab order and save flow updated 12/12 01:00): Presupuestos is the first tab and
the default view; saving resets the calculator and shows the list with the new row highlighted.
Calculadora 12/12: «Guardar presupuesto» in the sticky header with everything in view (breakdown
folded), quotes in their own tab with a green / grey dot; «Publicar» puts the piece on sale at the
quote's prices (card created or reused) and publishes the shop; «Retirar» and «Publicar todo»."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
undo_real_orders()  # pieces as they were before real orders made parts for customers
reset_shop_data()  # the steps count the quotes, cards and sales they create

def pick(page, text):
    page.get_by_role('combobox', name=re.compile('Impresión correcta')).click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text=text).first.click()
    page.wait_for_timeout(1200)

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1536, 864)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)
    page.goto(BASE + '#/calculadora'); page.wait_for_timeout(1000)
    assert '#/presupuestos' in page.url, page.url  # the old address redirects
    assert page.get_by_role('link', name='Presupuestos').count() >= 1 and page.get_by_role('link', name='Calculadora').count() == 0
    tabs = page.get_by_role('tab').all_inner_texts()
    print('tabs:', tabs)
    assert 'Presupuestos' in tabs[0], tabs
    page.get_by_text('Calcular un presupuesto').wait_for()
    page.get_by_role('button', name='Calcular un presupuesto').click()
    page.wait_for_url(re.compile(r'.*vista=calcular.*'))
    pick(page, 'Soporte mando PS5')
    h = page.evaluate('document.documentElement.scrollHeight')
    # A licence that does not allow selling adds its warning (the piece now carries its licence)
    warn = page.locator('.v-alert').filter(has_text='Licencia:')
    hw = warn.bounding_box()['height'] + 24 if warn.count() and warn.is_visible() else 0
    print('page height at 1536x864:', h, '| licence warning:', round(hw))
    assert h - hw <= 900, (h, hw)
    assert not page.locator('#calc-breakdown').is_visible()
    page.get_by_role('button', name=re.compile('Cómo sale el precio')).click()
    page.locator('#calc-breakdown').get_by_text('Una vez por pedido').wait_for()
    page.get_by_role('button', name=re.compile('Cómo sale el precio')).click()
    page.wait_for_timeout(400)
    page.mouse.wheel(0, 600); page.wait_for_timeout(300)
    assert page.get_by_role('button', name='Guardar presupuesto').is_visible(), 'save button left the screen'
    page.get_by_role('button', name='Guardar presupuesto').click()
    page.get_by_text('Presupuesto guardado').wait_for()
    page.wait_for_timeout(300)
    assert 'vista=calcular' not in page.url, page.url
    assert page.locator('.saved--new').count() == 1 and 'Soporte' in page.locator('.saved--new').inner_text()
    print('saved -> list with the new row highlighted')
    page.screenshot(path=f'{OUT}/329-guardado-resaltado.png')
    page.get_by_role('tab', name=re.compile('Calcular')).click()
    page.wait_for_timeout(500)
    assert page.get_by_role('combobox', name=re.compile('Impresión correcta')).input_value() == '', 'calculator not reset'
    pick(page, 'Gato de Schr')
    page.get_by_role('button', name='Guardar presupuesto').click()
    page.get_by_text('Presupuesto guardado').last.wait_for()
    page.wait_for_timeout(600)
    rows = page.locator('.saved')
    assert rows.count() == 2
    dots = lambda: [rows.nth(i).locator('.qdot').get_attribute('aria-label') for i in range(rows.count())]
    print('before:', dots())
    assert dots() == ['Sin publicar', 'Sin publicar']
    page.screenshot(path=f'{OUT}/330-presupuestos.png')

    rows.filter(has_text='Soporte mando').get_by_role('button', name='Publicar').click()
    page.get_by_text('Tienda publicada').wait_for(timeout=30000)
    page.wait_for_timeout(1500)
    print('after one:', dots())
    card = [g for g in data('gallery') if g.get('printId') == [x for x in data('projects') if 'Soporte' in x['name']][0]['id'] or 'Soporte' in g['title']][0]
    quote = [q for q in data('quotes') if 'Soporte' in q['title']][0]
    assert card['published'] and card['forSale'] and card['quoteId'] == quote['id'], card

    rows.filter(has_text='Soporte mando').get_by_role('button', name='Retirar').click()
    page.get_by_text('Tienda publicada').last.wait_for(timeout=30000)
    page.wait_for_timeout(1500)
    print('after withdraw:', dots())
    assert 'Publicado en la tienda' not in dots()

    page.get_by_role('button', name=re.compile('Publicar todo')).click()
    page.wait_for_timeout(5000)
    print('after all:', dots())
    assert dots() == ['Publicado en la tienda', 'Publicado en la tienda'], dots()
    assert page.get_by_role('button', name=re.compile('Publicar todo')).is_disabled()
    page.screenshot(path=f'{OUT}/331-presupuestos-publicados.png')
    # Quick toggle: not available now, published at once, and back
    row = rows.filter(has_text='Soporte mando')
    row.get_by_role('button', name='Marcar como no disponible').click()
    page.get_by_text('Tienda publicada').last.wait_for(timeout=30000)
    page.wait_for_timeout(1500)
    card = [g for g in data('gallery') if g['id'] == card['id']][0]
    assert card.get('unavailable') is True and card['id'] not in data('settings')['shop']['snapshot']['items'], card
    assert 'No disponible en la tienda' in row.inner_text() and dots()[[r for r in range(rows.count()) if 'Soporte' in rows.nth(r).inner_text()][0]] == 'Publicado en la tienda'
    page.screenshot(path=f'{OUT}/331b-presupuesto-no-disponible.png')
    row.get_by_role('button', name='Volver a poner disponible').click()
    page.get_by_text('Tienda publicada').last.wait_for(timeout=30000)
    page.wait_for_timeout(1500)
    card = [g for g in data('gallery') if g['id'] == card['id']][0]
    assert 'unavailable' not in card and card['id'] in data('settings')['shop']['snapshot']['items'], card
    print('unavailable toggle: published both ways')
    shop = [f for f in gh.files('impresiones-3d') if f.startswith('public/tienda/')]
    print('shop files:', len(shop))
    ctx.close()

    ctx = context(browser, 390, 844)
    page = ctx.new_page(); watch(page, 'phone')
    login(page, False)
    page.goto(BASE + '#/calculadora?vista=calcular'); page.wait_for_timeout(1000)
    pick(page, 'Soporte mando PS5')
    page.screenshot(path=f'{OUT}/332-calculadora-movil.png')
    page.goto(BASE + '#/calculadora?vista=presupuestos'); page.wait_for_timeout(1000)
    page.screenshot(path=f'{OUT}/333-presupuestos-movil.png')
    ctx.close()
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
