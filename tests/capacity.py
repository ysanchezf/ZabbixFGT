import importlib.util
import tempfile
import json
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("capacity", Path(__file__).resolve().parents[1]/"scripts/capacity.py")
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
mb = 2**20
rows = [dict(ts=i*c.DAY, date=str(i), total=100*mb, used=(43+i)*mb, db=i*2*mb, device=1) for i in range(8)]
assert c.report(rows[:-1])['days_to_80'] is None
assert c.report(rows)['days_to_80'] == 30
assert c.report(rows)['db_mib_day'] == 2
assert c.report(rows+[dict(rows[-1],used=30*mb)])['days_to_80'] is None
assert c.report([dict(rows[-1],used=81*mb)])['days_to_80'] == 0
assert c.report(rows+[dict(rows[-1],total=200*mb)])['days_to_80'] is None
with tempfile.TemporaryDirectory() as d, patch('builtins.print'):
    for row in rows+[rows[-1]]:
        c.save(row, Path(d))
    assert len(json.loads((Path(d)/'daily.json').read_text())['history']) == 8
print('Capacity tests OK')
