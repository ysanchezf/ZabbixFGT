#!/bin/bash
# Repair only the worker and configuration after update-socnoc-1.4.0.sh --teams.
set -Ee -o pipefail
umask 077
[[ $EUID == 0 ]] || { echo 'Ejecute como root.'; exit 1; }
app=/usr/local/lib/zabbixfgt-wan
conf=/etc/zabbixfgt-wan/config
for file in "$conf" "$app/wan-teams.php" "$app"/includes/{Board,Device,SiteConfig}.php /etc/systemd/system/zabbixfgt-wan.{service,timer}; do
    [[ -f "$file" && ! -L "$file" ]] || { echo "Falta un archivo de la instalación: $file"; exit 1; }
done
backup=$(mktemp -d /root/wan-repair.XXXXXXXX)
echo "Respaldo privado: $backup"
cp -p "$conf" "$app/wan-teams.php" "$backup/"
curl -fsSL --retry 2 --max-time 60 -o "$backup/new.php" https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/scripts/wan-teams.php
echo "014e964ff32762ba1487678545dedd0a55ac1d00e86ede15692b5be371911e25  $backup/new.php" | sha256sum -c -
/usr/bin/php -l "$backup/new.php"
candidate=$(mktemp /etc/zabbixfgt-wan/check.XXXXXXXX)
worker=$(mktemp "$app/check.XXXXXXXX")
trap 'rm -f -- "$candidate" "$worker"' EXIT
install -m0644 "$backup/new.php" "$worker"
install -m0600 "$conf" "$candidate"
restorecon -RF "$app" /etc/zabbixfgt-wan
wan_check() {
    systemd-run --quiet --wait --pipe --collect -p DynamicUser=yes -p "LoadCredential=config:$candidate" \
        -p StateDirectory=zabbixfgt-wan-check -p StateDirectoryMode=0700 -p ProtectHome=yes \
        -p ProtectSystem=strict -p PrivateTmp=yes -p NoNewPrivileges=yes /usr/bin/php "$worker" --check
}
if ! wan_check; then
    echo 'La configuración guardada falló. Puede corregir los valores indicados. Intro conserva cada campo.'
    python3 -I - "$candidate" <<'PY'
import getpass,json,re,sys
from pathlib import Path
from urllib.parse import urlsplit
path=Path(sys.argv[1])
cfg=json.loads(path.read_bytes())
sys.stdin=open('/dev/tty')
base=input('URL base de Zabbix (ej. https://monitor.ejemplo.org/zabbix): ').strip().rstrip('/')
if base:
    if base.endswith('/api_jsonrpc.php'):
        base=base[:-len('/api_jsonrpc.php')]
    u=urlsplit(base)
    if not u.hostname or u.username is not None or u.query or u.fragment or not (u.scheme=='https' or
            (u.scheme=='http' and u.hostname in ('127.0.0.1','::1'))):
        sys.exit('Use HTTPS o HTTP en 127.0.0.1, sin parámetros.')
    cfg['api']=base+'/api_jsonrpc.php'
group=input('ID numérico del grupo de hosts: ').strip()
if group:
    if not re.fullmatch('[1-9][0-9]*',group): sys.exit('ID incorrecto')
    cfg['group']=group
token=getpass.getpass('Token API nuevo (oculto, Intro conserva el anterior): ').strip()
if token:
    if not re.fullmatch(r'[0-9a-zA-Z._-]+',token): sys.exit('Formato de token no válido')
    cfg['token']=token
path.write_text(json.dumps(cfg))
PY
    wan_check || { echo 'No se aplicaron los cambios ni se activó el temporizador.'; exit 1; }
fi
mv -fT "$worker" "$app/wan-teams.php"
mv -fT "$candidate" "$conf"
restorecon -RF "$app" /etc/zabbixfgt-wan
systemctl daemon-reload
systemctl enable --now zabbixfgt-wan.timer
systemctl is-active zabbixfgt-wan.timer
echo 'Comprobación superada. El temporizador ya puede notificar caídas reales.'
