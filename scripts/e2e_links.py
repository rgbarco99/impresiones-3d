"""14/12: the order belongs to the parent. A piece in parts (or a single print) holds the order it is made for;
its parts never show it. Impresiones tags only the piece row, Proyectos shows the order on the piece card,
the sale lists its pieces with their plates, and the editor header has the order next to the status.
Also: «Crear proyecto» / «Quitar de Proyectos», and Ventas → Privacidad."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)
    busto = [x for x in data('projects') if x['name'].startswith('Busto')][0]
    soporte = [x for x in data('projects') if x['name'].startswith('Soporte mando')][0]
    piranha = [x for x in data('projects') if x.get('saleId')][0]
    cucho_sale = [x for x in data('sales') if x['id'] == piranha['saleId']][0]
    cucho_order = [x for x in data('orders') if x['id'] == cucho_sale['orderId']][0]
    tag = f"Para {cucho_order['number']}"
    print('piece with an order:', piranha['name'], '->', cucho_order['number'])

    # 1. Impresiones: only the piece row says what it is made for; its parts say nothing
    page.goto(BASE + '#/impresiones'); page.wait_for_timeout(1500)
    page.locator('tr').filter(has_text=busto['name']).first.get_by_role('button', name='Crear proyecto').wait_for()
    page.locator('tr').filter(has_text=soporte['name']).first.get_by_role('button', name='Ir al proyecto').wait_for()
    prow = page.locator('tr').filter(has_text=piranha['name']).first
    tags = page.locator('.order-tag').all_inner_texts()
    print('order tags in Impresiones:', tags)
    assert tags == [f"{tag} · Cucho"] or (len(tags) == 1 and tags[0].startswith(tag)), tags
    assert prow.locator('.order-tag').count() == 1
    page.screenshot(path=f'{OUT}/300-impresiones-pedido-en-pieza.png')

    # 2. The piece editor has the order next to the status; a part shows only its piece
    prow.click()
    d = dialog(page)
    d.locator('.editor__order').wait_for()
    print('piece editor order:', d.locator('.editor__order').inner_text().replace('\n', ' | '))
    assert cucho_order['number'] in d.locator('.editor__order').inner_text()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/301-pieza-pedido-cabecera.png')
    show_parts(d)
    d.locator('.part').first.click()
    pd = dialog(page)
    pd.get_by_text(re.compile('Parte de')).wait_for()
    assert pd.locator('.editor__order').count() == 0 and pd.get_by_text(re.compile('para P-|Ir al proyecto')).count() == 0
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/302-parte-sin-pedido.png')
    print('part editor: no order, no project link')
    pd.get_by_role('button', name='Cancelar').click(); page.wait_for_timeout(500)
    dialog(page).get_by_role('button', name='Cancelar').click(); page.wait_for_timeout(600)
    assert page.locator('.v-overlay--active .v-dialog').count() == 0

    # 3. Proyectos: the order on the piece card, with its units; «Ver venta» opens the sale with the piece and its plates
    page.goto(BASE + '#/proyectos'); page.wait_for_timeout(1200)
    page.get_by_role('button', name='Todas').click(); page.wait_for_timeout(500)
    names = page.locator('.piece__name').all_inner_texts()
    print('Proyectos:', names)
    assert busto['name'] not in names and soporte['name'] in names and piranha['name'] in names, names
    assert page.locator('.group-head').count() == 0
    card = page.locator('.piece').filter(has_text=piranha['name']).first
    order_line = card.locator('.piece__order').inner_text().replace('\n', ' | ')
    print('Piranha order line:', order_line)
    assert order_line.startswith(tag) and 'pedida' not in order_line, order_line  # one unit: the piece is the order
    assert page.locator('.piece').filter(has_text=soporte['name']).first.locator('.piece__order').count() == 0
    card.scroll_into_view_if_needed(); page.wait_for_timeout(300)
    card.screenshot(path=f'{OUT}/303-proyecto-con-pedido.png')
    card.get_by_role('button', name='Ver venta').click()
    sd = dialog(page)
    sd.locator('.line-work').first.wait_for(timeout=10000)
    work_text = sd.locator('.order-work').inner_text().replace('\n', ' | ')
    print('sale work:', work_text)
    assert re.search(r'\d+ de \d+ placas', work_text) and '1 pieza para el pedido' in work_text, work_text
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/304-venta-con-pieza.png')
    sd.locator('.line-work .v-chip').filter(has_text='placas').first.click()
    page.wait_for_url(re.compile(r'#/proyectos\?pieza='))
    page.locator('.piece--focus').filter(has_text=piranha['name']).wait_for()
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

    # 5. Changing the order of a piece from its editor: open orders only, and «Sin pedido»
    page.goto(BASE + '#/impresiones'); page.wait_for_timeout(1200)
    page.locator('tr').filter(has_text=busto['name']).first.click()
    d = dialog(page)
    d.locator('.editor__order').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Sin pedido').first.wait_for(); page.wait_for_timeout(300)
    options = page.locator('.v-overlay--active .v-list-item').all_inner_texts()
    print('order choices:', [o.replace('\n', ' | ') for o in options])
    assert options[0].startswith('Sin pedido') and any(cucho_order['number'] in o for o in options), options
    assert not any(o.startswith('Venta') for o in options), options  # delivered and ready sales are closed
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/305-elegir-pedido.png')
    page.locator('.v-overlay--active .v-list-item').filter(has_text=cucho_order['number']).first.click()
    page.wait_for_timeout(300)
    d.get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    saved = [x for x in data('projects') if x['id'] == busto['id']][0]
    assert saved.get('saleId') == cucho_sale['id'] and saved.get('saleLine') == cucho_sale['lines'][0]['id'] and saved.get('tracked') is True, saved
    assert not any(x.get('saleId') for x in data('prints') if x.get('projectId') == busto['id'])
    assert page.locator('tr').filter(has_text=busto['name']).first.locator('.order-tag').count() == 1
    print('Busto now made for', cucho_order['number'])
    page.locator('tr').filter(has_text=busto['name']).first.click()
    d = dialog(page)
    d.locator('.editor__order').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Sin pedido').first.click()
    page.wait_for_timeout(300)
    d.get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    saved = [x for x in data('projects') if x['id'] == busto['id']][0]
    assert 'saleId' not in saved and 'saleLine' not in saved, saved
    print('Busto back to no order')

    # A single print has the order next to its status too
    single = [x for x in data('prints') if not x.get('projectId') and x['status'] == 'OK'][0]
    page.get_by_role('textbox', name=re.compile('Buscar')).fill(single['title'])
    page.wait_for_timeout(600)
    page.locator('tr').filter(has_text=single['title']).first.click()
    d = dialog(page)
    d.locator('.editor__order').wait_for()
    values = [x.input_value() for x in d.locator('.editor__order input').all()]
    print('single print order:', d.locator('.editor__order').inner_text().replace('\n', ' | '), values)
    assert 'Sin pedido' in d.locator('.editor__order').inner_text() and values[0] == '', values
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/306-impresion-suelta-pedido.png')
    d.get_by_role('button', name='Cancelar').click(); page.wait_for_timeout(500)
    page.get_by_role('textbox', name=re.compile('Buscar')).fill('')

    # 6. A new piece from Impresiones is not a project; from Proyectos it is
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

    # 7. Ventas → Privacidad: the data owner already set in the real data
    page.goto(BASE + '#/ventas'); page.wait_for_timeout(1200)
    page.get_by_role('tab', name='Privacidad').click()
    page.get_by_text('Registro del tratamiento').wait_for()
    assert page.get_by_label('Nombre', exact=True).input_value() == 'Rubén García Barco'
    assert page.get_by_label('Correo para ejercer derechos').input_value() == 'rgbarco99@gmail.com'
    page.get_by_text('Aviso en la tienda').wait_for()
    print('privacy owner in place')
    print('console errors:', errors or 'none')
