# ZabbixFGT Teams Advanced 1.1.0

Opción 3 para Zabbix 8. Una tarjeta al abrir y otra al recuperar, con el mismo número de evento. Hora dominicana (UTC−4). Sin SharePoint ni hilos. El archivo JSON se importa en Zabbix. No lo importes en Power Automate.

## 1. Preparar sin cambiar la entrega actual

1. En Alertas → Acciones → Acciones de disparador, guarda una copia privada de las condiciones, pasos, medios y destinatarios de apertura y recuperación. Conserva habilitado MS Teams Workflow. Comprueba si alguna operación usa todos los medios antes de añadir otro al mismo usuario.
2. En Alertas → Tipos de medios → Importar, selecciona ZabbixFGT-Teams-Advanced.json. Crea solo el medio nuevo, sin actualizar ni eliminar existentes. Si ya existe ese nombre, detente y revisa su configuración.
3. Abre ZabbixFGT Teams Advanced 1.1.0. Si ya usabas Advanced 1.0, conserva ese medio mientras verificas el nuevo. En **workflow** pega localmente la URL completa del desencadenador de Teams del flujo que ya funciona. Se admite HTTPS de api.powerplatform.com y logic.azure.com con sus subdominios. El envío usa la firma de la URL, sin token OAuth adicional. Mantén **frontend** en OFF o indica la URL base HTTPS de Zabbix con certificado válido para habilitar el botón del incidente. Deja **event_id** en {EVENT.ID}. Guarda y habilita el medio nuevo sin asociarlo todavía a usuarios.
4. La URL es secreta y queda como parámetro de texto visible a administradores autorizados. Protege exportaciones y capturas. Usa un canal autorizado para nombres, IP y datos operativos.

## 2. Probar el flujo antes de asignar destinatarios

En Tipos de medios → Probar, sustituye únicamente en el diálogo temporal **event_id** por **TEST_OPEN**. Envía la prueba. Repite con **TEST_RECOVERY**. Ambas pruebas publican mensajes reales de laboratorio en el canal configurado. Deben verse PRUEBA · ABIERTO y PRUEBA · RESUELTO para FGT-LAB, evento #990001, duración 40 minutos. TEST_UPDATE prueba la actualización opcional. Las pruebas omiten el enlace al incidente.

Un HTTP 202 solo indica aceptación. Si falta una tarjeta, conserva el envío anterior. En Power Automate → Mis flujos → flujo de Teams → Historial de ejecuciones, comprueba el desencadenador y el paso de publicación. El webhook envía type=message y una tarjeta adaptativa 1.2 en attachments[0].content. Si el flujo ya publica ese contenido, no requiere cambios. Si exige otro formato, prueba en una copia con el desencadenador de webhook de Teams y la acción de publicar tarjeta en un chat o canal. Selecciona el equipo y el canal. Para el campo de tarjeta usa la expresión siguiente.

    string(first(triggerBody()?['attachments'])?['content'])

Usa la URL de esa copia en el nuevo medio y repite la prueba. No edites el flujo anterior. Ante 401/403 revisa la autenticación y la URL con el administrador. No desactives la validación TLS.

## 3. Activar una sola ruta

1. En Usuarios → Usuarios → usuario de notificaciones → Medios, agrega el medio nuevo. En Enviar a escribe ZFG-ADV, un identificador que el script ignora. Período 1-7,00:00-24:00. Marca Average, High y Disaster. El destinatario necesita lectura de los equipos. Si otras operaciones usan todos los medios, usa un destinatario dedicado y verifica sus grupos para evitar duplicados.
2. En la acción de disparadores destinada a Teams, selecciona gravedad mayor o igual a Average. Conserva los filtros de equipos. Si comparte otros destinos, no cambies sus condiciones globales. Limita el cambio a la operación de Teams. Para la apertura usa pasos 1–1, el destinatario elegido y solo ZabbixFGT Teams Advanced. Sustituye la operación anterior de Teams sin duplicarla. En operaciones de recuperación indica el mismo destinatario y medio. Deja los mensajes predeterminados. Para recibir actualizaciones añade opcionalmente una operación de actualización, que también puede avisar de cambios distintos al reconocimiento.
3. Realiza el cambio preferiblemente sin incidentes abiertos. Valida un disparador de laboratorio Average o superior y su recuperación en Informes → Registro de acciones y en el canal. Las pruebas del medio no verifican condiciones, acciones ni permisos. El medio usa un intento, sin reintento automático. Vigila los fallos de entrega.

## Alcance y reversión

La categoría y la recomendación se eligen por palabras del nombre del evento. Se reconoce SD-WAN, WAN, VPN, seguridad, SNMP, HA, almacenamiento, CPU, memoria, disponibilidad y recopilación. Los demás eventos aparecen como Infraestructura. La apertura muestra datos operativos si están disponibles. El cierre conserva el título original y calcula la duración. Los mensajes personalizados de la acción no cambian el diseño. Las alertas de Warning o inferiores se omiten en apertura. No se crean disparadores ni se modifican umbrales. Los envíos directos de scripts WAN, disco o FortiAnalyzer quedan fuera del medio.

Para volver, restaura primero las operaciones, condiciones y destinatarios que guardaste, incluida la recuperación. Comprueba el medio anterior. Retira la asociación nueva del usuario y deshabilita Teams Advanced. Si creaste un flujo de prueba, desactiva únicamente esa copia. Los mensajes publicados permanecen en Teams.

Para regenerar y comprobar localmente ejecuta python3 teams/advanced/build.py y node teams/advanced/test.cjs desde la raíz del repositorio. Las pruebas usan una conexión simulada.
