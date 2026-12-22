"""Consistencia entre dos dispositivos: un cambio que se queda en la cola de un equipo no puede volver
a poner su copia vieja encima de lo que otro cambió después. Reproduce lo que pasó el 22/12/2026 (una
parte marcada como fallida desde el móvil que el equipo principal revirtió al reconectarse)."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])


def item_named(sName):
    return [x for x in data('shopping') if x['item'] == sName][0]


def rename(page, sFrom, sTo):
    """Opens a shopping item of the list on screen and saves it with another name: one field, easy to follow."""
    oRow = page.locator('.shop-row').filter(has_text=sFrom).first
    oRow.wait_for(timeout=20000)
    oRow.click()
    oTitle = dialog(page).get_by_label('Nombre del artículo')
    oTitle.wait_for(timeout=10000)
    oTitle.fill(sTo)
    dialog(page).get_by_role('button', name='Guardar').click()
    page.wait_for_timeout(1200)


with sync_playwright() as p:
    browser = p.chromium.launch()

    # The article both devices are going to touch, and the piece nobody touches
    sOriginal = [x for x in data('shopping') if not x.get('bought')][0]['item']
    sId = item_named(sOriginal)['id']

    # ── 1. The main computer changes it with no network: the change waits in its queue ──
    desk = context(browser, 1500, 900)
    pcPage = desk.new_page(); watch(pcPage, 'desk')
    login(pcPage, True)
    # Going to the list before cutting the network: without it, and with no service worker, a reload loads nothing
    pcPage.goto(BASE + '#/compras')
    pcPage.locator('.shop-row').first.wait_for(timeout=20000)
    desk.set_offline(True)
    rename(pcPage, sOriginal, 'Artículo del equipo')
    pcPage.get_by_text('Artículo del equipo').first.wait_for(timeout=20000)
    pcPage.get_by_text('Sin conexión', exact=False).first.wait_for(timeout=10000)  # the chip counts what is queued
    pcPage.wait_for_timeout(400)
    pcPage.screenshot(path=f'{OUT}/800-equipo-sin-conexion.png')
    assert item_named(sOriginal)['item'] == sOriginal, 'sin red no puede haber llegado nada a GitHub'
    print('equipo sin conexión: el cambio se queda en la cola, GitHub sigue como estaba')

    # ── 2. The phone changes the same record, an hour later as far as the data is concerned ──
    phone = context(browser, 390, 844)
    pgPhone = phone.new_page(); watch(pgPhone, 'phone')
    login(pgPhone, False)
    pgPhone.goto(BASE + '#/compras')
    pgPhone.locator('.shop-row').first.wait_for(timeout=20000)
    rename(pgPhone, sOriginal, 'Artículo del móvil')
    pgPhone.wait_for_timeout(1500)
    assert item_named('Artículo del móvil')['id'] == sId, data('shopping')
    pgPhone.screenshot(path=f'{OUT}/801-movil.png')
    print('móvil: el cambio sube a GitHub ->', item_named('Artículo del móvil')['item'])

    # ── 3. The computer comes back: what the phone wrote stays, and it says so ──
    desk.set_offline(False)
    pcPage.goto(BASE + '#/compras')
    pcPage.get_by_text('Artículo del móvil').first.wait_for(timeout=30000)
    pcPage.wait_for_timeout(2500)
    assert pcPage.get_by_text('Artículo del equipo').count() == 0, 'la copia vieja no puede volver'
    oChip = pcPage.get_by_text('Cambio descartado')
    oChip.first.wait_for(timeout=20000)
    oChip.first.click()
    pcPage.get_by_text('otro dispositivo cambió lo mismo después', exact=False).first.wait_for(timeout=10000)
    pcPage.wait_for_timeout(400)
    pcPage.screenshot(path=f'{OUT}/802-equipo-aviso.png')
    pcPage.keyboard.press('Escape')

    # Nothing of this device reverts it afterwards either
    pcPage.goto(BASE)  # reloaded: the queue is read again from IndexedDB
    pcPage.get_by_text('Parámetros vigentes').wait_for(timeout=20000)
    pcPage.wait_for_timeout(2500)
    oItem = item_named('Artículo del móvil')
    assert oItem['id'] == sId, oItem
    assert not [x for x in data('shopping') if x['item'] == 'Artículo del equipo'], data('shopping')
    print('equipo reconectado: se queda «%s» y el aviso lo dice' % oItem['item'])

    # ── 4. A change of its own, with the other device quiet, does go up ──
    pcPage.goto(BASE + '#/compras')
    pcPage.locator('.shop-row').filter(has_text='Artículo del móvil').first.wait_for(timeout=20000)
    rename(pcPage, 'Artículo del móvil', 'Artículo del equipo, ya con red')
    pcPage.wait_for_timeout(2500)
    assert item_named('Artículo del equipo, ya con red')['id'] == sId
    pcPage.screenshot(path=f'{OUT}/803-equipo-guarda.png')
    print('equipo con red: su cambio llega a GitHub sin estorbo')

    desk.close(); phone.close(); browser.close()

aReal = [e for e in errors if '404' not in e and 'TUNNEL' not in e]  # the 404 is auth.json before the setup
print('console errors:', aReal or 'none')
assert not aReal, aReal
