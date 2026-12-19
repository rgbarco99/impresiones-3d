"""Estadísticas: renders with the real data, hover readout, table view, period filter, light/dark/mobile."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)
    page.goto(BASE + '#/estadisticas')
    page.get_by_text('Coste por mes').wait_for()
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/60-stats-dark.png', full_page=True)
    # Hover a column
    hits = page.locator('.column-chart__hit')
    n = hits.count()
    hits.nth(0).hover()
    page.wait_for_timeout(200)
    tip = page.locator('.chart-tip').first.inner_text()
    print('columns:', n, '| tooltip:', tip.replace('\n', ' / '))
    page.screenshot(path=f'{OUT}/61-stats-hover.png', clip={'x': 0, 'y': 0, 'width': 1600, 'height': 700})
    # Cumulative
    page.get_by_role('button', name='Acumulado').click()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/62-stats-acumulado.png', clip={'x': 0, 'y': 0, 'width': 1600, 'height': 700})
    # Table view of first card
    page.get_by_role('button', name='Ver como tabla').first.click()
    page.wait_for_timeout(300)
    print('table rows:', page.locator('.chart-card__table tbody tr').count())
    page.get_by_role('button', name='Ver como gráfico').first.click()
    # Period 30 days
    page.get_by_role('button', name='30 días').click()
    page.wait_for_timeout(400)
    print('30d figures:', page.locator('.figures--six .figure__value').all_inner_texts())
    page.get_by_role('button', name='Todo').click()
    print('all figures:', page.locator('.figures--six .figure__value').all_inner_texts())
    ctx.close()

    ctx = context(browser, 1600, 1000, 'light')
    page = ctx.new_page(); watch(page, 'light')
    login(page, False)
    page.goto(BASE + '#/estadisticas')
    page.get_by_text('Coste por mes').wait_for()
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/63-stats-light.png', full_page=True)
    ctx.close()

    ctx = context(browser, 390, 844)
    page = ctx.new_page(); watch(page, 'mobile')
    login(page, False)
    page.goto(BASE + '#/estadisticas')
    page.get_by_text('Coste por mes').wait_for()
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/64-stats-mobile.png', full_page=True)
    ctx.close()
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
