"""Generate reproducible cohort summaries and playground examples from Relate."""
from collections import defaultdict
from statistics import mean
import json, hashlib


PAIRS = """MATCH (o:Organoid)-[:CONTAINS]->(member:Cell)
WITH o, count(member) AS cells
WHERE cells = 8
MATCH (o)-[:CONTAINS]->(a:Cell)-[r:CENTROID_DISTANCE]->(b:Cell)
RETURN o.id AS organoid, a.id AS cell, b.id AS neighbor, r.um AS distance,
       abs(a.sphericity-b.sphericity) AS sphericity_gap,
       abs(a.elongation-b.elongation) AS elongation_gap,
       abs(a.volume-b.volume) AS volume_gap
ORDER BY distance, cell, neighbor"""
SIZE = """MATCH (o:Organoid)-[:CONTAINS]->(c:Cell)
RETURN o.id AS organoid, count(c) AS cells ORDER BY cells DESC, organoid"""
# Membership and radius classification both execute on the active Relate store.
LIVE_PAIRS = PAIRS.replace('cells = 8', 'cells = $members').replace(
    'r.um AS distance,', 'r.um AS distance, r.um <= $radius AS near, r.um <= $anchor AS anchor_near,')

def main():
    from server import execute, WEB, ROOT
    store = ROOT / ('atlas-'+hashlib.sha256((WEB/'cells.json').read_bytes()).hexdigest()[:12]+'.rl')
    examples=[]
    for title,query in [('Pairs in eight-cell organoids',PAIRS),('Organoids by reconstructed cell count',SIZE)]:
        examples.append(dict(title=title,query=query,rows=execute(store,query,read_only=True)))
    (WEB/'study.json').write_text(json.dumps(examples,separators=(',',':')))
    groups=defaultdict(lambda:[[],[]])
    for row in examples[0]['rows']:
        groups[row['organoid']][int(row['distance']>10)].append(row)
    matched=[v for v in groups.values() if all(v)]
    print(len(groups),len(matched),sum(len(v[0]) for v in matched),sum(len(v[1]) for v in matched),list(g for g,v in groups.items() if v[0]))
    for k in ['sphericity_gap','elongation_gap','volume_gap']:
        print(k,[mean(mean(r[k] for r in sides[i]) for sides in matched) for i in (0,1)] if matched else None)
if __name__=='__main__':main()
