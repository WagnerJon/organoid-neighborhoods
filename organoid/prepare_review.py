"""Build the segmentation review from native-grid reference and predicted labels."""
import argparse
import csv
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion, find_objects
import tifffile

ROOT = Path(__file__).resolve().parent


def overlap_components(ref, pred):
    """Connect overlaps covering at least 20% of the smaller object."""
    nr = np.bincount(ref.ravel())
    npred = np.bincount(pred.ravel())
    codes = ref.astype(np.int64) * len(npred) + pred
    overlaps = np.bincount(codes.ravel(), minlength=len(nr)*len(npred)).reshape(len(nr), len(npred))
    nodes = {('r', i): set() for i in range(1, len(nr)) if nr[i]}
    nodes.update({('p', i): set() for i in range(1, len(npred)) if npred[i]})
    for r, p in zip(*np.nonzero(overlaps[1:, 1:])):
        r, p = int(r)+1, int(p)+1
        if overlaps[r, p] >= .2 * min(nr[r], npred[p]):
            nodes['r', r].add(('p', p))
            nodes['p', p].add(('r', r))
    unseen = set(nodes)
    for node in sorted(nodes):
        if node not in unseen:
            continue
        component, pending = set(), [node]
        while pending:
            item = pending.pop()
            if item in unseen:
                unseen.remove(item)
                component.add(item)
                pending.extend(nodes[item])
        refs = sorted(i for k, i in component if k == 'r')
        preds = sorted(i for k, i in component if k == 'p')
        rv, pv = int(sum(nr[i] for i in refs)), int(sum(npred[i] for i in preds))
        intersect = int(overlaps[np.ix_(refs, preds)].sum())
        iou = intersect / (rv+pv-intersect)
        if not refs:
            kind = 'Prediction only'
        elif not preds:
            kind = 'Reference only'
        elif len(refs) == len(preds) == 1:
            kind = 'Matched' if iou >= .5 else 'Low overlap'
        elif len(refs) == 1:
            kind = 'Split candidate'
        elif len(preds) == 1:
            kind = 'Merge candidate'
        else:
            kind = 'Complex overlap'
        yield dict(refs=refs, preds=preds, kind=kind, iou=iou, refVoxels=rv, predVoxels=pv)


def export_sample(train, results, sample, out, atlas):
    paths = sorted(results.glob(f'cpsam_v2_*/run_*/{sample}/labels_native.tif'))
    if len(paths) != 1:
        raise ValueError(f'Expected one native prediction for {sample}, found {len(paths)}')
    settings = json.loads((paths[0].parent/'settings.json').read_text())['config']
    spacing = settings['spacing_zyx_um']
    voxel = float(np.prod(spacing))
    pred = tifffile.imread(paths[0]).astype(np.int32)
    ref = tifffile.imread(train/'masks'/f'Y{sample[1:]}.tif').astype(np.int32)
    rawpath = train/'images'/f'{sample}.tif'
    with tifffile.TiffFile(rawpath) as tf:
        raw = tf.asarray()
        if raw.shape != pred.shape or ref.shape != pred.shape:
            raise ValueError('Native raw, prediction and reference shapes must match')
        if tf.byteorder != '<' or raw.dtype != np.uint16 or any(
                p.compression != 1 or len(p.dataoffsets) != 1 or p.databytecounts[0] != raw[0].nbytes for p in tf.pages):
            raise ValueError('The portable crop loader expects uncompressed single-strip little-endian uint16 planes')
        offsets = [p.dataoffsets[0] for p in tf.pages]
    records, measurements = [], []
    rb, pb = find_objects(ref), find_objects(pred)
    for case in overlap_components(ref, pred):
        refs, preds = case['refs'], case['preds']
        boxes = [rb[i-1] for i in refs]+[pb[i-1] for i in preds]
        bounds = tuple(slice(max(0,min(b[i].start for b in boxes)-6),
                             min(raw.shape[i], max(b[i].stop for b in boxes)+6)) for i in range(3))
        rm, pm = np.isin(ref[bounds],refs), np.isin(pred[bounds],preds)
        differences = (rm ^ pm).sum(axis=(1,2))
        z = int(np.argmax(differences if differences.any() else (rm | pm).sum(axis=(1,2))))
        plane = raw[bounds][z]
        lo, hi = map(float, np.percentile(plane, (1,99.5)))
        name = f"{sample}-r{'_'.join(map(str,refs)) or '0'}-p{'_'.join(map(str,preds)) or '0'}"
        for label, mask in [('ref', rm[z]), ('pred', pm[z])]:
            outline = mask & ~binary_erosion(mask)
            Image.fromarray(outline).save(out/'outlines'/f'{name}-{label}.png', transparency=0)
        case.update(id=name,sample=sample,z=z+bounds[0].start,x=bounds[2].start,y=bounds[1].start,
                    width=plane.shape[1],height=plane.shape[0],low=lo,high=max(lo+1,hi),
                    reference=voxel*case['refVoxels'], prediction=voxel*case['predVoxels'],
                    cells=[f'{sample}:L{i}' for i in preds if f'{sample}:L{i}' in atlas])
        records.append(case)
        if case['kind']=='Matched':
            obj=f'{sample}:L{preds[0]}'
            for method,key in [('Reference labels','reference'),('Predicted labels','prediction')]:
                measurements.append(['Organoid Explorer',method,sample,obj,'native_mask_volume','µm³',case[key]])
    source=dict(file=rawpath.name,sha256=hashlib.sha256(rawpath.read_bytes()).hexdigest(),
                shape=list(raw.shape), offsets=offsets, spacing=spacing,run=paths[0].parent.parent.name)
    return records, measurements, source


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('train',type=Path)
    parser.add_argument('results',type=Path)
    parser.add_argument('--samples',nargs='+',default=['X102','X182','X192','X216'])
    args=parser.parse_args()
    out=ROOT/'web'/'review'
    (out/'outlines').mkdir(parents=True,exist_ok=True)
    atlas={c['id'] for c in json.loads((ROOT/'web/cells.json').read_text())}
    manifest={'sources':{},'cases':[]}
    measurements=[]
    for sample in args.samples:
        cases,rows,source=export_sample(args.train,args.results,sample,out,atlas)
        manifest['sources'][sample]=source
        manifest['cases'].extend(cases)
        measurements.extend(rows)
    (out/'cases.json').write_text(json.dumps(manifest,separators=(',',':'),allow_nan=False))
    with (ROOT/'review-measurements.csv').open('w',newline='') as f:
        writer=csv.writer(f)
        writer.writerow(['dataset','measurement_set','sample','object','metric','unit','value'])
        writer.writerows(measurements)

if __name__=='__main__':
    main()
