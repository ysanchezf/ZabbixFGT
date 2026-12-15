import json
from pathlib import Path
import sys
import tempfile
from datetime import datetime, timezone

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root/'security'))
import forward
import intelligence as i

key = 'CVE-2099-0001'
date = datetime.now(timezone.utc).isoformat()
sources = {
    'FIRST': 'cve,epss,percentile\n'+key+',0.4,0.7\n',
    'CISA': json.dumps(dict(count=1, vulnerabilities=[dict(cveID=key, dateAdded=date,
        product='test', requiredAction='update', shortDescription='demo')])),
    'NVD': json.dumps(dict(vulnerabilities=[dict(cve=dict(id=key, published=date,
        lastModified=date, descriptions=[dict(lang='en',value='Demo')],
        metrics=dict(cvssMetricV31=[dict(cvssData=dict(baseScore=8,version='3.1',baseSeverity='HIGH'))])))])),
    'PSIRT': json.dumps([dict(id='FG-IR-99-000', published=date, vulnerabilities=[dict(cve=key)])])
}
calls = []
def fetch(name):
    calls.append(name)
    return sources[name]

with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp)
    config = path/'cfg'
    config.mkdir()
    ref = 'https://www.fortiguard.com/encyclopedia/ips/99999'
    entry = dict(signature='99999', cves=[key,key], reviewer='test', reviewed=date[:10], reference=ref)
    (config/'signatures.json').write_text(json.dumps([entry]))
    i.refresh(path,config,7200,fetch)
    i.refresh(path,config,7200,fetch)
    assert len(calls)==4 and set(calls)==set(i.URLS)
    data = json.loads((path/'catalog.json').read_text())
    assert data['mapping']=={'99999':[key]}
    row = data['records'][key]
    assert row['epss']==0.4 and row['kev'] and row['cvss']==8 and row['psirt']==['FG-IR-99-000']
    i.refresh(path,config,0,lambda _: 'broken')
    assert json.loads((path/'catalog.json').read_text())==data
    try:
        i.reviewed([dict(entry,reference='https://invalid.example/')])
        raise AssertionError('untrusted mapping')
    except ValueError:
        pass
    assert i.build({},data['mapping'],0)['records'][key]=={'epss':None,'kev':None}
line = '<89>date=2026-01-01 type="utm" subtype=ips devid=demo attack="Lab demo" srcip=192.0.2.10 action=dropped user="secret"'
obj = json.loads(forward.parse(line,'demo'))
assert 'user' not in obj and obj['attack']=='Lab demo'
assert json.loads(forward.parse(json.dumps(obj),'demo'))==obj
assert forward.parse('type=traffic action=deny','demo') is None
try:
    forward.parse(line,'other')
    raise AssertionError('unexpected device')
except ValueError:
    pass
for template in ['Logs','Traps']:
    t = json.loads((root/f'templates/ZabbixFGT-Security-{template}.json').read_text())['zabbix_export']['templates'][0]
    for item in t['items']:
        assert item['key'] in (root/'security/zabbixfgt_security/includes/Events.php').read_text()
        if item['type']=='TRAP':
            assert item['allowed_hosts']=='127.0.0.1'
print('Security feeds, privacy and ingestion OK')
