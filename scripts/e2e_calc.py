"""Calculadora v3: piece picker with pictures, piece card (picture, hours, grams, plates, cost breakdown),
hands-on time, prices per tier with order fee and hourly value, breakdown ladder of a tier, typed price,
quote saved (double click included) and sold, pricing rules with live preview, .3mf with plate pictures,
typed values, print editor link, phone layout."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
undo_real_orders()  # pieces as they were before real orders made parts for customers
reset_shop_data()  # the steps count the quotes, cards and sales they create
# A sliced model: the step needs the estimate from the G-code and a licence that forbids selling.
# Bambu Studio: laminar y «Exportar fichero laminado de la placa» (.gcode.3mf) de un modelo de MakerWorld.
SLICED_3MF = fixture('modelo-laminado.gcode.3mf')

def quotes():
    try: return data('quotes')
    except KeyError: return []

def rows(page):
    return [' | '.join(x.strip() for x in r.split('\n') if x.strip()) for r in page.locator('div.tier:not(.tier--head)').all_inner_texts()]

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. Piece in parts, picked from a list with pictures
    page.goto(BASE + '#/calculadora?vista=calcular')
    page.get_by_role('combobox', name='Impresión correcta o pieza por partes').click()
    item = page.locator('.v-overlay--active .v-list-item').filter(has_text='Soporte mando PS5 GTA VI').first
    assert item.locator('.thumb, img, [class*=thumb]').count() > 0, 'no picture in the picker'
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/100-selector.png')
    item.click()
    page.get_by_text('Coste real por unidad').wait_for()
    cost = page.locator('.cost__value').first.inner_text().replace('\xa0', ' ')
    facts = page.locator('.facts').inner_text().replace('\n', ' ')
    print('PS5 stand:', cost, '|', facts)
    # Real cost of the stand in the real data (it changes as Rubén corrects grams and spools)
    assert re.fullmatch(r'\d+,\d\d €', cost) and cost != '0,00 €', cost
    page.get_by_role('spinbutton', name='Trabajo extra').fill('5')
    page.wait_for_timeout(300)
    for r in rows(page): print('   ', r)
    hands = page.locator('.hands').inner_text().replace('\n', ' ')
    print('hands:', hands)
    ladder = page.locator('.ladder').inner_text().replace('\n', ' ')
    print('ladder T4:', ladder)
    assert 'Tu tiempo' in ladder and 'Impresora' in ladder and 'Uso de la impresora' not in ladder and 'Margen' in ladder, ladder
    page.screenshot(path=f'{OUT}/101-calc-pieza.png', full_page=True)

    # 2. Breakdown of T2 and a typed price
    page.locator('div.tier').filter(has_text='T2 · Familia').click()
    page.get_by_text('Cómo sale el precio · T2 · Familia').wait_for()
    page.get_by_label('Precio a mano').fill('6')
    page.wait_for_timeout(300)
    t2 = [r for r in rows(page) if r.startswith('T2')][0]
    print('T2 typed:', t2, '|', page.locator('.typed').inner_text().replace('\n', ' '))
    assert '6,00' in t2 and 'a mano' in t2, t2
    page.screenshot(path=f'{OUT}/102-calc-t2.png', full_page=True)

    # 3. Save the quote: a double click saves it once and opens nothing
    page.get_by_role('button', name='Guardar presupuesto').dblclick()
    page.get_by_text(re.compile(r'^Presupuesto guardado')).wait_for()
    page.wait_for_timeout(700)
    assert page.locator('.v-overlay--active .v-dialog').count() == 0
    page.wait_for_timeout(2000)
    q = quotes()
    assert len(q) == 1 and q[0]['handMinutes'] == 5 and q[0]['prices'] == {'family': 6} and q[0]['basis'].get('fPlates'), q
    print('quote saved once:', q[0]['title'], '| handMinutes', q[0]['handMinutes'], '| prices', q[0]['prices'], '| plates/ud', q[0]['basis']['fPlates'])

    # 4. Open it and sell it
    page.get_by_role('button', name='Abrir').click()
    d = dialog(page)
    d.get_by_text('Precio por tier').wait_for()
    page.screenshot(path=f'{OUT}/103-presupuesto.png')
    d.get_by_role('button', name='Vender').click()
    dialog(page).locator('.head').get_by_text('Nueva venta').wait_for()
    sd = dialog(page)
    sd.get_by_role('radio', name=re.compile(r'^T2')).click()
    page.wait_for_timeout(300)
    assert sd.get_by_label('Precio/ud').input_value() == '6', sd.get_by_label('Precio/ud').input_value()
    print('sale from quote: T2 price', sd.get_by_label('Precio/ud').input_value(), '| fee', sd.locator('.fee').inner_text().replace('\n', ' '))
    page.screenshot(path=f'{OUT}/104-venta-desde-presupuesto.png')
    sd.get_by_role('button', name='Cancelar').click()

    # 5. Rules: your hourly rate with live preview (saving left the quotes list open)
    assert 'vista=calcular' not in page.url
    page.get_by_role('tab', name='Calcular').click()
    assert page.get_by_role('combobox', name='Impresión correcta o pieza por partes').input_value() == '', 'calculator not reset after saving'
    page.get_by_role('combobox', name='Impresión correcta o pieza por partes').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Soporte mando PS5 GTA VI').first.click()
    page.get_by_text('Coste real por unidad').wait_for()
    page.get_by_role('spinbutton', name='Trabajo extra').fill('5')
    page.wait_for_timeout(300)
    page.get_by_role('button', name='Reglas de precio').click()
    d = dialog(page)
    before = d.locator('.tier-rule').nth(3).locator('.tier-rule__price').inner_text()
    d.get_by_role('spinbutton', name='Tu hora', exact=True).fill('20')
    page.wait_for_timeout(300)
    after = d.locator('.tier-rule').nth(3).locator('.tier-rule__price').inner_text()
    print('T4 preview at 15 €/h:', before, '→ at 20 €/h:', after)
    assert before != after
    page.screenshot(path=f'{OUT}/105-reglas.png')
    d.get_by_role('button', name='Guardar reglas').click()
    page.wait_for_timeout(2500)
    rules = data('settings')['pricing']
    assert rules['version'] == 3 and len(rules['circles']) == 4 and rules['laborRate'] == 20, rules
    page.goto(BASE + '#/ajustes')
    page.get_by_text('Precios de venta').wait_for()
    assert '20,00' in page.locator('.v-card').filter(has_text='Precios de venta').inner_text()
    print('rules saved: 20 €/h')

    # 6. Sliced .3mf: plate pictures, estimate, licence warning
    page.goto(BASE + '#/calculadora?vista=calcular')
    page.get_by_role('button', name='Fichero .3mf').click()
    with page.expect_file_chooser() as fc:
        page.get_by_text('Seleccionar o arrastrar un .3mf laminado').click()
    fc.value.set_files(SLICED_3MF)
    page.get_by_text('Coste estimado por unidad').wait_for(timeout=20000)
    page.get_by_text('No permite vender las impresiones del modelo').wait_for()
    print('file: estimate', page.locator('.cost__value').first.inner_text(), '| plate pictures', page.locator('.plates__image').count())
    assert page.locator('.plates__image').count() > 0 and page.locator('.piece__image').count() == 1
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/106-calc-3mf.png', full_page=True)

    # 7. Typed values
    page.get_by_role('button', name='A mano').click()
    page.get_by_role('spinbutton', name='Filamento').fill('100')
    page.get_by_role('spinbutton', name='Horas').fill('3')
    page.wait_for_timeout(300)
    print('manual: 100 g, 3 h ->', page.locator('.cost__value').first.inner_text(), '|', rows(page)[3])

    # 8. From the print editor
    page.goto(BASE + '#/impresiones')
    page.locator('tr').filter(has_text='Llavero Ghostface').first.click()
    dialog(page).get_by_role('button', name='Calcular precio de venta').click()
    page.wait_for_url(re.compile(r'.*#/presupuestos.*'))
    page.get_by_text('Coste real por unidad').wait_for()
    print('print editor link -> calculator with', page.get_by_role('combobox', name='Impresión correcta o pieza por partes').input_value())
    ctx.close()

    # 9. Phone
    ctx = context(browser, 390, 844)
    page = ctx.new_page(); watch(page, 'phone')
    login(page, False)
    page.goto(BASE + '#/calculadora?vista=calcular')
    page.get_by_role('combobox', name='Impresión correcta o pieza por partes').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Soporte mando PS5 GTA VI').first.click()
    page.get_by_text('Coste real por unidad').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/107-calc-movil.png', full_page=True)
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
