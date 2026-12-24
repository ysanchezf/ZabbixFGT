# ZabbixFGT Enterprise – SNMP Edition 3.1.0

## Vista de flota

En **Todos los firewalls**, las cuatro tarjetas superiores reflejan la selección completa, incluidas las páginas siguientes. Los indicadores de la banda inferior conservan el total de la flota y sirven como filtros. Selecciona una tarjeta para abrir o cerrar su lista de seis filas con desplazamiento.

- **Estado de la selección** muestra las excepciones por prioridad. Abre el diagnóstico de un equipo sin datos.
- **Problemas por equipo** cuenta equipos afectados. Muestra el problema de mayor gravedad de cada uno y abre sus eventos. Un evento compartido puede aparecer en varios equipos.
- **Tráfico WAN** suma las últimas tasas recientes por sentido, incluso si solo hay una de las dos. La cobertura cuenta los enlaces con ambas tasas. Excluye equipos deshabilitados, enlaces administrativamente apagados y bajas previstas. Una lectura ausente figura como raya y un cero válido conserva su valor. Las cifras miden tráfico de interfaces y pueden incluir tráfico entre sedes.
- Filtra por proveedor dentro del desglose WAN. El filtro solo afecta a la lista y al subtotal contiguo. Ordena por entrada, salida o porcentaje máximo de uso, o revisa lecturas incompletas. El uso compara cada sentido con su contrato o, en su defecto, con la velocidad del puerto. Abre el equipo para consultar el histórico por enlace.
- **Mayor uso de CPU o RAM** ordena los equipos por el mayor de los dos porcentajes disponibles.

![Ejemplo con tráfico WAN simulado](enterprise-3.1.png)

## Decidir qué instalar

| Instalación | Combinación por host | Funciones |
|---|---|---|
| Ya recibes los nombres de fase 1 y los estados de fase 2 | Conserva FortiGate by SNMP + ZabbixFGT Advanced y actualiza solo el widget | Corrección de pendientes sin migrar históricos |
| Solo tienes FortiGate by SNMP | Plantilla oficial, con el complemento si necesitas asociación automática | Estados de selectores, red y recursos según la versión y la MIB |
| Host nuevo o piloto aislado | [ZabbixFGT Enterprise SNMP Standalone](../templates/ZabbixFGT-Enterprise-SNMP-Standalone.json) sola | Recursos, IF-MIB, SD-WAN, IPsec, HA, sensores, VDOM, IPS, diagnóstico y dashboard de host |
| Solo FortiGate by HTTP | Plantilla HTTP en modo automático | Recursos, interfaces, sondas, licencias y actualizaciones que exponga la API. Los grupos VPN requieren los ítems correspondientes |
| Fuentes combinadas compatibles | Automático | Reconoce métricas por clave. Valida los duplicados antes de vincular plantillas |
| IKE medido por otra fuente | Automático o IKE + IPsec | Correlación opcional mediante `zfg.ike.status`. Ni el widget ni el JSON obtienen sesiones IKE por sí mismos |

El módulo mantiene el ID `obsernia_fortigate_overview`, el directorio y el namespace existentes. El instalador trabaja en el frontend. No instala plantillas, no escribe en la base de datos y no configura los FortiGate.

## Actualizar en Rocky Linux con Zabbix 8

1. Exporta los dashboards y las plantillas, guarda la configuración del host y verifica el respaldo de la base de datos de Zabbix. Conserva el ZIP de tu versión. En un frontend redundante aplica la misma versión en todos los nodos.
2. Ejecuta en el servidor web el siguiente bloque con Python 3.9 o posterior. Descarga una versión concreta, comprueba la suma antes de usar sudo y guarda el nombre del respaldo que imprime. El modo predeterminado también puede aplicar el ajuste de estilo de LAKA 2.0 si detecta esa instalación.

```bash
cd "$(mktemp -d)" &&
curl -fSL -o repair-rocky-3.1.0.pyz https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/dist/repair-rocky-3.1.0.pyz &&
echo 'dafce32b5d85d1c6ec27155584abeee89b79d5927d3539d38d6f925e753a78b0  repair-rocky-3.1.0.pyz' | sha256sum -c - &&
sudo python3 -I repair-rocky-3.1.0.pyz --enterprise-only &&
sudo python3 -I repair-rocky-3.1.0.pyz validate
```

3. Para instalación limpia usa `sudo python3 -I repair-rocky-3.1.0.pyz install` tras verificar la descarga. También puedes verificar y descomprimir [el ZIP del módulo](../dist/ZabbixFGT-3.1.0.zip) en la carpeta `modules` del frontend. En Rocky suele ser `/usr/share/zabbix/ui/modules`. Evita anidar dos veces el directorio. Con SELinux conserva la política vigente y aplica `restorecon -RF` únicamente al directorio instalado si descomprimes a mano.
4. En **Administración → General → Módulos** explora el directorio y comprueba que el módulo está habilitado. Recarga con Ctrl + F5. En un dashboard de prueba selecciona **ZabbixFGT Enterprise – SNMP Edition**, configura hosts o grupos y guarda los cambios del widget y del dashboard.
5. Para volver atrás desde el mismo directorio, ejecuta `sudo python3 -I repair-rocky-3.1.0.pyz --restore layout-XXXXXXXX` con el nombre real del respaldo de esa ejecución. El respaldo local protege archivos. Para revertir cambios de campos recién guardados conserva también el dashboard anterior.

## Evaluar VPN sin un recolector IKE

| Monitoring mode | Cuando IKE falta o caduca | Cuando IKE es reciente |
|---|---|---|
| Automatic, predeterminado | Evalúa F2 por grupo | Correlaciona IKE y F2 por grupo |
| SNMP Only | Evalúa F2 | Omite IKE, métricas HTTP, ICMP, ruta declarada y firmware HA de trapper |
| IKE + IPsec | Deja pendiente la evaluación estricta y conserva la lectura F2 separada | Exige coherencia y cobertura de F2 para confirmar caídas |

En **Últimos datos** busca `vpn.tunnel.status[fgVpnTunEntStatus.N]` y `zfg.vpn.phase[N]` para el mismo índice. El estado 1 significa selector inactivo y 2 activo. El nombre del padre no mide la sesión IKE. Con F2 completas, la tabla muestra grupos con todas las F2 inactivas sobre grupos medidos. La segunda fracción solo aparece al disponer de IKE y F2 evaluables. Una contradicción se marca por separado. Las asociaciones estáticas admiten 125 minutos por el descarte de valores sin cambios. El límite operativo predeterminado es de 15 minutos.

`zfg.ike.raw` es un receptor pasivo. **Ejecutar ahora** sobre una regla dependiente de ese trapper puede mostrar `wrong master item type`. En SNMP Only deja los trappers opcionales sin usar. No necesitas Sender, SSH ni REST. Para forzar una lectura elige el maestro SNMP `vpn.tunnel.walk`. En la instalación con el complemento anterior también existe un maestro SNMP independiente `zfg.vpn.walk`. En la plantilla nueva este último reutiliza el primero.

Para reemplazar las dos plantillas en el mismo host conservando los prototipos anteriores, sigue la [guía de Migration 3.0.1](migracion-advanced.md). El procedimiento siguiente es para un host nuevo y aislado.

## Piloto de la plantilla independiente

1. Descarga el [JSON](https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/templates/ZabbixFGT-Enterprise-SNMP-Standalone.json) y su [SHA-256](../templates/ZabbixFGT-Enterprise-SNMP-Standalone.json.sha256). Verifica ambos con `sha256sum -c ZabbixFGT-Enterprise-SNMP-Standalone.json.sha256`.
2. En **Recopilación de datos → Plantillas → Importar** selecciona el archivo. Permite crear objetos, incluidas reglas, mapas, gráficos y dashboards. Revisa la vista previa sin eliminar objetos ausentes.
3. Crea un host nuevo con nombre técnico distinto, sin heredar plantillas, con la interfaz SNMP de lectura ya autorizada y el proxy correcto. Utiliza credenciales gestionadas en Zabbix. Evita notificaciones duplicadas durante el piloto con un grupo de prueba excluido de acciones o mantenimiento con recogida. El sondeo paralelo genera carga adicional.
4. Vincula **únicamente** la plantilla independiente. Espera el descubrimiento y dos lecturas posteriores para calcular tasas. Comprueba CPU, RAM y `zfg.lld.count[interfaces]`, `[sdwan]`, `[vpn]`, `[phase1]` y `[ha]` según corresponda. El conteo phase1 representa asociaciones por índice, no túneles únicos. Contrasta las cantidades con la pestaña Diagnóstico y el equipo.
5. Una tabla vacía o un índice inválido provoca error de preprocesamiento en la regla para proteger el inventario previo. Un inventario válido más pequeño aún puede marcar recursos perdidos. Se deshabilitan tras siete días y nunca se borran automáticamente por LLD. Revisa periódicamente objetos retirados. La retención del histórico sigue las políticas de Zabbix. Una función sin configurar puede dejar su regla sin soporte.
6. Si el piloto pasa, cambia los filtros y las referencias del dashboard de forma gradual. Comprueba acciones, permisos, SLA, mapas y notificaciones antes del cambio. Desactiva el host anterior al completar la transición y consérvalo como referencia. La historia queda asociada a sus ítems originales y no se fusiona con el host nuevo. Para volver, desactiva el piloto y reactiva el anterior con sus referencias previas.

**No vincules las dos variantes al mismo host.** Desvincular sin limpiar puede dejar claves locales que colisionan. «Desvincular y limpiar» puede borrar objetos con su historial. Si necesitas mantener exactamente los mismos identificadores, conserva la configuración actual y actualiza solo el widget.

## Operación

- En el editor define el modo, la antigüedad, el período máximo, umbrales y listas CSV de fases 1 e interfaces críticas. El refresco se configura en Zabbix. La paginación admite 25, 50, 100 y 250 equipos. **Vista** guarda tarjetas y columnas en el navegador. **NOC** ordena por criticidad, rota páginas y permite usar pantalla completa. El selector de idioma ofrece ES, EN y PT con cobertura parcial de textos dinámicos.
- En macros de texto del host puedes indicar `{$FGT.VPN.VDOM:"1.7"}` para asignar el índice SNMP 1.7 a un VDOM y `{$FGT.DYNAMIC}` con nombres de fase 1 separados por coma. Revisa estos valores si cambian los índices. Si el nombre se repite en dos VDOM declarados, la lectura IKE sin VDOM queda excluida. Sin metadatos que distingan dos padres homónimos en un host, el agrupamiento por nombre sigue siendo ambiguo. Verifica la asociación y limita el ámbito de monitorización por VDOM cuando sea necesario.
- Usa `{$FGT.WAN}`, `{$FGT.EXCLUDE}` y los [umbrales por enlace](../README.md#configurar-enlaces-y-soporte). Un enlace con buena puntuación puede estar en reserva. La política activa requiere evidencia explícita. La etiqueta WAN de descubrimiento usa texto. El widget añade miembros de SD-WAN y macros del host.
- Las macros `{$ZFG.CPU.HIGH}`, `{$ZFG.RAM.HIGH}` y `{$ZFG.LOSS.HIGH}` gobiernan triggers de la plantilla. Ajusta los umbrales visuales en consonancia. El widget usa problemas de Zabbix y no envía alertas.
- Abre gráficas bajo demanda hasta 90 días según retención. Los informes calculan disponibilidad observada, cobertura y proyecciones de capacidad cuando hay datos suficientes. Las exportaciones permanecen en el navegador. La flota exporta el conjunto filtrado, las VPN los grupos visibles completos y los eventos la página visible. Protege los archivos como datos de inventario.

## Checklist de producción

- [ ] Verificar hashes, respaldo, permisos, versión y visibilidad con un usuario de lectura limitada.
- [ ] Guardar el modo y reabrir el dashboard. Comparar marcas de tiempo, F2, IKE, WAN y miembros HA con una muestra conocida.
- [ ] Verificar puertos administrativamente apagados, exclusiones, VDOM y límites de tráfico.
- [ ] Revisar errores de preprocesamiento, cola, carga del proxy y retención. No reactivar ítems perdidos en masa.
- [ ] Probar filtros, JSON/CSV, modo kiosco, alarmas, mantenimiento y reversión en un piloto.
- [ ] Evitar duplicación de acciones. Conservar histórico y respaldos al ampliar el despliegue.
