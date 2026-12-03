"""Project hierarchical specimens and their weighted spatial edges from Relate."""
import json
from pathlib import Path

def project(store, execute):
    queries = json.loads((Path(__file__).parent/'web/tissue-queries.json').read_text())
    specimens = {}
    for row in execute(store, queries['members'], read_only=True):
        sample = row.pop('sample')
        specimens.setdefault(sample, dict(id=sample, cells=[], edges=[]))['cells'].append(row)
    for row in execute(store, queries['edges'], read_only=True):
        specimens[row.pop('sample')]['edges'].append(row)
    return list(specimens.values())
