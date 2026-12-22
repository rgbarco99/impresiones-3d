"""Compras: iconos por artículo, «Comprobar material» contra las bobinas de una pieza y «Leer captura»,
que saca los artículos de un ticket con el lector de texto de la propia app. Las cifras salen de los datos
sembrados y del ticket que se genera aquí, nunca escritas a mano."""
import json, re, sys
from pathlib import Path
OUT = sys.argv[1]
sys.argv = ['x', OUT]
SCRIPTS = Path(__file__).resolve().parent
exec((SCRIPTS / 'e2e_maintenance.py').read_text(encoding='utf-8').split("\nwith sync_playwright() as p:")[0])
undo_real_orders()

# ── A piece with plates still to print, and its spools left almost empty so something is missing ──
aPrints = data('prints')
aProjects = data('projects')


def pending_of(sProjectId):
    return [x for x in aPrints if x.get('projectId') == sProjectId and x['status'] == 'Pendiente' and x['usage']]


oPiece = next(x for x in sorted(aProjects, key=lambda p: -len(pending_of(p['id']))) if pending_of(x['id']))
mNeed = {}
for oPart in pending_of(oPiece['id']):
    for oUsage in oPart['usage']:
        mNeed[oUsage['filamentId']] = mNeed.get(oUsage['filamentId'], 0) + oUsage['grams']

oFilaments = json.loads(seed['data/filaments.json'])
mSpools = {x['id']: x for x in oFilaments['items']}
aUsed = [mSpools[sId] for sId in mNeed if sId in mSpools]
assert aUsed, mNeed
for oSpool in oFilaments['items']:
    bSameAsUsed = any(oSpool['material'] == oOther['material'] and oSpool['color'] == oOther['color'] for oOther in aUsed)
    if oSpool['id'] in mNeed:
        oSpool['usedBeforeG'] = oSpool['nominalWeightG'] - 5  # all but 5 g already spent
    elif bSameAsUsed and oSpool['status'] == 'Sin abrir':
        oSpool['status'] = 'Agotado'  # no spare to fall back on
seed['data/filaments.json'] = json.dumps(oFilaments, indent=2, ensure_ascii=False)
# The weighings of those spools would say otherwise: the stock starts from usedBeforeG
oStock = json.loads(seed['data/stock.json'])
oStock['items'] = [x for x in oStock['items'] if x['filamentId'] not in mNeed]
seed['data/stock.json'] = json.dumps(oStock, indent=2, ensure_ascii=False)
gh.heads['impresiones-3d-data'] = gh._new_commit(seed, None)

TICKET = [('Boquilla hardened 0.4', '12,90'), ('Tubo PTFE 1 m', '3,20'), ('Cinta Kapton 25 mm', '4,55')]
TICKET_HTML = (
    '<body style="margin:0;padding:28px;background:#fff;color:#000;font:26px/1.8 Arial,Helvetica,sans-serif">'
    '<div style="font-weight:700">FERRETERIA LA LLAVE</div><div>Fecha 22/12/2026</div><hr>'
    + ''.join(f'<div>{sName} &nbsp;&nbsp; {sPrice}</div>' for sName, sPrice in TICKET)
    + f'<hr><div>TOTAL &nbsp;&nbsp; {sum(float(p.replace(",", ".")) for _, p in TICKET):.2f}'.replace('.', ',')
    + '</div></body>'
)


def grams(sText):
    return float(re.sub(r'[^\d]', '', sText) or 0)


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = context(browser, 1600, 950)
    page = ctx.new_page(); watch(page, 'desk')
    login(page, True)

    # ── 1. Every article carries its icon ─────────────────────────────
    page.goto(BASE + '#/compras')
    page.locator('.shop-row').first.wait_for(timeout=20000)
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/900-compras.png')
    aNames = page.locator('.shop-row__name')
    assert aNames.count() > 0
    for iIndex in range(aNames.count()):
        assert aNames.nth(iIndex).locator('.v-icon').count() >= 1, f'la fila {iIndex} no lleva icono'
    assert page.locator('.group-head .v-icon').count() >= 1, 'los bloques llevan su icono'
    print(f'compras: {aNames.count()} artículos, todos con icono, y los bloques también')

    # ── 2. «Comprobar material»: what the piece needs against what is left ──
    page.get_by_role('button', name='Comprobar material').click()
    d = dialog(page)
    oPicker = d.locator('.head-row__piece')  # the visible field; Vuetify keeps a hidden input of its own
    oPicker.wait_for(timeout=10000)
    oPicker.click()
    page.get_by_role('option', name=oPiece['name'], exact=True).first.click()
    d.locator('.need-row').nth(1).wait_for(timeout=10000)
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/901-material.png')

    aRows = d.locator('.need-row:not(.need-row--head)')
    assert aRows.count() == len([x for x in mNeed if x in mSpools]), (aRows.count(), len(mNeed))
    for iIndex in range(aRows.count()):
        aCells = aRows.nth(iIndex).locator('[data-label]')
        fNeed, fLeft, fMissing = (grams(aCells.nth(iCell).inner_text()) for iCell in range(3))
        assert fMissing == max(0, round(fNeed - fLeft)), (fNeed, fLeft, fMissing)
        assert fMissing > 0, 'las bobinas se han sembrado casi vacías'
    sVerdict = d.locator('.head-row').inner_text()
    assert 'Faltan' in sVerdict, sVerdict
    print('material:', ' / '.join(sVerdict.splitlines()[-1:]))

    # What is missing goes to the list, with the price of the spool
    sSpool = aRows.first.locator('.font-weight-medium').first.inner_text()
    aBefore = {x['id'] for x in data('shopping')}
    aRows.first.get_by_role('button', name='Añadir', exact=False).click()
    page.wait_for_timeout(2500)
    aNew = [x for x in data('shopping') if x['id'] not in aBefore]
    assert len(aNew) == 1, aNew
    oAdded = aNew[0]
    assert oAdded['block'] == 'Filamento' and not oAdded['bought'] and sSpool.split()[-1] in oAdded['item'], oAdded
    assert oPiece['name'] in oAdded['purpose'], oAdded
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/902-material-anadido.png')
    print(f'material: «{oAdded["item"]}» a la lista por comprar ({oAdded.get("max")} €)')
    d.locator('.editor__actions').get_by_role('button', name='Cerrar').click()
    page.wait_for_timeout(500)

    # ── 3. «Leer captura»: a ticket read by the app's own OCR ──────────
    oTicket = ctx.new_page()
    oTicket.set_content(TICKET_HTML)
    sTicket = f'{OUT}/903-ticket.png'
    oTicket.screenshot(path=sTicket)
    oTicket.close()

    page.get_by_role('button', name='Leer captura').click()
    d = dialog(page)
    d.get_by_text('Seleccionar o arrastrar la captura').wait_for(timeout=10000)
    d.locator('input[type=file]').set_input_files(sTicket)
    d.locator('.read-row').first.wait_for(timeout=120000)  # the first read downloads the text reader
    page.wait_for_timeout(1500)
    page.screenshot(path=f'{OUT}/904-captura-leida.png')

    aRead = d.locator('.read-row')
    aPrices = [round(float(aRead.nth(i).locator('input[type=number]').input_value() or 0), 2) for i in range(aRead.count())]
    aTicketPrices = [round(float(sPrice.replace(',', '.')), 2) for _, sPrice in TICKET]
    assert aPrices and all(fPrice in aTicketPrices for fPrice in aPrices), (aPrices, aTicketPrices)
    assert len(aPrices) >= 2, aPrices  # OCR may drop a line; two of three is already useful
    print('captura:', aRead.count(), 'artículos leídos con los precios del ticket', aPrices)

    # The name is corrected and one line is marked as a printer spare
    oFirst = aRead.first
    oFirst.locator('input[type=text]').fill('Boquilla endurecida 0,4 (corregida)')
    aRead.nth(1).get_by_role('button', name='Recambio de la impresora', exact=False).click()
    page.wait_for_timeout(300)
    page.screenshot(path=f'{OUT}/905-captura-corregida.png')
    aBefore = {x['id'] for x in data('shopping')}
    iRead = aRead.count()  # the dialog closes on saving: counted before
    d.get_by_role('button', name='Añadir', exact=False).click()
    page.wait_for_timeout(3000)
    aNew = [x for x in data('shopping') if x['id'] not in aBefore]
    assert len(aNew) == iRead, (len(aNew), iRead)
    assert any(x['item'] == 'Boquilla endurecida 0,4 (corregida)' for x in aNew), [x['item'] for x in aNew]
    assert all(x['bought'] and x['purchaseDate'] and x['actualCost'] in aTicketPrices for x in aNew), aNew
    assert len([x for x in aNew if x['isPrinterSpare']]) == 1, aNew
    page.goto(BASE + '#/compras')
    page.get_by_role('button', name='Comprados').click()
    page.get_by_text('Boquilla endurecida 0,4 (corregida)').first.wait_for(timeout=20000)
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/906-compras-tras-captura.png')
    print('captura:', len(aNew), 'artículos guardados como comprados, uno marcado como recambio')

    browser.close()

aReal = [e for e in errors if '404' not in e and 'TUNNEL' not in e]
print('console errors:', aReal or 'none')
assert not aReal, aReal
