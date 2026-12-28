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
base=https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/cc05bb28c71dfde365d78a9000fcfb56a502fef0
mode=$1
if (( $# > 2 )) || { (( $# == 2 )) && [[ $1 != --threats || ( $2 != --reset-ips && $2 != --security-teams ) ]]; }; then
    echo "Uso: bash actualizar.sh --threats [--security-teams o --reset-ips]"
    exit 1
fi
extra_option=$2
repair=no
if [[ $mode == --repair-threats ]]; then
    repair=yes
    mode=--threats
    test -f /etc/systemd/system/zfg-threats.timer
    test -f /etc/systemd/system/zfg-threats.service
    test -f /usr/local/lib/zfg-threats/threats.py
    grep -Eq 'ZabbixFGT UTM-select v[23]' /etc/rsyslog.d/40-fortianalyzer.conf
fi
if [[ -n $mode && $mode != --teams && $mode != --threats ]]; then echo 'Opciones: --repair-threats, --threats o --teams'; exit 1; fi
if [[ $mode == --threats ]]; then
    for tool in semanage matchpathcon; do command -v "$tool" >/dev/null; done
    getent group apache >/dev/null
    receiver=/etc/rsyslog.d/40-fortianalyzer.conf
    grep -Eq 'ZabbixFGT (IPS-only v[13]|UTM-select v[23])' "$receiver" || { echo 'Falta el receptor compatible.'; exit 1; }
    test -f /var/log/fortianalyzer/fortigate.log
    if [[ $extra_option == --security-teams ]]; then
        curl -fsSL --retry 3 --connect-timeout 15 --max-time 90 -o alerts.py "$base/scripts/threats-teams.py"
        echo '33efd5485857101a5fbd0ebb107311e10c6a1513688e7d113dd9bb979e5334fe  alerts.py' | sha256sum -c -
    fi
    expected=bd29b14f1446acd0a154b1abc6a98c6b8bfdf2a9e42adb9451d9d9eedc3416b8
    curl -fsSL --retry 3 --connect-timeout 15 --max-time 90 -H 'Cache-Control: no-cache' \
        -o collector.py "$base/scripts/threats.py"
    if ! echo "$expected  collector.py" | sha256sum -c -; then
        echo "Se detuvo antes de instalar. SHA-256 esperado: $expected" >&2
        sha256sum collector.py >&2
        wc -c collector.py >&2
        exit 1
    fi
    python3 -I -c 'import sqlite3,sys; assert sys.version_info >= (3,9)'
    curl -fsSL --retry 3 --connect-timeout 15 --max-time 90 -o filter.py "$base/scripts/fortianalyzer-ips.py"
    echo 'dee8d03bc9501e0bcefdb49081d0a7813edf69680d47da2da8a787129349fe54  filter.py' | sha256sum -c -
fi

if [[ $repair == no ]]; then
curl -fsSL --retry 2 --connect-timeout 15 --max-time 90 -o soc.zip "$base/dist/ZabbixFGT-SOC-NOC-1.7.0.zip"
echo '8632e20f33e89e58037583ba52b4c98e8e585301b88ebb7583e96232ee1bf7e4  soc.zip' | sha256sum -c -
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
if version() not in ('1.0.0','1.1.0','1.2.0','1.3.0','1.4.0','1.4.1','1.4.2','1.5.0','1.6.0','1.6.1','1.7.0'):
    raise SystemExit('Versión no prevista. Sin cambios.')
with zipfile.ZipFile('soc.zip') as package:
    package.extractall()
src = Path(name)
files = sorted((p.relative_to(src) for p in src.rglob('*') if p.is_file()),
               key=lambda p:p.name == 'manifest.json')
if len(files)!=15 or json.loads((src/'manifest.json').read_bytes())['version']!='1.7.0':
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
fi

if [[ $mode == --threats ]]; then
    app=/usr/local/lib/zfg-threats
    private=/var/lib/zfg-threats
    public=/var/lib/zfg-threats-public
    for dir in "$app" "$private" "$public"; do
        [[ ! -L "$dir" ]] || exit 1
    done
    install -d -m 0700 "$work/collector-backup"
    for target in "$app/threats.py" /etc/systemd/system/zfg-threats.{service,timer}; do
        if [[ -e "$target" ]]; then cp -a "$target" "$work/collector-backup/"; fi
    done
    install -d -m 0755 "$app"
    install -d -m 0700 "$private"
    install -d -m 2750 -o root -g apache "$public"
    if ! matchpathcon -n "$public/summary.json" | grep -q ':httpd_sys_content_t:'; then
        semanage fcontext -a -t httpd_sys_content_t '/var/lib/zfg-threats-public(/.*)?'
    fi
    cat > zfg-threats.service <<'UNIT'
[Unit]
Description=Resumen FortiAnalyzer de las últimas 24 horas
After=rsyslog.service

[Service]
Type=oneshot
UMask=0077
ExecStart=/usr/bin/python3 -I /usr/local/lib/zfg-threats/threats.py
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateNetwork=yes
NoNewPrivileges=yes
ReadWritePaths=/var/lib/zfg-threats /var/lib/zfg-threats-public
MemoryMax=192M
TimeoutStartSec=90
UNIT
    cat > zfg-threats.timer <<'UNIT'
[Unit]
Description=Consultar eventos de FortiAnalyzer cada minuto
[Timer]
OnActiveSec=1min
OnUnitInactiveSec=1min
AccuracySec=5s
[Install]
WantedBy=timers.target
UNIT
    if [[ $repair == yes ]]; then
        sed '/^ExecStartPost=\/usr\/sbin\/restorecon \/var\/lib\/zfg-threats-public\/summary.json$/d' \
            /etc/systemd/system/zfg-threats.service > installed.unit
        cmp installed.unit zfg-threats.service
        cmp /etc/systemd/system/zfg-threats.timer zfg-threats.timer
        case $(sha256sum "$app/threats.py" | cut -d' ' -f1) in
            76491aa9e81c4b74a2011fd97c5633fb2581d8527954e111ff2b97f3895f3505|a2d8808a1f5b60598f252bf2c6409bbfe85cb384381cc7445300d04cb6e80953|c4f3210e90441d62e4be0be134ed2b238c31d8806d21a8a871a583258a4ce30e|84e06d32b4b0c9b9c42997934be56eecd03d1c553a9fb574bb937e80005a9d31|"$expected") ;;
            *) echo 'Recolector modificado localmente. Se conserva.'; exit 1 ;;
        esac
    fi
    if [[ -f "$private/state.sqlite" ]]; then
        python3 -I - "$private/state.sqlite" "$work/collector-backup/state.sqlite" <<'PYBACKUP'
import sqlite3,sys
with sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True) as src, sqlite3.connect(sys.argv[2]) as dest:
    src.backup(dest)
PYBACKUP
    fi
    python3 -I filter.py --events ips,anomaly,waf --apply
    grep -q 'ZabbixFGT UTM-select v3' "$receiver"
    systemctl is-active rsyslog zabbixfgt-ips-rotate.timer
    install -m 0644 collector.py "$app/.threats.new"
    mv -f "$app/.threats.new" "$app/threats.py"
    install -m 0644 zfg-threats.{service,timer} /etc/systemd/system/
    restorecon -RF "$app" "$private" "$public" /etc/systemd/system/zfg-threats.{service,timer}
    systemctl daemon-reload
    systemctl reset-failed zfg-threats.service || true
    if ! systemctl start zfg-threats.service; then
        journalctl -u zfg-threats.service -n 15 --no-pager
        exit 1
    fi
    # The atomic replacement inherits the directory label. Check outside the restricted unit.
    restorecon "$public/summary.json"
    matchpathcon -V "$public/summary.json"
    systemctl show zfg-threats.service -p Result -p ExecMainStatus
    journalctl -u zfg-threats.service -n 4 --no-pager
    systemctl enable --now zfg-threats.timer
    systemctl is-active zfg-threats.timer
    ls -lZ "$public/summary.json"
    if [[ $extra_option == --reset-ips ]]; then
        if [[ -f "$public/ips-start" ]]; then cp -a "$public/ips-start" "$work/collector-backup/"; fi
        date +%s > "$work/ips-start"
        install -m 0640 -o root -g apache "$work/ips-start" "$public/.ips-start.new"
        restorecon "$public/.ips-start.new"
        mv -fT "$public/.ips-start.new" "$public/ips-start"
        matchpathcon -V "$public/ips-start"
        echo "Indicadores IPS reiniciados para todos los paneles SOC + NOC de este frontend: $(date -Is)"
    fi
fi
if [[ $extra_option == --security-teams ]]; then
    config=/etc/zfg-threat-alerts
    alerts=/var/lib/zfg-threat-alerts
    for dir in "$config" "$alerts"; do
        [[ ! -L "$dir" ]] || exit 1
        install -d -m 0700 "$dir"
    done
    python3 -I - "$config" <<'PYCONFIG'
from pathlib import Path
import json,os,sys,getpass
from urllib.parse import urlsplit
root=Path(sys.argv[1])
os.umask(0o077)
target=root/'workflow'
disk=Path('/etc/zfg-faz-disk/workflow')
wan=Path('/etc/zabbixfgt-wan/config')
if target.exists():
    url=target.read_text().strip()
elif wan.exists():
    url=json.loads(wan.read_text()).get('webhook','').strip()
elif disk.exists():
    url=disk.read_text().strip()
else:
    url=getpass.getpass('URL HTTPS del Workflow de Teams para amenazas (oculta): ').strip()
u=urlsplit(url)
if u.scheme!='https' or u.username or u.port not in (443,None) or u.fragment or len(u.path)<2 or not (u.hostname or '').endswith(('.environment.api.powerplatform.com','.logic.azure.com')):
    sys.exit('Workflow inválido. Revise el destino localmente.')
if not target.exists():
    with target.open('x') as fp:
        fp.write(url)
settings=root/'settings.json'
if not settings.exists():
    with settings.open('x') as fp:
        json.dump(dict(volume=100,sites=3,cooldown_minutes=15,locations={}),fp,indent=2)
if not json.loads(settings.read_text()).get('locations'):
    print('La regla de localidades requiere asociar series a sedes en',settings)
PYCONFIG
    install -m 0644 alerts.py "$app/threats-teams.py"
    cat > /etc/systemd/system/zfg-threat-alerts.service <<'UNIT'
[Unit]
Description=Avisos de FortiAnalyzer a Microsoft Teams
After=network-online.target zfg-threats.service

[Service]
Type=oneshot
LoadCredential=workflow:/etc/zfg-threat-alerts/workflow
UMask=0077
ExecStart=/usr/bin/python3 -I /usr/local/lib/zfg-threats/threats-teams.py
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
NoNewPrivileges=yes
ReadWritePaths=/var/lib/zfg-threat-alerts
MemoryMax=128M
TimeoutStartSec=45
UNIT
    cat > /etc/systemd/system/zfg-threat-alerts.timer <<'UNIT'
[Unit]
Description=Evaluar alertas de amenazas cada minuto
[Timer]
OnActiveSec=1min
OnUnitInactiveSec=1min
AccuracySec=5s
[Install]
WantedBy=timers.target
UNIT
    restorecon -RF "$app" "$config" "$alerts" /etc/systemd/system/zfg-threat-alerts.{service,timer}
    systemctl daemon-reload
    systemctl start zfg-threat-alerts.service
    systemctl enable --now zfg-threat-alerts.timer
    systemctl is-active zfg-threat-alerts.timer
fi
[[ $mode == --teams ]] || exit 0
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
