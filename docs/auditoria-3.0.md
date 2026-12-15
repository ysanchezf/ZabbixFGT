# Auditoría técnica de ZabbixFGT Enterprise 3.0.0

Base revisada en [ysanchezf/ZabbixFGT, main, 2.2.2](https://github.com/ysanchezf/ZabbixFGT/tree/9927659c167a314e18f48d26a084ceddcba01e78). Revisión de código del controlador, servicios, configuración, vistas PHP, JS, CSS, manifiesto, empaquetado, instalación, pruebas y flujo de publicación. Se contrastaron las exportaciones de Advanced y FortiGate by SNMP con las plantillas SNMP y HTTP de Zabbix 8. Las muestras privadas no forman parte del repositorio.

## Matriz de hallazgos y comparación

| Prioridad | Archivo | Causa y comportamiento en 2.2.2 | Impacto | Medida propuesta | Cambio en 3.0.0 y validación |
|---|---|---|---|---|---|
| Crítica | `fortigate-vpn.js`, `WidgetForm.php` | Evaluación completa supeditada a IKE | La flota SNMP quedaba pendiente | Diferenciar evidencia de fase 2 e IKE | Tres modos persistentes. Pruebas sin IKE, contradictorias y 51 grupos |
| Alta | `fortigate-fleet.js`, `class.widget.js` | Una única fracción no expresaba el alcance de la medición | Interpretación incorrecta de selectores | Dos denominadores y fuentes visibles | F2 35/51 e IKE 3/51 en prueba sintética. Sin IKE quedan cero pendientes con F2 completas |
| Alta | `SiteConfig.php`, `fortigate-reports.js` | Agrupación por nombre de fase en el equipo | Homónimos en distintos VDOM | Identificar el dominio por índice | Macro de host y rechazo de IKE ambiguo. Prueba con dos VDOM. Requiere declarar el dominio |
| Alta | `templates`, `scripts/standalone.py` | Advanced era un complemento. Se observaron recursos deshabilitados por LLD con maestros habilitados | Pérdida de visibilidad de red | Reglas propias, validación de lotes y retención | Importación y reimportación reales. Prueba de filas vacías, inválidas y duplicadas. Causa original de la pérdida aún sin confirmar |
| Alta | `class.widget.js`, `fortigate-snmp.js` | El estado administrativo solo se anotaba en el detalle | Falsos incidentes WAN | Excluir bajas administrativas de indicadores | 100 puertos de laboratorio, 72 UP, 25 DOWN y 3 Admin DOWN |
| Alta | `fortigate-operations.js`, `fortigate-enterprise.js` | Se usaba la primera referencia disponible al primario | Rol HA incorrecto en caso de conflicto | Exigir referencia coherente y serie conocida | Sin rol ante conflicto. Comprobación de checksum y pruebas con referencias distintas |
| Alta | `actions/WidgetView.php` | Metadatos repetidos, lotes pequeños en resumen | Coste de flota | Compactar y agrupar | Tuplas para resúmenes de más de 10 equipos. Hasta 16 hosts y 1000 ítems por lote. Detalle limitado a 500. Medición abajo |
| Media | `fortigate-fleet.js`, `fortigate-snmp.js` | Redibujado completo al filtrar y sin páginas en vista normal | Coste de DOM | Reaplicar filtros sobre filas de la misma lectura | Paginación, búsqueda y filtros. Chromium hasta 250 hosts |
| Media | `fortigate-monitor.js`, `fortigate-metrics.js` | Maestro habilitado no demuestra recepción. Algunas métricas antiguas podían seguir visibles | Lecturas engañosas | Separar estado y frescura | Diagnóstico de contador, lecturas antiguas, errores y trapper opcional. Pruebas PHP y JS |
| Media | `fortigate-export.js` | Exportaciones anteriores sin JSON | Reutilización limitada | Exportar filas filtradas | JSON con columnas y filas, CSV protegido, Excel y vista imprimible. Descargas probadas en Chromium |
| Media | `fortigate-charts.js`, `WidgetView.php` | Mensajes y selección de fuentes requerían límites más explícitos | Riesgo de contenido no escapado o ajeno al modo | Escapar mensajes y filtrar antes de pedir valores | Control del origen, claves del informe y etiquetas escapadas. Pruebas con datos no confiables y permisos simulados |
| Baja | `fortigate-i18n.js`, `monitor.css` | Faltaban textos específicos y resumen visible en NOC | Lectura difícil | Etiquetas y navegación | NOC con indicadores, foco y textos adicionales. Traducciones parciales |

## Plantilla y OID

La plantilla independiente se genera con la biblioteca estándar de Python. Reutiliza definiciones del complemento al compilar. En Zabbix se importa un único JSON con 50 ítems, 8 reglas LLD, 44 prototipos, 9 mapas de valores, 9 triggers, 4 prototipos de trigger, una gráfica general, tres prototipos de gráfica y un dashboard. Los identificadores se derivan del tipo y la clave para que una nueva compilación conserve la identidad.

| MIB o prefijo | Uso comprobado |
|---|---|
| IF-MIB `1.3.6.1.2.1.2.2.1` y `1.3.6.1.2.1.31.1.1.1` | Estado, administración, errores, descartes, ifName, alias, velocidad y contadores HC. Octetos por segundo multiplicados por ocho |
| FortiGate `1.3.6.1.4.1.12356.101` | CPU y RAM en `4.1.3.0` y `4.1.4.0`. Sensores en `4.3.2.1`. SD-WAN en `4.9.2.1` |
| IPsec `12.2.2.1` bajo FortiGate | Columnas 2 y 3 de fases, 4 de extremo, 18 y 19 de tráfico y 20 de estado. Se comparte el recorrido. El contador `12.1.1.0` es independiente |
| HA `13.2.1.1` bajo FortiGate | Serie 2, sincronización 12, fecha 13, checksum 15 y referencia al primario 16. Los campos disponibles dependen del modelo |
| VDOM `3.2.1.1` e IPS `9.2.1.1` | Recursos por dominio y tasas de eventos. Los escalares IPS y SSL de índice 1 no representan necesariamente todos los VDOM |

Es una alternativa enfocada en las métricas del widget. No reproduce todas las reglas, triggers, mapas y dashboards oficiales. En particular, conserva la plantilla oficial si dependes de descubrimientos de AP, CPU por núcleo, alertas específicas o personalizaciones sin equivalente. Importar el JSON no repara las reglas anteriores. Consulta la [matriz de fuentes y migración](enterprise.md).

## Rendimiento medido

Prueba del controlador y la serialización JSON en PHP CLI con API simulada en memoria. Cada host tiene una CPU, 20 interfaces y 20 selectores, con 161 ítems en total. Se ejecutaron cinco procesos por tamaño y versión y se tomó la ejecución central ordenada por tiempo. Memoria máxima del asignador de PHP en MiB. Bytes JSON sin comprimir. Las consultas son invocaciones de API simuladas, no consultas SQL.

| Hosts | ms antes → después | MiB antes → después | Llamadas antes → después | Bytes antes → después |
|---:|---:|---:|---:|---:|
| 5 | 1,67 → 1,25 | 2 → 2 | 8 → 7 | 139534 → 139601 |
| 25 | 8,80 → 4,98 | 4 → 4 | 18 → 12 | 699534 → 403361 |
| 100 | 30,29 → 19,83 | 14 → 10 | 54 → 31 | 2804734 → 1578625 |
| 250 | 51,39 → 47,58 | 30 → 20 | 129 → 68 | 7063234 → 3953425 |

Para repetir, ejecuta `php -d memory_limit=512M /ruta/a/3.0.0/tests/benchmark.php 250` desde la raíz del código de cada versión. Cambia el tamaño entre 5, 25, 100 y 250. La prueba rechaza la pérdida de filas. No incluye latencia SNMP, proxy, SQL, red ni dibujo de pantalla. Para cinco hosts el JSON crece 67 bytes. La paginación limita el DOM y la transferencia aún escala con el total de recursos. Los reintentos por host se reservan para lotes fallidos. La caché del cliente se limita al ciclo de refresco.

## Seguridad

- El widget consulta la API interna con la sesión actual, filtra por host y grupos y vuelve a comprobar los ítems solicitados. Las consultas de histórico admiten hasta 12 series y validan claves, tipos, períodos e identificadores. El código de lectura no introduce acciones remotas ni un endpoint de escritura.
- La configuración de host usa macros de texto admitidas. Se omiten respuestas crudas, trappers de entrada y mensajes completos de la API. El diagnóstico clasifica errores y la vista escapa datos de inventario. No se distribuyen secretos ni telemetría. La consulta de actualizaciones del CLI es opcional y se dirige a GitHub.
- Las exportaciones pueden contener nombres, direcciones, series y eventos autorizados. CSV protege prefijos de fórmulas. Las preferencias locales del navegador no son un control de acceso. El instalador comprueba rutas, versión e integridad y mantiene un respaldo local. SHA-256 verifica integridad y no sustituye una firma de autor.
- No se realizó una auditoría de intrusión ni se certificó la seguridad de Zabbix o FortiOS. Revisa roles reales, acceso a informes, perfiles compartidos y permisos locales antes de desplegar.

## Evidencia y límites

- `sh scripts/check.sh` validó sintaxis PHP y JS, servicios con API simulada, 34 pruebas Node, compilación determinista de plantilla, paquetes, observaciones y mantenimiento. Se ejecutaron instalación limpia, actualización incluida 2.2.2, reversión y validación de archivos en rutas temporales.
- `python3 tests/browser.py` comprobó Chromium, respuestas simuladas, redimensionado, filtros, eventos, cambios de idioma, descargas, errores, histórico, NOC y paginación hasta 250 hosts. La prueba de volumen en PHP alcanzó 5000 interfaces y 5000 selectores. Son pruebas separadas.
- Se analizaron las dos exportaciones YAML facilitadas, las referencias SNMP y HTTP y el workflow. El normalizador JS de interfaces conservó 100 registros por muestra en tres recorridos proporcionados. La validación estricta `C80ImportValidator` aceptó el JSON.
- En un entorno aislado con Zabbix Server y frontend 8.0.0, PostgreSQL y un simulador SNMP se importó dos veces la plantilla definitiva, se vinculó sola y se habilitó el módulo. El dashboard SNMP Only mostró 100 interfaces y un grupo con todas las F2 inactivas, cero pendientes y sin caída IKE confirmada. Al recuperar la fuente tras probar fallos se observaron 1083 ítems, 1070 con lectura, siete maestros sin histórico y seis deshabilitados intencionalmente. No había errores activos de ítems o reglas en esa comprobación.
- No se accedió al Zabbix de producción ni a FortiGate físicos. Faltan pruebas en Rocky con SELinux, SNMPv3 real, múltiples VDOM y failover HA reales, proxy bajo carga y roles restringidos de la organización. La etiqueta dinámica y los dominios dependen de configuración explícita. Hay textos dinámicos solo en español. El historial de problemas resueltos y la correlación por categoría se consultan en Zabbix. El widget no implementa deduplicación global de eventos multihost ni seguimiento específico de cada cambio de velocidad. El almacenamiento y las licencias dependen de los datos que exponga cada fuente.

## Archivos modificados y añadidos

```text
M	.github/workflows/check.yml
M	CHANGELOG.md
M	README.md
M	actions/WidgetView.php
M	assets/css/monitor.css
M	assets/js/class.widget.js
M	assets/js/fortigate-charts.js
M	assets/js/fortigate-enterprise.js
M	assets/js/fortigate-export.js
M	assets/js/fortigate-fleet.js
M	assets/js/fortigate-i18n.js
M	assets/js/fortigate-insights.js
M	assets/js/fortigate-metrics.js
M	assets/js/fortigate-monitor.js
M	assets/js/fortigate-operations.js
M	assets/js/fortigate-reports.js
A	assets/js/fortigate-snmp.js
M	assets/js/fortigate-vpn.js
A	dist/ZabbixFGT-3.0.0.zip
A	dist/ZabbixFGT-3.0.0.zip.sha256
A	dist/repair-rocky-3.0.0.pyz
A	dist/repair-rocky-3.0.0.pyz.sha256
A	docs/auditoria-3.0.md
A	docs/enterprise.md
M	includes/SiteConfig.php
M	includes/WidgetForm.php
M	manifest.json
M	scripts/check.sh
M	scripts/repair.py
A	scripts/standalone.py
A	templates/ZabbixFGT-Enterprise-SNMP-Standalone.json
A	templates/ZabbixFGT-Enterprise-SNMP-Standalone.json.sha256
M	tests/backend.php
A	tests/benchmark.php
M	tests/browser.py
M	tests/repair.py
A	tests/standalone.test.cjs
M	tests/widget.test.cjs
M	views/widget.edit.php
```
