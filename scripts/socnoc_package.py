"""Build or verify the separate ZabbixFGT SOC + NOC wallboard."""
import hashlib
import io
import json
from pathlib import Path
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
widget = root/'wallboard/zabbixfgt_socnoc'
manifest = json.loads((widget/'manifest.json').read_text())
assert manifest['id'] == widget.name
files = {p.relative_to(widget).as_posix(): p for p in widget.rglob('*')
         if p.suffix in {'.php','.js','.css'} or p.name=='manifest.json'}
files['LICENSE'] = root/'LICENSE'
for ext, names in manifest['assets'].items():
    for name in names:
        assert f'assets/{ext}/{name}' in files
# Bundle shared readers under this module's namespace. No runtime sibling dependency.
shared = {
    'includes/SiteConfig.php': (root/'includes/SiteConfig.php', 'ObserniaFortiGateOverview'),
    'includes/Events.php': (root/'security/zabbixfgt_security/includes/Events.php', 'ZabbixFgtSecurity')
}
def contents(name, path):
    data = path.read_bytes()
    if name in shared:
        old = shared[name][1].encode()
        assert old in data
        data = data.replace(old, manifest['namespace'].encode())
    return data

files.update({key: value[0] for key, value in shared.items()})
buffer = io.BytesIO()
with ZipFile(buffer, 'w') as archive:
    for name, path in sorted(files.items()):
        entry = ZipInfo(f'{widget.name}/{name}', (2026,1,1,0,0,0))
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, contents(name, path), compress_type=ZIP_DEFLATED)
target = root/'dist'/f"ZabbixFGT-SOC-NOC-{manifest['version']}.zip"
if '--check' in sys.argv:
    # Compression may differ between zlib releases. Compare contents and file names.
    with ZipFile(target) as z, ZipFile(buffer) as expected:
        assert not z.testzip() and z.namelist()==expected.namelist()
        assert all(z.read(n)==expected.read(n) for n in z.namelist())
else:
    target.write_bytes(buffer.getvalue())

checksum = f'{hashlib.sha256(target.read_bytes()).hexdigest()}  {target.name}\n'
sidecar = Path(str(target)+'.sha256')
if '--check' in sys.argv:
    assert sidecar.read_text()==checksum
else:
    sidecar.write_text(checksum)
print('Verified', target.name)
