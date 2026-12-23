"""Proyectos: foto en grande y visor, enlace a la galería, agrupar impresiones ya hechas, pieza nueva
desde un .3mf laminado con sus bobinas propuestas, empezar y marcar una placa, y Compras.
Las piezas, las impresiones y las cifras salen de los datos y del .3mf, nunca escritas a mano."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
undo_real_orders()  # pieces as they were before real orders made parts for customers

SLICED_3MF = fixture('Gato bicolor.gcode.3mf')  # sliced: time, grams and colours of each plate
assert SLICED_3MF.exists(), f'falta el fixture {SLICED_3MF}'
aSliced = plates_of(SLICED_3MF)

# One gallery card, on a print that is not part of a piece: the button shows up there and nowhere else
aPrints = json.loads(seed['data/prints.json'])['items']
card_print = [x for x in aPrints if x['status'] == 'OK' and not x.get('projectId')][0]
seed['data/gallery.json'] = json.dumps({'schemaVersion': 1, 'items': [{
    'id': 'g-prueba', 'createdAt': '2026-12-10T00:00:00Z', 'updatedAt': '2026-12-10T00:00:00Z',
    'title': card_print['title'], 'printId': card_print['id'], 'photos': [], 'showPrintTime': True, 'published': True}]},
    indent=2, ensure_ascii=False)
gh.heads['impresiones-3d-data'] = gh._new_commit(seed, None)


def parts_of(project_id):
    return [x for x in data('prints') if x.get('projectId') == project_id]


def common_prefix(sLeft, sRight):
    """Name «Agrupar ya hechas» proposes: the words both titles start with (domain/parts.ts)."""
    aWords, aOther = sLeft.split(), sRight.split()
    aCommon = []
    for sWord, sSame in zip(aWords, aOther):
        if sWord.lower() != sSame.lower():
            break
        aCommon.append(sWord)
    return ' '.join(aCommon).strip(' ·:-|')


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1887, 937)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. Picture: bigger on hover, alone in a viewer on click (a part, whose picture is in the repo)
    piece = [x for x in data('projects') if any(y.get('photo', '').startswith('photos/') for y in parts_of(x['id']))][0]
    page.goto(BASE + '#/impresiones')
    row = page.locator('tr').filter(has_text=piece['name']).first
    row.wait_for(timeout=20000)
    row.get_by_role('button', name='Desplegar partes').click()
    thumb = page.locator('tr.part-row .thumb--zoom').first
    thumb.wait_for(timeout=10000)
    thumb.hover()
    page.locator('.thumb-preview').wait_for(timeout=5000)
    assert page.locator('.thumb-preview').count() == 1
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/30-foto-hover.png')
    thumb.click()
    page.locator('.lightbox__image').wait_for(timeout=5000)
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/31-foto-visor.png')
    assert page.locator('.v-overlay--active .editor').count() == 0, 'se ha abierto el editor en vez del visor'
    page.keyboard.press('Escape')
    page.wait_for_timeout(400)
    print('foto: se agranda al pasar por encima y se abre en el visor al pulsar')

    # 2. The gallery button, only on the print that has a card
    aGalleryRows = page.locator('tr').filter(has=page.get_by_role('button', name='Ver en la galería'))
    assert aGalleryRows.count() == 1 and card_print['title'] in aGalleryRows.first.inner_text(), aGalleryRows.count()
    aGalleryRows.first.get_by_role('button', name='Ver en la galería').click()
    page.wait_for_url(re.compile(r'.*#/galeria\?ficha=g-prueba'))
    print(f'galería: el botón sale solo en «{card_print["title"]}» y lleva a su ficha')

    # 3. Group prints already done: the name is proposed and both join one piece
    aLoose = [x for x in data('prints') if not x.get('projectId') and x['status'] == 'OK']
    aPair = [(x, y) for x in aLoose for y in aLoose if x is not y and y['title'].startswith(x['title'])][0]
    sName = common_prefix(aPair[0]['title'], aPair[1]['title'])
    page.wait_for_timeout(1200)
    page.keyboard.press('Escape')  # the card opens in a dialog; close it before leaving
    page.wait_for_timeout(500)
    page.goto(BASE + '#/impresiones')
    page.get_by_role('button', name='Por partes').wait_for(timeout=20000)
    page.get_by_role('button', name='Por partes').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Agrupar impresiones ya hechas').click()
    for oPrint in aPair:
        dialog(page).locator('.pick').filter(has_text=re.compile(rf'^{re.escape(oPrint["title"])}\s*\d')).first.click()
    page.wait_for_timeout(300)
    assert dialog(page).get_by_label('Nombre de la pieza').input_value() == sName, sName
    page.screenshot(path=f'{OUT}/32-agrupar.png')
    dialog(page).get_by_role('button', name='Agrupar 2').click()
    page.wait_for_timeout(2500)
    grouped = [x for x in data('projects') if x['name'] == sName][0]
    assert sorted(x['title'] for x in parts_of(grouped['id'])) == sorted(x['title'] for x in aPair)
    page.screenshot(path=f'{OUT}/33-agrupado.png')
    print(f'agrupar: «{sName}» propuesto, 2 impresiones unidas')

    # 4. Proyectos: a new piece from a sliced .3mf, with its spools proposed
    page.goto(BASE + '#/proyectos')
    page.get_by_role('button', name='Nueva por partes').click()
    dialog(page).get_by_placeholder('Nombre de la pieza').fill('Pieza de prueba')
    with page.expect_file_chooser() as oChooser:
        dialog(page).get_by_role('button', name='Añadir partes').click()
    oChooser.value.set_files(SLICED_3MF)
    page.get_by_text(aSliced[0]['label']).wait_for(timeout=30000)
    page.get_by_role('button', name=f'Añadir {len(aSliced)} partes').click()
    dialog(page).locator('.part').filter(has_text=aSliced[0]['name']).wait_for(timeout=30000)
    page.wait_for_timeout(2000)
    # «Diseño propio» fills the author with the owner, locked and with its star
    dialog(page).get_by_role('combobox', name='Licencia').fill('Diseño propio')
    page.keyboard.press('Tab')
    page.wait_for_timeout(500)
    oAuthor = dialog(page).get_by_label('Diseño de')
    assert oAuthor.input_value() == 'rgbarco99', oAuthor.input_value()
    assert oAuthor.get_attribute('readonly') is not None, 'el autor debe quedar bloqueado'
    assert dialog(page).locator('[aria-label="Diseño propio"]').count() == 1, 'falta la estrella'
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/33b-diseno-propio.png')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(1500)
    new = [x for x in data('projects') if x['name'] == 'Pieza de prueba'][0]
    assert new['designer'] == 'rgbarco99' and new['license'] == 'Diseño propio', new
    print('diseño propio: la pieza queda a nombre de', new['designer'])
    assert [x['index'] for x in new['plates']] == [x['index'] for x in aSliced], new['plates']
    first = [x for x in parts_of(new['id']) if x['plateIndex'] == aSliced[0]['index']][0]
    mSpools = {x['id']: x['name'] for x in data('filaments')}
    fGrams = sum(u['grams'] for u in first['usage'])
    assert abs(fGrams - sum(f['grams'] for f in aSliced[0]['filaments'])) < 0.02, first['usage']
    assert len(first['usage']) == len(aSliced[0]['filaments']), first['usage']
    print(f"proyectos: placas guardadas; «{first['title']}» propone",
          [(mSpools.get(u['filamentId'], 'sin bobina'), u['grams']) for u in first['usage']])

    page.get_by_text('Pieza de prueba').first.wait_for()
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/34-proyectos.png')
    card = page.locator('.piece').filter(has_text='Pieza de prueba')
    plate = card.locator('.plate').filter(has_text=first['title'])
    plate.get_by_role('button', name='Empezar').click()
    page.wait_for_timeout(2000)
    assert [x for x in data('prints') if x['id'] == first['id']][0]['status'] == 'En curso'
    plate.get_by_role('button', name='Hecha').click()
    dialog(page).get_by_text('Resultado del corte').wait_for(timeout=10000)
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/35-marcar-hecha.png')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    done = [x for x in data('prints') if x['id'] == first['id']][0]
    assert done['status'] == 'OK' and 'rates' in done, done
    page.screenshot(path=f'{OUT}/36-proyectos-tras-marcar.png')
    print('proyectos: placa empezada (En curso) y marcada como impresa (OK, con tarifas congeladas)')

    # 4b. Los filtros de partes: cada botón deja las suyas, y una pieza sin ninguna desaparece
    aPieceParts = parts_of(new['id'])
    iDone = len([x for x in aPieceParts if x['status'] == 'OK'])
    iOpen = len([x for x in aPieceParts if x['status'] in ('Pendiente', 'En curso')])
    iFailed = len([x for x in aPieceParts if x['status'] in ('Fallida', 'Cancelada')])
    assert iDone and iOpen and not iFailed, (iDone, iOpen, iFailed)  # the piece as the steps above left it
    oParts = page.locator('.toolbar__parts')
    oDone = oParts.get_by_role('button', name='Mostrar las partes hechas')
    oOpen = oParts.get_by_role('button', name='Mostrar las partes pendientes o en curso')
    oFailed = oParts.get_by_role('button', name='Mostrar las partes fallidas')
    card = page.locator('.piece').filter(has_text='Pieza de prueba')
    assert card.locator('.plate').count() == len(aPieceParts), 'de inicio salen todas las partes'
    def plates():
        page.wait_for_timeout(400)
        return card.locator('.plate').count()
    oDone.click()  # with the three on, a click leaves only that one
    assert plates() == iDone, card.locator('.plate').count()
    assert f'{iDone} de {len(aPieceParts)} partes' in card.inner_text()
    page.screenshot(path=f'{OUT}/36b-filtro-hechas.png')
    oOpen.click()  # from then on each click adds its group...
    assert plates() == len(aPieceParts)
    oDone.click()  # ...or takes it away
    assert plates() == iOpen
    page.screenshot(path=f'{OUT}/36c-filtro-pendientes.png')
    oFailed.click(); oOpen.click()  # «fallidas» alone: this piece has none
    page.wait_for_timeout(400)
    assert card.count() == 0, 'la pieza sin partes fallidas debe desaparecer'
    page.screenshot(path=f'{OUT}/36d-filtro-fallidas.png')
    oDone.click(); oOpen.click()  # back to the three
    assert plates() == len(aPieceParts)
    oOpen.click()  # and again, a click on the three leaves only that one
    assert plates() == iOpen
    oDone.click(); oFailed.click()
    assert plates() == len(aPieceParts)
    print(f'filtros de partes: {iDone} hechas, {iOpen} pendientes, y sin fallidas la pieza no sale')

    # 4c. A failed part adds nothing to the time left; «Repetir» in its editor queues it again
    def fmt_minutes(iMinutes):
        return f'{iMinutes // 60} h {iMinutes % 60:02d} min' if iMinutes >= 60 else f'{iMinutes} min'
    aFailed = [x for x in data('prints') if x.get('projectId') and x['status'] == 'Fallida'
               and any(y.get('projectId') == x['projectId'] and y['status'] == 'Pendiente' for y in data('prints'))]
    assert aFailed, 'hace falta una pieza con una parte fallida y alguna pendiente'
    failed = aFailed[0]
    piece = [x for x in data('projects') if x['id'] == failed['projectId']][0]
    def left_of(project_id):
        return sum(x['minutes'] for x in parts_of(project_id) if x['status'] == 'Pendiente')
    page.get_by_role('button', name='Todas', exact=True).first.click()
    card = page.locator('.piece').filter(has_text=piece['name'])
    card.first.wait_for(timeout=10000)
    assert f'Quedan {fmt_minutes(left_of(piece["id"]))}' in card.inner_text(), card.inner_text()[:400]
    card.locator('.piece__thumb, img').first.scroll_into_view_if_needed()
    page.screenshot(path=f'{OUT}/36e-quedan-solo-pendientes.png')
    iBefore = left_of(piece['id'])
    card.locator('.plate').filter(has_text=failed['title']).filter(has_text='Fallida').first.locator('.plate__name').click()
    d = dialog(page)
    oRetry = d.get_by_role('button', name='Repetir')
    oRetry.wait_for(timeout=5000)
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/36f-editor-fallida-repetir.png')
    oRetry.click()
    page.wait_for_timeout(1500)
    d.get_by_text('Repetición creada como pendiente').wait_for(timeout=5000)
    page.keyboard.press('Escape')
    page.wait_for_timeout(2500)
    assert left_of(piece['id']) == iBefore + failed['minutes'], (left_of(piece['id']), iBefore, failed['minutes'])
    assert f'Quedan {fmt_minutes(iBefore + failed["minutes"])}' in card.inner_text()
    print(f'tiempo que queda: «{piece["name"]}» suma solo lo pendiente; «Repetir» en «{failed["title"]}» añade {failed["minutes"]} min')

    # 5. Compras: ticking an item with no cost opens the editor
    item = [x for x in data('shopping') if not x.get('bought')][0]
    page.goto(BASE + '#/compras')
    page.locator('.shop-row').filter(has_text=item['item']).first.wait_for(timeout=20000)
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/37-compras.png')
    page.locator('.shop-row').filter(has_text=item['item']).get_by_role('checkbox').click()
    dialog(page).get_by_label('Coste real (€)').fill('6.4')
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/38-compra-editor.png')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    bought = [x for x in data('shopping') if x['item'] == item['item']][0]
    assert bought['bought'] and bought['actualCost'] == 6.4 and bought.get('purchaseDate'), bought
    print(f'compras: «{item["item"]}» marcada abre el editor y queda comprada por 6,40 € con fecha')
    page.get_by_role('button', name='Todos').click()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/39-compras-todos.png')
    ctx.close()

    # 6. Phone
    phone = context(browser, 390, 844)
    pg = phone.new_page(); watch(pg, 'phone')
    login(pg, False)
    pg.goto(BASE + '#/proyectos')
    pg.get_by_text('Pieza de prueba').first.wait_for(timeout=20000)
    pg.wait_for_timeout(800)
    pg.screenshot(path=f'{OUT}/40-proyectos-movil.png')
    pg.goto(BASE + '#/compras')
    # «Por comprar» is the filter by default, so the one just bought is no longer listed
    pending = [x for x in data('shopping') if not x.get('bought')][0]
    pg.locator('.shop-row').filter(has_text=pending['item']).first.wait_for(timeout=20000)
    pg.wait_for_timeout(500)
    pg.screenshot(path=f'{OUT}/41-compras-movil.png')
    browser.close()

print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
