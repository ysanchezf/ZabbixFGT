# ZabbixFGT Security & Threat Intelligence 1.0.1

Widget independiente para Zabbix 8.0. Funciona con los ítems IPS de **FortiGate by SNMP**, con o sin Advanced, o con **Enterprise Standalone** o **Migration**. Conserva la plantilla que ya proporciona las claves IPS en cada equipo. No enlaces dos plantillas principales al mismo host ni uses «Desvincular y limpiar» para instalar este módulo.

## Instalación en Rocky Linux 10

Descarga el [ZIP del repositorio](https://github.com/ysanchezf/ZabbixFGT/archive/refs/heads/main.zip) o clona el repositorio. Desde la raíz extraída, como administrador del **frontend**, ejecuta estos comandos para la primera instalación. Comprueba antes que sea la ruta que contiene los otros módulos.

```bash
set -eu
modules=/usr/share/zabbix/ui/modules
test -d "$modules"
test ! -e "$modules/zabbixfgt_security"
(cd dist && sha256sum -c ZabbixFGT-Security-1.0.1.zip.sha256)
unzip -q dist/ZabbixFGT-Security-1.0.1.zip -d "$modules"
restorecon -RF "$modules/zabbixfgt_security"
```

El [ZIP independiente](../dist/ZabbixFGT-Security-1.0.1.zip) ya contiene `zabbixfgt_security/manifest.json`. No lo extraigas dentro de otra carpeta del mismo nombre. En contenedores puede corresponder `/usr/share/zabbix/modules`. Instálalo en cada frontend.

1. En **Administración → General → Módulos**, pulsa **Escanear directorio** y habilita **ZabbixFGT Security & Threat Intelligence**. Recarga el navegador.
2. En cualquier dashboard, entra en edición y agrega el widget. Selecciona equipos, grupos o ambos. Se usa la unión de equipos monitorizados visibles al usuario. Para la sede, completa `site_city` en el inventario. Puedes forzar español o inglés.
3. Empieza con 24 h. En **Últimos datos** comprueba que aumente la fecha de las tasas IPS y que sean de tipo flotante. Una tasa cero puede ser normal. La primera lectura de un contador diferencial necesita una segunda muestra. Revisa cobertura y versión de la base IPS.
4. Deja desmarcada la comparabilidad hasta confirmar, por VDOM, política de recuento y FortiOS, que «bloqueadas» es un subconjunto de «detectadas». Guarda el dashboard. El selector en pantalla cambia la sesión y el editor define el período inicial.
5. Para revertir, quita esta instancia del dashboard y deshabilita el módulo. Si instalaste el temporizador, usa `systemctl disable --now zabbixfgt-security.timer`. Conserva los ítems opcionales si necesitas retener su historial.

## Actualizar desde 1.0.0

Si aparece «Failed to update dashboard» al añadir Security, quita únicamente la instancia recién añadida y guarda los demás cambios pendientes antes de recargar. La función de descarga de la versión 1.0.0 interfería con el método de guardado de Zabbix. Si durante el fallo se descargó un archivo con extensión .undefined, trátalo como una exportación de datos del panel.

Desde la raíz del repositorio actualizado ejecuta el bloque como administrador del frontend. El respaldo se guarda fuera del directorio de módulos. Solo cambian el JavaScript y el manifiesto.

```bash
(
  set -e
  mod=/usr/share/zabbix/ui/modules/zabbixfgt_security
  test -f "$mod/manifest.json"
  (cd dist && sha256sum -c ZabbixFGT-Security-1.0.1.zip.sha256)
  dir=$(mktemp -d /root/zabbixfgt-XXXXXX)
  cp -a "$mod" "$dir/respaldo"
  echo "Respaldo en $dir/respaldo"
  unzip -q dist/ZabbixFGT-Security-1.0.1.zip -d "$dir"
  for file in assets/js/security.js manifest.json; do
    install -m 0644 "$dir/zabbixfgt_security/$file" "$mod/$file"
    restorecon "$mod/$file"
  done
)
```

Actualiza cada frontend. Usa **Ctrl + F5**, vuelve a añadir Security si lo quitaste, selecciona los equipos y guarda el dashboard. Comprueba al recargar que se conserven los equipos y que solo los botones CSV y JSON inicien descargas. Conserva las plantillas y el módulo habilitado. Si persiste el error, revisa el mensaje de **Detalles** y el registro de PHP del frontend para la misma hora.

## Qué puede mostrar cada fuente

| Fuente | Datos | Condición o límite |
|---|---|---|
| SNMP existente | Detecciones, bloqueos, cinco severidades, versión IPS, ranking, evolución y comparación semanal | Estimaciones por el índice configurado. Sin IP, país, firma individual ni CVE. |
| [Security VDOM](../templates/ZabbixFGT-Security-VDOM.json) | Siete Counter32 sin transformar por VDOM en Últimos datos | Opcional para auditoría. El panel no suma estos contadores a las tasas existentes. |
| [Security Traps](../templates/ZabbixFGT-Security-Traps.json) | Hora de recepción, host, ID de firma, mensaje y origen si vienen en la notificación | Sin acción confirmada. Depende de los objetos implementados y del receptor. |
| [Security Logs](../templates/ZabbixFGT-Security-Logs.json) | Eventos IPS con acción, dirección, país, política, VDOM y equipo si están presentes | Syslog KV o exportación FortiAnalyzer JSON. La vista conserva los campos permitidos. |
| Catálogo local | Top público semanal, CVSS, KEV, EPSS, avisos y recomendaciones disponibles | Requiere temporizador o copia local. La correlación interna exige un ID de firma observado y una asociación revisada. |

Importa solo las plantillas opcionales que vayas a utilizar en **Recopilación de datos → Plantillas → Importar** y enlázalas al host. Sus claves son independientes de las LLD HA existentes. No hace falta modificar el FortiGate para consultar los datos ya almacenados. Antes de activar otra fuente, valida permisos, privacidad y retención.

## Tasas, intervalos y HA

Las claves `ips.detected.total`, `ips.blocked` y `ips.detected.crit/high/med/low/info` se consultan con los parámetros originales completos en [Rates.php](../security/zabbixfgt_security/includes/Rates.php). `ips.database.version[fgSysVersionIps.0]` muestra la última versión con su fecha. En las plantillas actuales el sufijo lógico `.0` de las claves de tasas corresponde a la fila SNMP **1** de `fgIpsStatsEntry`. Verifica los OID efectivos de tu instalación.

- Los resultados son **estimaciones**. En las horas UTC completas se integra `value_avg × min(3600, num × intervalo)`. Por ejemplo, 12 muestras de 2 eventos/s cada 60 s representan 1.440 eventos durante 720 segundos. No se completa el resto con ceros. Las barras distribuyen proporcionalmente una hora que cruza dos intervalos de gráfico.
- El borde inicial parcial, la última hora completa y la hora en curso usan historial con el tiempo real entre muestras. Se asigna la lectura al instante final. Se omiten huecos mayores de 1,5 intervalos, tasas negativas y series sin una cadencia fija en segundos, minutos u horas entre 1 y 3.600 s. En tramos antiguos se presupone que la cadencia actual se mantuvo. Sin tendencias para horas antiguas baja la cobertura. Preserva tendencias y, para precisión en los extremos, suficiente historial.
- Zabbix descarta diferenciales negativos de `CHANGE_PER_SECOND`. Una tasa ya procesada no permite recuperar una vuelta Counter32, otro reinicio IPS, una pérdida de muestras o una conmutación sin señales visibles. Se omiten ventanas alrededor de cambios detectados en `system.hw.serialnumber` y caídas de uptime. La agregación horaria, el muestreo y las identidades compartidas de HA limitan esta detección. No se añade automáticamente 2³². Selecciona un único host lógico por clúster para evitar duplicar actividad.
- La proporción exige confirmación del operador, denominador positivo, misma cadencia, tiempo observado coincidente por hora, bloqueo ≤ detección y cobertura de detecciones de al menos 95 % por equipo. La variación semanal compara dos períodos móviles de siete días terminados en la última hora UTC completa, con un mínimo del 95 % en ambos y referencia positiva. Un guion indica datos insuficientes. La tabla conserva los subtotales disponibles.
- `fgIpsStatsEntry` amplía `fgVdEntry`. La plantilla opcional descubre los índices y nombres por SNMP y guarda los contadores brutos durante 30 días. Verifica la visibilidad de los VDOM bajo el contexto SNMP elegido. Para una auditoría exacta hacen falta muestras consecutivas de la misma identidad y VDOM, conocer reinicios y distinguir un wrap de un reset. Una discrepancia no autoriza a restar o sumar totales entre fuentes.

## Recepción de traps

1. Configura el [receptor SNMP de Zabbix](https://www.zabbix.com/documentation/8.0/en/manual/config/items/itemtypes/snmptrap) en el servidor o proxy que recibe las notificaciones. Usa la interfaz SNMP del host que coincida con el origen y un receptor autenticado según tu política. Verifica `StartSNMPTrapper`, `SNMPTrapperFile` y permisos del servicio.
2. Importa y enlaza Security Traps. Revisa el ítem de tipo SNMP trap, texto, 30 días. Usa el formato estándar de varbinds de Net-SNMP o las líneas `type=… value=…`. Los receptores que reescriben todo el mensaje pueden requerir normalización.
3. Consulta la MIB suministrada por **esa versión y compilación** del equipo y valida una notificación de prueba. La [MIB de referencia](https://github.com/librenms/librenms/blob/master/mibs/fortinet/FORTINET-FORTIGATE-MIB) revisada declara las notificaciones `fgTrapIpsSignature` y `fgTrapIpsAnomaly` en `1.3.6.1.4.1.12356.101.2.0.503` y `.504`. Los objetos `fgIpsTrapSigId`, `fgIpsTrapSrcIp` y `fgIpsTrapSigMsg` están bajo `1.3.6.1.4.1.12356.101.9.3`, columnas 1, 2 y 3. El tipo IpAddress de ese objeto es IPv4. Los logs también admiten IPv6.
4. Verifica que aparezca como **Solo detección**. La palabra «blocked» en el mensaje no cambia la clasificación. El registro de traps en Zabbix puede contener datos sensibles fuera de la vista del widget.

## Syslog y FortiAnalyzer opcionales

El [adaptador](../security/forward.py) procesa lotes de una fuente ya autenticada. Requiere Python 3 y `zabbix_sender` en el servidor o proxy receptor local. Usa una entrada por línea, con claves y valores de FortiGate o un objeto JSON plano de FortiAnalyzer con los nombres originales. No abre puertos, no administra el colector ni llama a la API de FortiAnalyzer.

```bash
python3 security/forward.py --source syslog --host 'NOMBRE_TECNICO' --device 'SERIE_ESPERADA' < lote.log
python3 security/forward.py --source faz --host 'NOMBRE_TECNICO' --device 'SERIE_ESPERADA' < lote.ndjson
```

Elige el nombre técnico de Zabbix y el `devid` real. Se requiere `type=utm` y `subtype=ips`. Los ítems `zfg.security.syslog` y `zfg.security.faz` aceptan por defecto solo 127.0.0.1. Los lotes llevan hasta 100 registros. Procesa archivos cerrados una sola vez mediante tu colector o cola local y revisa el resultado de sender. Restringe el acceso local al emisor. La confianza en el equipo depende de la autenticación de la fuente, además de la comprobación de serie.

Se reconocen `eventtime` en segundos, milisegundos, microsegundos o nanosegundos, o fecha, hora y `tz` con desplazamiento numérico. En su ausencia se identifica la recepción. La vista consulta por fecha de ingreso y filtra por fecha de evento. Los registros atrasados fuera del período no entran. Ajusta los 30 días de retención de texto si quieres consultar 90 días.

El panel distingue bloqueo explícito (por ejemplo `dropped` o `blocked`), detección, reset, permitido, desconocido y conflicto. Solo el primero confirma bloqueo. Se combinan registros por equipo, VDOM, firma y extremos con el mismo `incidentserialno` en el mismo día UTC o, si falta, por marca de alta precisión, puertos y política. Acciones finales contradictorias quedan en conflicto. No se fusionan por aproximación los traps sin ID de incidente con los logs. Pueden quedar duplicados si no hay identificadores comunes. Los totales de eventos nunca se agregan a las tasas SNMP.

## Inteligencia y actualización

El dashboard consulta exclusivamente `/var/lib/zabbixfgt-security/catalog.json` en cada frontend. Ejecuta el temporizador en un solo nodo y distribuye únicamente ese archivo si tienes varios. Como administrador en Rocky Linux, desde la raíz del repositorio, instala los archivos opcionales.

```bash
getent passwd zabbixfgt-security >/dev/null || useradd --system --no-create-home --shell /sbin/nologin zabbixfgt-security
install -d -m 0755 /opt/zabbixfgt-security /etc/zabbixfgt-security
install -m 0644 security/intelligence.py /opt/zabbixfgt-security/
install -m 0644 security/zabbixfgt-security.{timer,service} /etc/systemd/system/
systemctl daemon-reload
systemctl start zabbixfgt-security.service
systemctl enable --now zabbixfgt-security.timer
journalctl -u zabbixfgt-security.service -n 20 --no-pager
```

Con SELinux Enforcing comprueba la lectura del catálogo por PHP. Si la política local la bloquea, etiqueta **solo el catálogo público** y su directorio para lectura web. En Rocky, `semanage` pertenece a `policycoreutils-python-utils`. La regla de contexto debe reaplicarse tras cada reemplazo atómico del archivo. Este ejemplo usa un complemento del servicio para esa tarea administrativa concreta. Revisa antes tus contextos actuales. No desactives SELinux.

```bash
semanage fcontext -a -t httpd_sys_content_t '/var/lib/zabbixfgt-security'
semanage fcontext -a -t httpd_sys_content_t '/var/lib/zabbixfgt-security/catalog\.json'
install -d /etc/systemd/system/zabbixfgt-security.service.d
printf '%s\n' '[Service]' 'ExecStartPost=+/usr/sbin/restorecon /var/lib/zabbixfgt-security /var/lib/zabbixfgt-security/catalog.json' > /etc/systemd/system/zabbixfgt-security.service.d/labels.conf
systemctl daemon-reload
systemctl restart zabbixfgt-security.service
```

El [actualizador](../security/intelligence.py) obtiene lotes públicos HTTPS de direcciones fijas. Descarga [NVD modified 2.0](https://nvd.nist.gov/vuln/data-feeds), [CISA KEV](https://github.com/cisagov/kev-data), [FIRST EPSS](https://www.first.org/epss/data_stats) y [Fortinet PSIRT](https://www.fortiguard.com/psirt). No recibe eventos, credenciales ni IP del widget. Se limita a una descarga por fuente por ciclo, con hasta dos reintentos de fallos transitorios, pausas de 3 y 6 segundos, timeout de 25 segundos por operación y límites de tamaño. Solo se permite la redirección fechada del proveedor EPSS. Ante errores se mantiene la última copia válida. El panel muestra la hora de adquisición por fuente y avisa después de 24 h o sin datos. Ajusta `--hours` y `OnUnitActiveSec` juntos. Predeterminado de 6 h.

- El feed modificado de NVD es incremental. Para CVE antiguos, puedes aportar un archivo `/etc/zabbixfgt-security/NVD.json` con registros oficiales en formato NVD 2.0. Se da prioridad a la descarga actual. El producto procede de CPE vulnerables o KEV. Pueden faltar producto, descripción, CVSS o fechas.
- Si PSIRT no está disponible, usa una exportación autorizada `/etc/zabbixfgt-security/PSIRT.json` con una lista de avisos, campos `id`, `published` o `updated` en ISO y `vulnerabilities[].cve`. Se usa en lugar de la descarga mientras exista, con la fecha del archivo. Revísalo periódicamente.
- Para asociar firmas, crea `/etc/zabbixfgt-security/signatures.json` como lista de objetos con `signature` (ID decimal), `reference` (URL exacta `https://www.fortiguard.com/encyclopedia/ips/ID`), `cves` (lista de identificadores expresamente citados), `reviewer` y `reviewed` (AAAA-MM-DD). Comprueba cada ficha original de [FortiGuard](https://www.fortiguard.com/encyclopedia/ips) y registra únicamente asociaciones verificadas que tu licencia permita usar. El actualizador valida formato y procedencia declarada. La revisión del contenido corresponde al operador. No se distribuye una base de firmas propietaria ni se raspan páginas. El mapa inicial es vacío. Tras actualizarlo, vuelve a iniciar el servicio para reconstruir el catálogo.
- Se admiten hasta 2.000 pares y 32 CVE por firma. Un único evento puede aparecer en varias fichas sin multiplicar el total. El ranking público semanal prioriza presencia KEV, CVSS y EPSS en registros publicados, actualizados o incorporados en los últimos siete días. Las listas locales se ordenan por detecciones o bloqueos. Una coincidencia no identifica por sí sola un activo vulnerable ni demuestra explotación o protección. Confirma producto, versión y medidas con el fabricante.
- Respeta las condiciones de [Fortinet](https://www.fortinet.com/corporate/about-us/legal), [NVD](https://nvd.nist.gov/developers/terms-of-use), CISA y FIRST. EPSS se atribuye a FIRST.org. No se redistribuyen feeds en este repositorio. This product uses data from the NVD API but is not endorsed or certified by the NVD.

## Operación y validación

Los filtros de equipo y sede afectan al resumen y los eventos. Severidad, CVE y acción solo afectan a los registros identificables. El top público queda independiente. CSV exporta la tabla de la pestaña y JSON el contexto y las filas seleccionadas. Trátalos como información sensible. Los enlaces externos solo se abren por acción del usuario y omiten el referente.

El límite es de 250 hosts por widget, lotes de 8, ventanas de tendencias de hasta 120 horas y 110 consultas de series. El panel avisa si agota el presupuesto. Divide por sede para períodos largos. Se consultan como máximo 10 páginas de 200 mensajes de texto recientes en total. Una ráfaga por segundo puede acortar el resultado. El detalle pagina de 30 en 30, los rankings de país e IP muestran 20, firmas 50 y CVE 30 por lista. Para conteos exhaustivos de eventos de alto volumen utiliza el histórico del colector. El catálogo local se limita a 8 MiB. La vista no ejecuta acciones de contención, cambios de políticas ni consultas públicas.

| Componente | Validación |
|---|---|
| Zabbix 8.0.0 con PostgreSQL | Módulo habilitado y dashboard real. Importación de las tres plantillas, LLD por VDOM con simulador, envío con zabbix_sender y cambio de período. |
| Rocky Linux 10, MySQL, SELinux | Procedimiento para la instalación RPM. Pendiente de validación en el servidor de destino. |
| FortiOS 7.2.x y otras ramas | Sin certificación de hardware ni de cada parche. Verifica los OID, licencia IPS, versión de MIB, alcance SNMP, acciones y varbinds recibidos antes de habilitar indicadores. |
| Traps y FortiAnalyzer | Pruebas con mensajes simulados y exportación JSON. Sin receptor Fortinet físico ni conexión directa al appliance. |
| NVD, KEV y EPSS | Se comprobó la lectura de los lotes públicos. PSIRT devolvió HTTP 500 durante la prueba. La lectura de avisos se comprobó con fixtures. |
| Seguridad y carga | Pruebas de selección y permisos simulados, campos privados excluidos, XSS, inyección de fórmulas, datos ausentes, caída de fuentes, deduplicación y límites. En laboratorio, 2.000 eventos tardaron unos 155 ms en el primer renderizado local de Chromium. Un catálogo de unas 5.680 entradas tardó unos 41 ms en PHP CLI, con unos 13 MiB de pico del proceso. No incluye consultas de producción. |

Para repetir las pruebas desde el repositorio usa `sh scripts/check.sh` y `python3 tests/security_browser.py` con Playwright y Chromium instalados. Para regenerar el ZIP y las sumas usa `python3 scripts/security_package.py`. Antes de desplegar, verifica con un usuario de acceso restringido, un host de prueba y un período conocido.
