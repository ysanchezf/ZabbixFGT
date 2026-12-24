-- MariaDB / Zabbix 8.0. Lectura de 48 horas. Sin URL, credenciales ni mensajes.
START TRANSACTION READ ONLY;
SELECT NOW() AS hora_servidor, FROM_UNIXTIME(UNIX_TIMESTAMP()-172800) AS desde;
SELECT h.host, t.name AS plantilla, t.vendor_version AS version_plantilla,
 m.delay AS intervalo, CASE WHEN m.status<>0 THEN 'Deshabilitado' WHEN d.state=1 THEN 'No soportado' ELSE 'Habilitado' END AS maestro,
 (SELECT COUNT(*) FROM items i WHERE i.hostid=h.hostid AND i.key_ LIKE 'sdwan_health.loss[%' AND i.flags IN (0,4)) AS enlaces_sonda
FROM hosts h JOIN items m ON h.hostid=m.hostid
LEFT JOIN items p ON p.itemid=m.templateid
LEFT JOIN hosts t ON t.hostid=p.hostid
LEFT JOIN item_rtdata d ON d.itemid=m.itemid
WHERE h.status=0 AND m.key_='sdwan_health.walk' ORDER BY h.host;
WITH enlaces AS (
 SELECT h.host, i.itemid, i.name, i.status, r.state, m.delay, t.vendor_version
 FROM hosts h JOIN items i ON i.hostid=h.hostid
 LEFT JOIN item_rtdata r ON r.itemid=i.itemid
 LEFT JOIN items m ON m.itemid=i.master_itemid
 LEFT JOIN items p ON p.itemid=m.templateid
 LEFT JOIN hosts t ON t.hostid=p.hostid
 WHERE h.status=0 AND i.key_ LIKE 'sdwan_health.loss[%'
 AND i.flags IN (0,4)
), muestras AS (
 SELECT v.itemid, COUNT(*) n, MAX(v.value) pico,
 MAX(v.clock) ultima, MAX(CASE WHEN v.value>30 AND v.value<=100 THEN v.clock END) exceso
 FROM enlaces l JOIN history v ON v.itemid=l.itemid
 WHERE v.clock>=UNIX_TIMESTAMP()-172800 GROUP BY v.itemid
), reglas AS (
 SELECT DISTINCT f.itemid,t.triggerid,t.status,t.priority,d.state,d.value
 FROM enlaces l JOIN functions f ON f.itemid=l.itemid
 JOIN triggers t ON t.triggerid=f.triggerid
 LEFT JOIN trigger_rtdata d ON d.triggerid=t.triggerid
 WHERE t.description LIKE 'ISP DOWN%'
)
SELECT l.host,l.name,l.vendor_version AS plantilla,l.delay,
 CASE WHEN l.status<>0 THEN 'Deshabilitado' WHEN l.state=1 THEN 'No soportado' ELSE 'Habilitado' END AS item,
 COALESCE(m.n,0) AS muestras, m.pico, FROM_UNIXTIME(m.ultima) AS ultima,
 FROM_UNIXTIME(m.exceso) AS ultimo_exceso,
 CASE WHEN r.triggerid IS NULL THEN 'FALTA' WHEN r.status<>0 THEN 'Deshabilitado'
 WHEN r.state=1 THEN 'Unknown' WHEN r.value=1 THEN 'PROBLEM' ELSE 'OK' END AS ISP_DOWN,
 r.priority AS gravedad,
 FROM_UNIXTIME((SELECT MAX(e.clock) FROM events e WHERE e.source=0 AND e.object=0
 AND e.objectid=r.triggerid AND e.value=1 AND e.clock>=UNIX_TIMESTAMP()-172800)) AS evento
FROM enlaces l LEFT JOIN muestras m ON m.itemid=l.itemid
LEFT JOIN reglas r ON r.itemid=l.itemid ORDER BY l.host,l.name;
ROLLBACK;
