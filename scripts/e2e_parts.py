"""Impresiones por partes: la pieza se despliega en sus partes y sus importes cuadran, la imagen de
una parte sale de la placa de un .3mf, «Añadir partes» trae tiempo y gramos del fichero laminado, y
el enlace del modelo se abre. Las cifras salen de los datos y del .3mf, nunca escritas a mano."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
undo_real_orders()  # pieces as they were before real orders made parts for customers

PLATES_3MF = fixture('test-plates.3mf')          # Bambu Studio project: plates and renders, without slicing
SLICED_3MF = fixture('Gato bicolor.gcode.3mf')   # sliced: time, grams and colours of each plate
PLAIN_3MF = fixture('Prueba_bisagra.3mf')        # plain .3mf: only the model and its package thumbnail
for oFile in (PLATES_3MF, SLICED_3MF, PLAIN_3MF):
    assert oFile.exists(), f'falta el fixture {oFile}'
aPlates, aSliced = plates_of(PLATES_3MF), plates_of(SLICED_3MF)


def euros(sText):
    return round(float(re.sub(r'[^\d,]', '', sText).replace(',', '.') or 0), 2)


def column(page, sTitle):
    """1-based position of a column of the prints table, so the cells are read by name."""
    oHeads = page.locator('.prints-table thead th')
    for iIndex in range(oHeads.count()):
        if oHeads.nth(iIndex).inner_text().strip() == sTitle:
            return iIndex + 1
    raise AssertionError(f'no hay columna «{sTitle}»')


def parts_of(project_id):
    return [x for x in data('prints') if x.get('projectId') == project_id]


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1887, 937)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. A piece in parts is one row that unfolds, and its figures add up
    aPieces = [x for x in data('projects') if len(parts_of(x['id'])) >= 2]
    piece = sorted(aPieces, key=lambda x: (x['units'] > 1, len(parts_of(x['id']))), reverse=True)[0]
    aTitles = [x['title'] for x in parts_of(piece['id'])]
    page.goto(BASE + '#/impresiones')
    row = page.locator('tr').filter(has_text=piece['name']).first
    row.wait_for(timeout=20000)
    row.get_by_role('button', name='Desplegar partes').click()
    page.locator('tr.part-row').filter(has_text=aTitles[0]).first.wait_for(timeout=10000)
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/20-partes-tabla.png')
    iTotal, iPerUnit = column(page, 'Coste total'), column(page, '€ / ud')
    fPiece = euros(row.locator(f'td:nth-child({iTotal})').inner_text())
    aRows = [page.locator('tr.part-row').filter(has_text=sTitle).first for sTitle in aTitles]
    fParts = round(sum(euros(oRow.locator(f'td:nth-child({iTotal})').inner_text()) for oRow in aRows), 2)
    fUnit = euros(row.locator(f'td:nth-child({iPerUnit})').inner_text())
    print(f'«{piece["name"]}»: {fPiece} € = {fParts} € de {len(aTitles)} partes | {fUnit} € por pieza ({piece["units"]} uds)')
    assert abs(fPiece - fParts) <= 0.02, (fPiece, fParts)
    assert abs(fUnit - fPiece / piece['units']) <= 0.02, (fUnit, fPiece, piece['units'])

    # 2. The piece editor opens with the parts folded, and unfolds into one row per part
    page.get_by_text(piece['name']).first.click()
    d = dialog(page)
    d.locator('.parts-toggle').wait_for(timeout=20000)
    assert d.locator('.part').count() == 0, 'the parts must open folded'
    assert d.get_by_label('Piezas completas').is_visible(), 'the rest of the editor is in sight'
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/21-partes-plegadas.png')
    show_parts(d)
    assert d.locator('.part').count() == len(aTitles), d.locator('.part').count()
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/21b-partes-editor.png')
    print('piece editor: folded on opening,', len(aTitles), 'parts once unfolded')

    # 2b. The picker says which part holds each plate: by number, and by name when
    #     the .3mf was exported again and its plates moved about
    aOwn = [x for x in parts_of(piece['id']) if x.get('plateIndex')]
    with page.expect_file_chooser() as oChooser:
        d.get_by_role('button', name='Añadir partes').click()
    oChooser.value.set_files(PLATES_3MF)
    page.get_by_text(aPlates[0]['label']).wait_for(timeout=30000)
    mPlates = {x['index']: x for x in aPlates}
    for oPart in aOwn:
        oFrom = mPlates.get(oPart['plateIndex'])
        if not oFrom:
            continue
        sCard = page.locator('.plate').filter(has_text=oFrom['label']).first.inner_text()
        assert f'Ya es una parte: «{oPart["title"]}»' in sCard, (oFrom['label'], sCard)
    aFree = [x for x in aPlates if x['index'] not in {y['plateIndex'] for y in aOwn} and x['name'] not in {y['title'] for y in aOwn}]
    assert aFree, 'el .3mf no trae ninguna placa libre'
    assert 'Ya es una parte' not in page.locator('.plate').filter(has_text=aFree[0]['label']).first.inner_text()
    # A project saved without slicing brings no time and no grams: the picker says so
    assert 'Sin laminar' in page.locator('.v-overlay--active').last.inner_text(), 'falta el aviso del .3mf sin laminar'
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/21c-placas-ya-usadas.png')
    print('picker:', [(mPlates[x['plateIndex']]['label'], x['title']) for x in aOwn if x['plateIndex'] in mPlates], 'already parts')
    dialog(page).get_by_role('button', name='Cancelar').click()
    page.wait_for_timeout(600)
    d = dialog(page)

    # 3. The picture of a part, from a plate of a .3mf
    oPlate = [x for x in aPlates if x['name']][-1]  # a named plate, so the label is recognisable
    part = parts_of(piece['id'])[0]
    d.locator('.part').filter(has_text=part['title']).first.click()
    page.get_by_text(f'Parte de «{piece["name"]}»').wait_for()
    with page.expect_file_chooser() as oChooser:
        page.get_by_role('button', name='Placa del .3mf').last.click()
    oChooser.value.set_files(PLATES_3MF)
    page.get_by_text(oPlate['label']).wait_for(timeout=30000)
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/22-placas.png')
    page.get_by_text(oPlate['label']).click()
    page.get_by_text('Imagen guardada junto a los datos').wait_for(timeout=15000)
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/23-parte-con-placa.png')
    page.get_by_role('button', name='Guardar').last.click()
    page.wait_for_timeout(3000)
    stored = [x for x in data('prints') if x['id'] == part['id']][0]
    files = gh.files('impresiones-3d-data')
    assert stored['plateIndex'] == oPlate['index'] and stored['photo'].startswith('photos/'), stored
    assert stored['photo'] in files and len(files[stored['photo']]) > 1000, 'la imagen no se ha subido'
    print(f"imagen de placa: {stored['photo']} ({len(files[stored['photo']])} bytes), placa {stored['plateIndex']}")
    page.get_by_role('button', name='Cancelar').last.click()
    page.wait_for_timeout(600)

    # 3b. A plain .3mf (no plates from Bambu Studio): its thumbnail is the picture of the print
    page.get_by_role('button', name='Nueva impresión').click()
    d = dialog(page)
    with page.expect_file_chooser() as oChooser:
        d.get_by_role('button', name='Placa del .3mf').click()
    oChooser.value.set_files(PLAIN_3MF)
    page.get_by_text('Placa 1', exact=True).wait_for(timeout=30000)
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/23b-3mf-sin-placas.png')
    page.get_by_text('Placa 1', exact=True).click()
    page.get_by_text('Imagen guardada junto a los datos').wait_for(timeout=15000)
    d = dialog(page)
    sName = d.get_by_placeholder('Nombre de la impresión').input_value() or d.locator('.editor__title').input_value()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/23c-impresion-sin-placas.png')
    print(f'.3mf sin placas: «{sName}», imagen de la miniatura del fichero')
    assert sName and not sName.startswith('Placa '), f'el .3mf no ha dado su nombre a la impresión: {sName}'
    page.get_by_role('button', name='Cancelar').last.click()
    page.wait_for_timeout(600)

    # 4. A new piece takes its parts from a sliced .3mf: one per plate, with time and grams
    aKeep = aSliced[:2]
    page.get_by_role('button', name='Por partes').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Nueva pieza por partes').click()
    d = dialog(page)
    d.get_by_placeholder('Nombre de la pieza').fill('Pieza de prueba')
    with page.expect_file_chooser() as oChooser:
        d.get_by_role('button', name='Añadir partes').click()
    oChooser.value.set_files(SLICED_3MF)
    page.get_by_text(aSliced[0]['label']).wait_for(timeout=30000)
    assert 'Sin laminar' not in page.locator('.v-overlay--active').last.inner_text(), 'el fichero laminado no lleva ese aviso'
    for oDrop in aSliced[len(aKeep):]:
        page.locator('.plate').filter(has_text=oDrop['label']).first.click()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/24-placas-elegidas.png')
    page.get_by_role('button', name=f'Añadir {len(aKeep)} partes').click()
    d = dialog(page)
    d.locator('.part').filter(has_text=aKeep[0]['name']).wait_for(timeout=30000)
    page.wait_for_timeout(2000)
    page.screenshot(path=f'{OUT}/25-pieza-nueva.png')
    new = [x for x in data('projects') if x['name'] == 'Pieza de prueba'][0]
    aNew = sorted(parts_of(new['id']), key=lambda x: x['plateIndex'])
    assert [x['plateIndex'] for x in aNew] == [x['index'] for x in aKeep], aNew
    assert [x['minutes'] for x in aNew] == [x['minutes'] for x in aKeep], [x['minutes'] for x in aNew]
    assert all(x['status'] == 'Pendiente' and x['photo'].startswith('photos/') for x in aNew), aNew
    for oPart, oFrom in zip(aNew, aKeep):
        fGrams = sum(u['grams'] for u in oPart['usage'])
        assert abs(fGrams - sum(f['grams'] for f in oFrom['filaments'])) < 0.02, (oPart['title'], fGrams)
    print('pieza nueva:', [(x['title'], x['minutes'], round(sum(u['grams'] for u in x['usage']), 2)) for x in aNew])
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(1500)

    # 5. The model link opens in a new tab (the colours of a print come from its spools now)
    linked = [x for x in data('prints') if x.get('modelUrl') and not x.get('projectId')][0]
    page.get_by_text(linked['title']).first.click()
    page.get_by_text('Modelo y notas').wait_for()
    with ctx.expect_page(timeout=5000) as oPopup:
        dialog(page).get_by_role('button', name='Abrir enlace').click()
    assert oPopup.value.url.startswith(linked['modelUrl'][:30]), oPopup.value.url
    oPopup.value.close()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/26-modelo-y-notas.png')
    print(f'enlace del modelo: «{linked["title"]}» se abre en otra pestaña')
    page.get_by_role('button', name='Cancelar').last.click()
    ctx.close()

    # 6. Second device: the plate pictures come from the repo
    phone = context(browser, 390, 844)
    pg = phone.new_page(); watch(pg, 'phone')
    login(pg, False)
    pg.goto(BASE + '#/impresiones')
    pg.get_by_text(piece['name']).first.wait_for(timeout=20000)
    pg.get_by_role('button', name='Desplegar partes').first.click()
    pg.wait_for_timeout(1500)
    pg.screenshot(path=f'{OUT}/27-partes-movil.png')
    iLoaded = pg.evaluate("Array.from(document.images).filter(i => i.src.startsWith('blob:') && i.complete && i.naturalWidth > 0).length")
    assert iLoaded >= 1, 'no se ha cargado ninguna imagen del repo'
    print(f'segundo dispositivo: {iLoaded} imágenes del repo')
    browser.close()

print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
