"""Ventas: sell from the print editor with a new customer, quick sale from Inicio with a referred customer,
a piece in parts, extras and unpaid; alerts; marking paid and delivered; selling a quote as an order;
repeating a sale as a gift; customers tab; statistics; phone layout."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
reset_shop_data()  # the steps count the quotes, cards and sales they create

def coll(name):
    try: return data(name)
    except KeyError: return []

def pick(page, text):
    page.locator('.v-overlay--active .v-list-item').filter(has_text=text).first.click()

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 1000)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # 1. From the print editor: «Vender» → dialog with the print, new customer in T2
    page.goto(BASE + '#/impresiones')
    page.locator('tr').filter(has_text=re.compile(r'Llavero Ghostface \(x4\)')).first.click()
    d = dialog(page)
    d.get_by_text('0 de 4 vendidas').wait_for()
    d.get_by_role('button', name='Vender', exact=True).click()
    dialog(page).locator('.head').get_by_text('Nueva venta').wait_for()
    sd = dialog(page)
    assert sd.get_by_role('combobox', name='Producto').input_value() == 'Llavero Ghostface (x4)'
    sd.get_by_role('combobox', name='Cliente').fill('Sergio')
    sd.get_by_text('Cliente nuevo: se guarda con el tier elegido.').wait_for()
    sd.get_by_role('radio', name=re.compile(r'^T2')).click()
    sd.get_by_role('spinbutton', name='Uds').fill('2')
    page.wait_for_timeout(300)
    facts = sd.locator('.line__facts').first.inner_text()
    suggested = sd.get_by_label('Precio/ud').input_value()
    print('line facts:', facts, '| price', suggested)
    assert '4 disponibles' in facts and 'T2:' in facts, facts
    page.screenshot(path=f'{OUT}/120-venta-desde-impresion.png')
    sd.get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    cust = coll('customers'); sales = coll('sales')
    assert len(cust) == 1 and cust[0]['name'] == 'Sergio' and cust[0]['circle'] == 'family', cust
    s1 = sales[0]
    assert s1['customerId'] == cust[0]['id'] and s1['lines'][0]['units'] == 2 and s1['paid'] and s1['status'] == 'Entregada', s1
    assert s1['lines'][0]['unitCost'] > 0 and s1['lines'][0]['price'] == s1['lines'][0]['suggestedPrice'], s1['lines'][0]
    print(f"sale 1: Sergio T2, 2 × {s1['lines'][0]['price']} €, cost {s1['lines'][0]['unitCost']:.3f} €/ud, paid by {s1['paymentMethod']}")
    page.locator('tr').filter(has_text=re.compile(r'Llavero Ghostface \(x4\)')).first.click()
    dialog(page).get_by_text('2 de 4 vendidas').wait_for()
    dialog(page).get_by_role('button', name='Cancelar').click()

    # 2. Inicio → Nueva venta: customer introduced by Sergio (T3 proposed), piece in parts, unpaid, ready, shipping
    page.goto(BASE + '#/')
    page.get_by_role('button', name='Nueva venta').click()
    sd = dialog(page)
    sd.get_by_role('combobox', name='Cliente').fill('Laura')
    sd.get_by_role('combobox', name='Presentado por').click()
    pick(page, 'Sergio')
    page.wait_for_timeout(300)
    assert sd.get_by_role('radio', name=re.compile(r'^T3')).get_attribute('aria-checked') == 'true'
    sd.get_by_role('combobox', name='Producto').click()
    pick(page, 'Soporte mando PS5 GTA VI')
    page.wait_for_timeout(300)
    t3 = sd.get_by_label('Precio/ud').input_value()
    sd.get_by_label('Precio/ud').fill('12')
    sd.get_by_role('button', name=re.compile(r'^Usar')).wait_for()
    sd.get_by_role('button', name='Lista', exact=True).click()
    sd.get_by_label('Cobrada', exact=True).uncheck()
    sd.get_by_role('button', name='Envío, embalaje u otro').click()
    sd.locator('.extra').first.get_by_label('Coste').fill('3')
    sd.locator('.extra').first.get_by_label('Cobrado').fill('3.5')
    page.wait_for_timeout(300)
    summary = sd.locator('.summary').inner_text()
    print('T3 suggested', t3, '| typed 12 | summary:', ' | '.join(x for x in summary.split('\n') if x.strip()))
    page.screenshot(path=f'{OUT}/121-venta-rapida.png')
    sd.get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    laura = [c for c in coll('customers') if c['name'] == 'Laura'][0]
    assert laura['circle'] == 'friend' and laura['referredBy'] == cust[0]['id'], laura
    s2 = [s for s in coll('sales') if s['customerId'] == laura['id']][0]
    assert s2['lines'][0]['source'] == 'project' and s2['lines'][0]['price'] == 12 and not s2['paid'] and s2['status'] == 'Lista' and 'paymentMethod' not in s2, s2
    assert s2['extras'] == [{'label': 'Envío', 'cost': 3, 'charged': 3.5}], s2['extras']
    assert s2['orderFee'] == 3 and s2['orderCost'] == 0, (s2['orderFee'], s2['orderCost'])
    print('order fee T3:', s2['orderFee'], '€')

    # 3. Alerts in Inicio
    page.get_by_text('18,50 € por cobrar').wait_for()
    page.get_by_text('Entregas pendientes').wait_for()
    print('alerts:', page.locator('.v-alert').filter(has_text='por cobrar').inner_text().replace('\n', ' '))
    page.screenshot(path=f'{OUT}/122-inicio-avisos.png')

    # 4. Ventas: figures, filter, mark paid and delivered
    page.locator('.v-alert').filter(has_text='por cobrar').click()
    page.wait_for_url(re.compile(r'.*#/ventas\?filtro=cobrar'))
    assert page.locator('.row').count() == 1
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/123-ventas-por-cobrar.png')
    page.get_by_role('button', name=re.compile(r'^Marcar como cobrada')).click()
    page.wait_for_timeout(300)
    page.get_by_role('button', name='Todas').click()
    page.get_by_role('button', name=re.compile(r'^Marcar como entregada')).click()
    page.wait_for_timeout(2500)
    s2 = [s for s in coll('sales') if s['customerId'] == laura['id']][0]
    assert s2['paid'] and s2['status'] == 'Entregada' and s2['paidAt'] and s2['paymentMethod'], s2
    figs = page.locator('.figures').inner_text()
    print('figures:', ' | '.join(x for x in figs.split('\n') if x.strip()))

    # 5. Repeat Sergio's sale for Laura as a gift
    page.locator('.row').filter(has_text='Sergio').click()
    sd = dialog(page)
    sd.get_by_role('button', name='Repetir').click()
    dialog(page).locator('.head').get_by_text('Nueva venta').wait_for()
    sd.get_by_role('combobox', name='Cliente').click()
    pick(page, 'Laura')
    sd.get_by_label('Precio/ud').fill('0')
    page.wait_for_timeout(300)
    sd.get_by_text(re.compile(r'^Regalo: ')).wait_for()
    sd.get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    gifts = [s for s in coll('sales') if all(l['price'] == 0 for l in s['lines'])]
    assert len(gifts) == 1 and gifts[0]['customerId'] == laura['id'] and gifts[0]['circle'] == 'friend', gifts
    print('gift saved:', gifts[0]['lines'][0]['units'], '×', gifts[0]['lines'][0]['title'])
    page.screenshot(path=f'{OUT}/124-ventas.png')

    # 6. Quote → order (Encargada, unpaid)
    page.goto(BASE + '#/calculadora?vista=calcular')
    page.get_by_role('button', name='A mano').click()
    page.get_by_role('spinbutton', name='Filamento').fill('120')
    page.get_by_role('button', name='Guardar presupuesto').click()
    page.get_by_role('button', name='Abrir').click()
    dialog(page).get_by_role('button', name='Vender').click()
    dialog(page).locator('.head').get_by_text('Nueva venta').wait_for()
    sd = dialog(page)
    sd.get_by_role('combobox', name='Cliente').click()
    pick(page, 'Sergio')
    page.wait_for_timeout(300)
    assert 'v-btn--active' in sd.get_by_role('button', name='Encargada', exact=True).get_attribute('class')
    assert not sd.get_by_label('Cobrada', exact=True).is_checked()
    sd.get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    order = [s for s in coll('sales') if s['lines'][0]['source'] == 'quote'][0]
    assert order['status'] == 'Encargada' and not order['paid'] and order['lines'][0]['quoteId'], order
    print('quote sold as order:', order['lines'][0]['title'], order['lines'][0]['price'], '€')

    # 7. Customers tab
    page.goto(BASE + '#/ventas')
    page.get_by_role('tab', name=re.compile(r'^Clientes')).click()
    rows = page.locator('.row').all_inner_texts()
    for r in rows: print('  customer:', ' | '.join(x for x in r.split('\n') if x.strip()))
    page.locator('.row').filter(has_text='Laura').click()
    dialog(page).get_by_label('Contacto').fill('@laura.prints')
    dialog(page).get_by_role('button', name='Guardar', exact=True).click()
    page.wait_for_timeout(2500)
    assert [c for c in coll('customers') if c['name'] == 'Laura'][0]['contact'] == '@laura.prints'
    page.screenshot(path=f'{OUT}/125-clientes.png')

    # 8. Statistics
    page.goto(BASE + '#/estadisticas')
    page.get_by_text('Ventas por tier').wait_for()
    page.get_by_text('Productos más rentables').scroll_into_view_if_needed()
    page.wait_for_timeout(500)
    page.locator('.chart-card').filter(has_text='Ventas por tier').screenshot(path=f'{OUT}/126-stats-ventas.png')
    ctx.close()

    # 9. Phone
    ctx = context(browser, 390, 844)
    page = ctx.new_page(); watch(page, 'phone')
    login(page, False)
    page.goto(BASE + '#/ventas')
    page.locator('.row').first.wait_for()
    page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/127-ventas-movil.png', full_page=True)
    page.get_by_role('button', name='Todas').click()
    page.locator('.row').filter(has_text='Laura').first.click()
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/128-venta-movil.png')
    browser.close()
print('console errors:', [e for e in errors if '404' not in e and 'TUNNEL' not in e] or 'none')
