# ZabbixFGT · FortiGate Overview

Widget para **Zabbix 8.0** que reúne varios FortiGate en un dashboard. Usa las plantillas oficiales **FortiGate by HTTP** y **FortiGate by SNMP**. Lee los datos desde Zabbix con los permisos de la sesión del usuario.

**[Descargar módulo 1.5.0](https://github.com/ysanchezf/ZabbixFGT/raw/refs/heads/main/dist/ZabbixFGT-1.5.0.zip)** · [SHA-256](dist/ZabbixFGT-1.5.0.zip.sha256) · [Cambios](CHANGELOG.md)

![Resumen de un FortiGate con CPU, memoria, interfaces, gráficas WAN y problemas abiertos](docs/overview.png)

*Captura de la prueba de interfaz en Chromium con datos simulados.*

## Instalación

1. Comprueba que el frontend cumple los requisitos de Zabbix 8.0 y que los hosts ya reciben datos. El módulo no instala plantillas ni necesita credenciales de FortiGate.
2. Descarga el ZIP y el archivo `.sha256` de `dist/`. El ZIP general que genera GitHub al pulsar **Code** contiene el repositorio entero y una carpeta con otro nombre.
3. Desde el directorio de descarga, verifica el paquete y extráelo en el directorio de módulos del frontend con una cuenta que pueda escribir allí. Ajusta la ruta según tu instalación.

```bash
sha256sum -c ZabbixFGT-1.5.0.zip.sha256
unzip ZabbixFGT-1.5.0.zip -d /usr/share/zabbix/ui/modules/
```

4. Confirma que el servidor web puede leer `modules/obsernia_fortigate_overview/manifest.json`. En algunos paquetes, el directorio base es `/usr/share/zabbix/modules/`.
5. En **Administración → General → Módulos**, pulsa **Escanear directorio** y activa **ZabbixFGT · FortiGate Overview**. Comprueba los permisos del rol correspondiente.
6. Añade el widget al dashboard, selecciona los hosts y guarda. Para ver el resumen conjunto, selecciona dos o más y pulsa **Todos los firewalls**.

### Actualización desde Obsernia 1.4

Se conservan el ID `obsernia_fortigate_overview`, el espacio de nombres y la clase JS para mantener las referencias de los dashboards. **Las dos versiones no pueden coexistir en el mismo frontend**. Antes de actualizar, guarda una copia del directorio anterior fuera de `modules/`. Sustituye la carpeta completa, vuelve a escanear y recarga el navegador sin caché. Para revertir, restaura esa copia y repite el escaneo.

## Qué muestra

| Vista | Información |
|---|---|
| Todos los firewalls | Estado, firmware, CPU, RAM y cantidad de problemas. Los equipos críticos se muestran primero. |
| Resumen | Recursos, sesiones, puertos, tráfico WAN, estado de la recogida y enlaces a los cinco eventos abiertos de mayor gravedad. |
| Interfaces | Filtros, alias, velocidad, tráfico, utilización, errores e histórico por puerto. |
| SD-WAN | Estado, latencia, jitter y pérdida por miembro y comprobación configurada. |
| VPN, HA, sensores, IPS y VDOM | Secciones condicionadas por los ítems descubiertos, principalmente de la MIB SNMP. |

El buscador filtra la lista de equipos. La rotación automática es opcional y se pausa en la vista conjunta, al buscar y al abrir una gráfica. Las preferencias manuales de WAN y los filtros de interfaces se guardan por widget, host y navegador mediante `localStorage`. Las expresiones WAN y de enlaces que pueden estar caídos se configuran en el widget.

## Interpretación y límites

- **Datos recientes**. El límite predeterminado es de 15 minutos, configurable entre 1 y 1440. Ajústalo a los intervalos reales de recogida. Un ping correcto por sí solo no acredita que estén llegando métricas. Las capacidades estáticas pueden tener intervalos más largos.
- **Problemas**. Se consultan los eventos abiertos de triggers, incluidos los reconocidos y suprimidos. Un puerto que vuelve a UP no cierra un evento. Los filtros personalizados de la vista Problemas de Zabbix pueden dar otro recuento. Si falla la consulta, aparece un aviso.
- **Estado general**. Se priorizan deshabilitación y mantenimiento, indisponibilidad ICMP, problemas desde gravedad 2 y salud de la recogida. Los umbrales visuales de las tarjetas no crean triggers.
- **Histórico**. La vista compacta pide una hora para las series de la pestaña activa. Al abrir una gráfica puedes elegir hasta 168 horas, con 12 por defecto. Las horas completas usan tendencias si están disponibles. Los extremos y huecos usan histórico bruto. El promedio se pondera por muestras disponibles. El valor actual procede del último dato del ítem.
- **Carga**. El refresco solicita las métricas básicas de los equipos y el detalle del seleccionado. Cada petición de histórico admite hasta 12 series, 320 puntos por serie y 40 consultas de datos brutos. Si se alcanza el límite de consultas, el widget señala datos parciales. La retención configurada en Zabbix determina la cobertura real.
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

Las pruebas simulan las API y el contenedor del widget. Antes de un despliegue general, verifica en una instancia de prueba de Zabbix 8.0 un equipo HTTP, otro SNMP, un usuario con acceso limitado y la transición de un problema abierto a resuelto. Compara las gráficas de 1 y 12 horas con el histórico de Zabbix. No se han medido tiempos de carga en producción.

## Origen y licencia

Derivado de [Obsernia/FortiGateOverview 1.4](https://github.com/Obsernia/FortiGateOverview/tree/b2cab7ce74a674a6ff275ecbb8f1db9a93cb5116), de Pablo Lisaso (Obsernia). Se conserva la [licencia MIT](LICENSE). ZabbixFGT es una adaptación independiente. Zabbix y FortiGate son marcas de sus respectivos titulares.
