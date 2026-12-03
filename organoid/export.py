"""Export measured atlas features and surface samples from an Organoid Explorer dataset."""
from pathlib import Path
import json, struct, sys, random
from collections import Counter
from harmonics import describe
root = Path(sys.argv[1])
atlas = json.loads((root/'dataset.json').read_bytes())
cells = []
for cell in atlas['cells']:
    if not cell.get('inMainOrganoid', True):
        continue
    sample, label, metrics = cell['sample'], cell['label'], cell['metrics']
    mesh = (root/sample/f'{label}.mesh').read_bytes()
    vertices, faces = struct.unpack_from('<II',mesh)
    assert len(mesh) == 8 + vertices*24 + faces*12
    indices = random.Random(42).sample(range(vertices), min(vertices, 450))
    surface = [[round(x,2) for x in struct.unpack_from('<fff',mesh,8+12*i)] for i in indices]
    cells.append(dict(id=cell['id'],sample=sample,label=label,split=cell['split'],qc=cell['qc'],
        center=[metrics[f'centroid_{axis}_um'] for axis in 'xyz'], surface=surface,
        volume=metrics['volume_um3'],area=metrics['surface_area_um2'],
        sphericity=metrics['sphericity'],elongation=metrics['elongation']))
    cells[-1].update(describe(cells[-1]))
dest = Path(__file__).parent/'web'/'cells.json'
dest.write_text(json.dumps(cells,separators=(',',':'),allow_nan=False))
print(len(cells), 'cells;',len(set(c['sample'] for c in cells)), 'stacks;', Counter(c['split'] for c in cells))
