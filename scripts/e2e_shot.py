"""«Leer captura» in the print editor with real screenshots (kept out of the repo): Bambu Studio fills
time, model + support, purge and spools by colour; Bambu Handy fills date, start, time, status and
spools by AMS slot. OCR files are served by the app (dist/ocr)."""
import base64, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
SHOTS = FIXTURES / 'shots'

def copy_image(page, name):
    b64 = base64.b64encode(open(SHOTS / name, 'rb').read()).decode()
    page.evaluate("""async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
    }""", b64)

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1500, 950)
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin='http://localhost:4173')
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)
    spools = {f['id']: f['name'] + ' ' + f.get('amsSlot', '') for f in data('filaments')}
    print('AMS:', sorted((f.get('amsSlot'), f['name']) for f in data('filaments') if f.get('amsSlot') not in (None, 'Guardado')))

    # 1. Bambu Studio, two colours
    page.goto(BASE + '#/'); page.wait_for_timeout(800)
    page.get_by_role('button', name='Nueva impresión').click()
    d = dialog(page)
    d.get_by_label('Nombre de la impresión').fill('Prueba captura Studio')
    copy_image(page, 'studio1.png')
    d.get_by_role('button', name='Leer captura').click()
    d.locator('.shot').wait_for(timeout=90000)
    print('studio notice:', d.locator('.shot').inner_text().replace('\n', ' | '))
    assert d.get_by_label('Tiempo total (min)').input_value() == '398'
    assert d.get_by_label('Modelo + soporte (g)').input_value() == '122.86'
    assert d.get_by_label('Expulsado + torre (g)').input_value() == '16.91'
    page.screenshot(path=f'{OUT}/320-captura-studio.png')
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    rec = [x for x in data('prints') if x['title'] == 'Prueba captura Studio'][0]
    print('saved studio:', rec['minutes'], rec['modelG'], rec['purgeG'], [(spools[u['filamentId']], u['grams']) for u in rec['usage']])
    assert sorted(u['grams'] for u in rec['usage']) == [10.16, 129.6]

    # 2. Bambu Handy: date, start, status and slots
    page.get_by_role('button', name='Nueva impresión').click()
    d = dialog(page)
    copy_image(page, 'handy1.png')
    d.get_by_role('button', name='Leer captura').click()
    d.locator('.shot').wait_for(timeout=90000)
    print('handy notice:', d.locator('.shot').inner_text().replace('\n', ' | '))
    assert d.get_by_label('Nombre de la impresión').input_value().startswith('Feliz Halloween')
    assert d.get_by_label('Tiempo total (min)').input_value() == '146'
    page.screenshot(path=f'{OUT}/321-captura-handy.png')
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    rec = [x for x in data('prints') if x['title'].startswith('Feliz Halloween')][-1]
    print('saved handy:', rec['date'], rec['status'], rec['minutes'], rec.get('startedAt'), 'rates' in rec, [(spools[u['filamentId']], u['grams']) for u in rec['usage']])
    assert rec['date'] == '2026-10-23' and rec['status'] == 'OK' and rec['minutes'] == 146 and 'rates' in rec

    # 3. Not a slice result
    page.get_by_role('button', name='Nueva impresión').click()
    d = dialog(page)
    page.evaluate("""async () => {
      const c = document.createElement('canvas'); c.width = 300; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#3a6'; g.fillRect(0, 0, 300, 200);
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/png')); await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    }""")
    d.get_by_role('button', name='Leer captura').click()
    d.get_by_text('No se reconoce la captura').wait_for(timeout=60000)
    print('not a slice result: explained')
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
