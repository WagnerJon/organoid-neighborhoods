"""Read display crops from checksum-verified original TIFFs using the export manifest."""
import hashlib
import json
from pathlib import Path


class RawCrops:
    def __init__(self, manifest, directory):
        data = json.loads(manifest.read_text())
        self.sources = data['sources']
        self.cases = {case['id']: case for case in data['cases']}
        self.directory = directory
        self.verified = {}

    def read(self, case_id):
        case = self.cases[case_id]
        source = self.sources[case['sample']]
        path = self.directory / source['file']
        stat = path.stat()
        signature = (stat.st_size, stat.st_mtime_ns)
        with path.open('rb') as stream:
            if self.verified.get(path) != signature:
                if hashlib.sha256(stream.read()).hexdigest() != source['sha256']:
                    raise ValueError(f"{path.name} differs from the original release")
                self.verified[path] = signature
            stride = source['shape'][2] * 2
            start = source['offsets'][case['z']] + case['y'] * stride + case['x'] * 2
            rows = []
            for i in range(case['height']):
                stream.seek(start + i * stride)
                rows.append(stream.read(case['width'] * 2))
        return b''.join(rows)
