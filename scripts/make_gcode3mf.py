"""Synthetic Bambu .gcode.3mf files for the e2e: a first slicing and a re-slice.
Plate renders come from test-plates.3mf. Filament grams per metre: PLA 1.75 mm at 1.24 g/cm3."""
import math, os, zipfile
from pathlib import Path
SCRIPTS = Path(__file__).resolve().parent
# Same rule as the e2e scripts: the private data repo first
PRIVATE = Path(os.environ.get('IMPRESIONES_3D_DATA') or SCRIPTS.parent.parent / 'impresiones-3d-data') / 'fixtures'
FIXTURES = PRIVATE if PRIVATE.exists() else SCRIPTS / 'fixtures'
SRC = zipfile.ZipFile(FIXTURES / 'test-plates.3mf')
GPM = math.pi * 0.875 ** 2 * 1.24  # g per metre (mm2 * g/cm3 = g/m)
COLORS = {1: ('#000000', 'GFA01'), 2: ('#FFFFFF', 'GFA01')}

def gcode(plate):
    """plate: {slot: {'model': mm, 'support': mm, 'tower': mm, 'flush': mm}}"""
    out = ['; HEADER_BLOCK_START', '; BambuStudio 02.04.00.70', '; filament_density: 1.24,1.24', '; filament_diameter: 1.75,1.75', '; HEADER_BLOCK_END',
           'M83', 'G1 X0 Y0 E8 ; nozzle load line']
    def lines(mm, feature):
        res = [f'; FEATURE: {feature}']
        n = int(mm // 10); rest = mm - n * 10
        for i in range(n):
            res.append(f'G1 X{i % 200} Y{i // 200} E10')
            if i % 7 == 0:
                res += ['G1 E-0.8 F1800', 'G1 E0.8 F1800']
        if rest > 1e-9:
            res.append(f'G1 X1 Y1 E{rest:.5f}')
        return res
    first = True
    for slot, mm in plate.items():
        tool = slot - 1
        out += [f'M620 S{tool}A', f'T{tool}', f'M621 S{tool}A']
        if not first and mm.get('flush'):
            out += ['; FLUSH_START', f'G1 E{mm["flush"]:.5f} F523', '; FLUSH_END', 'G1 E-2 F1800', 'G1 E2 F300']
        if mm.get('tower'):
            out += lines(mm['tower'], 'Prime tower')
        out += lines(mm.get('model', 0), 'Outer wall')
        if mm.get('support'):
            out += lines(mm['support'], 'Support')
        first = False
    out += ['; FEATURE: Custom', 'G1 X0 Y0 E5', 'T255']
    return '\n'.join(out) + '\n'

def slice_info(plates):
    x = ['<?xml version="1.0" encoding="UTF-8"?>', '<config>', '  <header>', '    <header_item key="X-BBL-Client-Type" value="slicer"/>',
         '    <header_item key="X-BBL-Client-Version" value="02.04.00.70"/>', '  </header>']
    for idx, (minutes, plate, objects) in plates.items():
        total = 0
        fil = []
        for slot, mm in plate.items():
            # first filament never flushes into itself: its flush mm is not extruded
            counted = mm.get('model', 0) + mm.get('support', 0) + mm.get('tower', 0) + (mm.get('flush', 0) if slot != list(plate)[0] else 0)
            m = counted / 1000
            g = round(m * GPM, 2)
            total += g
            col, code = COLORS[slot]
            fil.append(f'    <filament id="{slot}" tray_info_idx="{code}" type="PLA" color="{col}" used_m="{m:.4f}" used_g="{g}" />')
        x += ['  <plate>', f'    <metadata key="index" value="{idx}"/>', '    <metadata key="printer_model_id" value="N6"/>',
              f'    <metadata key="prediction" value="{minutes * 60}"/>', f'    <metadata key="weight" value="{round(total, 2)}"/>']
        x += [f'    <object identify_id="{idx}{i}" name="{o}" skipped="false" />' for i, o in enumerate(objects)]
        x += fil + ['  </plate>']
    x.append('</config>')
    return '\n'.join(x)

def model_settings(names):
    x = ['<?xml version="1.0" encoding="UTF-8"?>', '<config>']
    for idx, name in names.items():
        x += ['  <plate>', f'    <metadata key="plater_id" value="{idx}"/>', f'    <metadata key="plater_name" value="{name}"/>', '  </plate>']
    x.append('</config>')
    return '\n'.join(x)

def write(path, plates, names):
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('3D/3dmodel.model', '<model/>')
        z.writestr('Metadata/slice_info.config', slice_info(plates))
        z.writestr('Metadata/model_settings.config', model_settings(names))
        for idx, (minutes, plate, objects) in plates.items():
            z.writestr(f'Metadata/plate_{idx}.gcode', gcode(plate))
            # Any multi-plate project works as a source: its first renders stand in for the cat's plates
            z.writestr(f'Metadata/plate_{idx}.png', SRC.read(f'Metadata/plate_{idx}.png'))

BICOLOR = {1: {'model': 3000, 'support': 500, 'tower': 200}, 2: {'model': 1500, 'tower': 300, 'flush': 600}}
v1 = {1: (95, BICOLOR, ['Gato cuerpo']), 2: (40, {1: {'model': 2000}}, ['Peana']), 3: (20, {2: {'model': 800}}, ['Ojo', 'Ojo'])}
names1 = {1: 'Cuerpo bicolor', 2: 'Peana', 3: 'Ojos'}
write(FIXTURES / 'Gato bicolor.gcode.3mf', v1, names1)
BICOLOR2 = {1: {'model': 2800, 'support': 300, 'tower': 150}, 2: {'model': 1500, 'tower': 250, 'flush': 450}}
v2 = {1: (88, BICOLOR2, ['Gato cuerpo']), 2: (40, {1: {'model': 2000}}, ['Peana']), 4: (25, {2: {'model': 900}}, ['Bigotes'])}
names2 = {1: 'Cuerpo bicolor', 2: 'Peana', 4: 'Bigotes'}
write(FIXTURES / 'Gato bicolor (1).gcode.3mf', v2, names2)
model1 = (3000 + 500 + 1500) / 1000 * GPM
purge1 = (200 + 300 + 600) / 1000 * GPM
model2 = (2800 + 300 + 1500) / 1000 * GPM
purge2 = (150 + 250 + 450) / 1000 * GPM
print(f'v1 plate1 model+support {model1:.2f} purge {purge1:.2f}; v2 plate1 {model2:.2f} / {purge2:.2f}')
