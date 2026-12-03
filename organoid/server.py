"""Run the morphology explorer with an embedded, persistent Relate graph."""
from collections import defaultdict
from functools import partial
from pathlib import Path
from http.server import HTTPServer, SimpleHTTPRequestHandler
from itertools import combinations, islice
from urllib.parse import urlsplit, parse_qs
from review_raw import RawCrops
import measurements
from study import LIVE_PAIRS
import re
import argparse, hashlib, json, math, os, shutil, subprocess, tempfile, webbrowser

ROOT = Path(__file__).resolve().parent
WEB = ROOT / 'web'
QUERY = """
MATCH (a:Cell {id:$cell})-[r:CENTROID_DISTANCE]-(b:Cell)
WHERE r.um <= $radius
RETURN b.id AS id, r.um AS distance, b.volume-a.volume AS volume_delta,
       b.sphericity-a.sphericity AS sphericity_delta, b.elongation-a.elongation AS elongation_delta
ORDER BY distance, id
"""

def execute(store, statement, params=None, *, read_only=False):
    binary = os.environ.get('RELATE_BIN') or shutil.which('relate') or str(Path.home()/'.local/bin/relate')
    command = [binary, 'query', '--database', str(store), '--jsonl', '--max-rows', '0']
    if read_only:
        command.append('--read-only')
    for name,value in (params or {}).items():
        command.extend(['--param', name+'='+json.dumps(value,separators=(',',':'))])
    result = subprocess.run([*command,statement],capture_output=True,text=True,check=True,timeout=20)
    return [json.loads(line) for line in result.stdout.splitlines() if line.strip()]

def pair_rows(cells):
    for a,b in combinations(cells,2):
        yield dict(a=a['id'],b=b['id'],um=math.dist(a['center'],b['center']))

def build(conn,cells):
    groups = defaultdict(list)
    for c in cells:
        groups[c['sample']].append(c)
    for sample,group in groups.items():
        rows = [{k:v for k,v in c.items() if k not in ('surface','center')} for c in group]
        execute(conn,"""
        MERGE (o:Organoid {id:$sample})
        WITH o UNWIND $rows AS row CREATE (c:Cell)
        SET c = row CREATE (o)-[:CONTAINS]->(c)
        """,dict(sample=sample,rows=rows))
        pairs = iter(pair_rows(group))
        while batch := list(islice(pairs,250)):
            execute(conn,"""
            UNWIND $rows AS row MATCH (a:Cell {id:row.a}), (b:Cell {id:row.b})
            CREATE (a)-[:CENTROID_DISTANCE {um:row.um}]->(b)
            """,dict(rows=list(batch)))
    expected = sum(len(g)*(len(g)-1)//2 for g in groups.values())
    assert execute(conn,'MATCH ()-[r:CENTROID_DISTANCE]->() RETURN count(r) AS n')[0]['n'] == expected
    assert execute(conn,'MATCH (:Organoid)-[:CONTAINS]->(c:Cell) RETURN count(c) AS n')[0]['n'] == len(cells)
    a,b = next((g[0],g[1]) for g in groups.values() if len(g)>1)
    found = list(execute(conn,QUERY,dict(cell=a['id'],radius=1e5)))
    assert any(row['id']==b['id'] and math.isclose(row['distance'],math.dist(a['center'],b['center'])) for row in found)

class Handler(SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.path != '/cypher':
            return self.send_error(404)
        try:
            length = int(self.headers.get('Content-Length',0))
            if not 0 < length <= 12000 or self.headers.get_content_type() != 'application/json':
                raise ValueError('Submit a JSON query under 12 KB.')
            query = json.loads(self.rfile.read(length))['query'].strip().removesuffix(';')
            if not re.match(r'(?i)^MATCH\b',query) or ';' in query or re.search(r'(?i)\b(CALL|LOAD|CREATE|SET|MERGE|DELETE|REMOVE|FOREACH|FINISH|UNION)\b',query):
                raise ValueError('Use a single read-only MATCH query.')
            body = execute(self.server.db,query,read_only=True)
            status = 200
        except (ValueError, KeyError, AttributeError, TypeError, subprocess.SubprocessError) as error:
            status = 400
            body = {'error':getattr(error,'stderr',None) or str(error)}
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path.startswith('/raw-crop/'):
            try:
                crop = self.server.crops.read(url.path.removeprefix('/raw-crop/'))
            except (FileNotFoundError, KeyError):
                return self.send_error(404, 'Attach the original TIFF or supply --raw-dir')
            except (OSError, ValueError):
                return self.send_error(422, 'Original TIFF unavailable or checksum mismatch')
            self.send_response(200)
            self.send_header('Content-Type', 'application/octet-stream')
            self.send_header('Content-Length', str(len(crop)))
            self.end_headers()
            self.wfile.write(crop)
            return
        if url.path in ('/catalog', '/compare', '/study'):
            try:
                if url.path == '/study':
                    radius = float(parse_qs(url.query)['radius'][0])
                    if not math.isfinite(radius) or radius < 0:
                        raise ValueError('Radius must be finite and nonnegative')
                    params = dict(members=8, radius=radius, anchor=10)
                    result = dict(query=LIVE_PAIRS, parameters=params,
                                  rows=execute(self.server.db, LIVE_PAIRS, params, read_only=True))
                elif url.path == '/catalog':
                    result = execute(self.server.db, measurements.CATALOG, read_only=True)
                else:
                    result = measurements.compare(self.server.db, parse_qs(url.query), execute)
                body = json.dumps(result).encode()
            except (ValueError, KeyError) as error:
                return self.send_error(400, str(error))
            except subprocess.SubprocessError:
                return self.send_error(500, 'Relate query failed')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if url.path != '/neighbors':
            return super().do_GET()
        try:
            values = parse_qs(url.query)
            radius = float(values['radius'][0])
            if not math.isfinite(radius) or radius < 0:
                raise ValueError()
            rows = execute(self.server.db,QUERY,dict(cell=values['cell'][0],radius=radius),read_only=True)
            body = json.dumps(rows).encode()
        except (KeyError,ValueError):
            return self.send_error(400)
        except Exception as error:
            print(error,flush=True)
            return self.send_error(500,'Relate query failed')
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--build-only", action="store_true")
    parser.add_argument('--measurements-dir', type=Path, help='Directory of long-form CSV files')
    parser.add_argument('--no-browser', action='store_true')
    parser.add_argument('--raw-dir', type=Path,
                        default=Path.home()/'Downloads/Mouse-Organoid-Cells-CBG/train/images',
                        help='Directory containing original EmbedSeg X###.tif images')
    args = parser.parse_args()
    binary = os.environ.get('RELATE_BIN') or shutil.which('relate') or str(Path.home()/'.local/bin/relate')
    if not shutil.which(binary):
        parser.error('Install the Relate CLI from https://relatedb.ai/docs/get-started/install/ or set RELATE_BIN to its executable.')
    data = (WEB/'cells.json').read_bytes()
    store = ROOT / ('atlas-'+hashlib.sha256(data).hexdigest()[:12]+'.rl')
    if not store.exists():
        with tempfile.TemporaryDirectory(dir=ROOT) as directory:
            staging = Path(directory)/'atlas.rl'
            build(staging,json.loads(data))
            staging.replace(store)
    store = measurements.prepare(store,json.loads(data),args.measurements_dir,execute)
    print(store,flush=True)
    if args.build_only:
        return
    with HTTPServer(('127.0.0.1',0),partial(Handler,directory=WEB)) as http:
        http.db = store
        http.crops = RawCrops(WEB/'review/cases.json', args.raw_dir)
        url = f'http://127.0.0.1:{http.server_port}'
        print(url,flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        http.serve_forever()

if __name__=='__main__':
    main()
