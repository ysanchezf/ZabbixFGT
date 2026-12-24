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
curl -fsSL --retry 2 --connect-timeout 15 --max-time 90 -o soc.zip "$base/dist/ZabbixFGT-SOC-NOC-1.4.2.zip"
echo '691bd6690c3a2622e9266f82215a443c2a002f68734a8486a12e45b94f21bad0  soc.zip' | sha256sum -c -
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
if version() not in ('1.0.0','1.1.0','1.2.0','1.3.0','1.4.0','1.4.1','1.4.2'):
    raise SystemExit('Versión no prevista. Sin cambios.')
with zipfile.ZipFile('soc.zip') as package:
    package.extractall()
src = Path(name)
files = sorted((p.relative_to(src) for p in src.rglob('*') if p.is_file()),
               key=lambda p:p.name == 'manifest.json')
if len(files)!=14 or json.loads((src/'manifest.json').read_bytes())['version']!='1.4.2':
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

if [[ ${1:-} != --teams ]]; then
    echo 'Solo panel actualizado. Para activar Teams ejecute este instalador con --teams.'
    exit 0
fi
command -v php >/dev/null
curl -fsSL --retry 2 --connect-timeout 15 --max-time 90 -o wan-teams.php "$base/scripts/wan-teams.php"
echo '014e964ff32762ba1487678545dedd0a55ac1d00e86ede15692b5be371911e25  wan-teams.php' | sha256sum -c -
php -l wan-teams.php
app=/usr/local/lib/zabbixfgt-wan
install -d -m0755 "$app" "$app/includes"
install -m0644 wan-teams.php "$app/"
install -m0644 zabbixfgt_socnoc/includes/{Board,Device,SiteConfig}.php "$app/includes/"
install -d -m0700 /etc/zabbixfgt-wan
if [[ -f /etc/zabbixfgt-wan/config ]]; then
    cp -p /etc/zabbixfgt-wan/config "$work/config.anterior"
fi
python3 -I - <<'PY'
import getpass,json,os,re,sys,tempfile
from urllib.parse import urlsplit
sys.stdin=open('/dev/tty')
api=input('URL base de Zabbix [http://127.0.0.1/zabbix]: ').strip().rstrip('/') or 'http://127.0.0.1/zabbix'
if api.endswith('/api_jsonrpc.php'):
    api=api[:-len('/api_jsonrpc.php')]
u=urlsplit(api)
if not u.hostname or u.username or u.query or u.fragment or not (u.scheme=='https' or
        (u.scheme=='http' and u.hostname in ('127.0.0.1','::1'))):
    sys.exit('Use HTTPS o HTTP local sin parámetros.')
group=input('ID numérico del grupo FortiGate del panel: ').strip()
media=input('ID del medio MS Teams Workflow [85]: ').strip() or '85'
if not group.isdecimal() or not media.isdecimal(): sys.exit('IDs no válidos')
token=getpass.getpass('Token API de lectura Zabbix (oculto): ').strip()
hook=getpass.getpass('URL de Teams Workflow (oculta): ').strip()
u=urlsplit(hook)
if not re.fullmatch(r'[0-9a-zA-Z._-]+',token) or u.scheme!='https' or u.username or not (u.hostname or '').endswith(('.environment.api.powerplatform.com','.logic.azure.com')):
    sys.exit('Revise el token y el dominio de Teams Workflow.')
root='/etc/zabbixfgt-wan'
with tempfile.NamedTemporaryFile(mode='w',dir=root,delete=False) as f:
    json.dump(dict(api=api+'/api_jsonrpc.php',token=token,webhook=hook,media=int(media),group=group),f)
os.replace(f.name,root+'/config')
PY
cat > /etc/systemd/system/zabbixfgt-wan.service <<'UNIT'
[Unit]
Description=ZabbixFGT WAN Teams fallback
After=network-online.target

[Service]
Type=oneshot
DynamicUser=yes
LoadCredential=config:/etc/zabbixfgt-wan/config
StateDirectory=zabbixfgt-wan
StateDirectoryMode=0700
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
TimeoutStartSec=180
ExecStart=/usr/bin/php /usr/local/lib/zabbixfgt-wan/wan-teams.php
UNIT
cat > /etc/systemd/system/zabbixfgt-wan.timer <<'UNIT'
[Unit]
Description=Check WAN outages every 30 seconds

[Timer]
OnActiveSec=5
OnUnitInactiveSec=30
AccuracySec=1

[Install]
WantedBy=timers.target
UNIT
restorecon -RF "$app" /etc/zabbixfgt-wan /etc/systemd/system/zabbixfgt-wan.{timer,service}
systemctl daemon-reload
systemd-run --quiet --wait --pipe --collect -p DynamicUser=yes -p LoadCredential=config:/etc/zabbixfgt-wan/config \
    -p StateDirectory=zabbixfgt-wan-check -p StateDirectoryMode=0700 /usr/bin/php "$app/wan-teams.php" --check
systemctl enable --now zabbixfgt-wan.timer
systemctl is-active zabbixfgt-wan.timer
