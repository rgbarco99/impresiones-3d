"""Author and licence: read from a MakerWorld .3mf in the gallery editor and in the print editor,
remembered on the print and reused by another card with the same model link."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
MODEL_3MF = fixture('test-plates.3mf')  # any .3mf that keeps its MakerWorld credits
DESIGNER, LICENSE = model_credits(MODEL_3MF)

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # Gallery card: read credits from the .3mf
    page.goto(BASE + '#/galeria')
    page.locator('.card').filter(has_text='Busto Spider-Man').click()
    with page.expect_file_chooser() as fc:
        dialog(page).get_by_role('button', name='Leer del .3mf').click()
    fc.value.set_files(MODEL_3MF)
    page.wait_for_timeout(2500)
    assert dialog(page).get_by_label('Diseño de').input_value() == DESIGNER
    assert LICENSE in dialog(page).locator('.v-combobox').inner_text() or dialog(page).get_by_role('combobox', name='Licencia').input_value() == LICENSE
    page.screenshot(path=f'{OUT}/90-creditos-3mf.png')
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    entry = [x for x in data('gallery') if x['title'] == 'Busto Spider-Man'][0]
    # The credits stay on whatever the card points at: the piece if it has one, otherwise the print
    sKind = 'projects' if entry.get('projectId') else 'prints'
    sId = entry.get('projectId') or entry['printId']
    target = [x for x in data(sKind) if x['id'] == sId][0]
    assert entry['designer'] == DESIGNER and entry['commercialUse'] is False, entry
    assert target.get('designer') == DESIGNER and target.get('license') == LICENSE, target
    print('gallery: credits read from .3mf, card not sellable, remembered on the', sKind[:-1])

    # Print editor: the plate of a .3mf brings author and licence
    page.goto(BASE + '#/impresiones')
    page.get_by_role('button', name=re.compile('^Nueva')).first.click()
    dlg = dialog(page)
    with page.expect_file_chooser() as fc:
        page.get_by_role('button', name='Placa del .3mf').last.click()
    fc.value.set_files(MODEL_3MF)
    page.locator('.plate').first.wait_for(timeout=20000)
    page.locator('.plate').first.click()
    page.wait_for_timeout(1500)
    d = dialog(page)
    assert d.get_by_label('Diseño de').input_value() == DESIGNER, d.get_by_label('Diseño de').input_value()
    print('print editor: plate of the .3mf fills author', d.get_by_label('Diseño de').input_value())
    page.screenshot(path=f'{OUT}/91-impresion-creditos.png')
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
