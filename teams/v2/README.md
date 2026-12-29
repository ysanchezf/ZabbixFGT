# Teams Advanced · Diseño móvil 2.0.0

Actualización del medio 107 llamado ZabbixFGT Teams Advanced 1.1.0 en Zabbix 8.0. El nombre visible seguirá en 1.1.0. La primera línea del script y el comando estado identifican el diseño activo. No importes un segundo medio.

## Instalar desde Rocky Linux

Descarga teams2.pyz en /root desde una revisión verificada y comprueba su SHA-256 antes de utilizarlo. Como root, en SSH, ejecuta cada comando por separado según la operación deseada.

| Operación | Comando |
|---|---|
| Consultar sin cambios | `python3 -I /root/teams2.pyz estado` |
| Respaldar y aplicar | `python3 -I /root/teams2.pyz instalar` |
| Restaurar 1.1.0 | `python3 -I /root/teams2.pyz volver` |

El programa usa la API por 127.0.0.1 o la URL HTTPS final con certificado válido. Si el sitio redirige, introduce la URL final de api_jsonrpc.php. Se requiere una cuenta Super admin de Zabbix con acceso a mediatype.get y mediatype.update. Puedes usar un token temporal de esa cuenta pulsando Enter al solicitar el usuario. El programa solicita la credencial sin mostrarla, no la escribe en disco y no solicita la URL del flujo. Revoca el token temporal al terminar.

El único campo actualizado es script. Antes de instalar se comprueba que el contenido corresponde al original 1.1.0. El respaldo local exacto queda en /root/zfg-teams-107-original.js con permisos privados. No se sobrescribe. Si se detecta otro ID, otro nombre, un código personalizado o una copia corrupta se detiene la operación. Si la sesión se interrumpe, consulta estado al reconectar. El cambio afecta las siguientes notificaciones del medio tras la sincronización de configuración. No modifica mensajes publicados ni crea alertas.

## Prueba en Teams

En Alerts → Media types → ZabbixFGT Teams Advanced 1.1.0 → Test, cambia event_id solo dentro de la ventana de prueba. Cada prueba manual envía una tarjeta al canal configurado.

| Escenario | event_id |
|---|---|
| SD-WAN por pérdida, cierre y reconocimiento | TEST_OPEN, TEST_RECOVERY, TEST_UPDATE |
| Puerto físico y sonda | TEST_WAN, TEST_PROBE |
| Caída VPN confirmada y fase 2 inactiva | TEST_VPN, TEST_PHASE2 |
| Recursos | TEST_CPU, TEST_MEMORY, TEST_DISK |
| Clúster, SNMP, conectividad e inventario | TEST_HA, TEST_SNMP, TEST_OFFLINE, TEST_DATA |
| Seguridad | TEST_IPS, TEST_WAF, TEST_ANOMALY |
| Otro incidente | TEST_GENERIC |

Para los escenarios individuales se puede añadir _RECOVERY o _UPDATE, por ejemplo TEST_VPN_RECOVERY. En el medio permanente conserva {EVENT.ID}. TEST_UPDATE no activa operaciones de actualización en las acciones.

## Alcance

Usa los parámetros del medio 1.1.0. Respeta Average, High y Disaster y los enlaces HTTPS ya configurados. Todos los disparadores dirigidos a este medio reciben una tarjeta. Los eventos sin clasificación usan una ficha general. El color y el tamaño finales dependen del cliente Teams. Los datos técnicos salen del nombre del evento y de los datos operativos disponibles. Las fichas de seguridad pueden interpretar pares como attack=Firma | srcip=192.0.2.1 | srccountry=DO | dstip=203.0.113.1 | action=dropped. No se solicitan datos adicionales a los equipos. Los envíos directos de scripts de respaldo WAN, espacio de disco o amenazas no usan el medio 107. No cambia su formato.

Para comprobar la implementación sin mensajes reales ejecuta node test.cjs y python3 -B test_upgrade.py desde esta carpeta. Para regenerar el paquete usa python3 build.py.
