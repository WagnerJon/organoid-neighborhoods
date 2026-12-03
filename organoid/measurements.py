"""Load long-form measurements and traverse their provenance in Relate."""
from harmonics import KEYS
import csv
import hashlib
import io
import json
import math
import shutil
import tempfile
from collections import defaultdict
from itertools import islice
from pathlib import Path

FIELDS = ('dataset', 'measurement_set', 'sample', 'object', 'metric', 'unit', 'value')
ATLAS = 'Organoid Explorer'
METRICS = {'volume': 'µm³', 'area': 'µm²', 'sphericity': '1', 'elongation': '1'}
METRICS.update(dict.fromkeys(KEYS, '1'))
CATALOG = """MATCH (s:MeasurementSet)-[:REPORTS]->(m:Measurement)
RETURN s.id AS id, s.dataset AS dataset, s.name AS name, m.metric AS metric,
       m.unit AS unit, count(m) AS observations ORDER BY dataset, name, metric, unit"""
SUMMARY = """MATCH (s:MeasurementSet)-[:REPORTS]->(m:Measurement)-[:MEASURES]->(o:MeasuredObject)
WHERE s.id IN [$left,$right] AND m.metric=$metric AND m.unit=$unit
RETURN s.id AS id, o.sample AS sample, count(m) AS n, avg(m.value) AS mean,
       min(m.value) AS minimum, max(m.value) AS maximum ORDER BY id, sample"""
PAIRED = """MATCH (:MeasurementSet {id:$left})-[:REPORTS]->(a:Measurement)-[:MEASURES]->(o:MeasuredObject)
MATCH (:MeasurementSet {id:$right})-[:REPORTS]->(b:Measurement)-[:MEASURES]->(o)
WHERE a.metric=$metric AND b.metric=$metric AND a.unit=$unit AND b.unit=$unit
OPTIONAL MATCH (o)-[:ATLAS_CELL]->(cell:Cell)
RETURN cell.id AS atlas_cell, o.sample AS sample, o.name AS object, a.value AS left, b.value AS right,
       b.value-a.value AS delta ORDER BY abs(b.value-a.value) DESC, sample, object"""

def identity(*parts):
    return json.dumps(parts, ensure_ascii=False, separators=(',', ':'))

def records(cells, files):
    seen = set()
    def record(dataset, name, sample, obj, metric, unit, value):
        key = (dataset, name, sample, obj, metric, unit)
        if key in seen:
            raise ValueError(f'Duplicate measurement {key}')
        seen.add(key)
        value = float(value)
        if not math.isfinite(value):
            raise ValueError('Expected a finite measurement')
        return dict(dataset=dataset, name=name, sample=sample, obj=obj, metric=metric,
                    unit=unit, value=value, sid=identity(dataset,name), oid=identity(dataset,sample,obj))
    for cell in cells:
        for metric, unit in METRICS.items():
            args = (cell['sample'],cell['id'],metric,unit)
            yield record(ATLAS,cell['split'],*args,cell[metric])
            if cell['split']=='validation':
                yield record(ATLAS,'validation (rounded demo)',*args,round(cell[metric],1))
    for path, data in files:
        reader = csv.DictReader(io.StringIO(data.decode('utf-8-sig'), newline=''))
        if not set(FIELDS).issubset(reader.fieldnames or []):
            raise ValueError(f'{path}: expected columns {", ".join(FIELDS)}')
        for row in reader:
            try:
                values = [(row[k] or '').strip() for k in FIELDS]
                if not all(values):
                    raise ValueError('Every required field needs a value')
                yield record(*values)
            except ValueError as exc:
                raise ValueError(f'{path}, line {reader.line_num}: {exc}') from exc

def prepare(atlas, cells, directory, execute):
    review = Path(__file__).with_name("review-measurements.csv")
    files = [(review, review.read_bytes())]
    if directory is not None:
        paths = sorted(directory.glob('*.csv'))
        if not paths:
            raise ValueError(f'No *.csv files in {directory}')
        files.extend((p,p.read_bytes()) for p in paths)
    digest = hashlib.sha256(Path(__file__).read_bytes() + atlas.name.encode())
    for _, data in files:
        digest.update(hashlib.sha256(data).digest())
    store = atlas.parent / f'morphology-{digest.hexdigest()[:16]}.rl'
    if store.exists():
        return store
    with tempfile.TemporaryDirectory(dir=atlas.parent) as tmp:
        staging = Path(tmp)/'comparison.rl'
        shutil.copyfile(atlas, staging)
        rows = records(cells,files)
        while batch := list(islice(rows,180)):
            execute(staging,"""UNWIND $rows AS r
            MERGE (s:MeasurementSet {id:r.sid}) SET s.name=r.name, s.dataset=r.dataset
            MERGE (o:MeasuredObject {id:r.oid}) SET o.sample=r.sample, o.name=r.obj, o.dataset=r.dataset
            CREATE (s)-[:REPORTS]->(:Measurement {metric:r.metric, unit:r.unit, value:r.value})-[:MEASURES]->(o)
            """,dict(rows=batch))
        execute(staging,"""MATCH (o:MeasuredObject {dataset:$atlas}), (c:Cell)
        WHERE o.name=c.id AND o.sample=c.sample CREATE (o)-[:ATLAS_CELL]->(c)""",dict(atlas=ATLAS))
        staging.replace(store)
    return store

def compare(store, params, execute):
    params = {key:params[key][0] for key in ('left','right','metric','unit')}
    if params['left']==params['right']:
        raise ValueError('Select two different sets.')
    groups = defaultdict(list)
    for row in execute(store,SUMMARY,params,read_only=True):
        groups[row['id']].append(row)
    paired = execute(store,PAIRED,params,read_only=True)
    return dict(groups=groups, paired=paired, queries=[SUMMARY,PAIRED], parameters=params)
