"""18/12: «Duplicar» in the editors — a single print and a piece in parts are copied as pending, of today, with
the rates in force and no order; plates holding several pieces show their count in a circle in Proyectos."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
from datetime import date
TODAY = date.today().isoformat()

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1440, 900)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # Proyectos: the count of pieces on a plate, in a circle
    page.goto(BASE + '#/proyectos'); page.wait_for_timeout(1500)
    page.get_by_role('button', name='Todas').click(); page.wait_for_timeout(500)
    circles = page.locator('.plate__units')
    print('plates with several pieces:', circles.count(), [c.get_attribute('aria-label') for c in circles.all()])
    assert circles.count() >= 1
    circles.first.scroll_into_view_if_needed()
    page.screenshot(path=f'{OUT}/600-circulo-placas.png')

    # A closed single print: its copy is pending, today, without frozen rates
    source = [x for x in data('prints') if not x.get('projectId') and x['status'] == 'OK' and x.get('rates')][0]
    before = len(data('prints'))
    page.goto(BASE + '#/impresiones'); page.wait_for_timeout(1500)
    page.get_by_placeholder(re.compile('Buscar')).first.fill(source['title'])
    page.wait_for_timeout(600)
    page.get_by_text(source['title']).first.click()
    d = dialog(page)
    d.get_by_role('button', name='Duplicar', exact=True).click()
    d.get_by_text('Copia creada como pendiente').wait_for()
    page.screenshot(path=f'{OUT}/601-impresion-duplicada.png')
    page.wait_for_timeout(1500)
    copies = [x for x in data('prints') if x['title'] == source['title'] and x['id'] != source['id']]
    assert len(data('prints')) == before + 1 and len(copies) == 1, copies
    copy = copies[0]
    assert copy['status'] == 'Pendiente' and copy['date'] == TODAY and 'rates' not in copy and 'saleId' not in copy, copy
    assert copy['usage'] == source['usage'] and copy['minutes'] == source['minutes']
    print('print copy:', copy['status'], copy['date'], '| rates' if copy.get('rates') else '| current rates')
    # Saving the open copy keeps it pending (the editor is on the copy, not the original)
    d.get_by_role('button', name='Guardar', exact=True).click(); page.wait_for_timeout(1500)
    assert [x for x in data('prints') if x['id'] == source['id']][0]['status'] == 'OK'

    # A piece in parts, from Proyectos: new piece with its parts pending and no order
    piece = [x for x in data('projects') if 'Soporte mando' in x['name']][0]
    parts = [x for x in data('prints') if x.get('projectId') == piece['id']]
    page.goto(BASE + '#/proyectos'); page.wait_for_timeout(1500)
    page.get_by_role('button', name='Todas').click(); page.wait_for_timeout(400)
    page.locator(f'#pieza-{piece["id"]}').get_by_role('button', name='Editar pieza').click()
    d = dialog(page)
    d.get_by_role('button', name='Duplicar', exact=True).click()
    d.get_by_text('Copia creada con').wait_for()
    page.wait_for_timeout(1500)
    page.screenshot(path=f'{OUT}/602-pieza-duplicada.png')
    news = [x for x in data('projects') if x['name'] == piece['name'] and x['id'] != piece['id']]
    assert len(news) == 1, news
    new = news[0]
    copies = [x for x in data('prints') if x.get('projectId') == new['id']]
    assert copies and all(x['status'] == 'Pendiente' and x['date'] == TODAY and 'rates' not in x for x in copies), copies
    assert 'saleId' not in new and len([x for x in data('prints') if x.get('projectId') == piece['id']]) == len(parts)
    print('piece copy:', len(copies), 'pending parts of', len(parts), '| units', new['units'], '| tracked', new.get('tracked'))
    print('rows in editor:', d.locator('.part').count(), '| circles:', d.locator('.part__units').count())
    d.get_by_role('button', name='Guardar', exact=True).click(); page.wait_for_timeout(1500)
    page.locator(f'#pieza-{new["id"]}').scroll_into_view_if_needed()
    page.screenshot(path=f'{OUT}/603-proyectos-copia.png')

    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
