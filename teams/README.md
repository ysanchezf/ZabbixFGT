# ZabbixFGT · Teams B · Un hilo por incidente

Piloto reversible para Zabbix 8 y un canal estándar de Teams con diseño de publicaciones. No requiere cambiar plantillas, instalar software en Rocky ni tocar el flujo existente. Se configura un flujo manualmente en Power Automate. El JSON de este directorio se importa solo en Zabbix.

## 0. Preparación y reversión

- Llama **A** al medio y al flujo actuales. Conserva ambos y registra las condiciones, operaciones, destinatarios y estado original de cada acción. Guarda capturas privadas sin secretos. Evita exportar credenciales en archivos sin cifrar.
- Crea el canal estándar **Zabbix-Piloto** en un equipo de prueba con miembros autorizados. Verifica que la aplicación Workflows esté permitida. Usa una conexión con permisos para publicar, responder y editar sus propias tarjetas. Agrega un copropietario autorizado. No uses un canal privado para esta prueba.
- Crea un flujo y una lista **exclusivos** del piloto. Para producción usa otro flujo y otra lista vacía. No cambies el canal de un flujo que ya tiene IDs guardados.
- Para abortar el piloto, deshabilita primero la acción B, luego el medio B. Comprueba las ejecuciones pendientes y apaga solo el flujo B. A permanece intacto. En caso de publicaciones no autorizadas apaga inmediatamente el flujo y revoca su URL. El apartado 6 explica cómo volver después del cambio de producción.

## 1. SharePoint

En el sitio del equipo de prueba abre Contenido del sitio → Nuevo → Lista en blanco. Nombre **ZFGThreadsPilot**. Usa estos nombres internos, sin espacios, desde la creación.

| Campo | Tipo y configuración | Ejemplo |
|---|---|---|
| Title | Título predeterminado, texto corto, obligatorio, exigir valores únicos | ZFG1-990001 |
| RootId | Una línea de texto, obligatorio | ID de mensaje de Teams |
| Handled | Varias líneas de texto sin formato, sin anexar cambios | &#124;OPEN&#124;UPDATE-1798569300&#124; |
| Phase | Una línea de texto | OPEN |

Usa texto para RootId, nunca un campo numérico. La lista no necesita IP, comentarios ni la URL del flujo. Limita su acceso a los responsables y a la conexión del flujo. Conserva los eventos abiertos. Archiva los cerrados según tu política una vez que no se esperen reenvíos.

## 2. Crear el flujo en Power Automate

En [Power Automate](https://make.powerautomate.com/) elige el entorno correcto → Crear → Flujo de nube automatizado. Selecciona **When a Teams webhook request is received** de Microsoft Teams. No uses la plantilla que publica automáticamente cada tarjeta. Si ya existe ese paso automático en la copia B, quítalo para evitar duplicados.

1. Nombre **ZFG B Piloto**. El emisor de este ejemplo no obtiene tokens OAuth. Elige **Anyone / Cualquiera** únicamente si está permitido por tu organización. Cualquiera con la URL puede enviar contenido al canal a través de este flujo. Trátala como contraseña. Si la organización exige autenticación de tenant, detén este método. No desactives la política.
2. En Configuración del disparador activa Control de simultaneidad con grado **1**. Serializa las consultas y las publicaciones del piloto. Si las llegadas superan su cola pueden perderse solicitudes. Revisa la carga antes de ampliar.
3. Usa los nombres de acción que se indican, sin espacios. Renombra cada acción antes de referenciarla. Pega cada expresión en **fx** sin prefijo @. Los títulos pueden variar según el idioma. No selecciones directamente el contenido dinámico de attachments, para evitar un Apply to each automático.
4. Crea cuatro acciones **Operaciones de datos → Redactar / Compose**, en este orden.

**RawCard**
```
first(triggerBody()?['attachments'])?['content']
```

**Meta**
```
outputs('RawCard')?['zfg']
```

**Card**
```
removeProperty(outputs('RawCard'), 'zfg')
```

**Key**
```
concat('ZFG1-',string(int(last(split(outputs('Meta')?['key'],'-')))))
```

El campo zfg es privado del flujo. Se quita antes de publicar. Si al probar Meta resulta vacío, revisa que el disparador conserve la propiedad content.zfg y que estés usando el medio B. No continúes con IDs vacíos.

5. Agrega una **Condición**. Compara la expresión con el booleano true de fx. Si es falso, **Terminar / Failed**. Los pasos siguientes se hacen en la rama verdadera o después de la condición si la rama falsa termina el flujo.

```
and(equals(outputs('Key'),outputs('Meta')?['key']),contains(createArray('OPEN','UPDATE','E15','E30','E60','RECOVERY'),outputs('Meta')?['mode']),not(empty(outputs('Meta')?['token'])))
```

6. Agrega **SharePoint → Obtener elementos / Get items** con nombre **Find**, el sitio y la lista del paso 1. Máximo de elementos 1. En Consulta de filtro pega como expresión completa lo siguiente.

```
concat('Title eq ''',outputs('Key'),'''')
```

7. Condición **¿Sin fila?**, comparar con true.

```
empty(body('Find')?['value'])
```

### Rama Sí · Sin fila

- Segunda condición `equals(outputs('Meta')?['mode'],'OPEN')` igual a true. Si es falso, termina como Failed con mensaje «Evento sin apertura, revisar historial». No genera un hilo nuevo para un cierre huérfano.
- Si es verdadero, usa **Teams → Post card in a chat or channel** con nombre **PostRoot**. Publicar como **Flow bot**, en **Channel**, equipo y canal piloto. Tarjeta adaptable en fx:
```
string(outputs('Card'))
```
- Usa **SharePoint → Crear elemento** en la misma lista. Rellena Title con `outputs('Key')`, RootId con `body('PostRoot')?['id']`, Handled con el texto literal `|OPEN|` y Phase con el texto literal `OPEN`. El ID del mensaje debe ser distinto del ID de elemento SharePoint.
- Aquí acaba esta rama. No publiques una segunda tarjeta de apertura.

### Rama No · Ya existe

Agrega **Compose** llamado **Row**.

```
first(body('Find')?['value'])
```

Agrega una condición **¿Ignorar?** con esta expresión igual a true.

```
or(equals(outputs('Row')?['Phase'],'RECOVERY'),equals(outputs('Meta')?['mode'],'OPEN'),contains(coalesce(outputs('Row')?['Handled'],''),concat('|',outputs('Meta')?['token'],'|')))
```

Si es verdadero, termina como Succeeded sin publicar nada. Si es falso, ejecuta en orden estas acciones con la misma conexión, bot, equipo y canal de PostRoot.

1. **Update an adaptive card in a chat or channel**. En Message ID coloca `outputs('Row')?['RootId']`. Deja Parent message ID vacío porque se actualiza la publicación principal. En Adaptive Card usa `string(outputs('Card'))`.
2. **Reply with an adaptive card in a channel**. En el ID del mensaje al que respondes coloca `outputs('Row')?['RootId']`. Tarjeta de respuesta en fx:
```
string(outputs('Meta')?['reply'])
```
3. **SharePoint → Actualizar elemento**. ID de elemento `outputs('Row')?['ID']`, Title `outputs('Key')`, RootId `outputs('Row')?['RootId']`, Phase `outputs('Meta')?['mode']`. Para Handled usa:
```
concat(coalesce(outputs('Row')?['Handled'],'|'),outputs('Meta')?['token'],'|')
```

En PostRoot y Reply configura la política de reintento en Ninguna si está disponible. Guarda el flujo. Si tu diseñador exige objeto JSON en lugar de texto en el campo de tarjeta, usa las mismas expresiones sin string(). Copia la URL del disparador directamente al parámetro workflow de Zabbix. Nunca la pongas en un chat o en el repositorio.

**Límites**. La correlación por evento y la lista de tokens reducen duplicados, pero Teams y SharePoint no forman una sola transacción. Si la publicación se creó y la escritura en la lista falló, recupera el ID de PostRoot del historial y completa la fila antes de reintentar. Si la respuesta ya salió, registra su token antes de repetir. Dos actualizaciones en el mismo segundo se consideran una sola. Una recuperación cierra el hilo y se ignoran entregas posteriores para ese ID. Un nuevo evento de Zabbix abre otro hilo. El formato propuesto mantiene la última situación en la cabecera y el historial de cambios en las respuestas. No garantiza una alerta emergente en cada teléfono.

## 3. Importar el medio B en Zabbix

1. Alertas → Tipos de medios → Importar → [teams-b.json](teams-b.json). Crear nuevos, sin actualizar existentes ni eliminar ausentes. El medio **ZabbixFGT Teams B - Hilos** se importa deshabilitado. No sobrescribas MS Teams Workflow.
2. Abre el medio y modifica solo **workflow** con la URL completa del disparador B y **frontend** con la URL HTTPS interna accesible desde el teléfono, por ejemplo `https://zabbix.example.org/zabbix`. Deja **OFF** si solo tienes HTTP. No compartas la exportación después de introducir la URL. El campo del medio es visible para administradores autorizados y puede aparecer en exportaciones y respaldos.
3. Mantén las plantillas de mensajes predeterminadas del medio. El asunto controla el estado, debe ser exactamente OPEN, UPDATE, RECOVERY, E15, E30 o E60. La clave usa EVENT.ID del problema original, jamás EVENT.RECOVERY.ID. El comentario libre está excluido. Si lo autoriza tu política, añade ` · {EVENT.UPDATE.MESSAGE}` al cuerpo de UPDATE. Revisa que el usuario de notificación tenga la zona America/Santo_Domingo.
4. Habilita el medio B, aún sin destinatarios. Usa **Probar** de la fila del medio. En la ventana de prueba sustituye las macros por estos datos ficticios. No cambies las macros permanentes. La prueba envía mensajes reales al canal piloto.

| Parámetro | Valor de prueba |
|---|---|
| mode | OPEN |
| event_id | 990001 |
| trigger_id | 101 |
| title | WAN1 sin conectividad |
| host | FGT-LAB |
| ip | 192.0.2.15 |
| severity | 4 |
| detail | Pérdida de paquetes del 100 % |
| start_date / start_time | 2026.12.29 / 14:32:00 |
| updated | 1798569300 |
| message | Operador de prueba · Incidente reconocido |
| age | 30m |
| end_date / end_time | 2026.12.29 / 15:12:00 |
| duration | 40m |
| frontend | OFF |

Usa los mismos valores y event_id en cada prueba. Comprueba en Power Automate que cada ejecución termine antes de la siguiente.

| Envío | Resultado esperado en Teams |
|---|---|
| OPEN | Una tarjeta principal y una fila en SharePoint |
| UPDATE | Cabecera azul y primera respuesta |
| E30 | Cabecera de escalamiento y segunda respuesta |
| RECOVERY | Cabecera verde, duración y tercera respuesta |
| RECOVERY repetida | Sin cambios ni respuestas adicionales |

Para repetir desde cero usa otro ID. El código de éxito del webhook solo demuestra recepción por el flujo. Comprueba en el historial que PostRoot devuelve id, que se actualiza la misma tarjeta y que las respuestas permanecen en su hilo. Si el bot no puede editar el mensaje o pierde metadatos, detén la prueba y mantén A.

## 4. Acción Zabbix limitada al piloto

1. Crea un grupo de usuarios piloto con lectura únicamente de un grupo de hosts de prueba y un usuario de notificaciones B con el mínimo acceso. Añade solo el medio **ZabbixFGT Teams B - Hilos**, enviar a `ZFG-B` (identificador sin secreto), siempre activo, Average, High y Disaster. No añadas este medio al usuario de A. Revisa acciones globales que envíen a grupos amplios por todos los medios.
2. En Alertas → Acciones → Acciones de disparador crea **ZFG B Piloto**, inicialmente deshabilitada. Configura las condiciones con AND. Host igual al equipo de laboratorio Y gravedad mayor o igual que Average. Usa un host aislado excluido de las acciones de producción. Evita generar fallos reales en equipos productivos.
3. En Operaciones, duración predeterminada del paso **15m**. Añade una operación de **Enviar mensaje** por fila, solo al usuario B y solo al medio B. Usa el mismo número en Desde y Hasta para evitar repeticiones indefinidas.

| Pasos | Asunto | Mensaje |
|---|---|---|
| 1–1 | Predeterminado OPEN | Deja mensaje personalizado desmarcado |
| 2–2 | E15 | Personalizado, cuerpo {EVENT.NAME} |
| 3–3 | E30 | Personalizado, cuerpo {EVENT.NAME} |
| 5–5 | E60 | Personalizado, cuerpo {EVENT.NAME} |

4. En Operaciones de recuperación añade **Enviar mensaje** al mismo usuario y medio, predeterminado RECOVERY. En Operaciones de actualización haz lo mismo con UPDATE. No uses Notificar a todos los implicados. Para escalamiento solo sin reconocimiento, añade condición «Evento reconocido = No» en cada recordatorio. De forma predeterminada continúan mientras quede abierto. Las pausas por mantenimiento o supresión pueden desplazar horarios.
5. Habilita la acción B únicamente tras pasar las pruebas del medio. Genera una incidencia de prueba controlada y su recuperación en laboratorio. Verifica Alertas → registro de acciones o Informes → Registro de acciones según la interfaz, historial del flujo, fila SharePoint y canal. Una prueba manual del medio no comprueba las macros de la acción.

## 5. Paso a producción

Usa otro flujo B, otra lista y el canal final. Cambia solo workflow del medio B después de cerrar las pruebas y desactivar la acción piloto. Si conservas el piloto activo, crea un medio independiente con otro nombre para producción. Verifica que las alertas directas de zabbixfgt-wan, zfg-threat-alerts y zfg-faz-disk siguen sus rutas propias. Las tarjetas B solo reciben eventos de disparador. No convierten notificaciones directas, no infieren el ISP alternativo ni leen direcciones de ataques de FortiAnalyzer por su cuenta.

Programa el cambio sin incidentes abiertos del alcance migrado. Con B ya probado, habilita una acción B para ese alcance y retira únicamente el envío A solapado. Si A está incluida en una acción con otros destinatarios, conserva las otras operaciones y documenta lo modificado. No deshabilites el flujo A si lo usan otros servicios. Comprueba un ciclo completo antes de ampliar. Para supervisión de disco fuera de Zabbix mantén el canal independiente actual.

## 6. Volver a A

1. Si puedes, espera a cerrar los eventos de B. Si hay una avería, prioriza restablecer A de inmediato y registra los IDs abiertos para seguimiento manual.
2. Restablece exactamente el alcance y las operaciones de envío anteriores de A, y deshabilita la acción B. Comprueba la recepción de A con una prueba autorizada. Las acciones no reproducen automáticamente incidentes ya abiertos y puede haber duplicados durante el solapamiento.
3. Deshabilita solo el medio B. Comprueba si quedan ejecuciones del flujo B y apágalo. Al apagarlo no se cancelan necesariamente ejecuciones en curso. Revisa los hilos sin cierre y ciérralos manualmente si corresponde.
4. Conserva la lista para auditoría según la política interna. Si decides retirar B, elimina sus referencias antes que el medio y revoca la URL del flujo específico. No borres datos de A. La reversión no elimina mensajes ya publicados ni revoca notificaciones enviadas.

## Referencias

- [Conector de Microsoft Teams](https://learn.microsoft.com/en-us/connectors/teams/) y [conector SharePoint](https://learn.microsoft.com/en-us/connectors/sharepointonline/)
- [Macros de Zabbix 8](https://www.zabbix.com/documentation/8.0/en/manual/appendix/macros/supported_by_location) y [webhooks](https://www.zabbix.com/documentation/8.0/en/manual/config/notifications/media/webhook)

Desarrollo local con `python3 teams/build.py` y `node teams/test.cjs`. Las pruebas locales no usan tokens ni envían mensajes.
