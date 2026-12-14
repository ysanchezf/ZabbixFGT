# Cambios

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
