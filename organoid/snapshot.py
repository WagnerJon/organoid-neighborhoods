"""Create a portable HTML view from actual Relate query results."""
import base64
import json
from collections import defaultdict
from server import ROOT, WEB, QUERY, execute
import hashlib
import tissue
data = (WEB/'cells.json').read_bytes()
store = ROOT/('atlas-'+hashlib.sha256(data).hexdigest()[:12]+'.rl')
query = QUERY.replace('{id:$cell}','').replace('WHERE r.um <= $radius','').replace('RETURN b.id','RETURN a.id AS source, b.id')
groups = defaultdict(list)
for row in execute(store,query,read_only=True):
    groups[row.pop('source')].append(row)
js = (WEB/'atlas.js').read_text()
a = js.index('const response=await fetch')
b = js.index('if(ticket!==revision)',a)
js = js[:a]+"const result=(snapshot[id] || []).filter(row=>row.distance<=radius);\n    "+js[b:]
js = js.replace(' · Relate ·',' · Saved Relate results ·').replace("fetch('cells.json').then(r=>r.json())","Promise.resolve(atlasCells)")
html = (WEB/'index.html').read_text().replace('<script src="compare.js"></script>', '').replace('<script src="atlas.js"></script>', '<script>const savedExamples='+(WEB/'study.json').read_text()+';const snapshot='+json.dumps(groups,separators=(',',':'))+';const atlasCells='+data.decode()+';\n'+js+'</script>')
html = html.replace('<link rel="stylesheet" href="visual.css">', '<style>'+(WEB/'visual.css').read_text()+'</style>')
projected = json.dumps(tissue.project(store, execute), separators=(',', ':')).replace('<', r'\u003c')
html = html.replace('<script src="tissue.js"></script>', '<script>const savedTissue='+projected+';\n'+(WEB/'tissue.js').read_text()+'</script>')
outlines = {p.name: 'data:image/png;base64,'+base64.b64encode(p.read_bytes()).decode()
            for p in (WEB/'review/outlines').glob('*.png')}
for script in ('study', 'review'):
    declarations = ''
    if script == 'review':
        declarations = ('const savedReview='+(WEB/'review/cases.json').read_text()+
                        ';const savedOutlines='+json.dumps(outlines)+';')
    html = html.replace(f'<script src="{script}.js"></script>',
                        '<script>'+declarations+(WEB/f'{script}.js').read_text()+'</script>')
(ROOT/'OrganoidNeighborhoods.html').write_text(html)
print(sum(map(len,groups.values())), 'directed comparisons')
print(execute(store,QUERY,dict(cell='X216:L1',radius=10),read_only=True))
