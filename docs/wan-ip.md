# IPv4 y comentarios WAN · Zabbix 8.0

Versiones Enterprise SNMP 3.5.0, SOC + NOC 1.8.0 y Teams Advanced 1.1.0. Se conserva el umbral >30 %, la lógica de recuperación, los UUID anteriores y la agrupación WAN. No se añade columna de proveedor.

## Instalación

1. Exporta y guarda en privado la plantilla actual y las operaciones de Teams. Si hay personalizaciones, revisa las diferencias antes de importar. El cambio afectará a todos los equipos vinculados. Prueba primero en un entorno de ensayo si está disponible.
2. En Recopilación de datos → Plantillas importa **solo** la variante que ya está vinculada, [Standalone](../templates/ZabbixFGT-Enterprise-SNMP-Standalone.json) o [Migration](../templates/ZabbixFGT-Enterprise-SNMP-Migration.json). Crear nuevos y actualizar existentes. Deja desmarcado eliminar ausentes. No desvincules, no hagas limpieza y no combines variantes. Comprueba la versión del proveedor 3.5.0, la versión superior del formato seguirá siendo 8.0.
3. Espera la siguiente ejecución del descubrimiento de interfaces y SD-WAN (puede tardar 15 minutos) y después el sondeo de direcciones (5 minutos). En los ítems del equipo puedes ejecutar ahora zfg.wan.address.walk tras crearse los prototipos. En Últimos datos busca WAN · e inspecciona última IPv4 observada y comentario. Compara una interfaz con FortiGate → Network → Interfaces. La IP puede ser privada o distinta de la IP pública tras NAT.
4. Como root en Rocky ejecuta el [actualizador](../scripts/update-socnoc-1.8.0.sh) con bash. Comprueba su SHA-256 antes de ejecutarlo. Este descarga el ZIP, comprueba su huella, respalda el módulo anterior en /root/socnoc.*/anterior y recarga PHP-FPM. Requiere un módulo instalado. En Administración → General → Módulos escanea el directorio y actualiza el navegador con Ctrl+Shift+R. Abre Enlaces WAN y selecciona un equipo. El buscador filtra los equipos por IP de gestión, localidad, nombre, enlace, IP WAN o comentario.
5. Importa [Teams Advanced 1.1.0](../teams/advanced/ZabbixFGT-Teams-Advanced.json) como medio nuevo. Sigue la [guía de Teams](../teams/advanced/README.md). Guarda la URL solo en el nuevo medio. No desactives la ruta anterior hasta comprobar TEST_OPEN y TEST_RECOVERY. Cambia el medio del destinatario y de las operaciones de apertura y recuperación, evitando envíos dobles. Verifica después un evento de laboratorio real. La prueba del medio usa datos ficticios y no comprueba SNMP.

## Lecturas y comentarios

El walk independiente relaciona ipAdEntIfIndex (1.3.6.1.2.1.4.20.1.2, IPv4 en el sufijo del OID) con ifName, ifAlias e ifDescr. Acepta varias IPv4 por puerto. Una sonda puede correlacionarse por el nombre exacto o un alias inequívoco. No usa el índice de sonda como si fuera ifIndex. Si el equipo restringe IP-MIB, si el nombre no coincide o si no existe IPv4, comprueba la vista SNMPv3 y el VDOM. La ausencia de IP no genera una alerta. Con el mismo ítem se conserva la última muestra mientras Zabbix disponga del histórico. Se muestra la fecha de observación en hora dominicana, incluso si el puerto está caído.

El alias se conserva en la etiqueta de la interfaz. Se usa ifDescr como descripción si es diferente del nombre y del alias. FortiOS puede no exportar el campo Comments por estos OID. Para sustituir o completar el texto en un equipo, en sus macros crea **`{$ZFG.WAN.COMMENT:"wan1"}`** con el nombre exacto de interfaz y un valor como **Fibra · Circuito 123**. Si la sonda publica un alias en lugar del nombre, define también ese contexto para la tarjeta SD-WAN. El valor predeterminado **-** permite el modo automático. No pongas secretos. Los comentarios aparecerán en los eventos, el canal y el dashboard.

Los eventos nuevos WAN DOWN, Sonda SD-WAN DOWN e ISP DOWN incluyen una instantánea de la última IPv4 y la nota al abrirse. El nombre del evento original se mantiene en la recuperación. El dashboard se actualiza con los sondeos siguientes. Los incidentes abiertos antes de actualizar y los scripts de envío directo que no pasan por Teams Advanced quedan fuera de este cambio.

## Volver atrás

Restaura el medio y las operaciones anteriores. Para el módulo, usa el directorio anterior que imprimió el instalador y restaura su contenido en la ruta original del módulo, aplica restorecon -RF a esa ruta y recarga php-fpm. Reimporta tu exportación previa con actualizar existentes. Si dejas desmarcado eliminar ausentes, deshabilita zfg.wan.address.walk y los nuevos prototipos zfg.wan.ip y zfg.wan.note para detener la recopilación adicional. No elimines otros objetos ni el historial.
