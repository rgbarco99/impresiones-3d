"""Every list search box: type, clear with the x button, no errors (the clear button sets the model to null)."""
import sys, re
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])

with sync_playwright() as p:
    browser = p.chromium.launch()
    for (w, h, tag) in [(1600, 1000, 'desk'), (390, 844, 'phone')]:
        ctx = context(browser, w, h)
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e))); page.on('console', lambda m: m.type == 'error' and 'Failed to load' not in m.text and errors.append(m.text[:160]))
        login(page, tag == 'desk')
        for route, extra in [('impresiones', None), ('filamentos', None), ('proyectos', None), ('compras', None), ('galeria', None), ('ventas', None), ('ventas', 'Clientes'), ('proyectos', 'Agrupar')]:
            page.goto(BASE + '#/' + route); page.wait_for_timeout(1200)
            scope = page
            if extra == 'Clientes':
                page.get_by_role('tab', name=re.compile('Clientes')).click(); page.wait_for_timeout(400)
            if extra == 'Agrupar':
                page.get_by_role('button', name=re.compile('^Agrupar')).click(); page.wait_for_timeout(600)
                scope = page.locator('.v-overlay--active .v-card').last
            box = scope.locator('input[placeholder^="Buscar"]:visible').first
            box.fill('xyz'); page.wait_for_timeout(300)
            box.locator('xpath=ancestor::div[contains(@class,"v-field")]').locator('.v-field__clearable .v-icon').click()
            page.wait_for_timeout(500)
            print(tag, route, extra or '', 'value after clear:', repr(box.input_value()), '| errors:', len(errors))
            if extra == 'Agrupar': page.keyboard.press('Escape')
        assert not errors, errors[:2]
        ctx.close()
    browser.close()
    print('OK: no errors')
