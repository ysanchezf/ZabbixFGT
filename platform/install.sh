#!/bin/bash
set -eo pipefail
cd "$(dirname "$0")"
test "$(id -u)" = 0 || { echo "Ejecute con sudo"; exit 1; }
case "${1:-}" in
    --module|--start) ;;
    *) echo 'Uso: bash install.sh --module o bash install.sh --start'; exit 1 ;;
esac
dest=/usr/share/zabbix/ui/modules/zfg_health
units=/etc/systemd/system
for cmd in python3 zabbix_sender restorecon systemctl; do command -v "$cmd" >/dev/null; done
test -d /usr/share/zabbix/ui/modules
test -d /var/lib/mysql/zabbix
test -f zfg_health/manifest.json
test -f collect.py
test -f capacity.py
backup=$(mktemp -d /root/zfg-health-backup.XXXXXXXX)
echo "Respaldo de archivos anteriores en $backup"
for target in "$dest" /usr/local/sbin/zfg-{health,capacity}.py "$units"/zfg-{health,capacity}.{service,timer}; do
    if test -e "$target"; then cp -a --parents "$target" "$backup/"; fi
done
if test "$1" = --module; then
install -d -m 0755 "$dest"
cp -R zfg_health/. "$dest/"
chown -R root:root "$dest"
find "$dest" -type d -exec chmod 0755 {} +
find "$dest" -type f -exec chmod 0644 {} +
restorecon -R "$dest"
echo "Active zfg_health en Zabbix antes de importar health.json."
exit 0
fi
test -f "$dest/manifest.json" || { echo 'Instale primero el módulo.'; exit 1; }
if ! systemctl is-active --quiet zfg-capacity.timer; then
    python3 -I capacity.py --install
fi
install -m 0755 collect.py /usr/local/sbin/zfg-health.py
cat > "$units/zfg-health.service" <<'UNIT'
[Unit]
Description=ZabbixFGT muestra local de plataforma
After=zabbix-server.service
[Service]
Type=oneshot
ExecStart=/usr/bin/python3 -I /usr/local/sbin/zfg-health.py
TimeoutStartSec=45
ProtectSystem=strict
ProtectHome=read-only
PrivateTmp=true
NoNewPrivileges=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK
UMask=0077
UNIT
cat > "$units/zfg-health.timer" <<'UNIT'
[Unit]
Description=ZabbixFGT salud cada minuto
[Timer]
OnCalendar=*-*-* *:*:00
AccuracySec=2s
[Install]
WantedBy=timers.target
UNIT
chmod 0644 "$units"/zfg-health.{timer,service}
restorecon -R "$dest" /usr/local/sbin/zfg-health.py "$units"/zfg-health.{timer,service}
systemctl daemon-reload
systemctl enable --now zfg-health.timer
if ! systemctl start zfg-health.service; then
    journalctl -u zfg-health.service -n 10 --no-pager
    echo 'Revise el host ZFG-PLATFORM y la plantilla. El temporizador reintentará cada minuto.'
    exit 1
fi
systemctl list-timers zfg-{health,capacity}.timer
echo 'Muestra enviada. Active el módulo zfg_health en Zabbix.'
