"""Build the installable module using only Python's standard library."""
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / "manifest.json").read_text())
module = manifest["id"]
paths = ["LICENSE", "Widget.php", "manifest.json"]
for folder in ("actions", "includes", "views"):
    paths.extend(p.relative_to(root).as_posix() for p in (root / folder).glob("*.php"))
for kind in ("js", "css"):
    paths.extend(f"assets/{kind}/{name}" for name in manifest["assets"][kind])

target = root / "dist" / f"ZabbixFGT-{manifest['version']}.zip"
target.parent.mkdir(exist_ok=True)
with ZipFile(target, "w") as archive:
    for name in sorted(paths):
        entry = ZipInfo(f"{module}/{name}", (2026, 1, 1, 0, 0, 0))
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, (root / name).read_bytes(), compress_type=ZIP_DEFLATED)

with ZipFile(target) as archive:
    if archive.testzip() or len(archive.namelist()) != len(set(paths)):
        raise RuntimeError("Invalid archive")
    for name in paths:
        if archive.read(f"{module}/{name}") != (root / name).read_bytes():
            raise RuntimeError(f"File mismatch: {name}")

digest = hashlib.sha256(target.read_bytes()).hexdigest()
checksum = f"{digest}  {target.name}\n"
target.with_suffix(".zip.sha256").write_text(checksum, encoding="ascii")
print(checksum, end="")

# The offline repair tool is separate from the normal module archive.
repair = target.with_name(f"repair-rocky-{manifest['version']}.pyz")
with ZipFile(target) as module_zip, ZipFile(repair, "w") as archive:
    for name in module_zip.namelist():
        archive.writestr(module_zip.getinfo(name), module_zip.read(name), compress_type=ZIP_DEFLATED)
    for name, source in [("__main__.py", "repair.py"), ("manage.py", "manage.py"), ("laka-zabbix8.css", "laka-zabbix8.css")]:
        entry = ZipInfo(name, (2026, 1, 1, 0, 0, 0))
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, (root / "scripts" / source).read_bytes(), compress_type=ZIP_DEFLATED)
with ZipFile(repair) as archive:
    if archive.testzip():
        raise RuntimeError("Invalid repair tool")
checksum = f"{hashlib.sha256(repair.read_bytes()).hexdigest()}  {repair.name}\n"
repair.with_suffix(".pyz.sha256").write_text(checksum, encoding="ascii")
print(checksum, end="")
