# ZabbixFGT Enterprise – SNMP Edition

[IP y comentarios WAN · SNMP 3.5.0, SOC + NOC 1.8.0 y Teams Advanced 1.1.0](docs/wan-ip.md)

[Salud de Zabbix 1.0.0 · Dashboard independiente](platform/README.md)

[Retención 3.4.0 y seguimiento diario de capacidad](docs/capacity.md) · [Dashboard independiente de Salud de Zabbix · Demo](docs/demo-platform.png)

[Protección de disco para FortiAnalyzer · 5 GB y alertas de Teams](docs/faz-disk.md)

## SOC + NOC 1.7.0 · Panel integrado de amenazas

[Actualización y requisitos](docs/socnoc.md#actualización) · [Vista con datos simulados](docs/security-1.7.png). El recolector opcional para Rocky Linux resume IPS, anomalías y WAF de FortiAnalyzer en las últimas 24 horas. Abre la franja para consultar los equipos afectados.

## IPS de 24 h y alertas de ISP · Plantillas 3.3.0 y SOC + NOC 1.4.2

[Actualizar el panel y la plantilla](docs/socnoc.md#actualización). Los disparadores High distinguen puerto WAN caído, sonda SD-WAN caída y pérdida. La pérdida SD-WAN superior al 30 % genera un problema High por equipo, interfaz y sonda. El panel incluye cada WAN caída en Problemas agrupados y permite activar un [respaldo de Teams](docs/socnoc.md#respaldo-de-teams-en-rocky-linux-10). Cuenta cada enlace una vez y mantiene una hora de tráfico WAN.

## Alertas VPN · Plantillas 3.1.0 y SOC + NOC 1.1.0

[Guía de actualización y migración de alertas](docs/vpn-3.1.md). Las plantillas conservan las claves de los selectores y añaden actividad por fase 1. El panel permite consultar los eventos originales dentro de cada grupo.

## Centro de operaciones SOC + NOC 1.4.2

Vista para TV de 50 FortiGate por página con problemas activos, tráfico WAN, VPN por fase 1 e IPS. Los equipos individuales y los que carecen de modo HA confirmado no reciben avisos por falta de HA. Funciona en Zabbix 8.0 sin sustituir los otros widgets.

**[Descargar widget SOC + NOC](https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/dist/ZabbixFGT-SOC-NOC-1.4.2.zip)** · [SHA-256](dist/ZabbixFGT-SOC-NOC-1.4.2.zip.sha256) · [Instalación en Rocky Linux y criterios de alerta](docs/socnoc.md) · [Captura de laboratorio](docs/socnoc.png)

## ZabbixFGT Security & Threat Intelligence 1.0.1

Añade un segundo widget a cualquier dashboard de Zabbix 8.0. Consolida las tasas IPS por equipo y sede, muestra su cobertura y separa los eventos con acción confirmada de las detecciones y del ranking público de CVE. Funciona con los ítems IPS SNMP existentes. Los complementos de traps, logs, VDOM y enriquecimiento son opcionales.

**[Descargar widget de seguridad](https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/dist/ZabbixFGT-Security-1.0.1.zip)** · [SHA-256](dist/ZabbixFGT-Security-1.0.1.zip.sha256) · [Instalación, compatibilidad y límites](docs/security.md) · [Código y actualizador](security/) · [Repositorio completo ZIP](https://github.com/ysanchezf/ZabbixFGT/archive/refs/heads/main.zip)

## Widget Enterprise

Panel para **Zabbix 8.0**. El widget 3.1.0 lee los datos de Zabbix con los permisos de la sesión. En una red SNMP puedes mantener **FortiGate by SNMP + ZabbixFGT Advanced** y actualizar solo el módulo. Elige **SNMP Only** para prescindir de IKE, HTTP, SSH y agentes externos. El modo automático también evalúa IPsec sin IKE.

**[Guía de Enterprise y migración](docs/enterprise.md)** · [Auditoría y rendimiento](docs/auditoria-3.0.md) · [Plantilla independiente JSON](https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/templates/ZabbixFGT-Enterprise-SNMP-Standalone.json) · [SHA-256 de la plantilla](templates/ZabbixFGT-Enterprise-SNMP-Standalone.json.sha256)

> **Usa una sola configuración por host.** La nueva plantilla independiente comparte claves con las anteriores. Pruébala en un equipo paralelo sin plantillas. Para corregir el indicador VPN basta con actualizar el widget si ya recibes los estados y las asociaciones.

**Si al cambiar de plantilla aparece `Cannot inherit item prototype`**, consulta la [migración para equipos existentes](docs/migracion-advanced.md). Esta variante mantiene las reglas originales de los prototipos HA y VPN. Evita «Desvincular y limpiar».

**[Descargar módulo 3.1.0](https://github.com/ysanchezf/ZabbixFGT/raw/refs/heads/main/dist/ZabbixFGT-3.1.0.zip)** · [SHA-256](dist/ZabbixFGT-3.1.0.zip.sha256) · [Cambios](CHANGELOG.md)

**Versión 3.1.0** · [Descubrimiento de recursos](#descubrimiento-de-recursos) · [VPN confirmadas](#vpn-ipsec-por-fase-1) · [Datos atrasados](#si-dejan-de-llegar-datos) · [Panel ejecutivo y diagnóstico](#panel-ejecutivo-y-diagnóstico) · [Medición de IKE y rutas](#medición-de-ike-y-rutas) · [Avisos de actualización](#avisos-de-actualización)

![Vista de varias sedes con filtros, estado de enlaces y problemas](docs/enterprise-3.1.png)

![Resumen de un FortiGate con CPU, memoria, interfaces, gráficas WAN y problemas abiertos](docs/overview.png)

*Capturas con datos simulados en Chromium. La primera muestra la vista global 3.1.0 y la segunda el resumen de la versión anterior.*

## Actualizar el módulo y reparar el diseño en Rocky Linux

Si el menú aparece en la esquina inferior derecha y la lista de equipos desaparece, las reglas de diseño de Zabbix 8 pueden estar aplicándose a la barra lateral y la cabecera del widget. Esta corrección adapta la distribución al ancho de la celda. No hace falta redimensionar el dashboard manualmente.

Para instalaciones existentes en `/usr/share/zabbix/ui/modules/`, `/usr/share/zabbix/modules/` o `/var/www/html/zabbix/modules/`, ejecuta en el servidor web el siguiente bloque. Requiere Python 3.9+, curl y permisos administrativos.

```bash
cd "$(mktemp -d)" &&
curl -fsSLO https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/dist/repair-rocky-3.1.0.pyz &&
echo 'dafce32b5d85d1c6ec27155584abeee89b79d5927d3539d38d6f925e753a78b0  repair-rocky-3.1.0.pyz' | sha256sum -c - &&
sudo python3 -I repair-rocky-3.1.0.pyz
```

Después, abre **Administración → General → Módulos**, pulsa **Escanear directorio**, comprueba que **ZabbixFGT · FortiGate Overview** esté activo y recarga el dashboard con **Ctrl + F5**. Si tu panel usa LAKA, añade ZabbixFGT como widget para ver las funciones nuevas. La corrección visual de LAKA mantiene ese widget independiente. El [instalador](scripts/repair.py) funciona sin conexión una vez descargado. Comprueba el ID y la versión de cada módulo y omite los que no están instalados.

- Para **LAKA 2.0** (`FortiGateOverview`), añade un [bloque de estilos](scripts/laka-zabbix8.css) a `assets/css/widget.css` una sola vez. Solo afecta a su contenedor. Para limitar la reparación a este módulo, añade `--laka-only` al comando de Python. Una actualización del proveedor puede sustituir el CSS.
- Para **ZabbixFGT 1.5.0, 1.5.1, 1.6.0, 2.1.0, 2.1.1, 2.1.2, 2.2.0, 2.2.1, 2.2.2, 3.0.0 u Obsernia 1.4** (`obsernia_fortigate_overview`), actualiza los archivos del módulo a 3.1.0. Si personalizaste el código, revisa los cambios antes de instalar.
- El instalador guarda los archivos afectados en `/var/backups/zabbixfgt/layout-…` y ejecuta `restorecon` cuando está disponible. No reinicia servicios ni edita la base de datos. Para deshacer la reparación, usa `sudo python3 -I repair-rocky-3.1.0.pyz --restore layout-XXXXXXXX` con el nombre exacto impreso al instalar. Si los archivos cambiaron después, se cancela la restauración para no sobrescribir esos cambios.

[Ver la prueba de LAKA 2.0 con el tema oscuro de Zabbix 8 y datos simulados](docs/laka-zabbix8.png). El widget [LAKA FortiGate Overview](https://github.com/lab24com/FortiGate-Overview) es de LAKA Soluciones Tecnológicas y se distribuye por separado. La corrección se limita a la presentación visual.

Si la detección encuentra varias instalaciones, especifica la ruta con `--modules /usr/share/zabbix/ui/modules`. El módulo conserva el directorio `obsernia_fortigate_overview`.

## Instalación nueva

En Rocky Linux puedes usar la descarga verificada anterior con `sudo python3 -I repair-rocky-3.1.0.pyz install` para crear el módulo en una carpeta vacía. Para añadir la CLI ejecuta después el mismo archivo con `--install-cli`. También puedes instalar el ZIP.

1. Comprueba que el frontend cumple los requisitos de Zabbix 8.0 y que los hosts ya reciben datos. El módulo no instala plantillas ni necesita credenciales de FortiGate.
2. Descarga el ZIP y el archivo `.sha256` de `dist/`. El ZIP general que genera GitHub al pulsar **Code** contiene el repositorio entero y una carpeta con otro nombre.
3. Desde el directorio de descarga, verifica el paquete y extráelo en el directorio de módulos del frontend con una cuenta que pueda escribir allí. Ajusta la ruta según tu instalación.

```bash
sha256sum -c ZabbixFGT-3.1.0.zip.sha256
unzip ZabbixFGT-3.1.0.zip -d /usr/share/zabbix/ui/modules/
```

4. Confirma que el servidor web puede leer `modules/obsernia_fortigate_overview/manifest.json`. En algunos paquetes, el directorio base es `/usr/share/zabbix/modules/`.
5. En **Administración → General → Módulos**, pulsa **Escanear directorio** y activa **ZabbixFGT · FortiGate Overview**. Comprueba los permisos del rol correspondiente.
6. Añade el widget al dashboard, selecciona hosts, grupos de hosts o ambos y guarda. Se toma la unión sin duplicados de los equipos accesibles. Pulsa **Todos los firewalls**.

### Actualización desde Obsernia 1.4

Se conservan el ID `obsernia_fortigate_overview`, el espacio de nombres y la clase JS para mantener las referencias de los dashboards. **Las dos versiones no pueden coexistir en el mismo frontend**. Antes de actualizar, guarda una copia del directorio anterior fuera de `modules/`. Sustituye la carpeta completa, vuelve a escanear y recarga el navegador sin caché. Para revertir, restaura esa copia y repite el escaneo.

## Qué muestra

| Vista | Información |
|---|---|
| Todos los firewalls | Tabla ordenable con estado, CPU, RAM, modelo, firmware, enlaces WAN, proveedor, VPN, SLA, HA, licencias en aviso y problemas. Los equipos críticos aparecen primero. |
| Resumen | Recursos, sesiones, puertos, tráfico WAN, estado de la recogida y enlaces a los cinco eventos abiertos de mayor gravedad. |
| Interfaces | Filtros, alias, velocidad, tráfico, utilización, errores e histórico por puerto. |
| SD-WAN | Estado, latencia, jitter y pérdida por miembro, objetivos por enlace y comprobaciones de salud. |
| VPN, HA, sensores, IPS y VDOM | Secciones condicionadas por los ítems descubiertos, principalmente de la MIB SNMP. |
| Inventario | Sede, serie, firmware, tiempo en funcionamiento y licencias por vencer en 90, 60, 30 y 7 días. |
| Problemas | Eventos abiertos paginados de 20 en 20 y acceso a su detalle. |
| Informes | Disponibilidad, cobertura, caídas, cambios, P95 y estimación de tráfico por dirección. |

El buscador filtra la lista de equipos y la tabla global. La rotación automática es opcional y se pausa en la vista conjunta, al buscar y al abrir una gráfica. Las preferencias manuales de WAN y los filtros de interfaces se guardan por widget, host y navegador mediante `localStorage`. Las expresiones WAN y de enlaces que pueden estar caídos se configuran en el widget.

## Panel ejecutivo y diagnóstico

En **Todos los firewalls → Ejecutivo**, los indicadores representan la selección actual. Incluyen equipos habilitados con colector disponible, WAN activas y sobre umbral, caídas completas de VPN entre grupos evaluados, sesiones IKE medidas, equipos con versiones de FortiOS disponibles y próximas renovaciones. La disponibilidad histórica solo se solicita al pulsar **Generar** y por defecto cubre el mes anterior. Comprueba la cobertura y el número de equipos con ICMP antes de interpretar el porcentaje. Los filtros del informe afectan a las series, mientras las tarjetas conservan la selección inicial.

![Ejecutivo con datos simulados y mes anterior](docs/ejecutivo-2.2.png)

- **Vista** permite ajustar el ancho de las tarjetas globales, color, indicadores y columnas. El modo **NOC** utiliza pantalla completa cuando el navegador lo permite, oculta controles secundarios y rota la tabla. Configura la marca, el color y la ruta local del logotipo en el formulario del widget.
- **Diagnóstico** analiza las claves visibles de las plantillas, las lecturas de interfaces, las sondas comparables y las VPN. Las causas sugeridas son hipótesis para investigar. Una clave ausente puede deberse a los permisos o a un filtro de descubrimiento. Los equipos con la plantilla HTTP muestran el contador de versiones disponibles de `fgate.device.firmwares_avail` si tiene hasta 13 horas. Ese contador no determina si una versión concreta es obligatoria.
- **Asistente de enlaces** permite añadir localmente una WAN y preparar macros de texto para compartir proveedor, rol y capacidades. Revisa las macros existentes antes de aplicar los cambios en el host. El widget mantiene los permisos de lectura de la sesión.
- **Identificación del proveedor** reconoce etiquetas explícitas en el alias, por ejemplo `ISP: Fibra Norte | Principal` o `Carrier=Metro Sur | Backup`. Las macros de Zabbix tienen prioridad. El tráfico reciente, la ruta seleccionada y el rol previsto se muestran por separado.

## Panel y sedes

Abre **Todos los firewalls → Vista** para elegir tarjetas, columnas y color. Arrastra el separador de una cabecera o usa las flechas izquierda y derecha encima del separador para ajustar su ancho mínimo. El botón **⋯** abre el detalle lateral. La gráfica pequeña de CPU aparece a partir de dos lecturas distintas y conserva las últimas veinte muestras de la sesión. La flecha compara la última con la primera.

Los filtros personales de puertos y las WAN añadidas desde el editor del navegador se aplican a la vista individual. La tabla global, las alertas operativas y los informes utilizan la configuración compartida de Zabbix. Pasa las selecciones que quieras compartir a las macros del equipo. Las preferencias visuales se guardan localmente por widget.

**Alcance ICMP** muestra la proporción de equipos habilitados que responden entre aquellos con una medición ICMP reciente. Los enlaces tienen su propio indicador. Si todas las WAN evaluadas caen, el estado es crítico. La caída de una WAN o VPN, la falta de sincronización, los incumplimientos de SLA, la saturación y los avisos de licencias impiden mostrar un estado normal. Se conservan las prioridades de mantenimiento, deshabilitación, problemas críticos y falta de datos. Estas etiquetas no crean ni cierran eventos en Zabbix.

### Miembros SD-WAN en los indicadores WAN

El widget reconoce los miembros de las sondas SD-WAN del equipo aunque se llamen `port7`, `x2` o `VLAN200`. Busca primero el nombre exacto de interfaz, sin distinguir mayúsculas ni espacios exteriores, y después un alias único. Varias sondas sobre una interfaz cuentan como un enlace. Las sondas conservan sus resultados individuales en **SD-WAN**. El filtro **WAN** del mapa muestra los puertos identificados, incluidos los caídos.

Si un enlace aparece en **SD-WAN** y faltan sus métricas, abre **Resumen → Consumo de interfaces WAN**.

- **Solo SD-WAN** indica que hay sondas sin una interfaz identificada. El contador global incluye ese enlace con estado desconocido (`?`). En **Monitorización → Últimos datos** comprueba si existen los ítems de estado y tráfico del puerto. Si faltan, revisa el descubrimiento de interfaces y sus filtros en la plantilla del equipo. Una sonda activa por sí sola no confirma el estado físico del puerto.
- **Sin ítems de tráfico de interfaz** indica que Zabbix descubre la interfaz pero no expone los contadores de entrada y salida. Los informes WAN y las gráficas utilizan solo ítems de interfaz reales.
- Si el panel señala una exclusión, comprueba la macro `{$FGT.EXCLUDE}` del host o el filtro de exclusión en **Interfaces**. La regla de interfaces con caída esperada sigue excluyéndolas del indicador global **WAN ↑** y de los informes WAN.
- Los miembros SD-WAN pueden incluir túneles o enlaces internos. Para omitir uno de los indicadores WAN, añade su nombre exacto a `{$FGT.EXCLUDE}`. Para añadir una interfaz descubierta ajena a SD-WAN, usa `{$FGT.WAN}` o **Configurar WAN**.

### VPN IPsec por fase 1

En **VPN**, cada fase 1 aparece cerrada. Pulsa su nombre para consultar las fases 2, el extremo remoto, el estado, el tráfico y la última lectura. Busca por cualquiera de los dos nombres, sede o IP. La búsqueda y los grupos abiertos se conservan por equipo durante los refrescos del widget.

![Ejemplo simulado de cuatro fases 1 y catorce fases 2](docs/vpn-2.2.1.png)

1. Usa [Enterprise SNMP Standalone](docs/enterprise.md) sola o conserva **FortiGate by SNMP** junto al [complemento Advanced](#plantilla-complementaria-opcional).
2. En **Monitorización → Últimos datos**, filtra por el equipo y busca «Fase 1». El widget relaciona `zfg.vpn.phase[índice]` con `vpn.tunnel.status[fgVpnTunEntStatus.índice]` y agrupa los nombres exactos por equipo. Si hay varios VDOM con nombres de fase 1 idénticos en un mismo host, aparecerán juntos. Las sesiones con varios extremos bajo el mismo nombre comparten grupo.
3. Si falta el nombre, la lectura no es válida o ha caducado, puedes usar la macro de texto de la tabla siguiente. Sin esa información, el selector queda fuera del conteo. No se deducen relaciones a partir de IP o prefijos similares.

**F2 inactivas · IKE caídas** muestra dos fracciones independientes. F2 cuenta los grupos con todos sus selectores inactivos sobre los grupos con todos los estados recientes. IKE cuenta las caídas confirmadas sobre los grupos con IKE y F2 evaluables. Los conflictos se excluyen de la segunda fracción. Los selectores sin asociación se muestran aparte. Una fase 2 sin tráfico puede estar inactiva por diseño.

| Estado | Evidencia |
|---|---|
| Activa por SNMP | Todas las F2 descubiertas activas |
| Parcial | Hay F2 activas e inactivas y la muestra está completa |
| F2 inactivas | Todas inactivas, con IKE activa o sin medición directa de IKE |
| Caída confirmada | IKE en DOWN y todas las F2 asociadas en DOWN |
| Inconsistente | IKE en DOWN con algún selector activo |
| Sin confirmar u obsoleto | Evidencia insuficiente para el modo elegido |

En un ejemplo con 51 grupos medidos, 35 con F2 inactivas y tres de ellos con IKE caída, se ve **F2 35/51 · IKE 3/51**. Sin información IKE se ve **F2 35/51**. Solo el modo estricto requiere IKE para completar la evaluación. La ausencia de un nombre en una lista de sesiones activas no demuestra una caída.

Las incidencias del widget y los eventos de los disparadores de Zabbix son independientes. Los informes conservan las series individuales y señalan si la disponibilidad histórica corresponde a IKE o al conjunto de selectores. La asociación de sede por macro tiene prioridad sobre la coincidencia por IP única.

### Configurar enlaces y soporte

En **Recopilación de datos → Equipos → Macros** define macros de texto directamente en cada host. Utiliza el nombre de interfaz que aparece en el widget. Solo se leen las macros admitidas y visibles para la sesión. Las macros secretas, globales y heredadas de plantilla quedan fuera.

| Macro de ejemplo | Valor | Efecto |
|---|---|---|
| `{$FGT.SITE}` | `Madrid` | Sede. Si falta se usa la ciudad del inventario. |
| `{$FGT.WAN}` | `wan1,port3` | Añade interfaces WAN a las identificadas por nombre. |
| `{$FGT.EXCLUDE}` | `port4,port5` | Excluye puertos del inventario de interfaces, los indicadores de WAN y los informes WAN. Conserva las sondas SD-WAN. |
| `{$FGT.WAN.ISP:"wan1"}` | `Fibra Norte` | Nombre del proveedor. |
| `{$FGT.WAN.LOGO:"wan1"}` | `/images/fibra.png` | Imagen local en el frontend. |
| `{$FGT.WAN.DOWNLOAD:"wan1"}` | `100M` | Descarga de 100 Mbps. |
| `{$FGT.WAN.UPLOAD:"wan1"}` | `50M` | Subida de 50 Mbps. |
| `{$FGT.WAN.ROLE:"wan1"}` | `Principal` | Rol previsto del enlace en SD-WAN. |
| `{$FGT.WAN.SLA:"wan1"}` | `99.90` | Disponibilidad objetivo del enlace en %. |
| `{$FGT.WAN.LATENCY:"wan1"}` | `80` | Máximo de latencia en ms. |
| `{$FGT.WAN.JITTER:"wan1"}` | `15` | Máximo de jitter en ms. |
| `{$FGT.WAN.LOSS:"wan1"}` | `2` | Máximo de pérdida en %. |
| `{$FGT.VPN.PHASE1:"Office-LAN"}` | `Office` | Asocia la fase 2 Office-LAN con Office cuando no llega el nombre por SNMP. Respeta las mayúsculas. Usa el mismo valor para las demás fases 2 de esa VPN. |
| `{$FGT.VPN.SITE:"Office"}` | `Barcelona` | Asocia la fase 1 Office con un equipo o sede. La asociación específica por fase 2 tiene prioridad. |
| `{$FGT.CPU.WARN}` y `{$FGT.CPU.CRIT}` | `75` y `90` | Umbrales por equipo. |
| `{$FGT.FORTICARE}` y `{$FGT.FORTIGUARD}` | `2027-10-31` | Vencimientos declarados por el operador. |
| `{$FGT.SUPPORT}` y `{$FGT.EOS}` | `2028-06-30` | Fin del contrato de soporte y del soporte del producto. |

Las velocidades aceptan bps o sufijos decimales K, M, G y T. Cada dirección sin contrato usa la velocidad del puerto cuando existe. Con 40 Mbps de entrada y 45 Mbps de salida sobre 100/50 Mbps, la utilización es 90 %, el mayor porcentaje entre ambas direcciones. Los umbrales `WARN` y `CRIT` admiten CPU, MEMORY, DISK_FREE, BANDWIDTH, LATENCY, JITTER, LOSS y TEMPERATURE.

**Mapa** usa las coordenadas del inventario de Zabbix y datos de [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) de dominio público. El mapa dibuja la VPN cuando hay una sola coincidencia entre las sedes visibles con coordenadas. **NOC** muestra hasta ocho equipos por página y mantiene hasta tres críticos visibles. Los contadores muestran el conjunto completo y la tabla se filtra. El selector ES/EN/PT cambia los rótulos principales. Parte de la interfaz sigue en español.

En **Calendario** revisa las versiones de FortiOS y las fechas de renovación por mes. El aviso predeterminado es de 90 días. Modifícalo en el campo `Renewal notice`. La plantilla HTTP descubre las licencias que publica FortiGate. Las fechas adicionales tienen la marca «inventario», son manuales y vencen al final del día UTC. El módulo no consulta un catálogo externo de fin de vida.

## Plantilla complementaria opcional

Esta sección solo corresponde a instalaciones que mantienen la plantilla oficial. Omítela si elegiste Enterprise SNMP Standalone.

Descarga [ZabbixFGT Advanced para Zabbix 8.0](templates/ZabbixFGT-Advanced.json). En **Recopilación de datos → Plantillas → Importar** selecciona el JSON. Comprueba el resumen de importación y vincúlala primero a un equipo de prueba con **FortiGate by SNMP** e interfaz SNMP operativa. Conserva la plantilla oficial. Si ya existen ítems personalizados con las mismas claves, resuelve los duplicados antes de vincularla. El instalador de Rocky solo modifica archivos locales.

- Los recorridos SNMP de solo lectura reúnen contadores IPsec por túnel, nombre de fase 1, extremo remoto y fecha de última sincronización HA correcta. La plantilla convierte los contadores en bps. Espera al descubrimiento y al menos dos lecturas. Comprueba **Últimos datos** y los ítems no soportados. Depende de la MIB y de los permisos de lectura del equipo.
- El campo DateAndTime de HA debe llegar como octetos hexadecimales. Si el agente omite la zona horaria, configura `{$ZFG.UTC.MINUTES}` con el desplazamiento local en minutos. Por ejemplo, `-240` para UTC−4. Si no hay una fecha válida el panel muestra «Sin datos».
- Tres entradas de tipo trapper están desactivadas y restringidas a localhost de forma predeterminada. Solo habilítalas si dispones de un recolector autorizado. `zfg.sdwan.active` acepta el nombre de la interfaz elegida por la política observada. Envía su valor periódicamente, incluso si no cambia. `ha.firmware[fgHaStatsFirmware.1]` acepta la versión del miembro de índice 1. Adapta el índice a cada miembro. El tiempo activo individual admite el ítem opcional `ha.uptime[fgHaStatsUptime.1]` en segundos.
- El campo «Rol» refleja el diseño configurado. Los cambios de ruta proceden exclusivamente del ítem de ruta activa. La prueba de salud de un enlace por sí sola no confirma una conmutación. El primario HA es el indicado en la última sincronización informada.
- La puntuación SD-WAN parte de 100 y descuenta 25 multiplicado por la suma de las razones de latencia, jitter y pérdida respecto a sus límites, con pesos de 30 %, 20 % y 50 %. El mínimo es cero. Una sonda caída recibe cero. Las mediciones incompletas quedan sin calificar. Los botones de comparación muestran hasta doce series por gráfica.

## Medición de IKE y rutas

Estas entradas son opcionales y ya existen en la plantilla independiente y en el complemento Advanced actual. No vincules ambos. Para una instalación solo SNMP, deja los trappers sin uso. Un trapper recibe observaciones de otra fuente y **Ejecutar ahora** puede devolver `wrong master item type`. El widget puede evaluar las fases 2 sin esta integración.

| Ítem | Fuente y significado |
|---|---|
| `zfg.ike.raw` | Lista JSON de fases observadas. Cada elemento contiene `phase` con el nombre exacto y `up` con 1 si existe una sesión IKE establecida o 0 si se confirmó su ausencia. El descubrimiento crea `zfg.ike.status["Central"]` y equivalentes. |
| `zfg.sdwan.active` | Nombre del enlace que la política monitorizada seleccionó. Informa cambios entre lecturas continuas. Los roles Principal y Respaldo permiten distinguir una conmutación de un retorno. Para políticas con balanceo simultáneo evita elegir una sola ruta arbitrariamente. |

El [adaptador](scripts/observations.py) acepta lecturas locales de un recolector existente. Ejemplo de validación con datos ficticios, sin enviarlos a Zabbix.

```bash
printf '%s\n' '{"ike":{"Central":1,"Sucursal":0},"active":"port7"}' | python3 scripts/observations.py
```

En el servidor o proxy que recibe los datos por localhost, instala `zabbix_sender` y ejecuta desde el repositorio con una fuente real. Usa el nombre técnico del host. El siguiente ejemplo presupone un archivo actualizado por tu recolector.

```bash
python3 scripts/observations.py --send-local 'FG-Madrid' < /ruta/a/observaciones-actuales.json
```

También se admite `--ike-counts` para líneas ya filtradas de resumen de FortiOS. Prueba el formato local sin envío.

```bash
printf '%s\n' 'name: Central' 'IKE SA: created 1/1 established 1/1' | python3 scripts/observations.py --ike-counts
```

Envía observaciones nuevas, por ejemplo cada minuto, incluso si no cambia el estado. Espera al descubrimiento y envía otra lectura. Nunca reenvíes un archivo obsoleto como si fuera actual. Limita los nombres del adaptador a 80 caracteres ASCII entre letras, números, espacios y `_ . : / @ + -`. Envía únicamente los campos indicados, nunca credenciales ni volcados completos. Una fase omitida deja de actualizarse y acabará sin datos. Verifica el resultado en **Últimos datos**. El adaptador no se conecta al FortiGate y no presupone un formato universal para todas las versiones de FortiOS.

## Informes e interpretación

Abre **Informes** desde un equipo o desde la lista filtrada. Elige última hora, hoy, 24 horas, 7 días, 30 días, mes en curso, mes anterior o 365 días. Para comparar los dos últimos meses naturales completos marca la casilla de comparación. Se usa la zona horaria del navegador que genera el informe. Filtra por sede o ISP y descarga CSV, Excel con filtros y encabezados inmovilizados, o imprime para guardar como PDF.

- El cliente agrupa hasta doce series por host, con hasta dos lotes concurrentes. Cada petición usa ventanas de hasta 32 días, páginas de hasta 24.000 filas entre tipos y resolución de un segundo. Continúa desde el límite de la página anterior. Un año puede requerir muchas solicitudes. La retención real de históricos determina los datos disponibles. Acota las sedes y métricas en flotas grandes.
- Cada muestra se mantiene como máximo hasta la siguiente o hasta el límite de antigüedad. No se contabilizan los huecos como tiempo correcto. Para la serie de primario HA se toleran seis horas y cinco minutos por el intervalo de la plantilla. Con menos cobertura que el mínimo del widget (95 % inicial), se oculta el porcentaje de disponibilidad y se excluye la serie del ranking y el SLA. Una cobertura suficiente no garantiza que los intervalos sin muestras hayan estado disponibles.
- La disponibilidad por sede se pondera por segundos observados de ICMP y la del proveedor por segundos de estado WAN. El informe señala las series sin evaluar. La diferencia entre periodos se expresa en puntos porcentuales. Los umbrales actuales se aplican a todo el periodo.
- Una caída requiere transición observada. MTTR promedia la duración de los cortes observados desde su inicio hasta su recuperación, sin huecos intermedios. MTBF estima el tiempo operativo observado dividido por las caídas. Tres o más caídas en la ventana marcan inestabilidad. La tabla conserva los 100 últimos cambios de cada serie y cuenta el total.
- **VPN** calcula la disponibilidad por fase 1 a partir de la serie IKE si existe. Cuando no existe, muestra la disponibilidad conjunta de los selectores actuales, contando solo los segundos con observaciones de todos ellos. No se computan reconexiones a través de huecos. Los volúmenes por dirección requieren series suficientes para cada selector. Los cambios previos de topología o de índices pueden afectar a las estimaciones. Usa **Hoy** o **Mes en curso** para los acumulados.
- **WAN** y **SD-WAN** identifican periodos continuos de saturación o degradación de al menos 15 minutos con intervalos entre muestras de hasta tres minutos o el límite de antigüedad si es inferior. El umbral de saturación se aplica a la capacidad contratada por dirección o, en su defecto, a la velocidad del puerto. Las barras y flechas comparan disponibilidad, no velocidad garantizada por el ISP.
- La saturación mide segundos por encima o al nivel del umbral de uso por dirección. GB y TB son integrales estimadas de bps. P95 usa rango más próximo hasta 100.000 muestras por serie. Por encima de ese tamaño se identifica la estimación mediante intervalos logarítmicos de factor 1,005.
- Con cobertura suficiente y al menos siete días con datos, la tendencia se calcula mediante regresión lineal de medias diarias. La proyección indica días hasta alcanzar la capacidad media por dirección, si la pendiente es positiva y el horizonte no supera 365 días. Es una estimación sin ajuste por estacionalidad. Los cambios de contrato requieren revisar el resultado.

### PDF y correo programado con Zabbix

1. Crea un dashboard dedicado con el widget y los equipos o grupos del informe. En `Executive PDF` usa **1** para el día anterior, **2** para la semana completa anterior de lunes a domingo o **3** para el mes anterior. El valor **0** mantiene la vista interactiva.
2. Configura nombre corporativo, ruta local del logotipo y color hexadecimal. Guarda el dashboard. El resumen compara el periodo con el anterior e incluye disponibilidad de sedes, proveedores y recuento de incumplimientos. Amplía la celda o divide las sedes si avisa de contenido recortado.
3. Configura [informes programados de Zabbix](https://www.zabbix.com/documentation/8.0/en/manual/config/reports), el servicio web de informes, los procesos del servidor y el medio de correo. En **Informes → Informes programados** elige el dashboard, periodo, frecuencia, zona horaria, usuario generador y destinatarios autorizados. Comprueba la vista previa y los permisos de lectura.
4. El widget espera a que terminen las consultas antes de indicar que está listo para imprimir. Verifica que el tiempo del informe queda dentro del límite del servicio. Los destinatarios y el calendario se administran en Zabbix. Esta actualización no crea suscripciones, usuarios ni envía correos.

## Descubrimiento de recursos

Cuando siguen llegando CPU y RAM pero faltan interfaces, sondas o túneles, abre **Diagnóstico → Descubrimiento de recursos**. El panel también aparece al abrir **Interfaces** sin puertos descubiertos o **VPN** sin selectores ni grupos. En **Todos los firewalls**, pulsa **Sin interfaces**, **Sin selectores** o **Sin sondas** para abrir el diagnóstico del equipo. Las sondas y HA dependen de la configuración del dispositivo.

| Recurso SNMP | Ítem maestro | Regla dependiente | Ítem que se cuenta |
|---|---|---|---|
| Interfaces | `net.if.walk` | `net.if.discovery` | `net.if.status[…]` |
| IPsec | `vpn.tunnel.walk` | `vpn.tunnel.discovery` | `vpn.tunnel.status[…]` |
| SD-WAN | `sdwan_health.walk` | `sdwan_health.discovery` | `sdwan_health.state[…]` |
| HA | `ha.members.walk` | `ha.discovery` | `ha.sync.status[…]` |

- **Maestro con error**. En **Recopilación de datos → Equipos → Ítems**, abre la información del ítem maestro. Si está habilitado, puedes usar **Ejecutar ahora** y revisar después los ítems dependientes en **Últimos datos**. Las plantillas oficiales pueden tener historial cero en los maestros. La disponibilidad SNMP por sí sola no demuestra que cada consulta haya funcionado.
- **Regla con error o sin recursos**. Revisa **Equipos → Descubrimiento**. Comprueba el mensaje, los filtros, las macros y los prototipos. Un contador IPsec positivo no permite deducir los nombres ni el número de VPN caídas.
- **Perdidos o deshabilitados por descubrimiento**. Zabbix marca los recursos que dejó de detectar. Las dos cifras pueden solaparse entre sí y con los totales. Revisa la regla antes de cambiar estados. Evita borrar y volver a crear la plantilla para conservar el historial.
- **No visible** puede indicar una fuente opcional ausente o falta de permisos. **Consulta no disponible** significa que la API no pudo entregar la información. **Habilitado** describe la configuración. Verifica la antigüedad de la lectura por separado.

El diagnóstico se ejecuta al abrir la sección y reutiliza la respuesta durante el mismo refresco. Consulta solo los metadatos del equipo autorizado. No transmite los errores en bruto, las respuestas HTTP ni el contenido de los recorridos SNMP al navegador. No modifica la configuración de Zabbix.

## Si dejan de llegar datos

1. Abre **Monitorización → Últimos datos** y compara las horas de CPU y RAM de un FortiGate y de otro equipo del mismo proxy. El pie del widget separa la hora del panel de la última métrica principal. En **Diagnóstico** revisa cada clave atrasada. El umbral predeterminado es 15 minutos.
2. Si las muestras están atrasadas en Zabbix, revisa **Administración → Cola**, la última comunicación del proxy asignado, el estado del host y el mantenimiento sin recogida. En SNMP revisa el icono de disponibilidad y el error de CPU. En HTTP revisa los ítems maestros `fgate.resources.get_data` y `fgate.system.get_data`. Evita compartir respuestas, URL o credenciales.
3. En el servidor o proxy de recogida ejecuta `sudo python3 -I repair-rocky-3.1.0.pyz collectors` tras verificar el archivo con el SHA-256 de la sección de instalación. También funciona en un proxy sin frontend. Lee el estado local de systemd, el espacio libre, hasta 500 entradas del diario por servicio revisado y los últimos 512 000 bytes de los registros estándar del servidor y proxy en `/var/log/zabbix`. Resume indicios de la última hora sin imprimir las líneas. No modifica servicios ni consulta los FortiGate. Un resultado sin coincidencias no descarta incidencias.
4. Si Zabbix ya recibe muestras nuevas y falla solo el panel, selecciona **Reintentar**. Ante HTTP 401 o 403 revisa sesión y permisos. Ante HTTP 5xx o tiempo agotado revisa el servidor web y PHP-FPM. Comprueba el módulo con `sudo /usr/local/sbin/zabbixfgt validate` si instalaste la herramienta. Tras actualizar, recarga el dashboard con **Ctrl + F5**.

## Gestión en Rocky Linux

Para instalar también el comando `/usr/local/sbin/zabbixfgt`, añade `--install-cli` a la última línea del bloque de reparación. Puedes usar los mismos subcomandos con `sudo python3 -I repair-rocky-3.1.0.pyz` sin instalar el comando.

| Comando | Operación |
|---|---|
| `sudo /usr/local/sbin/zabbixfgt install` | Instala en una carpeta vacía. |
| `sudo /usr/local/sbin/zabbixfgt validate` | Compara cada archivo con el paquete, revisa permisos básicos y comprueba sintaxis si hay PHP CLI. |
| `sudo /usr/local/sbin/zabbixfgt health` | Comprueba el estado local. No abre una sesión web. |
| `sudo /usr/local/sbin/zabbixfgt repair` | Respalda y repone archivos modificados o ausentes. También comprueba el ajuste de LAKA 2.0. |
| `sudo /usr/local/sbin/zabbixfgt config` | Muestra las rutas y las versiones detectadas. |
| `sudo /usr/local/sbin/zabbixfgt logs` | Muestra las últimas 100 operaciones. |
| `sudo /usr/local/sbin/zabbixfgt update --auto` | Actualiza una vez desde la revisión de main con CI correcta y suma verificada. |
| `sudo /usr/local/sbin/zabbixfgt uninstall --yes` | Previa desactivación en Zabbix, respalda y retira los archivos verificados del módulo. Conserva la CLI, LAKA, archivos extra y la base de datos. |
| `sudo /usr/local/sbin/zabbixfgt status` | Consulta versiones, parche de LAKA y copias. |
| `sudo /usr/local/sbin/zabbixfgt collectors` | Comprueba los servicios locales, el espacio y las categorías de errores recientes. Funciona también con el instalador sin instalar el módulo. |
| `sudo /usr/local/sbin/zabbixfgt diagnose` | Revisa paquetes, PHP CLI, SELinux y recursos esenciales. |
| `sudo /usr/local/sbin/zabbixfgt backup` | Crea una copia manual `snapshot-…` del módulo y del CSS de LAKA. |
| `sudo /usr/local/sbin/zabbixfgt rollback layout-XXXXXXXX` | Revierte los archivos de una actualización si siguen intactos. Usa el identificador real. |
| `sudo /usr/local/sbin/zabbixfgt check-update` | Lee la versión y el SHA-256 de la rama `main` en GitHub. |
| `sudo /usr/local/sbin/zabbixfgt update --sha256 HASH_VERIFICADO` | Verifica el ZIP de la revisión consultada, respalda y actualiza el módulo. |

Para volver a una copia manual pasa su identificador `snapshot-…` a `rollback`. Sobrescribe los archivos incluidos con sus versiones guardadas y conserva los añadidos después. Para deshacer una actualización concreta usa su copia `layout-…`. Los comandos de actualización requieren HTTPS a GitHub. Comprueba el hash de la versión por un canal de confianza. La actualización del ZIP conserva la herramienta local y el CSS de LAKA.

El modo `--auto` confía en el repositorio y en GitHub Actions. No sustituye la verificación independiente del hash. No instala tareas periódicas. Tras cambiar de versión actualiza también la CLI con el nuevo instalador verificado. Las actualizaciones descargadas por la CLI se guardan en el directorio de respaldos para permitir la validación y reparación posteriores. Las comprobaciones locales no garantizan que los permisos de PHP-FPM, SELinux o la sesión web admitan todas las operaciones.

### Avisos de actualización

Actualiza también la herramienta local con `--install-cli`. Para comprobar una versión validada desde el servidor web, ejecuta `sudo /usr/local/sbin/zabbixfgt notify`. El aviso se guarda en `/var/lib/zabbixfgt/available`. Si PHP puede leerlo, muestra la versión posterior en la barra lateral y en Diagnóstico. El frontend no realiza peticiones a GitHub. Para recibir avisos diarios, instala las dos unidades opcionales desde la raíz del repositorio.

```bash
sudo install -m 0644 scripts/zabbixfgt-notify.service scripts/zabbixfgt-notify.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now zabbixfgt-notify.timer
```

Este temporizador solo consulta versiones. Para desactivarlo, ejecuta `sudo systemctl disable --now zabbixfgt-notify.timer`. La CLI 2.2 valida la integridad y los permisos tras instalar, actualizar o reparar. Comprueba sintaxis PHP y JavaScript si los respectivos intérpretes están disponibles. Si falla una comprobación durante la operación, restaura los archivos afectados. La validación no cubre problemas posteriores de la sesión web.

## Interpretación y límites

- **Datos recientes**. El límite predeterminado es de 15 minutos, configurable entre 1 y 1440. Ajústalo a los intervalos reales de recogida. Un ping correcto por sí solo no acredita que estén llegando métricas. Las capacidades estáticas pueden tener intervalos más largos.
- **Problemas**. Se consultan los eventos abiertos de triggers, incluidos los reconocidos y suprimidos. Un puerto que vuelve a UP no cierra un evento. Los filtros personalizados de la vista Problemas de Zabbix pueden dar otro recuento. Si falla la consulta, aparece un aviso.
- **Estado general**. Se priorizan deshabilitación y mantenimiento, indisponibilidad ICMP, problemas desde gravedad 2 y salud de la recogida. Los umbrales visuales de las tarjetas no crean triggers.
- **Histórico**. La vista compacta pide una hora para las series de la pestaña activa. Al abrir una gráfica puedes elegir hasta 2160 horas (90 días) y usar el periodo del dashboard si está dentro del límite. Los widgets existentes conservan su límite guardado. Para ampliar uno, edita **History period (hours)**. Las gráficas separan muestras distantes según la resolución y la antigüedad configurada. Las horas completas usan tendencias si están disponibles. Los extremos y huecos usan histórico bruto. El promedio se pondera por muestras disponibles. El valor actual procede del último dato del ítem.
- **Carga**. El refresco solicita las métricas de estado y tráfico de los equipos y el detalle del seleccionado. Cada petición de histórico admite hasta 12 series, 320 puntos por serie y 40 consultas de datos brutos. Si se alcanza el límite de consultas, el widget señala datos parciales. La retención configurada en Zabbix determina la cobertura real.
- **Diagnóstico**. Si faltan datos, revisa *Últimos datos*, el estado de los ítems, los permisos del usuario y el descubrimiento. Para SD-WAN, verifica que existen comprobaciones de salud en el equipo.

## Desarrollo y verificación

Con PHP CLI, Node.js 20+ y Python 3, ejecuta desde la raíz del repositorio:

```bash
sh scripts/check.sh
```

El script valida PHP y JavaScript, ejecuta las pruebas y reconstruye el ZIP y su suma SHA-256. Para crear solo el paquete usa `python3 scripts/package.py`. Las pruebas de navegador son opcionales y usan Playwright para Python con Chromium.

```bash
python3 -m pip install playwright
python3 -m playwright install chromium
python3 tests/browser.py
```

GitHub Actions ejecuta las comprobaciones en la rama principal y en los pull requests. Al subir una etiqueta `vX.Y.Z` que coincida con el manifiesto, se verifican los SHA-256 y se genera la publicación de GitHub con los paquetes de `dist/`.

Las pruebas simulan las API y el contenedor del widget. Incluyen flotas sintéticas de 10, 50 y 100 equipos. Antes de un despliegue general, verifica en una instancia de prueba de Zabbix 8.0 un equipo HTTP, otro SNMP, un usuario con acceso limitado y la transición de un problema abierto a resuelto. Compara las gráficas de 1 y 12 horas con el histórico de Zabbix. No se han medido tiempos de carga en producción.

## Origen y licencia

Derivado de [Obsernia/FortiGateOverview 1.4](https://github.com/Obsernia/FortiGateOverview/tree/b2cab7ce74a674a6ff275ecbb8f1db9a93cb5116), de Pablo Lisaso (Obsernia). Se conserva la [licencia MIT](LICENSE). ZabbixFGT es una adaptación independiente. Zabbix y FortiGate son marcas de sus respectivos titulares.
