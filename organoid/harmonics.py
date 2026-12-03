"""Fit a real spherical-harmonic expansion of sampled cell radius, through degree 3."""
import json
import math
from pathlib import Path

KEYS = ('sh_degree_1', 'sh_degree_2', 'sh_degree_3')
# Real harmonics normalized to mean square one over the unit sphere.
def basis(x, y, z):
    return (1., math.sqrt(3)*y, math.sqrt(3)*z, math.sqrt(3)*x,
            math.sqrt(15)*x*y, math.sqrt(15)*y*z, math.sqrt(5)/2*(3*z*z-1),
            math.sqrt(15)*x*z, math.sqrt(15)/2*(x*x-y*y),
            math.sqrt(35/8)*y*(3*x*x-y*y), math.sqrt(105)*x*y*z,
            math.sqrt(21/8)*y*(5*z*z-1), math.sqrt(7)/2*z*(5*z*z-3),
            math.sqrt(21/8)*x*(5*z*z-1), math.sqrt(105)/2*z*(x*x-y*y),
            math.sqrt(35/8)*x*(x*x-3*y*y))

def describe(cell):
    samples = []
    for point in cell['surface']:
        x,y,z = (a-b for a,b in zip(point,cell['center']))
        radius = math.hypot(x,y,z)
        if radius:
            samples.append((basis(x/radius,y/radius,z/radius),radius))
    if not samples:
        raise ValueError(f"No usable radial samples for {cell['id']}")
    directions, radii = zip(*samples)
    columns = list(zip(*directions))
    mean = sum(radii)/len(radii)
    target = [r/mean-1 for r in radii]
    # Ridge on nonconstant coefficients keeps sparse cells identifiable numerically.
    # Equal penalization within a degree preserves rotation invariance.
    ridge = .001*len(samples)
    matrix = []
    for i,col in enumerate(columns):
        row = [sum(a*b for a,b in zip(col,other)) for other in columns]
        row[i] += ridge if i else 0
        matrix.append(row+[sum(a*b for a,b in zip(col,target))])
    for i,row in enumerate(matrix):
        divisor = row[i]
        row[i:] = [v/divisor for v in row[i:]]
        for j,other in enumerate(matrix):
            if i!=j:
                multiplier = other[i]
                for k in range(i,17):
                    other[k] -= multiplier*row[k]
    coeff = [row[-1] for row in matrix]
    return dict(zip(KEYS,(math.hypot(*coeff[l*l:(l+1)**2]) for l in range(1,4))))

if __name__=='__main__':
    path=Path(__file__).parent/'web/cells.json'
    cells=json.loads(path.read_bytes())
    for cell in cells:
        cell.update(describe(cell))
    staged=path.with_suffix('.json.tmp')
    staged.write_text(json.dumps(cells,separators=(',',':'),allow_nan=False))
    staged.replace(path)
