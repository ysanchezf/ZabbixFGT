# Protección de los registros de FortiAnalyzer en Rocky Linux 10

El instalador [faz-disk.py](../scripts/faz-disk.py) está destinado a la instalación ZabbixFGT con /var/lib/mysql y /var/log en la partición raíz, SELinux activo, receptor UTM-select v3 y rotación activa. Ejecutar como root en una ventana de mantenimiento. Se pausa rsyslog durante la copia, lo que puede interrumpir otros destinos del servidor y perder mensajes en tránsito.

## Instalación

Desde una revisión verificada del repositorio:

```bash
dnf install -y e2fsprogs util-linux
python3 -I scripts/faz-disk.py
python3 -I scripts/faz-disk.py --install
python3 -I scripts/faz-disk.py --status
findmnt /var/log/fortianalyzer
df -h / /var/log/fortianalyzer
```

Requiere soporte de loop, ext4 y chattr en el sistema de archivos raíz. La comprobación inicial exige más de 15 GB libres, archivos conocidos y menos de 3,5 GB para migrar. El instalador reserva un archivo de 5.000.000.000 bytes redondeado hacia abajo a bloques de 4096 en /var/lib/zfg-faz-volume/logs.img. El espacio útil es menor por el diario y los metadatos. No borrar ni truncar esta imagen. El directorio subyacente vacío queda inmutable para evitar escrituras en la raíz si falta el montaje. La unidad var-log-fortianalyzer.mount se habilita al arrancar. Comprobar el montaje y el temporizador después del primer reinicio.

La copia original permanece en /var/log/fortianalyzer.before-FECHA, fuera del volumen. Archivar según las políticas internas después de validar la recepción. También se conserva una copia del estado SQLite previo si existe. El instalador actualiza los identificadores de archivos de los cursores del recolector. El respaldo anterior en /home permanece intacto.

## Teams

La unidad zfg-faz-disk.service recibe solo la URL de Microsoft Teams Workflow mediante LoadCredential. El instalador reutiliza el webhook de /etc/zabbixfgt-wan/config o lo pide localmente sin eco. El secreto independiente queda en /etc/zfg-faz-disk/workflow con permisos 0600. Al renovar la URL en WAN también hay que renovar este archivo. Una prueba manual envía una tarjeta real con `python3 -I /usr/local/lib/zfg-faz-disk/faz-disk.py --test-teams`. Confirmar en el canal porque HTTP 202 solo acredita aceptación por el flujo.

Se revisan ambos sistemas de archivos cada minuto. El 70 % genera un aviso local en journal. A partir del 80 % se envía High y al 90 % Disaster. También se avisa de un montaje ausente o incorrecto. Al bajar del 85 % se deja Disaster y al bajar del 75 % se deja High. El servicio informa de recuperaciones, guarda el último nivel aceptado por destino y reintenta entregas fallidas. El envío directo requiere HTTPS válido y salida a Microsoft. Funciona independientemente de Zabbix y MariaDB y no crea eventos en Zabbix.

## Operación

```bash
systemctl is-active var-log-fortianalyzer.mount rsyslog zfg-faz-disk.timer zabbixfgt-ips-rotate.timer
systemctl show zfg-faz-disk.service zabbixfgt-ips-rotate.service -p Result -p ExecMainStatus
journalctl -u zfg-faz-disk.service -u zabbixfgt-ips-rotate.service -n 25 --no-pager
ls -lhZ /var/log/fortianalyzer/
```

La rotación sigue revisando 250 MiB cada cinco minutos con ocho históricos. Ante una ráfaga que agote el volumen, las escrituras de rsyslog y la compresión pueden fallar. Revisar los registros en FortiAnalyzer, archivar históricos ya cerrados fuera del volumen y verificar que rsyslog vuelve a escribir. No se garantiza recuperar todos los eventos perdidos. Otros archivos de la raíz o el crecimiento de MariaDB aún pueden agotar el disco.

Si falla la migración antes de completarse, el instalador intenta restaurar el directorio original. Si el montaje quedó operativo y falla Teams, corregir el flujo y reiniciar solo zfg-faz-disk.service. Para una reversión manual detener los temporizadores de rotación, recolección y disco, esperar que terminen los ciclos y detener rsyslog. Archivar los nuevos registros, deshabilitar y desmontar var-log-fortianalyzer.mount, comprobar con findmnt que ya no está montado y quitar el atributo inmutable solo del directorio vacío subyacente. Restaurar el directorio original y, si procede, el estado SQLite correspondiente, ejecutar restorecon y reanudar rsyslog y los temporizadores previos. Conservar la imagen hasta validar la recuperación.
