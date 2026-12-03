"""Integration checks against the bundled graph and HTTP route handlers."""
from collections import defaultdict
from io import BytesIO
from pathlib import Path
from statistics import mean
from types import SimpleNamespace
import json
import unittest

import measurements
import server
from review_raw import RawCrops


class SubmissionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import hashlib
        data = (server.WEB/'cells.json').read_bytes()
        atlas = server.ROOT / ('atlas-'+hashlib.sha256(data).hexdigest()[:12]+'.rl')
        cls.store = measurements.prepare(atlas,json.loads(data),None,server.execute)

    def get(self, path):
        handler = object.__new__(server.Handler)
        handler.path,handler.server = path,SimpleNamespace(db=self.store)
        handler.request_version,handler.command = 'HTTP/1.1','GET'
        handler.requestline,handler.client_address = 'GET '+path,('test',0)
        handler.wfile = BytesIO()
        handler.log_request = lambda *args: None
        handler.log_error = lambda *args: None
        handler.do_GET()
        head,body=handler.wfile.getvalue().split(b'\r\n\r\n',1)
        return int(head.split()[1]),body

    def test_radius_changes_and_fixed_stacks(self):
        for radius,fixed,counts,expected in [
                (10,False,(19,47,485),(.04623275,.04140591)),
                (15,False,(40,613,507),(.03684022,.03815909)),
                (15,True,(19,316,216),(.04088657,.04486096))]:
            status,body=self.get(f'/study?radius={radius}')
            self.assertEqual(status,200)
            result=json.loads(body)
            self.assertEqual(result['parameters'],dict(radius=radius,anchor=10,members=8))
            stacks=defaultdict(list)
            for row in result['rows']:
                self.assertEqual(row['near'],row['distance']<=radius)
                self.assertEqual(row['anchor_near'],row['distance']<=10)
                stacks[row['organoid']].append(row)
            sides=[]
            for rows in stacks.values():
                if fixed and len({r['anchor_near'] for r in rows})<2:
                    continue
                groups=[[r['sphericity_gap'] for r in rows if r['near']==near] for near in (True,False)]
                if all(groups):
                    sides.append(groups)
            self.assertEqual((len(sides),*(sum(len(v[i]) for v in sides) for i in (0,1))),counts)
            for i,target in enumerate(expected):
                self.assertAlmostEqual(mean(mean(v[i]) for v in sides),target,places=7)
        for radius in ('','nan','-1','inf'):
            self.assertEqual(self.get('/study?radius='+radius)[0],400)

    def test_review_joins_to_measured_object(self):
        from urllib.parse import urlencode
        params=dict(left=measurements.identity(measurements.ATLAS,'Reference labels'),
                    right=measurements.identity(measurements.ATLAS,'Predicted labels'),
                    metric='native_mask_volume',unit='µm³')
        status,body=self.get('/compare?'+urlencode(params))
        self.assertEqual(status,200)
        paired=json.loads(body)['paired']
        cases=json.loads((server.WEB/'review/cases.json').read_text())['cases']
        matches={f"{c['sample']}:L{c['preds'][0]}":c for c in cases if c['kind']=='Matched'}
        self.assertEqual(set(matches),{r['object'] for r in paired})
        self.assertEqual(len(matches),len(paired))
        for row in paired:
            case=matches[row['object']]
            self.assertEqual(row['left'],case['reference'])
            self.assertEqual(row['right'],case['prediction'])
            for ch in ('ref','pred'):
                self.assertTrue((server.WEB/'review/outlines'/f"{case['id']}-{ch}.png").is_file())
        self.assertEqual(paired[0]['atlas_cell'],'X192:L4')
        self.assertAlmostEqual(paired[0]['delta'],356.7907332)
        status,body=self.get('/neighbors?cell=X102%3AL1&radius=10')
        self.assertEqual(status,200)
        self.assertEqual([r['id'] for r in json.loads(body)],['X102:L2','X102:L4'])

    def test_raw_crops(self):
        import tempfile
        import hashlib
        import struct
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            data=struct.pack('<12H',*range(12))
            source=root/'X001.tif'
            source.write_bytes(data)
            manifest=root/'cases.json'
            manifest.write_text(json.dumps(dict(sources={'X001':dict(file=source.name,shape=[1,3,4],offsets=[0],
                sha256=hashlib.sha256(data).hexdigest())},cases=[dict(id='case',sample='X001',z=0,y=1,x=1,width=2,height=2)])))
            crops=RawCrops(manifest,root)
            self.assertEqual(crops.read('case'),struct.pack('<4H',5,6,9,10))
            source.write_bytes(data+b'changed')
            with self.assertRaises(ValueError):
                crops.read('case')
