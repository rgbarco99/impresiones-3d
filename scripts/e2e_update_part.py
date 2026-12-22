"""Proyectos: el tiempo que queda por imprimir (placas pendientes y fallidas por repetir) y
«Actualizar la parte», que sustituye una parte por la placa de otro .3mf."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
undo_real_orders()  # pieces as they were before real orders made parts for customers

GATO = fixture('Gato bicolor.gcode.3mf')  # sliced: 3 plates with their own predicted time
assert GATO.exists(), f'falta el fixture {GATO}'
PS5 = fixture('Soporte mandoPS5.3mf')  # MakerWorld file with author and licence but no link
assert PS5.exists(), f'falta el fixture {PS5}'


def left_minutes(parts):
    """Same rule as remainingMinutes() in domain/calc.ts, to check what the screen says."""
    total, plates = 0, {}
    for part in parts:
        if part['status'] == 'Pendiente':
            total += part['minutes']
        plates.setdefault(part.get('plateIndex') or f"parte:{part['id']}", []).append(part)
    for group in plates.values():
        if any(x['status'] in ('OK', 'Pendiente', 'En curso') for x in group):
            continue
        total += sorted(group, key=lambda x: x['date'])[-1]['minutes']
    return total


def as_text(minutes):
    return f'{minutes // 60} h {minutes % 60:02d} min' if minutes >= 60 else f'{minutes} min'


def minutes_of(text):
    """«Quedan 7 h 05 min de impresión» -> 425."""
    oMatch = re.search(r'(?:(\d+) h )?(\d+) min', text)
    assert oMatch, text
    return int(oMatch.group(1) or 0) * 60 + int(oMatch.group(2))


def running_minutes(parts):
    """What the plates on the printer still have ahead: between 0 and their whole time, as the clock ticks."""
    return sum(x['minutes'] for x in parts if x['status'] == 'En curso')


def parts_of(project_id):
    return [x for x in data('prints') if x.get('projectId') == project_id]


def tracked(project):
    """Pieces listed in Proyectos, as isTracked() in domain/orderLines.ts decides."""
    if project.get('saleId'):
        return True
    if 'tracked' in project:
        return project['tracked']
    return any(x['status'] != 'Pendiente' for x in parts_of(project['id']))


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1887, 937)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. Projects: the time still ahead, per piece and for all of them
    piece = [x for x in data('projects') if tracked(x) and left_minutes(parts_of(x['id'])) > 0][0]
    expected = left_minutes(parts_of(piece['id']))
    assert expected > 0, f'la pieza «{piece["name"]}» no tiene nada pendiente'
    page.goto(BASE + '#/proyectos')
    page.locator('.piece').first.wait_for(timeout=20000)
    page.wait_for_timeout(1200)
    page.screenshot(path=f'{OUT}/740-proyectos-tiempo.png')  # the toolbar carries the total
    card = page.locator('.piece').filter(has_text=piece['name']).first
    card.scroll_into_view_if_needed()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/740b-pieza-tiempo.png')
    print('toolbar:', page.locator('.toolbar__left').inner_text())
    print(f'card «{piece["name"]}»:', card.locator('.piece__progress-row').inner_text().strip())
    # A plate on the printer adds what is left of it, which ticks down with the clock: hence the range
    iPieceRunning = running_minutes(parts_of(piece['id']))
    iPieceShown = minutes_of(card.locator('.piece__progress-row').inner_text())
    assert expected <= iPieceShown <= expected + iPieceRunning, (expected, iPieceShown, iPieceRunning)
    # The toolbar adds up every piece, plus what is left of the plates on the printer
    aTracked = [x for x in data('projects') if tracked(x)]
    iAll = sum(left_minutes(parts_of(x['id'])) for x in aTracked)
    iRunning = sum(running_minutes(parts_of(x['id'])) for x in aTracked)
    iShown = minutes_of(page.locator('.toolbar__left').inner_text())
    assert iAll <= iShown <= iAll + iRunning, (iAll, iShown, iRunning)

    # 2. One part updated from another .3mf: the plate takes its place
    target = [x for x in parts_of(piece['id']) if x['status'] == 'Pendiente'][0]
    print('part to update:', target['title'], '| plate', target.get('plateIndex'), '|', target['minutes'], 'min')
    card.get_by_role('button', name='Editar pieza').click()
    d = dialog(page)
    show_parts(d)
    row = d.locator('.part').filter(has_text=target['title']).first
    row.scroll_into_view_if_needed()
    row.get_by_role('button', name='Más acciones').click()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/741-menu-parte.png')
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Actualizar la parte').click()
    page.get_by_text('Placa que sustituye a la parte').wait_for(timeout=10000)
    with page.expect_file_chooser() as oChooser:
        dialog(page).locator('.dropzone').click()
    oChooser.value.set_files(GATO)
    page.get_by_text('Placa 2 · Peana').wait_for(timeout=30000)
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/742-elegir-placa.png')
    page.get_by_text('Placa 2 · Peana').click()
    page.wait_for_timeout(3000)
    d = dialog(page)
    oNew = d.locator('.part').filter(has_text='Peana').first
    oNew.wait_for(timeout=20000)
    oNew.scroll_into_view_if_needed()
    page.wait_for_timeout(500)
    page.screenshot(path=f'{OUT}/743-parte-actualizada.png')
    updated = [x for x in parts_of(piece['id']) if x['id'] == target['id']][0]
    print('updated part:', updated['title'], '| plate', updated['plateIndex'], '|', updated['minutes'], 'min |', updated.get('photo'))
    assert updated['title'] == 'Peana' and updated['plateIndex'] == 2, updated
    assert updated['minutes'] == 40, updated['minutes']  # 2400 s of the sliced file
    assert updated['photo'].startswith('photos/') and updated['photo'] != target.get('photo'), updated['photo']
    assert sum(u['grams'] for u in updated['usage']) > 0 and updated['status'] == 'Pendiente', updated
    stored = [x for x in data('projects') if x['id'] == piece['id']][0]
    plan = [x for x in (stored.get('plates') or []) if x['index'] == 2][0]
    assert plan['name'] == 'Peana' and plan['predictedMinutes'] == 40, plan
    assert not [x for x in (stored.get('plates') or []) if x['index'] == target.get('plateIndex')], 'la placa anterior sigue planificada'
    print('plate plan:', plan['name'], plan['predictedMinutes'], 'min |', round(plan.get('predictedG') or 0, 2), 'g')

    # 3. Back in Projects, the time left follows the new plate
    d.get_by_role('button', name='Cancelar').click()
    page.wait_for_timeout(1200)
    page.mouse.wheel(0, -4000)
    page.wait_for_timeout(400)
    card = page.locator('.piece').filter(has_text=piece['name']).first
    after = left_minutes(parts_of(piece['id']))
    assert after == expected - target['minutes'] + 40, (after, expected)
    iAfterShown = minutes_of(card.locator('.piece__progress-row').inner_text())
    assert after <= iAfterShown <= after + iPieceRunning, (after, iAfterShown, iPieceRunning)
    assert iAfterShown < iPieceShown, (iPieceShown, iAfterShown)  # the new plate is shorter
    page.screenshot(path=f'{OUT}/744-tiempo-tras-actualizar.png')
    print(f'time left: {as_text(iPieceShown)} -> {as_text(iAfterShown)} (en curso aparte: {as_text(iPieceRunning)})')

    # 4. A .3mf with author and licence but no model link says so
    page.get_by_role('button', name='Nueva por partes').click()
    d = dialog(page)
    with page.expect_file_chooser() as oChooser:
        d.get_by_role('button', name='Datos del .3mf').click()
    oChooser.value.set_files(PS5)
    d.get_by_text('No trae enlace al modelo').wait_for(timeout=20000)
    sNote = d.get_by_text('Del .3mf:').inner_text()
    print('note:', sNote)
    assert 'autor' in sNote and 'licencia' in sNote and not d.get_by_label('Enlace del modelo').input_value()
    d.locator('.form-section').filter(has_text='Pieza').first.scroll_into_view_if_needed()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/745-sin-enlace.png')
    browser.close()

print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
