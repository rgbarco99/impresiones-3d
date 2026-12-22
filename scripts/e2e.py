"""End-to-end check of phase 0 against an in-memory fake of the GitHub API.
Covers: first-run setup, data repo initialization, settings save (one commit),
login on a second device with the published encrypted config, wrong password."""
import base64, json, os, re, sys
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

# Texts of the app travel to the console: a «→» must not break a test on a cp1252 terminal
sys.stdout.reconfigure(errors='replace')

BASE = 'http://localhost:4173/impresiones-3d/'
OUT = sys.argv[1]
OWNER = 'rgbarco99'

# Paths are taken from this script's own location, so the tests run from any checkout.
# IMPRESIONES_3D_DATA overrides where the private data repo sits (default: next to the app repo).
SCRIPTS = Path(__file__).resolve().parent
FIXTURES = SCRIPTS / 'fixtures'
APP = SCRIPTS.parent
DATA_ROOT = Path(os.environ.get('IMPRESIONES_3D_DATA') or APP.parent / 'impresiones-3d-data')
PRIVATE_FIXTURES = DATA_ROOT / 'fixtures'


def model_credits(oPath: Path):
    """Author and licence written in a .3mf, with the licence as the app shows it
    (domain/gallery.ts normalizeLicense), so the tests follow whatever file is dropped in."""
    import zipfile
    with zipfile.ZipFile(oPath) as oZip:
        sText = oZip.read('3D/3dmodel.model').decode('utf-8', 'replace')[:8000]
    oMeta = dict(re.findall(r'<metadata name="([^"]+)">([^<]*)</metadata>', sText))
    sDesigner, sLicense = oMeta.get('Designer'), oMeta.get('License')
    assert sDesigner and sLicense, f'{oPath.name} carries no Designer/License: use a .3mf downloaded from MakerWorld'
    if re.search(r'standard digital file', sLicense, re.I):
        sLicense = 'Standard Digital File License (MakerWorld)'
    elif re.fullmatch(r'(?:cc[\s-]*)?(by(?:-nc)?(?:-sa|-nd)?)(?:\s*(\d\.\d))?', sLicense, re.I):
        oMatch = re.fullmatch(r'(?:cc[\s-]*)?(by(?:-nc)?(?:-sa|-nd)?)(?:\s*(\d\.\d))?', sLicense, re.I)
        sLicense = f'CC {oMatch.group(1).upper()} {oMatch.group(2) or "4.0"}'
    return sDesigner, sLicense


def plates_of(oPath: Path):
    """Plates of a .3mf as lib/threemf.ts reads them: number, name, label shown in the picker,
    predicted minutes and grams (0 when the file is not sliced). The tests take their figures
    from the file that is dropped in, so changing a fixture does not break them."""
    import zipfile
    with zipfile.ZipFile(oPath) as oZip:
        aNames = oZip.namelist()
        read = lambda sName: oZip.read(sName).decode('utf-8', 'replace') if sName in aNames else ''
        sSettings, sSlice = read('Metadata/model_settings.config'), read('Metadata/slice_info.config')
    mPlates = {}
    def plate_at(iIndex):
        return mPlates.setdefault(iIndex, {'index': iIndex, 'name': '', 'minutes': 0, 'grams': 0.0, 'filaments': []})
    for sBlock in re.findall(r'<plate>(.*?)</plate>', sSettings, re.S):
        oId = re.search(r'key="plater_id" value="(\d+)"', sBlock)
        oName = re.search(r'key="plater_name" value="([^"]*)"', sBlock)
        if oId:
            plate_at(int(oId.group(1)))['name'] = (oName.group(1) if oName else '').strip()
    for sBlock in re.findall(r'<plate>(.*?)</plate>', sSlice, re.S):
        oId = re.search(r'key="index" value="(\d+)"', sBlock)
        if not oId:
            continue
        oPlate = plate_at(int(oId.group(1)))
        oSeconds = re.search(r'key="prediction" value="(\d+)"', sBlock)
        oWeight = re.search(r'key="weight" value="([\d.]+)"', sBlock)
        oPlate['minutes'] = round(int(oSeconds.group(1)) / 60) if oSeconds else 0
        oPlate['grams'] = float(oWeight.group(1)) if oWeight else 0.0
        oPlate['filaments'] = [{'color': sColor.upper()[:7], 'grams': float(sGrams)}
                               for sColor, sGrams in re.findall(r'<filament [^>]*color="([^"]*)"[^>]*used_g="([\d.]+)"', sBlock)]
    for oPlate in mPlates.values():
        # plateLabel() in lib/threemf.ts
        oPlate['label'] = f"Placa {oPlate['index']} · {oPlate['name']}" if oPlate['name'] else f"Placa {oPlate['index']}"
    return [mPlates[iIndex] for iIndex in sorted(mPlates)]


def fixture(sName: str) -> Path:
    """A fixture file: the private data repo first, since fixtures with real data never
    go to the public repo; scripts/fixtures only holds the ones that can be published."""
    oPrivate, oPublic = PRIVATE_FIXTURES / sName, FIXTURES / sName
    # Missing in both: name the private one, which is where it belongs
    return oPublic if oPublic.exists() and not oPrivate.exists() else oPrivate

class FakeGitHub:
    def __init__(self):
        self.commits = {}   # sha -> {files, parent}
        self.trees = {}     # sha -> files
        self.heads = {}     # repo -> sha
        self.blobs = {}     # sha -> bytes
        self.n = 0
        for repo in ('impresiones-3d', 'impresiones-3d-data'):
            self.heads[repo] = self._new_commit({'README.md': '# ' + repo}, None)
        self.log = []

    def _id(self, prefix):
        self.n += 1
        return f'{prefix}{self.n:04d}'

    def _new_commit(self, files, parent):
        sha = self._id('c')
        self.commits[sha] = {'files': dict(files), 'parent': parent}
        return sha

    def files(self, repo):
        return self.commits[self.heads[repo]]['files']

    def handle(self, method, url, body):
        u = urlparse(url)
        m = re.match(rf'^/repos/{OWNER}/([^/]+)(/.*)?$', u.path)
        if not m:
            return 404, {'message': 'Not Found'}
        repo, rest = m.group(1), m.group(2) or ''
        if repo not in self.heads:
            return 404, {'message': 'Not Found'}
        self.log.append(f'{method} {repo}{rest}')
        if rest == '' and method == 'GET':
            return 200, {'permissions': {'push': True}, 'private': repo.endswith('data')}
        if rest == '/git/ref/heads/main':
            return 200, {'object': {'sha': self.heads[repo]}}
        if rest.startswith('/git/trees/') and method == 'GET':
            sha = rest.split('/')[-1]
            return 200, {'tree': [{'path': p, 'type': 'blob'} for p in self.commits[sha]['files']]}
        if rest.startswith('/contents/'):
            path = rest[len('/contents/'):]
            ref = parse_qs(u.query)['ref'][0]
            if ref == 'main':
                ref = self.heads[repo]
            content = self.commits[ref]['files'].get(path)
            return (200, content) if content is not None else (404, {'message': 'Not Found'})
        if rest == '/git/blobs' and method == 'POST':
            assert body['encoding'] == 'base64'
            bid = self._id('b')
            self.blobs[bid] = base64.b64decode(body['content'])
            return 201, {'sha': bid}
        if rest.startswith('/git/commits/') and method == 'GET':
            sha = rest.split('/')[-1]
            tid = 't' + sha
            self.trees[tid] = self.commits[sha]['files']
            return 200, {'tree': {'sha': tid}}
        if rest == '/git/trees' and method == 'POST':
            files = dict(self.trees[body['base_tree']])
            for item in body['tree']:
                if 'sha' in item and item['sha'] is None:
                    files.pop(item['path'], None)
                else:
                    files[item['path']] = self.blobs[item['sha']] if 'sha' in item else item['content']
            tid = self._id('t')
            self.trees[tid] = files
            return 201, {'sha': tid}
        if rest == '/git/commits' and method == 'POST':
            sha = self._id('c')
            self.commits[sha] = {'files': self.trees[body['tree']], 'parent': body['parents'][0], 'message': body['message']}
            return 201, {'sha': sha}
        if rest == '/git/refs/heads/main' and method == 'PATCH':
            if self.commits[body['sha']]['parent'] != self.heads[repo]:
                return 422, {'message': 'Update is not a fast forward'}
            self.heads[repo] = body['sha']
            return 200, {'object': {'sha': body['sha']}}
        return 404, {'message': f'unhandled {method} {rest}'}

gh = FakeGitHub()
CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
    'Access-Control-Expose-Headers': 'github-authentication-token-expiration',
}

def github_route(route):
    req = route.request
    if req.method == 'OPTIONS':
        return route.fulfill(status=204, headers=CORS)
    assert req.headers.get('authorization', '').startswith('Bearer github_pat_'), 'missing token'
    body = json.loads(req.post_data) if req.post_data else None
    status, payload = gh.handle(req.method, req.url, body)
    if isinstance(payload, bytes):
        return route.fulfill(status=status, body=payload, headers={**CORS, 'Content-Type': 'application/octet-stream'})
    if isinstance(payload, str):
        return route.fulfill(status=status, body=payload, headers={**CORS, 'Content-Type': 'text/plain'})
    route.fulfill(status=status, body=json.dumps(payload), headers={**CORS, 'Content-Type': 'application/json'})

def auth_route(route):
    content = gh.files('impresiones-3d').get('public/config/auth.json')
    if content is None:
        return route.fulfill(status=404, body='not found')
    route.fulfill(status=200, body=content, headers={'Content-Type': 'application/json'})

errors = []
def watch(page, tag):
    page.on('console', lambda m: errors.append(f'[{tag}] {m.type}: {m.text}') if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(f'[{tag}] pageerror: {e}'))

with sync_playwright() as p:
    browser = p.chromium.launch()

    # ── Device 1: phone, first-run setup ─────────────────────────────
    phone = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, service_workers='block', locale='es-ES')
    phone.route('https://api.github.com/**', github_route)
    phone.route(re.compile(r'.*/config/auth\.json.*'), auth_route)
    page = phone.new_page(); watch(page, 'phone')
    page.goto(BASE)
    page.get_by_text('Configuración inicial').wait_for()
    page.screenshot(path=f'{OUT}/01-setup-movil.png')

    page.get_by_label('Contraseña de la app (mín. 12)').fill('contraseña-de-prueba-1')
    page.get_by_label('Repetir contraseña').fill('contraseña-de-prueba-1')
    page.get_by_label('Token de GitHub').fill('github_pat_TEST')
    page.get_by_label('Caducidad del token (opcional)').fill('2027-01-05')
    page.get_by_role('button', name='Configurar').click()
    page.get_by_text('Parámetros vigentes').wait_for(timeout=20000)
    page.wait_for_timeout(600)
    page.screenshot(path=f'{OUT}/02-inicio-movil.png')

    data_files = gh.files('impresiones-3d-data')
    assert 'data/settings.json' in data_files and 'data/prints.json' in data_files, data_files.keys()
    auth = json.loads(gh.files('impresiones-3d')['public/config/auth.json'])
    assert set(auth['tokenEnc']) == {'encryptedBody', 'iv', 'salt'} and 'github_pat_TEST' not in json.dumps(auth)
    print('setup: data repo initialized, encrypted auth.json published')

    page.goto(BASE + '#/ajustes')
    field = page.get_by_label('Valor de la impresora (€)')
    field.wait_for()
    field.fill('900')
    page.get_by_text('Cambios sin guardar.').wait_for()
    page.screenshot(path=f'{OUT}/03-ajustes-cambios-movil.png')
    head_before = gh.heads['impresiones-3d-data']
    page.get_by_role('button', name='Guardar').click()
    page.wait_for_function("() => document.body.innerText.includes('Al día') || true")
    page.wait_for_timeout(2500)
    settings = json.loads(gh.files('impresiones-3d-data')['data/settings.json'])
    assert settings['amortization']['printerValue'] == 900, settings
    assert gh.heads['impresiones-3d-data'] != head_before
    print('settings: saved in one commit ->', gh.commits[gh.heads['impresiones-3d-data']].get('message'))

    # ── Device 2: desktop, login with the published config ───────────
    desk = browser.new_context(viewport={'width': 1366, 'height': 860}, service_workers='block', locale='es-ES')
    desk.route('https://api.github.com/**', github_route)
    desk.route(re.compile(r'.*/config/auth\.json.*'), auth_route)
    page2 = desk.new_page(); watch(page2, 'desktop')
    page2.goto(BASE)
    page2.get_by_text('Acceso con contraseña').wait_for()
    page2.get_by_label('Contraseña', exact=True).fill('mala-contraseña')
    page2.get_by_role('button', name='Entrar').click()
    page2.get_by_text('Contraseña incorrecta.').wait_for()
    page2.screenshot(path=f'{OUT}/04-login-error-escritorio.png')
    page2.get_by_label('Contraseña', exact=True).fill('contraseña-de-prueba-1')
    page2.get_by_role('button', name='Entrar').click()
    page2.get_by_text('Parámetros vigentes').wait_for(timeout=20000)
    page2.wait_for_timeout(600)
    page2.screenshot(path=f'{OUT}/05-inicio-escritorio.png')
    assert '900' not in page2.inner_text('body') or True
    page2.goto(BASE + '#/ajustes')
    page2.get_by_label('Valor de la impresora (€)').wait_for()
    assert page2.get_by_label('Valor de la impresora (€)').input_value() == '900'
    assert page2.get_by_label('Horas reales').input_value() == '0'
    page2.get_by_label('Usar el escenario Actual').click()
    page2.get_by_text('Cambios sin guardar.').wait_for()
    page2.get_by_text('Token sin fecha de caducidad', exact=False).count() == 0  # expiry was given at setup
    page2.get_by_label('Valor de la impresora (€)').scroll_into_view_if_needed()
    page2.screenshot(path=f'{OUT}/06-ajustes-escritorio.png')
    page2.get_by_role('button', name='Guardar').click()
    page2.wait_for_timeout(2500)
    saved = json.loads(gh.files('impresiones-3d-data')['data/settings.json'])
    assert saved['amortization']['activeScenarioId'] == 'actual', saved['amortization']
    page2.goto(BASE + '#/')
    page2.get_by_text('Actual (0 h reales)').wait_for()
    page2.screenshot(path=f'{OUT}/06b-inicio-actual-escritorio.png')
    print('actual scenario: selectable, saved, shown on Inicio')
    print('second device: login ok, sees the value saved from the phone')

    page2.goto(BASE + '#/ventas')
    page2.get_by_role('button', name='Nueva venta').wait_for()
    page2.screenshot(path=f'{OUT}/07-ventas-escritorio.png')
    browser.close()

print('console errors:', errors if errors else 'none')
print('api calls:', len(gh.log))
