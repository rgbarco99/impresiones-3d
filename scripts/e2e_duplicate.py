"""12/12 evening: a new piece repeats another one — «Duplicar otra» copies its parts as pending
(one per plate, from the last attempt that did not fail) with times, grams, spools and plate pictures."""
import json, re, sys
OUT = sys.argv[1]
sys.argv = ['x', OUT]
exec(open('/home/claude/scripts/e2e_maintenance.py').read().split("\nwith sync_playwright() as p:")[0])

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
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
