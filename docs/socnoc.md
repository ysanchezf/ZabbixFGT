# ZabbixFGT · Centro de operaciones SOC + NOC 1.7.5

Widget para una pantalla de operaciones en Zabbix 8.0. La captura corresponde al módulo en modo quiosco, con 50 equipos simulados en un laboratorio. El paquete consulta los equipos seleccionados con los permisos de la sesión.

![Vista de laboratorio con 50 equipos y tres problemas](socnoc-1.6.1.png)

Para actualizar desde 1.0.0 y conocer los criterios de agrupación, consulta la [guía VPN](vpn-3.1.md).

## 1.7.3 · Enlaces WAN y VPN operativas

En WAN y VPN aparece una fila por FortiGate con conexiones, con hasta cinco equipos visibles y desplazamiento vertical. El resumen muestra las conexiones operativas sobre el total y señala caídas, lecturas sin confirmar y VPN parciales. Las VPN parciales siguen contando como operativas. Los equipos con caídas aparecen primero. Selecciona la fila para mostrar u ocultar sus conexiones. Abrir otro equipo cierra el anterior. Selecciona una conexión para ver la ficha del equipo. La actualización automática conserva el grupo abierto y la posición de la lista.

## 1.7.4 · Buscador de FortiGate

Pulsa Estado de FortiGate. La lista muestra hasta cinco equipos, primero los críticos. Busca por nombre visible o técnico, dirección SNMP parcial, localidad (macro de sede o ciudad del inventario) o número de la cuadrícula. Una entrada solo numérica busca el número exacto. Combina con filtros de estado. Si la interfaz SNMP principal usa DNS aparece su nombre. El botón de copia requiere un contexto seguro para la copia automática. Si el navegador la bloquea, selecciona la IP para copiar con Ctrl+C.

![Lista con 32 equipos simulados](fleet-1.7.4.png)

## 1.7.5 · Buscar equipos en WAN y VPN

En Enlaces WAN y VPN operativas puedes filtrar por nombre, IP SNMP, DNS, localidad o número de cuadrícula. El buscador acepta coincidencias parciales de texto sin distinguir tildes ni mayúsculas. Cada sección cuenta solo los equipos con conexiones en esa lista. La búsqueda conserva la agrupación por FortiGate y se mantiene al actualizar. Al cerrar la ventana se restablece para la siguiente apertura.

Para actualizar solo el módulo como root, usa este bloque en lugar del instalador de 1.7.0.

```bash
(
 set -e
 cd "$(mktemp -d /root/zfg-update.XXXXXXXX)"
 curl -fsSL --retry 2 -o actualizar.sh https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/scripts/update-socnoc-1.7.5.sh
 echo '17a6688469d883a9e561590579ec8df312d53ea20545aad5558d00b7844246eb  actualizar.sh' | sha256sum -c -
 bash actualizar.sh
)
```

Escanea los módulos en Zabbix y recarga el navegador sin caché.

## Cambios en 1.7.0

La franja de amenazas abre un panel integrado con cinco pestañas, filtros, estadísticas y alertas opcionales de Teams. Actualiza tanto el widget como el recolector. Esta versión conserva la distribución de la vista principal y el momento del reinicio IPS.

## Listas de alertas

Al abrir Problemas activos o Problemas agrupados se muestran hasta seis filas. Para ver el resto, desplázate con la rueda, la barra lateral o el teclado. El encabezado y el botón Cerrar permanecen visibles. La vista conserva el desplazamiento al actualizar los datos. En espacios de poca altura pueden caber menos filas.

![Lista compacta con datos de ejemplo](socnoc-alertas.png)

## Estado de los equipos

Pulsa el título de la matriz de FortiGate para abrir la lista de equipos. La barra vertical permite recorrerlos de seis en seis filas visibles, con el mismo orden y numeración de la matriz.

![Lista de FortiGate simulados](socnoc-equipos.png)

Pulsa una fila o una celda de la matriz para abrir el detalle. Los seis indicadores permanecen arriba mientras recorres las alertas y observaciones. La altura se ajusta a los registros disponibles.

![Detalle de un FortiGate simulado](socnoc-equipo.png)

## Actualización

El ejemplo instala el módulo y el recolector local. Para actualizar solo el módulo omite `--threats`. Los servicios de WAN y Teams se mantienen. El recolector requiere el receptor [FortiAnalyzer](../scripts/fortianalyzer-ips.py) del proyecto en el mismo servidor que PHP-FPM, grupo apache, Python 3 con SQLite, semanage y restorecon. Si encuentra un filtro anterior lo actualiza al perfil v3 ips,anomaly,waf con selección de acciones y reinicia rsyslog brevemente. En FortiAnalyzer mantén el reenvío UTM en formato clave=valor desde 192.168.1.125 hacia TCP 10514. El filtrado por IP presupone una red de confianza.


Ejecuta como root en el frontend Rocky Linux 10. El [actualizador](../scripts/update-socnoc-1.7.0.sh) comprueba el paquete, respalda el módulo, renueva las fechas de los archivos, valida las 15 copias y recarga PHP-FPM. Si hay dos instalaciones o una versión desconocida se detiene antes de cambiar el módulo.

```bash
(
  set -e
  cd "$(mktemp -d /root/zfg-update.XXXXXXXX)"
  curl -fsSL --retry 2 -o actualizar.sh https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/scripts/update-socnoc-1.7.0.sh
  echo 'a31825de7cc1be76712c229e8e1ccedb141c898c46902577ff81d8b886b0d93b  actualizar.sh' | sha256sum -c -
  bash actualizar.sh --threats
)
```

Escanea el directorio de módulos, verifica la versión y recarga sin caché. Si necesitas volver al widget anterior, copia el contenido de `anterior/` sobre el directorio del módulo, ejecuta restorecon y vuelve a escanear. Si tu PHP-FPM no comprueba cambios en disco, recarga su servicio en la ventana de mantenimiento.

### Reparar el recolector 1.7.0

El instalador fija los archivos a revisiones verificadas de GitHub. Si se rechaza collector.py, conserva el archivo para diagnóstico y descarga de nuevo el instalador con la suma indicada arriba. Nunca omitas el control de integridad.

Si Python terminó correctamente y el antiguo ExecStartPost de restorecon falló con 203/EXEC, usa el bloque de actualización con `bash actualizar.sh --repair-threats` en lugar de `--threats`. Se conservan el módulo y los servicios WAN. Se actualiza el filtro de rsyslog y se respalda la configuración anterior. La reparación comprueba las unidades originales, guarda una copia del recolector en collector-backup y verifica el contexto de summary.json fuera de la unidad restringida. El temporizador queda activo tras una ejecución correcta. Es normal que la unidad oneshot aparezca inactiva entre ciclos.

Al migrar desde versiones anteriores al filtro de acciones, el recolector reconstruye el resumen desde fortigate.log.1 y fortigate.log, ya que el agregado anterior mezclaba monitor con detected. Se respalda la base SQLite previa. La cobertura puede ser parcial durante 24 horas. Las filas descartadas se agrupan por motivo en el journal sin imprimir el mensaje. Se admiten dev_id y dtime Unix como alternativas a devid y eventtime. Si la serie no coincide con el inventario o si la fecha es inválida, revisar el formato en FortiAnalyzer.

### Espacio local de FortiAnalyzer

El temporizador zabbixfgt-ips-rotate.timer comprueba cada cinco minutos el umbral de 250 MiB. Al rotar, logrotate conserva ocho copias más el archivo activo, avisa a rsyslog para reabrir el destino y comprime a partir de la segunda copia. La más antigua sale al exceder ocho copias. Los 2250 MiB nominales sin compresión no son una cuota. Las ráfagas, los fallos de rotación y el espacio temporal durante la compresión pueden superar esa cifra. El respaldo en /home queda fuera de esta política. Comprueba el último resultado con `systemctl show zabbixfgt-ips-rotate.service -p Result -p ExecMainStatus`. Para aislar la base de datos usa un volumen dedicado o una cuota de proyecto XFS.

## Amenazas de seguridad

![Panel integrado con eventos simulados](security-1.7.png)

Pulsa **Amenazas de seguridad** para abrir la tabla bajo los indicadores, WAN, problemas y flota. Cerrar o Escape vuelve al panel. Los filtros se conservan durante las actualizaciones del widget. Selecciona IPS bloqueados, IPS detectados, Anomalías, WAF o Por FortiGate. Cada tabla muestra hasta seis filas con desplazamiento. El buscador admite parte del nombre del ataque, FortiGate, sede, dominio o IP. Los filtros de equipo, país, severidad y acción se combinan. Limpiar restablece 24 horas.

El panel cuenta registros de FortiAnalyzer y conserva las marcas de tiempo individuales para recalcular 1, 6, 12 y 24 horas. Los totales de cada pestaña reflejan los filtros actuales. La franja del panel principal resume las 24 horas completas disponibles. La tarjeta superior de bloqueos puede utilizar otras fuentes y un periodo diferente. No sumes esas cifras.

Las acciones blocked, dropped y deny se agrupan como bloqueos, mientras que detected se presenta como detección sin bloqueo confirmado. Los registros de monitor, passthrough y reset quedan excluidos. Anomalías y WAF incluyen las cuatro acciones permitidas. Pulsa una fila para consultar la primera y la última hora, origen, destino, firma, severidad, perfil y política. Si el equipo los envía, se incluyen protocolo, puerto, umbral, tasa, método HTTP, dominio y ruta sin la cadena de consulta. El campo eventid puede aparecer en lugar de la firma. Los datos ausentes se indican con raya o se omiten.

**Estadísticas** resume la pestaña seleccionada. Por FortiGate reúne las tres categorías. Se presentan las cinco firmas, IP de origen, países, localidades y destinos con más registros y un histograma de intervalos de una hora contados hacia atrás desde el refresco. Sin macro de localidad se usa el equipo para la clasificación visual.

### Cobertura y privacidad

Se mantienen 20 000 registros recientes de detalle en SQLite local, sin duplicar el log bruto en MariaDB. El informe incluye hasta 1000 grupos del conjunto de equipos, sujeto al límite de tamaño del resumen. El pie muestra el número de registros disponibles frente al total de 24 h. Los filtros, el detalle y las estadísticas se calculan sobre esa muestra y pueden quedar incompletos en picos. Durante la migración se releen hasta los últimos 32 MiB ya procesados de cada archivo sin comprimir, sin incrementar de nuevo los totales. El detalle antiguo que no esté en esos archivos puede faltar. El instalador respalda el estado previo en collector-backup. La política de rotación y el [volumen opcional de 5 GB](faz-disk.md) no cambian.

Se requiere que devid coincida con la serie de un único equipo seleccionado y autorizado mediante system.hw.serialnumber. Un secundario HA con otra serie puede quedar fuera. Restringe la edición de esos ítems a administradores de confianza. El resumen local contiene direcciones IP, firmas y posibles rutas con datos sensibles. Conservar fuera del directorio web, root:apache 0640. Úsalo en pantallas de acceso restringido. El nombre del equipo procede de Zabbix y los datos del evento de FortiAnalyzer.

### Alertas de amenazas por Teams

Para activar el envío añade `--security-teams` a `bash actualizar.sh --threats`. El instalador toma la URL de /etc/zfg-threat-alerts/workflow, del servicio WAN o del supervisor de disco, en ese orden. Si no hay ninguna se solicita localmente con entrada oculta. Actualiza esa copia cuando cambie la URL. Para detener entregas usa `systemctl disable --now zfg-threat-alerts.timer`. Omitir el argumento en una actualización conserva el estado del temporizador anterior.

El servicio zfg-threat-alerts consulta SQLite local cada minuto y envía por HTTPS tarjetas de Teams Workflow para **todos los equipos del receptor**, de forma independiente de los filtros de la pantalla y las acciones de Zabbix. No crea problemas en Zabbix. La primera ejecución establece la hora inicial para evitar avisos históricos. No envía una tarjeta de prueba. Revisa el canal de destino y sus permisos antes de activarlo. La tarjeta puede incluir equipo, firma e IP de origen.

| Condición | Aviso |
|---|---|
| detected con severity critical | Disaster por equipo y categoría |
| detected con severity high | High por equipo y categoría |
| Una IP alcanza 100 eventos en 5 minutos | High |
| Una IP alcanza 3 localidades distintas en 10 minutos | High |

Se agrupa por regla durante 15 minutos y se resume el ciclo en una tarjeta con hasta 12 grupos detallados. Los fallos se reintentan mientras los eventos sean evaluables en la ventana. El servicio depende de las últimas 20 000 filas, la hora del evento y el funcionamiento del recolector. No sustituye la correlación del SIEM.

La regla de localidades solo considera series asociadas explícitamente. Edita /etc/zfg-threat-alerts/settings.json como root. Sustituye las series de ejemplo por los valores reales de devid en mayúsculas. Varios equipos de una misma localidad deben compartir el nombre. Los cambios se leen en el siguiente ciclo.

```json
{
  "volume": 100,
  "sites": 3,
  "cooldown_minutes": 15,
  "locations": {
    "FGT000001": "Centro",
    "FGT000002": "Norte",
    "FGT000003": "Sur"
  }
}
```

```bash
systemctl is-active zfg-threats.timer zfg-threat-alerts.timer
systemctl show zfg-threats.service zfg-threat-alerts.service -p Result -p ExecMainStatus
journalctl -u zfg-threat-alerts.service -n 12 --no-pager
```

Para reiniciar solo la tarjeta Bloqueos IPS añade `--reset-ips` al comando `bash actualizar.sh --threats`. El marcador /var/lib/zfg-threats-public/ips-start afecta a todos los widgets SOC + NOC del frontend. El resumen inferior conserva sus 24 h. El periodo superior se amplía desde la marca hasta completar 24 h y luego vuelve automáticamente a la ventana móvil. Se omite el intervalo SNMP que cruza la marca. Al principio puede aparecer cero mientras se esperan dos muestras. Conservar o repetir la actualización sin la opción mantiene el origen temporal. Para deshacer el reinicio, mueve el marcador fuera del directorio. No se modifica el historial de Zabbix ni de FortiAnalyzer.

Cada minuto el servicio lee hasta 64 MiB entre fortigate.log.1 y fortigate.log y guarda posiciones locales en /var/lib/zfg-threats. No importa el respaldo ni los comprimidos. Reenvíos duplicados pueden contar dos veces. Un atraso que supere la rotación puede causar pérdidas. El resumen en /var/lib/zfg-threats-public/summary.json contiene datos agregados por serie y caduca a los tres minutos. Las rayas indican falta de observaciones asociadas. El primer día, los retrasos detectados, los descartes por formato y las series sin asociar pueden producir cobertura parcial. La ejecución del temporizador no garantiza la entrega desde FortiAnalyzer.

Verifica con `systemctl is-active zfg-threats.timer`, `journalctl -u zfg-threats.service -n 15` y `ls -lZ /var/lib/zfg-threats-public/summary.json`. Para suspender la recopilación ejecuta `systemctl disable --now zfg-threats.timer`. Se conserva el registro original con su política de rotación. Para volver a IPS usa el receptor con `--events ips --apply`.

### Alertas por enlace en Enterprise 3.3.0

La franja WAN de Problemas activos muestra la primera caída y el número de enlaces afectados aunque Zabbix no tenga un evento visible. Pulsa para ver las interfaces afectadas y sus causas. Cada WAN caída fuera de mantenimiento suma un crítico por equipo e interfaz. El panel agrupa con ella los eventos activos de los tres prototipos de Enterprise identificados por nombre y claves de los ítems. Los eventos originales conservan su gravedad y enlaces. Una lectura sin evento se denomina **Lectura WAN**, abre el equipo y carece de reconocimiento o fecha de inicio. El contador de pendientes solo incluye grupos con eventos reales. La franja puede mostrar telemetría en mantenimiento. Las alertas suprimidas coincidentes no se recrean como lecturas.

### Respaldo de Teams en Rocky Linux 10

Ejecuta el bloque de actualización anterior reemplazando la última orden por `bash actualizar.sh --teams`. Instala el servicio en un único servidor. Requiere PHP CLI con HTTPS, systemd y el grupo numérico de los FortiGate (hasta 250 equipos). Para replicar el alcance del panel utiliza un grupo con esos mismos equipos. Introduce en el servidor la URL base del frontend, el ID de grupo, el ID del medio MS Teams Workflow, el token API de un usuario de lectura y el webhook del canal. El usuario necesita lectura de esos hosts y acceso a host.get, usermacro.get, item.get, problem.get, trigger.get y alert.get. Usa HTTPS con certificado válido o HTTP en 127.0.0.1. El flujo debe aceptar tarjetas de Teams. Los secretos se guardan en /etc/zabbixfgt-wan/config con permisos 0600 y se cargan con LoadCredential. Las reinstalaciones pueden guardar una copia en el respaldo privado.

La comprobación inicial consulta Zabbix sin publicar. Si hay enlaces evaluables activa zabbixfgt-wan.timer. Cada 30 segundos se evalúan las últimas lecturas de hasta 179 segundos. Sin evento nativo coincidente, la primera detección envía una tarjeta directamente al flujo. Si hay evento, se espera al menos un minuto y se omite el envío si hay una notificación pendiente o enviada en ese medio. Revisa que el usuario pueda ver esas alertas, que el medio corresponda al canal y que no existan otras acciones retrasadas. No se garantiza entrega única ante fallos de red, cambios de índice o acciones independientes. No se publica en mantenimiento ni con eventos asociados suprimidos. Las alertas de respaldo no crean eventos nativos ni figuran en el registro de acciones. El estado local evita repeticiones y exige un enlace operativo con recuperación de las lecturas que causaron la alerta antes de informar el restablecimiento. La ausencia de datos no confirma recuperación.

Consulta `journalctl -u zabbixfgt-wan.service -n 30 --no-pager` y el historial del flujo. Una respuesta HTTP 2xx indica aceptación y no confirma entrega en el canal. Para detener el respaldo usa `systemctl disable --now zabbixfgt-wan.timer`. Actualizar únicamente el módulo deja intacto el servicio ya instalado.

### Reparar una comprobación fallida de Teams

La comprobación inicial del instalador 1.4.0 (línea 158 de la primera edición) consulta Zabbix sin llamar al flujo de Teams. Si falla, el módulo ya puede estar instalado y el temporizador pendiente de activación. En el mismo servidor ejecuta como root el siguiente bloque. Conserva el webhook, prueba las credenciales actuales y solo solicita correcciones si es necesario. El respaldo privado de /root contiene secretos.

```bash
(
  set -e
  cd "$(mktemp -d /root/wan-fix.XXXXXXXX)"
  curl -fsSL --retry 2 -o reparar.sh https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/scripts/repair-wan-teams.sh
  echo '6cdbf962cae994c10c7eaae872819dcfc417e894a7d884846f0d6e91bcab9425  reparar.sh' | sha256sum -c -
  bash reparar.sh
)
```

- HTTP 301 o 302 indica redirección. Introduce la URL final del frontend. Ante un 404 revisa si el sitio está en la raíz o bajo /zabbix.
- Para TLS usa el nombre cubierto por el certificado y una CA de confianza. El servicio no reenvía el token a redirecciones.
- Si host.get devuelve cero equipos revisa la selección de grupo y el acceso de lectura del usuario. Si la API rechaza el token comprueba su vigencia y la cabecera Authorization en el servidor web.
- Si se indica un método denegado, revisa el acceso a ese método en el rol. La prueba también comprueba alert.get y trigger.get aunque no existan problemas abiertos.

La reparación activa el temporizador al completar la validación. Comprueba el diario y el historial del flujo en la próxima caída. La prueba inicial no publica una tarjeta.

### Disparadores nativos

Las siguientes señales High son independientes de la disponibilidad de otro enlace.

- **WAN DOWN** requiere estado operativo 2, 6 o 7 y administrativo 1, ambos recientes (3 minutos). Recupera con estado operativo 1, deshabilitación administrativa o exclusión. En automático se usa el nombre o alias con el patrón wan, internet, isp, outside, uplink o broadband, sin distinguir mayúsculas. Revisa la etiqueta role=wan. En Macros del equipo añade `{$ZFG.WAN.MONITOR:"port4"}` con valor `1` para un ISP que solo se identifica por membresía SD-WAN o configuración del widget. Usa el nombre exacto de la interfaz. El valor `0` excluye el puerto y `2` usa detección automática. Evita fijar 1 globalmente porque incluiría las LAN.
- **Sonda SD-WAN DOWN** se activa con estado 1 y recupera con 0. Puede fallar un destino sin perder todo el ISP. Esta alerta es independiente del filtro de puertos físicos.
- **ISP DOWN** por pérdida continúa por encima de 30 %. Varias señales pueden generar varios eventos de un mismo incidente.
- Tras importar, ejecuta los maestros `net.if.walk` y `sdwan_health.walk`. Revisa los disparadores del equipo tras el siguiente descubrimiento (hasta 15 minutos con inventario estable) y las próximas lecturas. Los eventos no se generan de forma retroactiva.

### Actualizar la plantilla de la localidad

1. Exporta la plantilla actual y respalda la base. En Recopilación de datos → Plantillas → Importar, actualiza la misma variante [3.4.0](capacity.md) vinculada a los equipos, [Standalone](../templates/ZabbixFGT-Enterprise-SNMP-Standalone.json) o [Migration](../templates/ZabbixFGT-Enterprise-SNMP-Migration.json). Activa crear y actualizar, deja desactivado eliminar ausentes. Afecta a todos los equipos vinculados. Evita combinar variantes.
2. Comprueba en Últimos datos las lecturas de pérdida de cada sonda e interfaz. Ejecuta el maestro sdwan_health.walk y deja que se procese el descubrimiento. La regla puede descartar inventarios sin cambios hasta 15 minutos.
3. La primera lectura válida superior a 30 % y hasta 100 % crea un evento High con el nombre visible del host, la interfaz y la sonda. El dato operativo contiene el porcentaje. La recuperación requiere una muestra de 0 a 30 % con menos de tres minutos de antigüedad. Perder telemetría no cierra el incidente. El panel deja de aplicar una pérdida vencida y vuelve a evaluar el estado de interfaz y sonda. Una caída operativa por pérdida puede coincidir con un puerto físico activo. Conviene que el nombre visible del equipo identifique la localidad.
4. El panel usa la peor pérdida reciente por enlace y muestra el alias disponible. Cada sonda de Zabbix puede generar un evento independiente. Las exclusiones visuales no desactivan disparadores. Migration conserva las alertas locales antiguas. Si tienes una acción Teams para High, comprueba su grupo de equipos, medios, permisos y operaciones de recuperación en Alertas. Verifica el envío en Informes → Registro de acciones.

## Instalación en Rocky Linux 10

Este ZIP contiene el módulo completo. Puede convivir con Enterprise y Security. Conserva las plantillas actuales, bien **Enterprise SNMP Standalone** o bien **FortiGate by SNMP con Advanced**. Evita vincular ambas alternativas a un mismo equipo porque comparten claves. No necesita token, acceso directo a los cortafuegos ni cambios en la base de datos.

En el servidor del frontend con `/usr/share/zabbix/ui/modules`, ejecuta como root el bloque completo. Requiere `curl`, `unzip` y `restorecon`. La descarga se guarda en un directorio privado bajo `/root`. El instalador se detiene si el destino ya existe y conserva SELinux en modo enforcing.

```bash
(
  set -e
  base=/usr/share/zabbix/ui/modules
  nombre=zabbixfgt_socnoc
  zip=ZabbixFGT-SOC-NOC-1.7.0.zip
  test -d "$base"
  if [ -e "$base/$nombre" ]; then echo 'El módulo ya existe. Se conserva sin cambios.'; exit 1; fi
  cd "$(mktemp -d /root/socnoc.XXXXXXXX)"
  curl -fL --retry 3 -o "$zip" "https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/dist/$zip"
  echo "8632e20f33e89e58037583ba52b4c98e8e585301b88ebb7583e96232ee1bf7e4  $zip" | sha256sum -c -
  unzip -q "$zip"
  chmod -R u=rwX,go=rX "$nombre"
  mv -Tn "$nombre" "$base/$nombre"
  restorecon -RF "$base/$nombre"
  ls -l "$base/$nombre/manifest.json"
)
```

1. Abre **Administración → General → Módulos**. Pulsa **Escanear directorio** y habilita **ZabbixFGT · Centro de operaciones SOC + NOC**. Si hay varios frontends, instala el ZIP en todos antes de habilitarlo.
2. Crea una página dedicada en el dashboard. Añade el widget, desmarca **Mostrar cabecera** y selecciona el grupo que contenga tus FortiGate. También puedes elegir equipos individuales. El widget combina ambas listas sin duplicados. Incluye únicamente equipos monitorizados y visibles para la cuenta que usará la pantalla.
3. Conserva el intervalo predeterminado de **30 s** y el umbral de lectura vencida de **15 min** o ajústalo entre 2 y 60 min. Estira el widget al ancho completo de **72 columnas**. La altura por defecto es de 15 filas para Full HD. Para 1366 × 768 puedes reducirla a 10 filas.
4. Guarda el dashboard, vuelve a abrirlo y activa el modo quiosco de Zabbix y la pantalla completa del navegador. Si no aparece el widget, comprueba el rol del usuario, sus permisos sobre el grupo y recarga la página sin caché.

Para retirar la vista, elimina el widget del dashboard y deshabilita solo este módulo. Los equipos, datos históricos y reglas permanecen en Zabbix.

## Interpretación

- **FortiGate** muestra 50 celdas por página hasta 250 equipos. Los totales incluyen todas las páginas. La posición depende del orden natural del nombre y del ID. No cambia con la gravedad. Sitúa el puntero sobre un número para ver el nombre o pulsa la celda para abrir el detalle. Una M indica mantenimiento.
- **Estado** usa rojo para gravedad alta o desastre, SNMP expresamente no disponible o todas las WAN evaluadas caídas. Amarillo indica advertencia, gravedad media, una WAN caída, VPN confirmada abajo o un clúster desincronizado. Si faltan lecturas recientes de CPU, memoria, sesiones y uptime, la celda queda gris salvo que exista una alarma de prioridad superior. El pie resume la frescura de estos ítems. El reloj sigue la hora del servidor en la zona horaria del navegador.
- **Problemas** incluye eventos abiertos de triggers sin supresión. Muestra primero los de mayor gravedad y, a igual gravedad, los pendientes de reconocimiento. Pulsa el indicador para ver la lista completa. Cada evento enlaza con Zabbix. Los avisos calculados por el panel no generan eventos, por lo que el número de celdas en alerta puede diferir del de problemas abiertos.
- **HA** reconoce el modo individual (1), activo-activo (2) o activo-pasivo (3) mediante `ha.mode[fgHaSystemMode.0]`. Se admiten hasta 26 h para el modo por el intervalo de descarte de valores sin cambios de la plantilla oficial. Solo 2 y 3 activan la evaluación de sincronización. El modo individual muestra **Individual · HA no aplica**. Un modo ausente, inválido o vencido queda como **Sin información**. Ninguno de estos casos genera aviso por sí solo. Los eventos basados exclusivamente en claves HA reconocidas quedan fuera del panel para equipos sin clúster confirmado. El detalle informa cuántos se omitieron. Se mantienen los eventos mixtos y los demás fallos. El módulo no reconoce, cierra ni cambia los triggers de Zabbix.
- **WAN** combina interfaces por nombre, miembros SD-WAN y las macros de host `{$FGT.WAN}`, `{$FGT.WAN.*}` y `{$FGT.EXCLUDE}`. Excluye puertos administrativamente apagados. Una alternativa disponible no confirma que haya recibido el tráfico. La gráfica promedia cada interfaz por minuto y suma las lecturas disponibles. Muestra huecos y señala cobertura parcial si faltan muestras.
- **VPN** agrupa selectores por equipo, VDOM configurado y fase 1. Lee `zfg.vpn.phase[índice]` o la asociación del host `{$FGT.VPN.PHASE1:"selector"}` y, si corresponde, `{$FGT.VPN.VDOM:"índice"}`. Una fase 2 activa sin contradicción de IKE permite contar el grupo como operativo. Para confirmar caída se exige una lectura IKE reciente e inequívoca en 0 y todas las fases 2 observadas abajo. Sin IKE, un grupo sin selectores activos queda pendiente. Los selectores sin asociación se indican aparte. Los problemas de triggers de fase 2 se siguen mostrando como eventos de Zabbix.
- **IPS** usa los eventos de `zfg.security.syslog` y `zfg.security.faz` de las últimas 24 horas cuando existen. Identifica los bloqueos con el lector de [Security](security.md). Se marcan muestras parciales si faltan fuentes configuradas, hay registros inválidos o se alcanza el límite de lectura de hasta 10.000 registros (50 páginas, menos si hay empates de tiempo o más de 200 registros en un segundo). Una fuente configurada no garantiza recepción continua. Sin eventos utilizables, estima los bloqueos usando tendencias horarias ponderadas por el número de muestras y la cadencia, con histórico en las horas parciales y la última hora completa. Si faltan tendencias, la cobertura disminuye. El símbolo ≈ identifica estimaciones. Una raya indica ausencia de datos. Los dos métodos se presentan por separado para evitar contar dos veces.
- **Diagnóstico**. Si faltan métricas, revisa Últimos datos, los maestros y las reglas de descubrimiento. La vista no reactiva ítems ni sustituye la recolección. Para instalaciones grandes, revisa el tiempo de carga y el consumo del frontend con tu selección y aumenta el intervalo si es necesario.

## Construcción

Ejecuta `python3 scripts/socnoc_package.py` para generar el ZIP y su SHA-256. El empaquetador incluye los lectores compartidos SiteConfig y Events dentro del espacio de nombres del widget. Instala el ZIP generado, ya que la carpeta fuente sola carece de esos dos lectores. Se verifican con `sh scripts/check.sh` y `python3 tests/socnoc_browser.py` con Playwright y Chromium instalados.
