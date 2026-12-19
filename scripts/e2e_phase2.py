"""Phase 2 and quick actions: G-code split from a .gcode.3mf, re-import after re-slicing,
Inicio quick actions (new print from a sliced file, finish, weigh, load spool) and the phone button."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
V1 = FIXTURES / 'Gato bicolor.gcode.3mf'
V2 = FIXTURES / 'Gato bicolor (1).gcode.3mf'

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. New piece from the sliced file: split read from the G-code
    page.goto(BASE + '#/proyectos')
    page.get_by_role('button', name='Nueva por partes').click()
    with page.expect_file_chooser() as fc:
        dialog(page).get_by_role('button', name='Partes desde .3mf').click()
    fc.value.set_files(V1)
    page.get_by_text('Placa 1 · Cuerpo bicolor').wait_for(timeout=20000)
    page.get_by_text('Fichero laminado: del G-code se separan').wait_for()
    page.screenshot(path=f'{OUT}/70-picker-laminado.png')
    page.get_by_role('button', name='Añadir 3 partes').click()
    page.wait_for_timeout(3000)
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(1500)
    gato = [x for x in data('projects') if x['name'] == 'Gato bicolor'][0]
    p1 = [pl for pl in gato['plates'] if pl['index'] == 1][0]
    assert abs(p1['modelG'] - 14.91) < 0.05 and abs(p1['purgeG'] - 3.28) < 0.05, p1
    assert gato['slicedForPrinter'] == 'X2D', gato
    part1 = [x for x in data('prints') if x.get('projectId') == gato['id'] and x['plateIndex'] == 1][0]
    assert abs(part1['modelG'] - p1['modelG']) < 0.01 and abs(part1['purgeG'] - p1['purgeG']) < 0.01, part1
    print(f"gcode split: plate 1 model+support {p1['modelG']} g, purge {p1['purgeG']} g; per filament {[(f['slot'], f.get('modelG'), f.get('supportG'), f.get('flushG'), f.get('towerG')) for f in p1['filaments']]}")

    # 2. Plate 2 printed
    card = page.locator('.piece').filter(has_text='Gato bicolor')
    card.locator('.plate').filter(has_text='Peana').get_by_role('button', name='Empezar').click()
    page.wait_for_timeout(1500)
    card.locator('.plate').filter(has_text='Peana').get_by_role('button', name='Hecha').click()
    dialog(page).get_by_text('Resultado del corte').wait_for()
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2000)

    # 3. Re-import the re-sliced file through "Partes desde .3mf": recognised as the same file
    card.get_by_role('button', name='Editar pieza').click()
    dialog(page).get_by_text('Partes', exact=True).wait_for()
    with page.expect_file_chooser() as fc:
        dialog(page).get_by_role('button', name='Partes desde .3mf').click()
    fc.value.set_files(V2)
    page.get_by_text('Actualizar desde .3mf').last.wait_for()
    page.get_by_text('Se comparan las placas', exact=False).count()
    dialog(page).get_by_text('Nueva parte pendiente').wait_for(timeout=20000)
    page.wait_for_timeout(500)
    print('reimport summary:', dialog(page).locator('.text-body-2').filter(has_text='placa').first.inner_text())
    page.screenshot(path=f'{OUT}/71-reimportar.png')
    dialog(page).get_by_role('button', name='Aplicar cambios').click()
    page.wait_for_timeout(3000)
    gato = [x for x in data('projects') if x['name'] == 'Gato bicolor'][0]
    plates = {pl['index']: pl for pl in gato['plates']}
    parts = {x['plateIndex']: x for x in data('prints') if x.get('projectId') == gato['id']}
    assert sorted(plates) == [1, 2, 4], sorted(plates)
    assert plates[1]['predictedMinutes'] == 88 and abs(parts[1]['modelG'] - 13.72) < 0.05 and parts[1]['minutes'] == 88, (plates[1], parts[1])
    assert parts[2]['status'] == 'OK' and plates[2]['predictedMinutes'] == 40
    assert 3 not in parts and parts[4]['status'] == 'Pendiente', sorted(parts)
    print('reimport: plate 1 updated (88 min, model 13.72 g), plate 2 printed kept, plate 3 pending part removed, plate 4 added')
    page.keyboard.press('Escape')
    page.wait_for_timeout(500)

    # 4. Inicio: new print from a sliced file, then finish it
    page.goto(BASE + '#/')
    page.get_by_text('En la impresora').wait_for()
    page.get_by_role('button', name='Desde un .3mf laminado').click()
    with page.expect_file_chooser() as fc:
        dialog(page).get_by_text('Seleccionar o arrastrar un .3mf').click()
    fc.value.set_files(V1)
    page.get_by_text('Placa 3 · Ojos').wait_for(timeout=20000)
    page.locator('.plate').filter(has_text='Placa 3 · Ojos').click()
    dialog(page).get_by_text('Resultado del corte').wait_for(timeout=20000)
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/72-nueva-desde-laminado.png')
    assert dialog(page).get_by_label('Modelo + soporte (g)').input_value() not in ('', '0')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2000)
    eyes = [x for x in data('prints') if x['title'] == 'Ojos' and not x.get('projectId')][0]
    assert eyes['status'] == 'En curso' and eyes['units'] == 2 and eyes['minutes'] == 20 and eyes['photo'].startswith('photos/'), eyes
    print(f"quick: print from sliced plate -> {eyes['units']} uds, {eyes['minutes']} min, model {eyes['modelG']} g, purge {eyes.get('purgeG')} g, usage {eyes['usage']}")
    page.locator('.running').filter(has_text='Ojos').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/73-inicio-en-impresora.png')
    # Spools and grams known: «Hecha» closes in one tap (e2e_running.py covers undo and review)
    page.locator('.running').filter(has_text='Ojos').get_by_role('button', name='Hecha').click()
    page.locator('.v-snackbar').filter(has_text='cerrada como correcta').wait_for()
    page.wait_for_timeout(2000)
    eyes = [x for x in data('prints') if x['id'] == eyes['id']][0]
    assert eyes['status'] == 'OK' and 'rates' in eyes, eyes
    print('quick: marked OK from Inicio with frozen rates')

    # 5. Weigh a spool
    page.get_by_role('button', name='Pesar bobina').click()
    dialog(page).get_by_label('Bobina').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='PLA Basic Blanco').first.click()
    dialog(page).get_by_label('Medido (g)').fill('750')
    dialog(page).get_by_label('Tara (g)').fill('250')
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/74-pesar.png')
    dialog(page).get_by_role('button', name='Guardar pesaje').click()
    page.wait_for_timeout(2000)
    white = [x for x in data('filaments') if x['name'] == 'PLA Basic Blanco'][0]
    weigh = [x for x in data('stock') if x['filamentId'] == white['id']]
    assert weigh and weigh[-1]['measuredG'] == 750 and weigh[-1]['tareG'] == 250, weigh
    print('quick: weighing saved (750 g, tare 250 g)')

    # 6. Load a spool into the AMS
    unopened = [x for x in data('filaments') if x['status'] == 'Sin abrir'][0]
    page.get_by_role('button', name='Cargar en el AMS').click()
    dialog(page).locator('.slot').filter(has_text='A2').click()
    before = [x for x in data('filaments') if x.get('amsSlot') == 'A2' and x['status'] != 'Agotado']
    dialog(page).get_by_label('Bobina que se carga').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text=unopened['name']).filter(has_text='Sin abrir').first.click()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/75-cargar-ams.png')
    dialog(page).get_by_role('button', name='Cargar').click()
    page.wait_for_timeout(2000)
    after = {x['id']: x for x in data('filaments')}
    assert after[unopened['id']]['amsSlot'] == 'A2' and after[unopened['id']]['status'] == 'En uso'
    if before:
        assert after[before[0]['id']]['amsSlot'] == 'Guardado'
    print(f"quick: {unopened['name']} loaded in A2 (En uso); previous {before[0]['name'] if before else 'none'} -> Guardado")
    ctx.close()

    # 7. Phone: floating button
    ctx = context(browser, 390, 844)
    page = ctx.new_page(); watch(page, 'phone')
    login(page, False)
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/78-movil-inicio.png')
    page.goto(BASE + '#/impresiones')
    page.get_by_role('button', name='Acciones rápidas').click()
    page.get_by_text('Cargar bobina en el AMS').wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/76-movil-fab.png')
    page.keyboard.press('Escape')
    page.goto(BASE + '#/estadisticas')
    page.get_by_text('Coste por mes').wait_for()
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/77-movil-stats.png', full_page=True)
    ctx.close()
    browser.close()

print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
