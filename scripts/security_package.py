"""Build or verify the separate ZabbixFGT Security module and companion templates."""
import hashlib
import io
import json
from pathlib import Path
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
widget = root/'security/zabbixfgt_security'
manifest = json.loads((widget/'manifest.json').read_text())
assert manifest['id'] == widget.name
files = {p.relative_to(widget).as_posix(): p for p in widget.rglob('*')
         if p.suffix in {'.php','.js','.css'} or p.name=='manifest.json'}
files['LICENSE'] = root/'LICENSE'
for ext, names in manifest['assets'].items():
    for name in names:
        assert f'assets/{ext}/{name}' in files
buffer = io.BytesIO()
with ZipFile(buffer, 'w') as archive:
    for name, path in sorted(files.items()):
        entry = ZipInfo(f'{widget.name}/{name}', (2026,1,1,0,0,0))
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED)
target = root/'dist'/f"ZabbixFGT-Security-{manifest['version']}.zip"
if '--check' in sys.argv:
    # Compression may differ between zlib releases. Compare contents and file names.
    with ZipFile(target) as z, ZipFile(buffer) as expected:
        assert not z.testzip() and z.namelist()==expected.namelist()
        assert all(z.read(n)==expected.read(n) for n in z.namelist())
else:
    target.write_bytes(buffer.getvalue())

keys = set()
for path in [target, *sorted((root/'templates').glob('ZabbixFGT-Security-*.json'))]:
    checksum = f'{hashlib.sha256(path.read_bytes()).hexdigest()}  {path.name}\n'
    sidecar = Path(str(path)+'.sha256')
    if '--check' in sys.argv:
        assert sidecar.read_text()==checksum, path
    else:
        sidecar.write_text(checksum)
    if path != target:
        t = json.loads(path.read_text())['zabbix_export']['templates'][0]
        for obj in t['items'] + t.get('discovery_rules', []):
            for item in [obj]+obj.get('item_prototypes', []):
                assert item['key'] not in keys
                keys.add(item['key'])
print('Verified', target.name, len(keys), 'security item and LLD keys')
