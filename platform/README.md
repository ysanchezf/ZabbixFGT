# Salud de Zabbix 1.0.0

Dashboard independiente de host para Zabbix 8.0. La edición inicial está pensada para un servidor único Rocky Linux con MariaDB, Apache, frontend, zabbix_sender y Zabbix Server locales. El widget consulta únicamente el host técnico ZFG-PLATFORM con los permisos de la sesión. No requiere una API key. La vista de demostración en docs es ilustrativa.

## Instalación

1. Descarga health.zip y health.json de la misma revisión. Verifica el SHA-256 del ZIP, extráelo en una carpeta privada en /root y ejecuta como root `bash install.sh --module`. El instalador guarda los archivos previos en /root/zfg-health-backup.*. No sustituye el SOC + NOC.
2. Administración → General → Módulos → Escanear directorio. Habilita **ZabbixFGT · Salud de Zabbix** y permite el módulo a los roles que lo necesiten. Recarga el navegador.
3. Recopilación de datos → Plantillas → Importar → health.json. Habilita creación de grupos de plantillas, plantillas, ítems, disparadores y dashboards. Deja desactivado eliminar ausentes.
4. Crea el host **ZFG-PLATFORM** (nombre técnico exacto, habilitado, monitorizado por el servidor, sin proxy ni interfaces). Usa un grupo de infraestructura con lectura para los operadores autorizados. Vincula únicamente **ZabbixFGT Platform Health** en este host. Mantén intacto el host habitual Zabbix server. El receptor acepta envíos locales desde 127.0.0.1 por TCP 10051 sin cifrar. No abras puertos externos. Si tu política exige TLS también en loopback, adapta sender y el host antes de iniciar.
5. Tras actualizarse la caché de configuración, en la misma carpeta ejecuta `bash install.sh --start`. Reutiliza zfg-capacity.timer activo o instala el medidor diario incluido. El temporizador zfg-health.timer envía cada minuto un resumen numérico y nombres de unidades inactivas. Solo importa health.json una vez.
6. Monitorización → Equipos → ZFG-PLATFORM → Dashboards → Salud de Zabbix. Para un acceso directo en la lista global, crea un dashboard, añade el widget **ZabbixFGT · Salud de Zabbix** a ancho completo y guarda. Comparte solo con lectura para las pantallas autorizadas. Usa modo quiosco y ajusta la altura del widget según la resolución.

## Verificación

```bash
systemctl list-timers zfg-{health,capacity}.timer
journalctl -u zfg-health.service -n 15 --no-pager
python3 -I /usr/local/sbin/zfg-health.py --show
python3 -I /usr/local/sbin/zfg-capacity.py --show
```

En Últimos datos busca **Resumen local**. La primera muestra debe aparecer en dos minutos. El contador por segundo requiere dos lecturas. Si sender devuelve failed, verifica nombre técnico, plantilla, estado del host, caché y conexiones permitidas. Tras corregirlo usa `systemctl start zfg-health.service`. El servicio oneshot queda inactivo entre ciclos. El dashboard oculta la muestra local después de cuatro minutos de antigüedad.

El panel representa la CPU durante una muestra de un segundo por minuto, RAM según MemAvailable y uso de bloques de cada volumen. Los valores internos miden el servidor Zabbix completo. El disco de FortiAnalyzer requiere el montaje en /var/log/fortianalyzer. Se muestra su capacidad útil, que puede ser inferior a 5 GB. La marca del log es la última escritura de fortigate.log, incluida una posible rotación. No confirma llegada de syslog. Housekeeper se lee del último MiB del log actual y puede quedar sin dato tras una rotación. Los temporizadores supervisados son zfg-faz-disk, zabbixfgt-ips-rotate y zfg-capacity. La base se mide por directorio y la proyección usa el crecimiento total de / tras siete días. Un valor interno de -1 en días indica cálculo indisponible. El gráfico empieza al recibir muestras y no rellena el pasado.

## Alertas

Los eventos llevan la etiqueta component=platform. CPU, RAM y caché usan 80/90 %, sondeo SNMP y gestor de preprocesamiento 75/90 %, raíz 80/90 % y FortiAnalyzer 70/90 %. Se evalúa promedio de cinco minutos salvo discos, que usan la última lectura. La proyección avisa entre 16 y 30 días y sube a High entre 1 y 15. Hay eventos High por ausencia de muestras durante cinco minutos, pérdida de montaje o fallo de servicios y temporizadores. La alerta por uso de disco existente puede duplicar notificaciones si se mantienen ambas rutas.

En Alertas → Acciones → Acciones de disparador, comprueba si la acción actual de Teams ya incluye ZFG-PLATFORM. Si hace falta crea una acción específica con condiciones simultáneas de host ZFG-PLATFORM y gravedad mayor o igual a Average. Añade operaciones de problema y recuperación con el destinatario autorizado y **MS Teams Workflow**. El destinatario necesita lectura del grupo y el medio activo para esas severidades. No dupliques acciones. El widget consulta el estado del último envío visible de ese medio para este host. Aceptado indica éxito del medio en Zabbix, no lectura en Teams. Sin acceso o sin envíos muestra Sin registro visible. No comunica con Microsoft desde el navegador.

Si MariaDB o Zabbix se detienen, el propio Zabbix puede perder la capacidad de avisar. Conserva el supervisor externo de disco y comprueba su funcionamiento por separado.

## Retirada

Detén el flujo con `systemctl disable --now zfg-health.timer` y deshabilita el host dedicado para evitar alarmas de ausencia. Deshabilita el módulo si ya no lo usas. Conserva la medición diaria y los supervisores existentes. Los respaldos de archivos no incluyen la base de datos.

## Pruebas de desarrollo

`python3 build.py` regenera el paquete. `php test.php` verifica el controlador con API simulada. `python3 test.py` requiere Playwright y Chromium y verifica el recolector y la interfaz con datos de prueba.
