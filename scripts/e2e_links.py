"""13/12 night: a piece made in Impresiones is not a project until «Crear proyecto»; parts show the order they
are made for (Impresiones, Proyectos, print editor, sale); Ventas → Privacidad publishes the data owner."""
import json, re, sys
OUT = sys.argv[1]
sys.argv = ['x', OUT]
exec(open('/home/claude/scripts/e2e_maintenance.py').read().split("\nwith sync_playwright() as p:")[0])

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)
    projects = {x['name']: x for x in data('projects')}
    busto = [x for x in data('projects') if x['name'].startswith('Busto')][0]
    soporte = [x for x in data('projects') if x['name'].startswith('Soporte mando')][0]

    # 1. Impresiones: a piece with every part pending and no order is not a project yet
    page.goto(BASE + '#/impresiones'); page.wait_for_timeout(1500)
    row = page.locator('tr').filter(has_text=busto['name']).first
    row.get_by_role('button', name='Crear proyecto').wait_for()
    srow = page.locator('tr').filter(has_text=soporte['name']).first
    srow.get_by_role('button', name='Ir al proyecto').wait_for()
    tags = page.locator('.order-tag').all_inner_texts()
    print('order tags in Impresiones:', tags)
    assert any(t.startswith('Para P-') for t in tags), tags
    page.screenshot(path=f'{OUT}/300-impresiones-proyecto.png')

    # 2. Proyectos: only projects; the order's parts apart, with units and the surplus
    page.goto(BASE + '#/proyectos'); page.wait_for_timeout(1200)
    page.get_by_role('button', name='Todas').click(); page.wait_for_timeout(500)
    names = page.locator('.piece__name').all_inner_texts()
    print('Proyectos:', names)
    assert busto['name'] not in names and soporte['name'] in names, names
    card = page.locator('.piece').filter(has_text=soporte['name']).first
    heads = card.locator('.group-head').all_inner_texts()
    print('Soporte groups:', [h.replace('\n', ' | ') for h in heads])
    assert any('Sin pedido' in h for h in heads) and any(h.startswith('Para P-') for h in heads), heads
    card.scroll_into_view_if_needed()
    page.wait_for_timeout(300)
    card.screenshot(path=f'{OUT}/301-proyecto-por-pedido.png')

    # 3. «Ver venta» opens the sale with each line's plan and progress
    card.get_by_role('button', name='Ver venta').first.click()
    sd = dialog(page)
    sd.locator('.line-work').first.wait_for(timeout=10000)
    print('sale work:', sd.locator('.order-work').inner_text().replace('\n', ' | '))
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/302-venta-lineas.png')
    sd.get_by_role('button', name='Ir al proyecto').first.click()
    page.wait_for_url(re.compile(r'#/proyectos\?pieza='))
    page.locator('.piece--focus').wait_for()
    print('back in Proyectos, focused:', page.locator('.piece--focus .piece__name').inner_text())

    # 4. «Crear proyecto» from Impresiones lists the piece in Proyectos; «Quitar de Proyectos» takes it back
    page.goto(BASE + '#/impresiones'); page.wait_for_timeout(1200)
    page.locator('tr').filter(has_text=busto['name']).first.get_by_role('button', name='Crear proyecto').click()
    page.wait_for_url(re.compile(r'#/proyectos\?pieza='))
    page.locator('.piece--focus').filter(has_text=busto['name']).wait_for()
    page.wait_for_timeout(2500)
    assert [x for x in data('projects') if x['id'] == busto['id']][0].get('tracked') is True
    page.locator('.piece--focus').get_by_role('button', name='Quitar de Proyectos').click()
    page.wait_for_timeout(2500)
    assert [x for x in data('projects') if x['id'] == busto['id']][0].get('tracked') is False
    assert busto['name'] not in page.locator('.piece__name').all_inner_texts()
    print('Busto: project created and taken back')

    # 5. A new piece from Impresiones is not a project; from Proyectos it is
    page.goto(BASE + '#/impresiones'); page.wait_for_timeout(1000)
    page.get_by_role('button', name='Por partes').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Nueva pieza por partes').click()
    d = dialog(page)
    d.get_by_label('Nombre').first.fill('Pieza de prueba e2e')
    d.get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    new = [x for x in data('projects') if x['name'] == 'Pieza de prueba e2e'][0]
    assert new.get('tracked') is False, new
    print('new piece from Impresiones: not a project')

    # 6. Ventas → Privacidad: data owner, published by itself
    page.goto(BASE + '#/ventas'); page.wait_for_timeout(1200)
    page.get_by_role('tab', name='Privacidad').click()
    page.get_by_text('Registro del tratamiento').wait_for()
    page.get_by_label('Nombre', exact=True).fill('Rubén García Barco')
    page.get_by_label('Correo para ejercer derechos').fill('rgbarco99@gmail.com')
    page.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    shop = data('settings')['shop']
    assert shop.get('owner') == 'Rubén García Barco' and shop.get('ownerEmail') == 'rgbarco99@gmail.com', shop
    page.get_by_text('Aviso en la tienda').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/303-privacidad.png', full_page=True)
    page.get_by_role('button', name='Más información').click()
    page.get_by_text('Quién más los ve').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/304-privacidad-completa.png')
    print('privacy owner saved; notice and full text shown')
    print('console errors:', errors or 'none')
