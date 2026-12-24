# Cambios

## Enterprise 3.1.0

- Cuatro tarjetas interactivas para revisar equipos, problemas, tráfico WAN y CPU/RAM en la selección actual.
- Desglose por proveedor e interfaz, lecturas incompletas y títulos de gráficas con el origen del tráfico.
- Actualización desde 3.0.0 con respaldo y opción `--enterprise-only` para conservar LAKA sin cambios.

## Centro de operaciones SOC + NOC 1.0.0

- Nuevo widget de flota para Zabbix 8.0 con cuatro indicadores, tráfico WAN, problemas por gravedad, matriz de 50 equipos y distribución IPS.
- Evaluación de sincronización y eventos exclusivos de HA solo para clústeres confirmados.
- Agrupación de selectores por fase 1 y VDOM, con estado pendiente cuando falta confirmación.
- ZIP autónomo, guía de instalación y pruebas de datos y visualización.

## Security & Threat Intelligence 1.0.1

- Corrige «Failed to update dashboard» al agregar o guardar Security en Zabbix 8.0. El botón de guardado podía iniciar una descarga con extensión .undefined y enviar un widget vacío al servidor.
- Conserva el guardado nativo de Zabbix y reserva la descarga CSV y JSON para los botones de exportación. Las pruebas comprueban el guardado antes de recibir datos y después de exportar.
- [Actualización desde 1.0.0](docs/security.md#actualizar-desde-100). Las plantillas y el identificador del módulo se mantienen.

## Security & Threat Intelligence 1.0.0

- Incorpora el módulo independiente `zabbixfgt_security` con resumen IPS, severidad, evolución, comparación semanal, cobertura y versión por dispositivo.
- Añade plantillas de traps, eventos Syslog y FortiAnalyzer, y contadores brutos por VDOM sin alterar la instalación de Enterprise.
- Separa la actividad pública semanal de los CVE observados y de los asociados a bloqueos. Usa un catálogo local programable y relaciones FortiGuard revisadas.
- Incluye filtros, detalle de eventos, CSV y JSON, traducciones, pruebas de navegador y [manual de instalación y límites](docs/security.md).

## Plantilla Migration 3.0.1 · widget 3.0.0 sin cambios

- Añade una variante para sustituir FortiGate by SNMP y Advanced sin mover prototipos entre reglas LLD ni limpiar el equipo.
- Mantiene las claves y tipos de datos anteriores, añade macros para los objetos locales y reutiliza las lecturas HA e IPsec.
- Incluye una [guía de migración y reversión](docs/migracion-advanced.md) y pruebas automáticas de claves, macros LLD y UUID.

## 3.0.0 · Enterprise – SNMP Edition

- Evalúa fases 2 mediante SNMP por defecto cuando falta IKE. Separa F2 inactivas de caídas confirmadas y mantiene un modo estricto. Añade agrupación por VDOM declarado, estado obsoleto y clasificación por tráfico.
- Incluye una plantilla SNMP autónoma para Zabbix 8 con ocho reglas, contadores de descubrimiento, protección frente a inventarios vacíos y dashboard nativo. El complemento anterior se conserva por separado.
- Amplía indicadores, filtros de interfaces y problemas, paginación, modo NOC y exportaciones JSON. Excluye Admin DOWN de las incidencias WAN. Evita asignar roles HA ante referencias contradictorias.
- Reduce las consultas de resumen por lotes, compacta respuestas de flotas grandes y conserva el detalle bajo demanda.
- Añade pruebas de migración desde 2.2.2, reglas LLD, evaluación sin IKE, escenarios con VDOM y flotas de hasta 250 equipos.

## 2.2.2

- Usa la misma selección de métricas operativas en la tabla y en el detalle de cada equipo. Mantiene los límites por lote y separa los errores por host.
- Añade una comprobación de solo lectura de maestros, reglas y recursos de interfaces, IPsec, SD-WAN y HA. Identifica elementos perdidos y deshabilitados por descubrimiento en Zabbix 8.
- Permite abrir el diagnóstico desde celdas sin datos. Distingue recuentos IPsec activos, selectores y VPN evaluadas.
- Incluye pruebas con datos incompletos, cambios de equipo, restricciones de acceso, redacción de errores y actualización desde 2.2.1.

## 2.2.1

- Confirma una caída completa solo con IKE y todas las fases 2 asociadas inactivas. Separa los selectores sin fase 1, los grupos pendientes, los estados parciales y las contradicciones. Unifica el criterio en el resumen, la flota, el mapa y el panel ejecutivo.
- Distingue el refresco del panel de la última lectura. Identifica métricas atrasadas, consultas incompletas y errores HTTP. Permite reintentar, limita la espera y divide consultas grandes en lotes.
- Añade `collectors` para diagnosticar la recogida en Rocky Linux sin modificar servicios ni mostrar líneas de registro.
- Incluye pruebas del caso de 51 VPN, la ausencia de IKE, los errores de consulta y la actualización desde 2.2.0.

## 2.2.0

- Añade el panel ejecutivo, la vista de diagnóstico por equipo, la comprobación de claves y un asistente para configurar enlaces.
- Identifica proveedores y roles etiquetados, muestra el tráfico por dirección y compara la disponibilidad entre proveedores y enlaces. Detecta episodios sostenidos y clasifica los cambios de ruta observados.
- Añade historial por fase 1, recuperaciones, inestabilidad y volumen. Incluye descubrimiento IKE opcional, adaptador local y coincidencia de sedes por IP única.
- Amplía las opciones de periodo, personalización, modo NOC y disponibilidad de versiones de FortiOS.
- Incorpora avisos opcionales de actualización con systemd y validación con restauración automática ante fallos de instalación.

## 2.1.2

- Corrige los indicadores WAN cuando el nombre del puerto o su alias no coincide con la expresión WAN. Reconoce los miembros SD-WAN por equipo, incluido el caso de varias sondas por puerto.
- Muestra los miembros sin datos de interfaz en el resumen y marca su estado como desconocido en la tabla global. Conserva por separado el estado de las sondas y las métricas reales del puerto.
- Identifica las exclusiones del equipo y del navegador. Mantiene las preferencias manuales y añade pruebas SNMP, HTTP, VLAN y actualización desde 2.1.1.

## 2.1.1

- Agrupa las VPN IPsec por nombre de fase 1 de cada equipo y muestra sus fases 2 al desplegar la fila. Permite buscar por nombre, sede o IP y conserva la búsqueda y los grupos abiertos al refrescar.
- Señala las caídas parciales en la pestaña VPN, la vista global y el mapa. Conserva los informes por fase 2 y el contador IPsec nativo.
- Usa los datos de ZabbixFGT Advanced 2.1.0 o una macro de texto por fase 2. Mantiene visibles por separado las fases 2 sin asociación.
- Incluye el instalador de Rocky Linux con actualización desde 2.1.0 y pruebas de regresión de la agrupación.

## 2.1.0

- Integra la salud operativa WAN, VPN, HA, SD-WAN y licencias en los indicadores aunque no haya triggers abiertos.
- Unifica los criterios de la tabla global y los informes con las macros compartidas. Añade tarjetas y columnas configurables, detalle lateral y tendencias de CPU por equipo.
- Agrupa y pagina el histórico en periodos de hasta 365 días, sin el corte anterior de 50.000 muestras por serie. Añade cobertura mínima, contratos, MTTR, MTBF, saturación y previsión de capacidad.
- Compara enlaces SD-WAN y periodos completos. Añade cambios de ruta observados, calidad de enlaces, topología IPsec, comparación HA y calendario de soporte.
- Incluye una plantilla SNMP complementaria opcional para Zabbix 8.0 y entradas desactivadas para fuentes externas.
- Añade resúmenes para los informes programados de Zabbix y mejora Excel, impresión y personalización corporativa.
- Amplía la CLI de Rocky con detección de rutas, instalación, comprobaciones, reparación, registros, actualización automática opcional y desinstalación reversible.

## 1.6.0

- Permite seleccionar equipos y grupos, filtrar y ordenar la vista global, situar sedes en un mapa local y usar pantalla completa en modo NOC.
- Añade macros compartidas de sede, proveedor, umbrales, puertos y contratos WAN asimétricos.
- Incorpora inventario, licencias, roles HA, estado VPN, objetivos SD-WAN y paginación de problemas abiertos.
- Añade informes bajo demanda con cobertura, disponibilidad, cambios, tráfico estimado, P95 y exportación CSV, Excel e impresión para PDF.
- Integra el periodo del dashboard y gráficas de hasta 90 días. Conserva filtros y editores durante el refresco y corrige la rotación.
- Añade rótulos principales en inglés y portugués, controles por teclado y pruebas con hasta 100 equipos simulados.
- Actualiza el instalador de Rocky Linux y añade gestión local opcional, validación de descargas y publicación automática al etiquetar una versión.

## 1.5.1

- Evita que las reglas de página de Zabbix 8 desplacen el menú, el contenido y el pie del widget.
- Aísla los estilos y variables de ZabbixFGT con el prefijo `zfg-`.
- Adapta las columnas al espacio de cada celda y redibuja las gráficas cuando cambia su ancho.
- Incluye una herramienta opcional para Rocky Linux con respaldo y restauración. Corrige también la presentación de LAKA 2.0 cuando está instalado.
- Añade pruebas de distribución, cambio de tamaño y recuperación ante errores de instalación.

## 1.5.0

- Añade una vista de todos los firewalls con búsqueda y orden de prioridad.
- Distingue equipos sin datos, datos obsoletos, recogida parcial y errores de consulta de problemas.
- Usa eventos abiertos de Zabbix, con ID de evento y trigger diferenciados, estado de reconocimiento, supresión y enlace al detalle.
- Agrupa interfaces y comprobaciones SD-WAN por índice SNMP. Conserva los identificadores de la plantilla HTTP.
- Separa los miembros de HA de los ajustes generales del clúster.
- Carga bajo demanda los detalles y las gráficas. Evita enviar al navegador las respuestas JSON completas de los ítems maestros.
- Pondera promedios por número de muestras, conserva extremos y evita solapar histórico y tendencias.
- Incluye pruebas en PHP, Node.js y Chromium, captura simulada y empaquetado verificable.
- Mantiene el ID del módulo de la versión 1.4. Consulta la guía de actualización antes de instalarlo.

## 1.4

Importación original de [Obsernia/FortiGateOverview](https://github.com/Obsernia/FortiGateOverview/tree/b2cab7ce74a674a6ff275ecbb8f1db9a93cb5116), bajo licencia MIT.
