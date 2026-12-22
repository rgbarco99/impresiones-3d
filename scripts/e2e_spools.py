"""19/12: «Cargado en la impresora» es un visor (no deja renombrar ni asignar ranura desde la ficha), cargar
una bobina descuenta la purga, y una parte de una pieza por partes se puede eliminar sin sacarla como suelta."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])

def stock_all():
    try:
        return data('stock')
    except KeyError:
        return []

def stock_of(sFilamentId):
    return [x for x in stock_all() if x['filamentId'] == sFilamentId]

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # ── 1. The AMS panel is a viewer ────────────────────────────────
    page.goto(BASE + '#/filamentos'); page.wait_for_timeout(1500)
    loaded = [x for x in data('filaments') if x.get('amsSlot') not in (None, 'Guardado') and x['status'] != 'Agotado']
    print('slots in use:', [(x['amsSlot'], x['name']) for x in sorted(loaded, key=lambda x: x['amsSlot'])])
    page.screenshot(path=f'{OUT}/700-filamentos.png')

    page.locator('.ams-slot').first.click()
    d = dialog(page)
    d.get_by_text('Ranura A1').wait_for()
    # Nothing editable: no name box and no slot picker
    assert d.get_by_label('Nombre de la bobina').count() == 0, 'the viewer must not rename the spool'
    assert d.get_by_label('Ranura AMS').count() == 0, 'the viewer must not assign a slot'
    assert d.locator('input').count() == 0, 'the viewer has no fields at all'
    for sButton in ('Pesar', 'Ficha', 'Cambiar bobina'):
        assert d.get_by_role('button', name=sButton).count() == 1, sButton
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/701-visor-ranura.png')
    print('slot viewer: no fields, buttons Pesar / Ficha / Cambiar bobina')

    # The full record no longer offers the slot either: it only says where it is
    d.get_by_role('button', name='Ficha').click()
    d = dialog(page)
    d.get_by_text('En la impresora · A1').wait_for()
    assert d.get_by_label('Ranura AMS').count() == 0, 'the record must not assign a slot'
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/702-ficha-sin-ranura.png')
    d.get_by_role('button', name='Cancelar').click(); page.wait_for_timeout(600)
    print('spool record: the slot is shown, never edited')

    # ── 2. Loading a spool discounts the purge ──────────────────────
    before = {x['id']: x for x in data('filaments')}
    aMovesBefore = {x['id'] for x in stock_all()}  # the real data already carries purges of its own
    page.locator('.ams-slot').first.click()
    dialog(page).get_by_role('button', name='Cambiar bobina').click()
    d = dialog(page)
    d.get_by_text('Cargar bobina en el AMS').wait_for()
    assert d.get_by_label('Purga de la carga (g)').input_value() == '2'
    d.get_by_label('Bobina que se carga').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_not_text='Dejar la ranura vacía').first.click()
    page.wait_for_timeout(400)
    sSummary = d.locator('.text-body-2').last.inner_text().strip()
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/703-cargar-bobina.png')
    d.get_by_role('button', name='Cargar').click(); page.wait_for_timeout(2000)

    # Whoever holds A1 now is the one that was loaded: the data says it, not the list text
    after = {x['id']: x for x in data('filaments')}
    chosen = [x for x in after.values() if x.get('amsSlot') == 'A1'][0]
    assert before[chosen['id']].get('amsSlot') in (None, 'Guardado'), 'it was stored before'
    print('loading:', chosen['name'], '|', sSummary)
    # One movement and only one, against the spool going in: the one that comes out keeps its grams
    aPurges = [x for x in stock_all() if x['id'] not in aMovesBefore]
    assert len(aPurges) == 1, aPurges
    assert aPurges[0]['filamentId'] == chosen['id'] and aPurges[0]['spentG'] == 2 and aPurges[0]['reason'] == 'Purga', aPurges[0]
    old = [x for x in after.values() if x['id'] != chosen['id'] and before[x['id']]['amsSlot'] == 'A1']
    assert all(x['amsSlot'] == 'Guardado' for x in old), old
    print('purge:', aPurges[0]['spentG'], 'g charged to', chosen['name'], '| notes:', aPurges[0]['notes'])

    # It shows in the record, and the remaining grams drop by those 2 g
    page.goto(BASE + '#/filamentos'); page.wait_for_timeout(1200)
    page.locator('.ams-slot').first.click()
    d = dialog(page)
    d.get_by_text('Purgas de carga').wait_for()
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/704-visor-purga.png')
    d.get_by_role('button', name='Ficha').click()
    d = dialog(page)
    d.get_by_text('−2 g de purga').wait_for()
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/705-ficha-purga.png')
    d.get_by_role('button', name='Cancelar').click(); page.wait_for_timeout(600)
    print('record: the purge is listed as a movement of the spool')

    # ── 2b. The grams of the purge come from Ajustes ───────────────
    page.goto(BASE + '#/ajustes'); page.wait_for_timeout(1500)
    field = page.get_by_label('Purga por carga (g)')
    field.scroll_into_view_if_needed()
    assert field.input_value() == '', 'empty = the default of 2 g'
    field.fill('3')
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/705b-ajustes-purga.png')
    page.get_by_role('button', name='Guardar').click(); page.wait_for_timeout(2500)
    assert data('settings')['purgeOnLoadG'] == 3, data('settings').get('purgeOnLoadG')

    page.goto(BASE + '#/filamentos'); page.wait_for_timeout(1200)
    page.locator('.ams-slot').nth(1).click()
    dialog(page).get_by_role('button', name='Cambiar bobina').click()
    d = dialog(page)
    d.get_by_text('Cargar bobina en el AMS').wait_for()
    assert d.get_by_label('Purga de la carga (g)').input_value() == '3', 'the dialog takes the value from Ajustes'
    d.get_by_role('button', name='Cancelar').click(); page.wait_for_timeout(500)
    print('setting: 3 g saved in Ajustes and proposed by the load dialog')

    # ── 2c. A slot can be left empty: the spool comes out and none goes in ──
    page.goto(BASE + '#/filamentos'); page.wait_for_timeout(1200)
    oIn = [x for x in data('filaments') if x.get('amsSlot') == 'A1'][0]
    page.locator('.ams-slot').first.click()
    dialog(page).get_by_role('button', name='Cambiar bobina').click()
    d = dialog(page)
    d.get_by_text('Cargar bobina en el AMS').wait_for()
    d.get_by_label('Bobina que se carga').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Dejar la ranura vacía').first.click()
    page.wait_for_timeout(400)
    assert d.get_by_label('Purga de la carga (g)').count() == 0, 'nothing goes in, so there is nothing to purge'
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/705c-vaciar-ranura.png')
    iMoves = len(stock_of(oIn['id']))
    d.get_by_role('button', name='Vaciar').click(); page.wait_for_timeout(2000)
    oOut = [x for x in data('filaments') if x['id'] == oIn['id']][0]
    assert oOut['amsSlot'] == 'Guardado', oOut
    assert not [x for x in data('filaments') if x.get('amsSlot') == 'A1' and x['status'] != 'Agotado'], 'A1 must be empty'
    assert len(stock_of(oIn['id'])) == iMoves, 'taking a spool out moves no grams'
    page.goto(BASE + '#/filamentos'); page.wait_for_timeout(1500)
    page.screenshot(path=f'{OUT}/705d-ranura-vacia.png')
    print('empty slot:', oIn['name'], 'out of A1 and back to storage, no grams moved')

    # ── 3. A part is deleted, not taken out as a print of its own ───
    piece = [x for x in data('projects') if 'Soporte mando' in x['name']][0]
    parts = sorted([x for x in data('prints') if x.get('projectId') == piece['id']], key=lambda x: x.get('plateIndex') or 0)
    iPrints = len(data('prints'))
    page.goto(BASE + '#/proyectos'); page.wait_for_timeout(1500)
    page.get_by_role('button', name='Todas').click(); page.wait_for_timeout(400)
    page.locator(f'#pieza-{piece["id"]}').get_by_role('button', name='Editar pieza').click()
    d = dialog(page)
    show_parts(d)
    d.locator('.part').last.get_by_role('button', name='Más acciones').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Eliminar la parte').click()
    page.get_by_text('Se elimina «').wait_for()
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/706-eliminar-parte.png')
    page.locator('.v-overlay--active').last.get_by_role('button', name='Eliminar').click()
    page.wait_for_timeout(2000)

    left = [x for x in data('prints') if x.get('projectId') == piece['id']]
    assert len(data('prints')) == iPrints - 1, 'the part is gone, not turned into a print'
    assert len(left) == len(parts) - 1, left
    assert [x for x in data('projects') if x['id'] == piece['id']], 'the piece stays'
    print('part deleted:', len(parts), '->', len(left), '| prints:', iPrints, '->', len(data('prints')))
    page.screenshot(path=f'{OUT}/707-pieza-sin-parte.png')

    # ── 4. A plate of a piece holds copies of the part, not complete pieces ──
    page.goto(BASE + '#/proyectos'); page.wait_for_timeout(1500)
    page.get_by_role('button', name='Todas').click(); page.wait_for_timeout(400)
    circles = page.locator('.plate__units')
    aTitles = [c.get_attribute('title') for c in circles.all()]
    assert aTitles and all('copias de esta parte' in (s or '') for s in aTitles), aTitles
    assert not any('piezas en esta placa' in (s or '') for s in aTitles), aTitles
    print('plates:', aTitles[:2])

    piece = [x for x in data('projects') if 'Soporte mando' in x['name']][0]
    page.locator(f'#pieza-{piece["id"]}').get_by_role('button', name='Editar pieza').click()
    d = dialog(page)
    assert d.get_by_label('Piezas completas').input_value() == str(piece['units'])
    show_parts(d)
    d.locator('.part').first.click()
    d = dialog(page)
    d.get_by_label('Copias de la parte en la placa').wait_for()
    print('part editor: the field counts copies of the part, piece units left alone')

    # ── 5. Price per kilo inside each option of the spool picker ───────
    d.locator('.usage-row__spool').first.scroll_into_view_if_needed()
    d.locator('.usage-row__spool').first.click()
    page.wait_for_timeout(600)
    aPrices = [x.strip() for x in page.locator('.v-overlay--active .v-list-item .v-list-item__append').all_inner_texts() if x.strip()]
    assert aPrices and all('/kg' in s for s in aPrices), aPrices
    print('spools offered:', aPrices[:3])
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/708-bobinas-precio-kg.png')
    page.keyboard.press('Escape'); page.wait_for_timeout(400)
    d.get_by_role('button', name='Cancelar').click(); page.wait_for_timeout(600)

    # ── 6. Complete pieces that do not match the copies of the plates ──
    page.goto(BASE + '#/proyectos'); page.wait_for_timeout(1200)
    page.get_by_role('button', name='Todas').click(); page.wait_for_timeout(400)
    page.locator(f'#pieza-{piece["id"]}').get_by_role('button', name='Editar pieza').click()
    d = dialog(page)
    field = d.get_by_label('Piezas completas')
    field.scroll_into_view_if_needed()
    field.fill('1')  # 4 copias por placa, 1 pieza: no cuadra
    d.get_by_text('Las placas dan para').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/709-aviso-piezas.png')
    d.get_by_role('button', name='Poner 4').click(); page.wait_for_timeout(400)
    assert field.input_value() == '4', field.input_value()
    assert d.get_by_text('Las placas dan para').count() == 0
    print('warning: shown with 1 piece and gone after «Poner 4»')

    # ── 7. One button adds the parts; no calibration in a spool ────────
    assert d.get_by_role('button', name='Añadir partes').count() == 1
    assert d.get_by_role('button', name='Parte en blanco').count() == 1
    assert d.get_by_role('button', name='Añadir parte', exact=True).count() == 0
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/710-botones-partes.png')

    # «Añadir partes» añade una parte por placa; comparar es «Actualizar desde .3mf»
    iBefore = len([x for x in data('prints') if x.get('projectId') == piece['id']])
    with page.expect_file_chooser() as fc:
        d.get_by_role('button', name='Añadir partes').click()
    fc.value.set_files(fixture('test-plates.3mf'))
    page.get_by_text('Partes desde un .3mf').wait_for(timeout=40000)
    page.wait_for_timeout(1200)
    page.screenshot(path=f'{OUT}/711-anadir-partes.png')
    page.locator('.v-overlay--active').last.get_by_role('button', name=re.compile(r'^Añadir \d+ partes?$')).click()
    page.wait_for_timeout(4000)
    iAfter = len([x for x in data('prints') if x.get('projectId') == piece['id']])
    assert iAfter > iBefore, (iBefore, iAfter)
    print('añadir partes:', iBefore, '->', iAfter, '(añade, no actualiza)')
    page.locator('.v-overlay--active').last.get_by_role('button', name='Cancelar').click(); page.wait_for_timeout(800)

    page.goto(BASE + '#/filamentos'); page.wait_for_timeout(1200)
    page.locator('.spool-card').first.click()
    d = dialog(page)
    d.get_by_label('Marca').wait_for()
    for sGone in ('Calibración', 'Factor K', 'Ratio de flujo', 'Fecha de calibración'):
        assert d.get_by_text(sGone, exact=True).count() == 0, sGone
    print('spool record: no calibration fields')

    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
