#!/bin/bash
# Rocky Linux 10, Zabbix 8.0. Run with bash, never source into an interactive shell.
set -Ee -o pipefail
trap 'echo "Error en línea $LINENO. Revise el mensaje anterior y el respaldo indicado." >&2' ERR
[[ $EUID == 0 ]] || { echo "Ejecute como root."; exit 1; }
for cmd in curl python3 sha256sum restorecon systemctl; do
    command -v "$cmd" >/dev/null || { echo "Falta $cmd"; exit 1; }
done
work=$(mktemp -d /root/socnoc.XXXXXXXX)
echo "Directorio de trabajo: $work"
cd "$work"
base=https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main
curl -fsSL --retry 2 --connect-timeout 15 --max-time 90 -o soc.zip "$base/dist/ZabbixFGT-SOC-NOC-1.8.0.zip"
echo '4bc75dc15ee852c08e55d73825384c5a97eb99e7e8ac124bad94b5fdd79fabd9  soc.zip' | sha256sum -c -
python3 -I - <<'PY'
import json, os, shutil, subprocess, tempfile, zipfile
from pathlib import Path

name = 'zabbixfgt_socnoc'
roots = [Path('/usr/share/zabbix/ui/modules'), Path('/usr/share/zabbix/modules')]
found = set()
for root in roots:
    for f in root.glob('*/manifest.json'):
        try:
            data = json.loads(f.read_bytes())
        except (ValueError, OSError):
            continue
        if data.get('id') == name:
            found.add(f.parent.resolve())
if len(found) != 1:
    raise SystemExit(f'Se esperaba una instalación de SOC + NOC. Encontradas: {sorted(map(str,found))}. Sin cambios.')
dest = found.pop()
if dest.parent not in [r.resolve() for r in roots]:
    raise SystemExit(f'Ruta externa: {dest}. Sin cambios.')
def version():
    return json.loads((dest/'manifest.json').read_bytes())['version']
print('Módulo:',dest,'Versión anterior:',version(),flush=True)
if version() not in ('1.0.0','1.1.0','1.2.0','1.3.0','1.4.0','1.4.1','1.4.2','1.5.0','1.6.0','1.6.1','1.7.0','1.7.1','1.7.2','1.7.3','1.7.4','1.7.5','1.8.0'):
    raise SystemExit('Versión no prevista. Sin cambios.')
with zipfile.ZipFile('soc.zip') as package:
    package.extractall()
src = Path(name)
files = sorted((p.relative_to(src) for p in src.rglob('*') if p.is_file()),
               key=lambda p:p.name == 'manifest.json')
if len(files)!=15 or json.loads((src/'manifest.json').read_bytes())['version']!='1.8.0':
    raise SystemExit('Paquete incompleto.')
for rel in files:
    target = dest/rel
    if target.resolve()!=target or target.is_symlink():
        raise SystemExit(f'Enlace inesperado: {target}')
    if rel.suffix == '.php' and shutil.which('php'):
        subprocess.run(['php','-l',str(src/rel)],check=True,stdout=subprocess.DEVNULL)
backup = Path.cwd()/'anterior'
shutil.copytree(dest,backup,symlinks=True)
print('Respaldo:',backup,flush=True)
def replace(source,target):
    with tempfile.NamedTemporaryFile(dir=target.parent,delete=False) as f:
        f.write(source.read_bytes())
        os.fchmod(f.fileno(),0o644)
    os.replace(f.name,target)
def labels():
    subprocess.run(['restorecon','-RF',str(dest)],check=True)
changed = []
try:
    for rel in files:
        target = dest/rel
        target.parent.mkdir(parents=True,exist_ok=True)
        replace(src/rel,target)
        changed.append(rel)
    labels()
    for rel in files:
        if (src/rel).read_bytes()!=(dest/rel).read_bytes():
            raise RuntimeError(f'Archivo distinto: {rel}')
except Exception:
    for rel in reversed(changed):
        if (backup/rel).exists():
            replace(backup/rel,dest/rel)
        else:
            (dest/rel).unlink()
    labels()
    raise
print('Versión instalada:',version(),'· Archivos verificados:',len(files))
PY
systemctl reload php-fpm
echo 'PHP-FPM recargado. Escanee los módulos en Zabbix y recargue con Ctrl+Shift+R.'
