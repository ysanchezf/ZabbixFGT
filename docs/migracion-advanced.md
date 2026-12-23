# Resolver «Cannot inherit item prototype» en Zabbix 8.0

La plantilla **ZabbixFGT Enterprise SNMP Migration 3.0.1** está pensada para equipos que usan o usaban **FortiGate by SNMP** y **ZabbixFGT Advanced**. Mantiene las reglas originales de los prototipos compartidos. Se deja vinculada como única plantilla de FortiGate. No es necesario instalar otro módulo ni cambiar el firewall.

[Descargar JSON](https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/templates/ZabbixFGT-Enterprise-SNMP-Migration.json) · [SHA-256](../templates/ZabbixFGT-Enterprise-SNMP-Migration.json.sha256)

## Elegir la ruta

- Si solo quieres evaluar fase 2 sin IKE, basta el widget 3.0.0 en **SNMP Only** con las dos plantillas anteriores y lecturas recientes.
- Si quieres migrar un equipo existente y conservar las claves locales de las dos plantillas anteriores, usa **Migration**. La plantilla de instalación limpia se llama **ZabbixFGT Enterprise SNMP Standalone**. Evita vincularlas juntas o pasar de Migration a Standalone.
- Para un host nuevo sin reglas anteriores, usa [Standalone y la guía de instalación](enterprise.md). Migration presupone que quedan disparadores locales de la plantilla oficial y por eso no duplica los de CPU, RAM, sondeo SNMP y SD-WAN.

## Pasos para un equipo existente

1. Cancela el formulario que muestra el error y vuelve a abrir el equipo para comprobar qué quedó realmente guardado. Un formulario con una sola plantilla seleccionada puede ocultar reglas todavía presentes en el equipo.
2. En **Recopilación de datos → Equipos → Descubrimiento** comprueba si existen `zfg.ha.discovery` y `zfg.vpn.discovery`. Deben corresponder a las reglas anteriores de Advanced. Comprueba la procedencia de cualquier prototipo personalizado. Si ya hay una instalación operativa de Standalone, conserva esa instalación.
3. Respalda la base de datos y exporta la configuración. Anota los umbrales personalizados, períodos de conservación, proxies, macros, estados de los trappers, ítems y triggers modificados. La exportación del equipo no contiene las series históricas. Haz el piloto con un equipo y, si procede, mantenimiento con recogida.
4. En **Recopilación de datos → Plantillas → Importar** selecciona el JSON de Migration. Comprueba que se crea una plantilla distinta. Deja desactivada la eliminación de elementos ausentes. Standalone puede seguir importada en el catálogo.
5. En **Equipos → equipo piloto → Plantillas** usa **Desvincular** (`Unlink`) en las dos plantillas anteriores si aún están vinculadas. **No uses «Desvincular y limpiar» (`Unlink and clear`)**. Si ya las desvinculaste sin limpiar, conserva los objetos locales. Mantén las plantillas ajenas a FortiGate.
6. Selecciona **ZabbixFGT Enterprise SNMP Migration**, comprueba que Standalone no está seleccionada y pulsa **Actualizar**. Es preferible completar los pasos 5 y 6 en un solo guardado. No borres reglas, prototipos ni ítems para forzar la operación.
7. Revisa **Últimos datos** después del descubrimiento y al menos dos lecturas de los contadores. Comprueba CPU, interfaces, `vpn.tunnel.status`, `zfg.vpn.phase`, `vpn.tunnel.in` y `vpn.tunnel.out`. Si hay HA, comprueba las dos reglas de miembros. Para adelantar la lectura usa **Ejecutar ahora** sobre `ha.members.walk` o `vpn.tunnel.walk`. Los ítems `zfg.ha.walk` y `zfg.vpn.walk` ahora dependen de esos maestros. El trapper de firmware es opcional.
8. Compara históricos anteriores y posteriores, estados, macros, alertas, objetos locales, gráficas y pestañas del dashboard. No amplíes la migración si siguen apareciendo errores. Si aparece otra clave en conflicto, conserva el texto del error y la regla propietaria sin datos sensibles.

## Qué cambia y qué se conserva

| Prototipo | Regla que mantiene Migration |
|---|---|
| `ha.firmware[fgHaStatsFirmware.{#SNMPINDEX}]` | `zfg.ha.discovery` |
| `zfg.ha.synced[{#SNMPINDEX}]` | `zfg.ha.discovery` |
| `vpn.tunnel.in[fgVpnTunEntStatus.{#SNMPINDEX}]` | `zfg.vpn.discovery` |
| `vpn.tunnel.out[fgVpnTunEntStatus.{#SNMPINDEX}]` | `zfg.vpn.discovery` |
| Estado de selector IPsec | `vpn.tunnel.discovery` |
| Estado de sincronización de miembro HA | `ha.discovery` |

Zabbix exige que los prototipos que reutilizan una clave local pertenezcan a la misma regla LLD. Deshabilitar un prototipo no libera su clave. La variante de migración también conserva las claves de sensor y VDOM de la plantilla oficial 8.0 y los tipos numéricos compartidos. La memoria de VDOM conserva el sufijo histórico de la clave y lee la columna de memoria 6.

Los objetos sin equivalente siguen siendo locales, incluidos descubrimientos de CPU por núcleo, SoC y puntos de acceso. Conservan su propia configuración y pueden mostrar OID no disponibles. Se incluyen 20 macros de compatibilidad con los valores predeterminados de FortiGate by SNMP 8.0. Las macros personalizadas de la antigua plantilla no se trasladan automáticamente. Define antes del cambio los valores propios como macros del equipo.

La nueva herencia puede modificar intervalos, filtros, nombres, valores de conservación, mapas, preprocesamiento o estados. Los ítems comunes siguen los valores estándar de 31 días para la plantilla oficial y 90 para Advanced, con maestros sin historial. ICMP queda habilitado como en la plantilla oficial. Los trappers opcionales se entregan deshabilitados. Verifica las excepciones de tu instalación y las políticas globales de retención. Los triggers de túnel locales siguen siendo alertas de selectores, independientes de la confirmación de caída IKE del widget.

## Reversión y pruebas

Para volver a las dos plantillas anteriores, desvincula Migration sin limpiar, vuelve a vincular las dos anteriores y guarda. Pueden permanecer objetos locales adicionales y dependencias, así que revisa el resultado antes de retirar el mantenimiento. Para recuperar exactamente la configuración previa utiliza el respaldo verificado. Si ya limpiaste o borraste objetos, importar esta plantilla no restaura su historial.

En Zabbix 8.0.0 con FortiGate by SNMP 8.0-4, Advanced y un simulador SNMP se reprodujo el conflicto del prototipo de firmware al sustituir ambas plantillas por Standalone. Con Migration se probaron el cambio en un guardado, la vinculación tras desvincular sin limpiar y la vuelta a las dos anteriores. En un host de laboratorio los 1056 objetos previos entre ítems, prototipos y reglas conservaron sus identificadores y, cuando correspondía, su tipo de valor y retención. Se verificaron muestras de CPU previas y posteriores. Las tres reglas locales de CPU por núcleo, SoC y AP no tenían OID en el simulador. Los resultados de laboratorio no garantizan la compatibilidad de modificaciones locales.

Para validar la compilación en el repositorio usa `python3 -B scripts/migration.py --check` y `node --test tests/migration.test.cjs`.

## Disparadores de selectores IPsec conservados en el equipo

Enterprise Migration y Standalone incluyen ahora `{$ZFG.VPN.MONITOR}` con valor de texto `1`. Permite evaluar condiciones preexistentes que comparan la macro con 1. No crea nuevos disparadores por selector. Si ya existe en el host con ese valor, no hace falta volver a importarla. Comprueba también las definiciones por contexto.

Para una prueba sin sustituir la plantilla base, importa [VPN Compatibility](../templates/ZabbixFGT-VPN-Compatibility.json) y vincúlala a un único equipo que carezca de la macro. Contiene exclusivamente el valor predeterminado. Puede habilitar alertas preexistentes. Evita combinarla con una base que ya incluya esa macro.

En el prototipo, Discover = No impide el descubrimiento normal de nuevas instancias, salvo excepciones LLD. Revisa las instancias previas y los tiempos de desactivación y eliminación de recursos perdidos. No actives el descubrimiento masivamente para resolver Unknown. Inspecciona el error del disparador, el estado del ítem vpn.tunnel.status del mismo índice y las dos últimas muestras. Una comparación con #2 requiere dos muestras. Un selector en estado 1 tras un 2 indica una transición de fase 2. No confirma por sí mismo que haya caído la fase 1.
