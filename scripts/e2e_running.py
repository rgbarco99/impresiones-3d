"""Fase 8 · prints on the printer: start time, progress and expected end in Inicio; once the sliced
time is over, «Hecha» closes in one tap (date, spools, frozen rates) with undo and review; without
spools it opens the editor; quick menu on the phone flags the finished one."""
import re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
V1 = fixture('Gato bicolor.gcode.3mf')

def prints(title):
    return [x for x in data('prints') if x['title'] == title]

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1500, 950)
    page = ctx.new_page(); watch(page, 'desk')
    page.clock.install()
    login(page, True)

    # 1. A sliced plate goes to the printer: start stamped, progress and end shown
    page.goto(BASE + '#/')
    page.get_by_role('button', name='Desde un .3mf laminado').click()
    with page.expect_file_chooser() as fc:
        dialog(page).get_by_text('Seleccionar o arrastrar un .3mf').click()
    fc.value.set_files(V1)
    page.locator('.plate').filter(has_text='Placa 3 · Ojos').click()
    dialog(page).get_by_text('Resultado del corte').wait_for(timeout=20000)
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    eyes = prints('Ojos')[0]
    assert eyes['status'] == 'En curso' and eyes.get('startedAt') and eyes['usage'], eyes
    row = page.locator('.running').filter(has_text='Ojos')
    text = row.inner_text()
    print('running row:', text.replace('\n', ' | '))
    assert 'Empezó a las' in text and 'Quedan 20 min' in text and 'termina a las' in text, text
    assert row.locator('.running__progress-row span').inner_text().strip() == '0 %', row.inner_text()
    page.screenshot(path=f'{OUT}/300-en-impresora-progreso.png')

    # 1b. Half the sliced time gone, half the figure done: the bar says how much
    page.clock.fast_forward('00:10:00')
    row.get_by_text('Quedan 10 min').wait_for(timeout=40000)
    sPct = row.locator('.running__progress-row span').inner_text().strip()
    iPct = int(re.sub(r'\D', '', sPct))
    assert 45 <= iPct <= 55, (sPct, row.inner_text())
    print('progress:', sPct, 'of', eyes['minutes'], 'min sliced')
    page.screenshot(path=f'{OUT}/300b-en-impresora-porcentaje.png')

    # 2. The sliced time passes: Inicio asks, «Hecha» closes in one tap
    page.clock.fast_forward('00:25:00')
    row.get_by_text('Debería haber terminado').wait_for(timeout=40000)
    assert '¿Salió bien?' in row.inner_text()
    page.screenshot(path=f'{OUT}/301-en-impresora-terminada.png')
    row.get_by_role('button', name='Hecha').click()
    note = page.locator('.v-snackbar').filter(has_text='cerrada como correcta')
    note.wait_for()
    print('notice:', note.inner_text().replace('\n', ' | '))
    assert page.locator('.v-overlay--active .v-card').count() == 0 or not dialog(page).get_by_text('Resultado del corte').is_visible()
    page.screenshot(path=f'{OUT}/302-cerrada-con-deshacer.png')
    page.wait_for_timeout(2500)
    closed = [x for x in data('prints') if x['id'] == eyes['id']][0]
    assert closed['status'] == 'OK' and 'rates' in closed and closed['startedAt'] == eyes['startedAt'] and closed['usage'] == eyes['usage'], closed
    print('closed:', closed['status'], closed['date'], 'rates frozen, start kept')

    # 3. Undo puts it back on the printer exactly as it was
    note.get_by_role('button', name='Deshacer').click()
    page.wait_for_timeout(2500)
    back = [x for x in data('prints') if x['id'] == eyes['id']][0]
    assert back['status'] == 'En curso' and back['startedAt'] == eyes['startedAt'] and 'rates' not in back, back
    row.get_by_text('Debería haber terminado').wait_for()
    print('undo: back in progress with the same start')

    # 4. Close again and review: the editor shows the saved print
    row.get_by_role('button', name='Hecha').click()
    page.locator('.v-snackbar').filter(has_text='cerrada como correcta').get_by_role('button', name='Revisar').click()
    dialog(page).get_by_role('button', name='Guardar').wait_for()
    assert 'OK' in dialog(page).inner_text()
    dialog(page).get_by_role('button', name='Cerrar').click()
    page.wait_for_timeout(800)

    # 5. Without spools the editor opens instead
    page.get_by_role('button', name='Nueva impresión').click()
    dialog(page).get_by_label('Nombre de la impresión').fill('Prueba sin bobinas')
    dialog(page).get_by_label('Tiempo total (min)').fill('30')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    manual = prints('Prueba sin bobinas')[0]
    assert manual['status'] == 'En curso' and manual.get('startedAt'), manual
    page.locator('.running').filter(has_text='Prueba sin bobinas').get_by_role('button', name='Hecha').click()
    dialog(page).get_by_role('button', name='Guardar').wait_for()
    print('no spools: editor opened to complete it')
    dialog(page).get_by_role('button', name='Cerrar').click()
    page.wait_for_timeout(500)
    ctx.close()

    # 6. Phone: the quick menu flags the finished print
    ctx = context(browser, 390, 844)
    page = ctx.new_page(); watch(page, 'phone')
    page.clock.install()
    login(page, False)
    page.goto(BASE + '#/impresiones'); page.wait_for_timeout(1500)
    page.clock.fast_forward('01:30:00')
    page.wait_for_timeout(1500)
    page.get_by_role('button', name='Acciones rápidas').click()
    item = page.locator('.v-list-item').filter(has_text='Prueba sin bobinas')
    item.wait_for()
    print('phone menu item:', item.inner_text().replace('\n', ' | '))
    assert 'Debería haber terminado' in item.inner_text()
    page.screenshot(path=f'{OUT}/303-menu-movil.png')
    ctx.close()
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
