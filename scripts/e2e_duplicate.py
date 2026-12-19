"""12/12 evening: a new piece repeats another one — «Duplicar otra» copies its parts as pending
(one per plate, from the last attempt that did not fail) with times, grams, spools and plate pictures."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
undo_real_orders()  # pieces as they were before real orders made parts for customers

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1440, 900)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)
    source = [x for x in data('projects') if 'Soporte mando' in x['name']][0]
    parts = [x for x in data('prints') if x.get('projectId') == source['id']]
    before = len(data('prints'))
    page.goto(BASE + '#/impresiones'); page.wait_for_timeout(1500)
    page.get_by_role('button', name='Por partes').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text='Nueva pieza por partes').click()
    d = dialog(page)
    d.get_by_role('button', name='Duplicar otra').click()
    dd = page.locator('.v-overlay--active .v-card').last
    dd.get_by_role('combobox', name='Pieza o impresión').click()
    page.locator('.v-overlay--active .v-list-item').filter(has_text=source['name']).first.click()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/500-duplicar.png')
    dd.get_by_role('button', name='Duplicar', exact=True).click()
    page.wait_for_timeout(2000)
    d = dialog(page)
    rows = d.locator('.part')
    print('new piece:', d.get_by_label('Nombre').input_value() if d.get_by_label('Nombre').count() else '?', '| parts:', rows.count(), [r.inner_text().replace('\n', ' ') for r in rows.all()][:3])
    page.screenshot(path=f'{OUT}/501-duplicada.png')
    d.get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    projects = [x for x in data('projects') if x['name'] == source['name']]
    assert len(projects) == 2, projects
    new = [x for x in projects if x['id'] != source['id']][0]
    copies = [x for x in data('prints') if x.get('projectId') == new['id']]
    keys = {(x.get('plateIndex'), x['title']) for x in parts if x['status'] not in ('Fallida', 'Cancelada')}
    assert len(copies) == len(keys) and all(x['status'] == 'Pendiente' and not x.get('rates') and not x.get('saleId') for x in copies), copies
    assert sum(sum(u['grams'] for u in x['usage']) for x in copies) > 0 and len(data('prints')) == before + len(copies)
    assert new.get('photo') == source.get('photo') and new.get('designer') == source.get('designer')
    print('duplicated:', len(copies), 'pending parts,', round(sum(x['minutes'] for x in copies)), 'min', '| original untouched:', len([x for x in data('prints') if x.get('projectId') == source['id']]) == len(parts))

    # The piece in progress can be quoted: real cost of what is done, slicing of what is pending
    page.goto(BASE + '#/presupuestos?vista=calcular'); page.wait_for_timeout(1500)
    page.get_by_role('combobox', name=re.compile('Impresión correcta')).click()
    option = page.locator('.v-overlay--active .v-list-item').filter(has_text='en marcha').filter(has_text=source['name']).first
    print('picker:', option.inner_text().replace('\n', ' | '))
    option.click(); page.wait_for_timeout(1200)
    page.locator('.piece').get_by_text('Estimación').wait_for()
    page.screenshot(path=f'{OUT}/502-presupuesto-en-marcha.png')
    caption = page.locator('.piece').get_by_text('Pieza en marcha:').inner_text()
    value = page.locator('.cost__value').first.inner_text()
    print('estimate:', value, '|', caption)
    assert f'las {len(copies)} partes que faltan' in caption and value.strip() != '0,00 €'
    page.screenshot(path=f'{OUT}/502-presupuesto-en-marcha.png')
    page.get_by_role('button', name='Guardar presupuesto').click()
    page.get_by_text('Presupuesto guardado').wait_for()
    for _ in range(20):
        found = [q for q in data('quotes') if q.get('projectId') == new['id']]
        if found: break
        page.wait_for_timeout(1000)
    quote = found[0]
    assert quote['basis']['bEstimated'] and quote['basis']['iOpenParts'] == len(copies), quote['basis']
    row = page.locator('.saved').first
    row.get_by_role('button', name='Encargo por código').click()
    dialog(page).get_by_role('button', name='Crear código').click()
    dialog(page).locator('.code').wait_for(timeout=10000)
    print('quote of the piece in progress saved, commission', dialog(page).locator('.code').inner_text())
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
