# Retención 3.4.0 y capacidad diaria

[Vista independiente simulada](demo-platform.png) · [Descargar la demostración HTML](demo-platform.html) con el botón de descarga de GitHub y abrir en un navegador. La simulación funciona sin red. No envía mensajes a Teams. SOC + NOC 1.7.0 se mantiene intacto.

## Antes de importar

Exporta la plantilla actual y guarda un respaldo verificado de MariaDB fuera del servidor. Para una base Zabbix InnoDB local, sin cambios de esquema durante la copia, puedes usar este ejemplo desde root. Sustituye el punto de montaje por un destino externo cifrado, privado y ya montado. Confirma el origen con findmnt. El ejemplo requiere autenticación local de MariaDB por socket o un archivo de cliente protegido.

```bash
(
set -eo pipefail
umask 077
dest=/mnt/respaldo-externo
mountpoint -q "$dest" || exit 1
findmnt -M "$dest"
tmp=$(mktemp "$dest/zabbix-$(date +%F).XXXXXXXX")
mariadb-dump --single-transaction --quick --routines --triggers --events --databases zabbix | gzip > "$tmp"
gzip -t "$tmp"
mv "$tmp" "$tmp.sql.gz"
sha256sum "$tmp.sql.gz" > "$tmp.sql.gz.sha256"
echo "$tmp.sql.gz"
)
```

Una copia interrumpida puede dejar un archivo temporal incompleto. Comprueba la restauración en una instancia aislada y conserva también la configuración de Zabbix y los módulos con acceso restringido. Define la programación y conservación de copias según el destino. No hay transferencias automáticas.

## Actualización en Zabbix 8

En Recopilación de datos → Plantillas → Importar, selecciona exclusivamente la variante ya vinculada, [Migration](../templates/ZabbixFGT-Enterprise-SNMP-Migration.json) o [Standalone](../templates/ZabbixFGT-Enterprise-SNMP-Standalone.json). Permite crear y actualizar, deja desactivado eliminar ausentes. Compara personalizaciones, macros y excepciones LLD antes de confirmar. La actualización afecta a todos los hosts vinculados. No desvincules ni combines variantes. Valida en pruebas primero.

| Grupo | Histórico | Tendencias numéricas |
|---|---:|---:|
| Sistema, disponibilidad general, SD-WAN, WAN y fase 1 | 30 días | 365 días |
| Sesiones, sensores e IPS | 15 días | 365 días |
| LAN y tráfico VPN | 7 días | 365 días |
| Interfaces virtuales y estado de selectores VPN | 7 días | 90 días |
| Inventario de texto | 30 días | Sin tendencias |

Revisa las macros `{$ZFG.HISTORY.*}` y `{$ZFG.TRENDS.*}`. Los maestros sin histórico siguen a cero. Los metadatos de selectores usan 7 días. Las excepciones de descubrimiento priorizan WAN por nombre o alias (wan, internet, isp, outside, uplink, broadband). Después tratan los tipos IF-MIB 24, 53, 131, 135, 136 y 161 como virtuales. El resto sigue LAN. Verifica en los ítems tras el siguiente descubrimiento, especialmente si usas nombres como port1 sin alias. Los controles manuales de alertas WAN no cambian esa clasificación. Si necesitas conservar más días, amplía los plazos antes de importar en producción.

Mantén activa la limpieza de históricos y tendencias sin sobrescribir globalmente los períodos. Los registros que superen los nuevos plazos podrán borrarse durante la limpieza. Volver a la plantilla anterior no recupera esos registros. InnoDB puede reutilizar espacio sin reducir los archivos.

## Capacidad en Rocky Linux

Ejecuta como root desde la raíz de la versión revisada del proyecto.

```bash
python3 -I scripts/capacity.py --install
systemctl list-timers zfg-capacity.timer
python3 -I /usr/local/sbin/zfg-capacity.py --show
```

La instalación crea o actualiza solo el script y las unidades zfg-capacity. Mide al instalar y a las 03:15 locales. Si falla, consulta `journalctl -u zfg-capacity.service -n 30`. Para suspender las muestras usa `systemctl disable --now zfg-capacity.timer`.

El archivo privado `/var/lib/zfg-capacity/daily.json` guarda hasta 366 muestras, una por fecha. Tamaños en bytes. El tamaño de /var/lib/mysql/zabbix excluye archivos compartidos, binlogs y otros directorios. El cálculo usa el cambio neto de espacio ocupado en la raíz en una ventana de hasta 30 días, con al menos siete muestras y siete días transcurridos en un volumen comparable. Si no hay crecimiento positivo, no proyecta fecha. Si ya se alcanzó el umbral, indica cero días. Las variaciones de carga o de retención pueden cambiar la proyección.

No modifica MariaDB, LVM, el disco de FortiAnalyzer ni la entrega de avisos. Conserva el supervisor de disco existente. Verifica con `systemctl status zfg-faz-disk.timer` y comprueba la rotación del log del servidor con `logrotate -d /etc/logrotate.conf 2>&1 | grep -i zabbix`.
