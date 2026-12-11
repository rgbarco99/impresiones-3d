"""Calculadora: real cost of a piece, prices per circle, quote saved, sliced .3mf estimate with
licence warning, typed values, pricing rules in Ajustes, link from the print editor, phone layout."""
import json, re, sys
OUT = sys.argv[1]
sys.argv = ['x', OUT]
exec(open('/home/claude/scripts/e2e_maintenance.py').read().split("\nwith sync_playwright() as p:")[0])
PIRANHA = '/home/claude/inspect/piranha.3mf'

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. Piece in parts: real cost per piece
    page.goto(BASE + '#/calculadora')
    page.get_by_role('combobox', name='Impresión correcta o pieza por partes').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Soporte mando PS5 GTA VI').first.click()
    page.get_by_text('Coste real por unidad').wait_for()
    cost = page.locator('.cost__value').inner_text()
    rows = page.locator('div.circle:not(.circle--head)').all_inner_texts()
    print('PS5 stand cost per piece:', cost)
    for r in rows: print('  ', ' | '.join(x.strip() for x in r.split('\n') if x.strip()))
    assert cost.replace('\xa0', ' ') == '2,22 €', cost
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/100-calc-pieza.png')

    # 2. Save a quote for a friend, 4 units
    page.locator('div.circle:not(.circle--head)').filter(has_text='Amigo').first.click()
    page.get_by_role('button', name='Guardar presupuesto').click()
    dialog(page).get_by_label('Para').fill('Sergio')
    dialog(page).get_by_label('Unidades').fill('4')
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/101-presupuesto.png')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    q = data('quotes')[0]
    assert q['circle'] == 'friend' and q['units'] == 4 and q['customer'] == 'Sergio' and q['status'] == 'Pendiente', q
    print(f"quote saved: {q['title']} · {q['units']} × {q['price']} € · basis filament {q['basis']['fFilament']:.3f} €")
    page.locator('.saved').first.get_by_text('Pendiente').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Aceptado').click()
    page.wait_for_timeout(2000)
    assert data('quotes')[0]['status'] == 'Aceptado'

    # 3. Sliced .3mf from MakerWorld: estimate + licence warning + printer warning
    page.get_by_role('button', name='Fichero .3mf').click()
    with page.expect_file_chooser() as fc:
        page.get_by_text('Seleccionar o arrastrar un .3mf laminado').click()
    fc.value.set_files(PIRANHA)
    page.get_by_text('Coste estimado por unidad').wait_for(timeout=20000)
    page.get_by_text('No permite vender las impresiones del modelo').wait_for()
    print('file: estimate', page.locator('.cost__value').inner_text(), '| plates', page.locator('.plates__row').count(), '| licence warning shown')
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/102-calc-3mf.png')

    # 4. Typed values
    page.get_by_role('button', name='A mano').click()
    page.get_by_role('spinbutton', name='Filamento').fill('100')
    page.get_by_role('spinbutton', name='Horas').fill('3')
    page.wait_for_timeout(300)
    print('manual: 100 g, 3 h ->', page.locator('.cost__value').inner_text())

    # 5. Pricing rules
    page.get_by_role('button', name='Reglas de precio').click()
    amigo = dialog(page).locator('.circle').nth(1)
    amigo.get_by_label('Margen').fill('10')
    dialog(page).get_by_role('button', name='Guardar reglas').click()
    page.wait_for_timeout(2500)
    rules = data('settings')['pricing']
    assert [c for c in rules['circles'] if c['key'] == 'friend'][0]['marginPct'] == 10
    print('rules saved: friend margin 10 %')
    page.goto(BASE + '#/ajustes')
    page.get_by_text('Precios de venta').wait_for()
    assert 'margen 10 %' in page.locator('.v-card').filter(has_text='Precios de venta').inner_text()

    # 6. From the print editor
    page.goto(BASE + '#/impresiones')
    page.locator('tr').filter(has_text='Llavero Ghostface').first.click()
    dialog(page).get_by_role('button', name='Calcular precio de venta').click()
    page.wait_for_url(re.compile(r'.*#/calculadora.*'))
    page.get_by_text('Coste real por unidad').wait_for()
    print('print editor link -> calculator with', page.get_by_role('combobox', name='Impresión correcta o pieza por partes').input_value())
    ctx.close()

    # 7. Phone
    ctx = context(browser, 390, 844)
    page = ctx.new_page(); watch(page, 'phone')
    login(page, False)
    page.goto(BASE + '#/calculadora')
    page.get_by_role('combobox', name='Impresión correcta o pieza por partes').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Soporte mando PS5 GTA VI').first.click()
    page.get_by_text('Coste real por unidad').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/103-calc-movil.png', full_page=True)
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
