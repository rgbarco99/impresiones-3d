"""«Leer captura» with a Bambu Studio table whose «Total» label OCR cannot read (shots/studio7.png, kept out
of the repo): the Total row is not taken for one more filament, so there are three spools and the slice
adds up to them. Then a spool is changed by hand: «Modelo + soporte» turns amber and its wand puts the grams
that make the slice match the spools."""
import base64, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
SHOTS = fixture('shots')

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

    # 1. Three filaments, no grey fourth one, slice = spools
    page.goto(BASE + '#/'); page.wait_for_timeout(800)
    page.get_by_role('button', name='Nueva impresión').click()
    d = dialog(page)
    d.get_by_label('Nombre de la impresión').fill('Prueba captura con Total')
    copy_image(page, 'studio7.png')
    d.get_by_role('button', name='Leer captura').click()
    d.locator('.shot').wait_for(timeout=90000)
    sNotice = d.locator('.shot').inner_text()
    print('notice:', sNotice.replace('\n', ' | '))
    assert d.locator('.shot__row').count() == 3, 'the Total row came in as a filament'
    assert '64,45 g' not in sNotice
    assert d.get_by_label('Modelo + soporte (g)').input_value() == '61.59'
    assert d.get_by_label('Expulsado + torre (g)').input_value() == '2.86'
    assert d.locator('.grams-field--warn').count() == 0, 'slice and spools should match'
    page.screenshot(path=f'{OUT}/1-captura-tres-bobinas.png')

    # 2. A spool changed by hand: the wand in «Modelo + soporte» squares it
    aGrams = d.get_by_label('Gramos')
    aGrams.first.fill(str(float(aGrams.first.input_value()) + 5))
    d.locator('.grams-field--warn').wait_for()
    fSpools = sum(float(aGrams.nth(i).input_value()) for i in range(aGrams.count()))
    print('hint:', d.locator('.grams-field--warn .v-messages').inner_text())
    d.locator('.grams-field--warn').scroll_into_view_if_needed()
    page.screenshot(path=f'{OUT}/2-varita-modelo.png')
    d.locator('.grams-field--warn').get_by_role('button').click()
    page.wait_for_timeout(300)
    fModel = float(d.get_by_label('Modelo + soporte (g)').input_value())
    print('model after wand:', fModel, 'spools:', round(fSpools, 2))
    assert abs(fModel + 2.86 - fSpools) < 0.011
    assert d.locator('.grams-field--warn').count() == 0
    page.screenshot(path=f'{OUT}/3-varita-aplicada.png')
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
