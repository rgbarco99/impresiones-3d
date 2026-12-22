"""Print editor after the 11/12 changes: no «Forma parte de» nor colour tags; a model link already
used elsewhere brings author and licence, a MakerWorld link without them says where they come from;
«Pegar imagen» and Ctrl+V store a copied picture with the data; no MakerWorld hint under the address."""
import re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])

PNG_JS = """async () => {
  const c = document.createElement('canvas'); c.width = 320; c.height = 200;
  const g = c.getContext('2d'); g.fillStyle = '#d33'; g.fillRect(0, 0, 320, 200); g.fillStyle = '#fff'; g.fillRect(100, 60, 120, 80);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  return blob.size;
}"""
CTRLV_JS = """async () => {
  const c = document.createElement('canvas'); c.width = 300; c.height = 300;
  const g = c.getContext('2d'); g.fillStyle = '#3a6'; g.fillRect(0, 0, 300, 300);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
  const dt = new DataTransfer(); dt.items.add(new File([blob], 'captura.png', { type: 'image/png' }));
  document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}"""

def open_print(page, title):
    page.goto(BASE + '#/impresiones'); page.wait_for_timeout(1200)
    page.locator('tr').filter(has_text=title).first.click()
    dialog(page).get_by_role('button', name='Guardar').wait_for()
    return dialog(page)

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1500, 950)
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin='http://localhost:4173')
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. Fields gone; MakerWorld link without credits explains where they come from
    d = open_print(page, 'Spider-Man Voronoi')
    text = d.inner_text()
    assert 'Forma parte de' not in text and 'Colores' not in text, 'old fields still there'
    assert 'Copiar dirección de imagen' not in text
    d.get_by_text('MakerWorld no permite leer la ficha del modelo').wait_for()
    print('editor: no «Forma parte de», no colour tags, credits hint shown')

    # 2. «Pegar imagen» with a copied picture
    size = page.evaluate(PNG_JS)
    d.get_by_role('button', name='Pegar imagen').click()
    d.get_by_text('Imagen guardada junto a los datos.').wait_for(timeout=15000)
    page.screenshot(path=f'{OUT}/310-editor-pegar-imagen.png')
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    spider = [x for x in data('prints') if x['title'] == 'Spider-Man Voronoi'][0]
    assert spider['photo'].startswith('photos/') and spider['photo'] in gh.files('impresiones-3d-data'), spider['photo']
    print(f'paste button: {size} B png -> {spider["photo"]} committed with the print')

    # 3. Author and licence typed on one print travel with its link to another
    d = open_print(page, 'Papelera Poop Bin')
    d.get_by_label('Diseño de').fill('Estudio de prueba')
    d.get_by_role('combobox', name='Licencia').fill('Standard Digital File License')
    page.keyboard.press('Tab')
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    link = [x for x in data('prints') if x['title'].startswith('Papelera Poop Bin')][0]['modelUrl']
    d = open_print(page, 'Spider-Man Voronoi')
    d.get_by_label('Enlace del modelo').fill(link)
    page.wait_for_timeout(500)
    assert d.get_by_label('Diseño de').input_value() == 'Estudio de prueba', d.get_by_label('Diseño de').input_value()
    assert d.get_by_role('combobox', name='Licencia').input_value() == 'Standard Digital File License'
    assert d.get_by_text('MakerWorld no permite leer la ficha del modelo').count() == 0
    print('link reuse: author and licence filled from the other print')
    d.get_by_role('button', name='Cerrar').click()
    page.wait_for_timeout(600)

    # 3b. «Diseño propio»: the author is the owner, locked and with its star
    d = open_print(page, 'Papelera Poop Bin')
    d.get_by_role('combobox', name='Licencia').fill('Diseño propio')
    page.keyboard.press('Tab')
    page.wait_for_timeout(500)
    oAuthor = d.get_by_label('Diseño de')
    assert oAuthor.input_value() == 'rgbarco99', oAuthor.input_value()
    assert oAuthor.get_attribute('readonly') is not None, 'el autor debe quedar bloqueado'
    assert d.locator('[aria-label="Diseño propio"]').count() == 1, 'falta la estrella'
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/310b-diseno-propio.png')
    d.get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(2500)
    own = [x for x in data('prints') if x['title'].startswith('Papelera Poop Bin')][0]
    assert own['designer'] == 'rgbarco99' and own['license'] == 'Diseño propio', own
    print('own design: author locked on', own['designer'], 'with a star')

    # 4. Ctrl+V inside a new print editor
    page.goto(BASE + '#/'); page.wait_for_timeout(1000)
    page.get_by_role('button', name='Nueva impresión').click()
    d = dialog(page)
    d.get_by_label('Nombre de la impresión').fill('Pegada con Ctrl+V')
    page.evaluate(CTRLV_JS)
    d.get_by_text('Imagen guardada junto a los datos.').wait_for(timeout=15000)
    assert d.get_by_label('Nombre de la impresión').input_value() == 'Pegada con Ctrl+V'
    page.screenshot(path=f'{OUT}/311-editor-ctrlv.png')
    print('ctrl+v: picture stored, typed text untouched')
    d.get_by_role('button', name='Cerrar').click()
    page.wait_for_timeout(500)

    # 5. Phone layout of the picture block
    ctx.close()
    ctx = context(browser, 390, 844)
    page = ctx.new_page(); watch(page, 'phone')
    login(page, False)
    page.goto(BASE + '#/impresiones'); page.wait_for_timeout(1200)
    page.get_by_text('Spider-Man Voronoi').first.click()
    d = dialog(page)
    d.get_by_role('button', name='Pegar imagen').scroll_into_view_if_needed()
    page.screenshot(path=f'{OUT}/312-editor-movil.png')
    ctx.close()
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
