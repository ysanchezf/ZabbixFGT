# ZabbixFGT · FortiGate Overview

Widget para **Zabbix 8.0** que reúne varios FortiGate en un dashboard. Usa las plantillas oficiales **FortiGate by HTTP** y **FortiGate by SNMP**. Lee los datos desde Zabbix con los permisos de la sesión del usuario.

**[Descargar módulo 1.6.0](https://github.com/ysanchezf/ZabbixFGT/raw/refs/heads/main/dist/ZabbixFGT-1.6.0.zip)** · [SHA-256](dist/ZabbixFGT-1.6.0.zip.sha256) · [Cambios](CHANGELOG.md)

![Vista de varias sedes con filtros, estado de enlaces y problemas](docs/fleet.png)

![Resumen de un FortiGate con CPU, memoria, interfaces, gráficas WAN y problemas abiertos](docs/overview.png)

*Capturas con datos simulados en Chromium. La primera muestra la vista global 1.6.0 y la segunda el resumen de la versión anterior.*

## Reparar un dashboard desplazado en Rocky Linux

Si el menú aparece en la esquina inferior derecha y la lista de equipos desaparece, las reglas de diseño de Zabbix 8 pueden estar aplicándose a la barra lateral y la cabecera del widget. Esta corrección adapta la distribución al ancho de la celda. No hace falta redimensionar el dashboard manualmente.

Para instalaciones existentes en `/usr/share/zabbix/ui/modules/`, ejecuta en el servidor web el siguiente bloque. Requiere Python 3.9+, curl y permisos administrativos.

```bash
cd "$(mktemp -d)" &&
curl -fsSLO https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/dist/repair-rocky-1.6.0.pyz &&
echo '266d94205cd6ac8281783cadd753546b67dd31549c1410d6a0460748a15502de  repair-rocky-1.6.0.pyz' | sha256sum -c - &&
sudo python3 -I repair-rocky-1.6.0.pyz
```

Después, abre **Administración → General → Módulos**, pulsa **Escanear directorio**, comprueba que **ZabbixFGT · FortiGate Overview** esté activo y recarga el dashboard con **Ctrl + F5**. Si tu panel usa LAKA, añade ZabbixFGT como widget para ver las funciones nuevas. La corrección visual de LAKA mantiene ese widget independiente. El [instalador](scripts/repair.py) funciona sin conexión una vez descargado. Comprueba el ID y la versión de cada módulo y omite los que no están instalados.

- Para **LAKA 2.0** (`FortiGateOverview`), añade un [bloque de estilos](scripts/laka-zabbix8.css) a `assets/css/widget.css` una sola vez. Solo afecta a su contenedor. Para limitar la reparación a este módulo, añade `--laka-only` al comando de Python. Una actualización del proveedor puede sustituir el CSS.
- Para **ZabbixFGT 1.5.0, 1.5.1 u Obsernia 1.4** (`obsernia_fortigate_overview`), actualiza los archivos del módulo a 1.6.0. Si personalizaste el código, revisa los cambios antes de instalar.
- El instalador guarda los archivos afectados en `/var/backups/zabbixfgt/layout-…` y ejecuta `restorecon` cuando está disponible. No reinicia servicios ni edita la base de datos. Para deshacer la reparación, usa `sudo python3 -I repair-rocky-1.6.0.pyz --restore layout-XXXXXXXX` con el nombre exacto impreso al instalar. Si los archivos cambiaron después, se cancela la restauración para no sobrescribir esos cambios.

[Ver la prueba de LAKA 2.0 con el tema oscuro de Zabbix 8 y datos simulados](docs/laka-zabbix8.png). El widget [LAKA FortiGate Overview](https://github.com/lab24com/FortiGate-Overview) es de LAKA Soluciones Tecnológicas y se distribuye por separado. La corrección se limita a la presentación visual.

## Instalación nueva

1. Comprueba que el frontend cumple los requisitos de Zabbix 8.0 y que los hosts ya reciben datos. El módulo no instala plantillas ni necesita credenciales de FortiGate.
2. Descarga el ZIP y el archivo `.sha256` de `dist/`. El ZIP general que genera GitHub al pulsar **Code** contiene el repositorio entero y una carpeta con otro nombre.
3. Desde el directorio de descarga, verifica el paquete y extráelo en el directorio de módulos del frontend con una cuenta que pueda escribir allí. Ajusta la ruta según tu instalación.

```bash
sha256sum -c ZabbixFGT-1.6.0.zip.sha256
unzip ZabbixFGT-1.6.0.zip -d /usr/share/zabbix/ui/modules/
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

## Configurar las sedes y los enlaces

En **Recopilación de datos → Equipos → Macros** define macros de texto directamente en el host. Utiliza los nombres de interfaz que aparecen en el widget. Los valores compartidos se aplican a los usuarios que pueden consultar esas macros. Los secretos, las macros heredadas de plantilla y las globales quedan fuera de esta lectura.

| Macro de ejemplo | Valor | Efecto |
|---|---|---|
| `{$FGT.SITE}` | `Madrid` | Sede. Si falta se usa la ciudad del inventario. |
| `{$FGT.WAN}` | `wan1,port3` | Añade interfaces WAN a las identificadas por nombre. |
| `{$FGT.EXCLUDE}` | `port4,port5` | Excluye esos puertos antes de aplicar los filtros personales. |
| `{$FGT.WAN.ISP:"wan1"}` | `Fibra Norte` | Identifica al proveedor. |
| `{$FGT.WAN.DOWNLOAD:"wan1"}` | `100M` | Descarga de 100 Mbps. |
| `{$FGT.WAN.UPLOAD:"wan1"}` | `50M` | Subida de 50 Mbps. |
| `{$FGT.WAN.LATENCY:"wan1"}` | `80` | Máximo de latencia en ms. |
| `{$FGT.WAN.JITTER:"wan1"}` | `15` | Máximo de jitter en ms. |
| `{$FGT.WAN.LOSS:"wan1"}` | `2` | Máximo de pérdida en %. |
| `{$FGT.CPU.WARN}` y `{$FGT.CPU.CRIT}` | `75` y `90` | Umbrales por equipo. |

Las velocidades aceptan bps o sufijos decimales K, M, G y T. Cada dirección sin contrato usa la velocidad del puerto cuando existe. Con 40 Mbps de entrada y 45 Mbps de salida sobre 100/50 Mbps, la utilización mostrada es 90 %, el mayor valor entre 40 % y 90 %. Un contrato también identifica al puerto como WAN. Los umbrales `WARN` y `CRIT` admiten CPU, MEMORY, DISK_FREE, BANDWIDTH, LATENCY, JITTER, LOSS y TEMPERATURE.

En **Todos los firewalls** filtra por grupo, estado, sede, modelo o versión. Los contadores superiores representan el conjunto completo. **Mapa** usa la latitud y longitud del inventario de Zabbix y una base local de [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) de dominio público. **NOC** solicita pantalla completa, muestra hasta ocho equipos por página y mantiene hasta tres críticos visibles durante la rotación. El selector ES/EN/PT cambia los rótulos principales. Las explicaciones detalladas y algunos mensajes siguen en español.

## Informes

Abre **Informes** desde un equipo o desde la tabla filtrada. Elige 24 horas, 7 días, 30 días o el mes natural anterior en la zona horaria del navegador. Selecciona el tipo de serie y pulsa **Generar**. El panel muestra el número de consultas antes de empezar. Para flotas grandes conviene acotar por grupo o sede. Se consulta una serie por petición, de forma secuencial. Puedes cancelar y conservar los resultados recibidos. Tras tres errores se detiene la generación.

- **Cobertura** mide la fracción del periodo representada por observaciones. Cada muestra se mantiene hasta la siguiente o hasta el límite de antigüedad. **OK %** calcula el tiempo correcto sobre el observado. Una primera muestra en fallo contribuye al tiempo en fallo. Una caída requiere una transición observada desde un estado correcto. Se pueden desplegar los últimos 50 cambios de cada serie.
- **WAN y VPN** muestran tráfico por dirección. Los GB son una estimación a partir de bps. El P95 utiliza muestras brutas y el método de rango más próximo. Cada serie admite hasta 50 000 muestras, con resolución de un segundo. Si hay más, se usan las recientes y se indica que el resultado es parcial. Los informes no reconstruyen caídas ni P95 mediante promedios horarios.
- **SD-WAN** calcula por separado disponibilidad de la sonda y cumplimiento de cada objetivo, usando los umbrales actuales para todo el periodo. Puedes filtrar por sede o proveedor y elegir los diez mayores volúmenes, P95 WAN o recuentos de caídas.
- **HA** identifica al primario de la última sincronización informada por SNMP. Para su serie de cambios se admite el intervalo de seis horas de la plantilla y cinco minutos de margen. El tráfico VPN por túnel requiere ítems opcionales `vpn.tunnel.in[…]` y `vpn.tunnel.out[…]` en bps con el mismo parámetro que `vpn.tunnel.status[…]`. La versión y el tiempo activo de cada miembro admiten `ha.firmware[fgHaStatsFirmware.1]` y `ha.uptime[fgHaStatsUptime.1]` en segundos para el miembro 1. Las licencias dependen del descubrimiento de servicios por HTTP.
- **CSV y Excel** descargan los datos filtrados. **PDF** abre la impresión del navegador para elegir *Guardar como PDF*. Los datos se procesan en el navegador y en el frontend de Zabbix.

## Gestión en Rocky Linux

Para instalar también el comando `/usr/local/sbin/zabbixfgt`, añade `--install-cli` a la última línea del bloque de reparación. Puedes usar los mismos subcomandos con `sudo python3 -I repair-rocky-1.6.0.pyz` sin instalar el comando.

| Comando | Operación |
|---|---|
| `sudo /usr/local/sbin/zabbixfgt status` | Consulta versiones, parche de LAKA y copias. |
| `sudo /usr/local/sbin/zabbixfgt diagnose` | Revisa paquetes, PHP CLI, SELinux y recursos esenciales. |
| `sudo /usr/local/sbin/zabbixfgt backup` | Crea una copia manual `snapshot-…` del módulo y del CSS de LAKA. |
| `sudo /usr/local/sbin/zabbixfgt rollback layout-XXXXXXXX` | Revierte los archivos de una actualización si siguen intactos. Usa el identificador real. |
| `sudo /usr/local/sbin/zabbixfgt check-update` | Lee la versión y el SHA-256 de la rama `main` en GitHub. |
| `sudo /usr/local/sbin/zabbixfgt update --sha256 HASH_VERIFICADO` | Verifica el ZIP de la revisión consultada, respalda y actualiza el módulo. |

Para volver a una copia manual pasa su identificador `snapshot-…` a `rollback`. Sobrescribe los archivos incluidos con sus versiones guardadas y conserva los añadidos después. Para deshacer una actualización concreta usa su copia `layout-…`. Los comandos de actualización requieren HTTPS a GitHub. Comprueba el hash de la versión por un canal de confianza. La actualización del ZIP conserva la herramienta local y el CSS de LAKA.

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
