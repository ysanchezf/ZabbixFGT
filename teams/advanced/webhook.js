// Zabbix 8 webhook, ES5. No SharePoint, callbacks or external lookups.
var p=JSON.parse(value), test=/^TEST_(OPEN|RECOVERY|UPDATE)$/.test(p.event_id);
if (test) {
    var scenario=p.event_id;
    p.event_id='990001'; p.event_value=scenario==='TEST_RECOVERY'?'0':'1';
    p.update=scenario==='TEST_UPDATE'?'1':'0';
    p.host='FGT-LAB'; p.ip='192.0.2.15'; p.severity='4'; p.frontend='OFF';
    p.title='SD-WAN · Pérdida superior al 30 % en WAN1 · WAN IPv4 · 203.0.113.25 (29/12/2026 10:30 RD) · Nota · Fibra 200 Mbps';
    p.detail=p.event_value==='0'?'Pérdida de paquetes 0 %':'Pérdida de paquetes 53 %';
    p.start='1798569120'; p.end='1798571520'; p.changed='1798569300';
    p.duration='40m'; p.actor='Operador de prueba'; p.operation='Reconocido';
}
if (!/^[1-9][0-9]{0,19}$/.test(p.event_id) || !/^[01]$/.test(p.event_value) || !/^[01]$/.test(p.update)) {
    throw 'Revise EVENT.ID, EVENT.VALUE y EVENT.UPDATE.STATUS. Para probar use TEST_OPEN en event_id.';
}
if (!/^[0-5]$/.test(p.severity)) throw 'Falta EVENT.NSEVERITY.';
var closed=p.event_value==='0', update=p.update==='1' && !closed;
if (!closed && Number(p.severity)<3) return 'Omitido por gravedad inferior a Average';
if (!/^https:\/\/[a-z0-9.-]+\.(?:api\.powerplatform\.com|logic\.azure\.com)(?::443)?\/[^\s#]+$/i.test(p.workflow)) {
    throw 'Configure la URL HTTPS del Workflow de Microsoft en el parámetro workflow.';
}
function text(v,n) {
    var s=String(v||'').replace(/[\x00-\x1f]+/g,' ').trim();
    if (!s || /^\{[A-Z$][^}]*\}$|^\*UNKNOWN\*$/i.test(s)) return '';
    if (s.length>n) s=s.slice(0,n-1).replace(/[\uD800-\uDBFF]$/,'')+'…';
    return s.replace(/[<>\[\]*_`~\\]/g,function(c){return '\\'+c;});
}
function pad(n){return ('0'+n).slice(-2);}
function dateRD(v) {
    if (!/^[0-9]{9,10}$/.test(v)) return '';
    var d=new Date((Number(v)-14400)*1000);
    return pad(d.getUTCDate())+'/'+pad(d.getUTCMonth()+1)+'/'+d.getUTCFullYear()+' '+pad(d.getUTCHours())+':'+pad(d.getUTCMinutes());
}
function duration(sec) {
    return Math.floor(sec/3600)+' h '+Math.floor(sec%3600/60)+' min '+sec%60+' s';
}
var raw=String(p.title||''), category='Infraestructura', advice='Comprueba el estado del equipo y la última lectura en Zabbix.';
var wan=raw.match(/^((?:WAN DOWN|ISP DOWN|Sonda SD-WAN DOWN|SD-WAN).*?) · WAN IPv4 · (.*?) · Nota · ([\s\S]*)$/i);
if (wan) raw=wan[1];
var rules=[
    [/sin inventario|inventario reciente|sin lecturas|data missing|sin datos|nodata|no data/i,'Recopilación','Comprueba la última lectura y el descubrimiento antes de atribuir una caída.'],
    [/\bips\b|\bwaf\b|anomal[ií]a|intrusion/i,'Seguridad','Revisa la acción registrada y el destino en FortiAnalyzer.'],
    [/ipsec|\bvpn\b|\bike\b/i,'VPN','Verifica la fase 1 y los selectores en ambos extremos.'],
    [/sd[- ]?wan|\bisp\b|p[eé]rdida.*%/i,'SD-WAN','Comprueba la pérdida y la ruta activa. Verifica si hay respaldo.'],
    [/\bwan\d*\b/i,'WAN','Comprueba el estado del puerto y el enlace alternativo.'],
    [/snmp/i,'SNMP','Revisa el sondeo y la conectividad de gestión.'],
    [/\bha\b|alta disponibilidad/i,'Alta disponibilidad','Comprueba la sincronización y los miembros del clúster.'],
    [/disco|almacenamiento|ra[ií]z|volumen|disk space|filesystem/i,'Almacenamiento','Revisa el espacio disponible, la base de datos y la rotación de registros.'],
    [/\bcpu\b/i,'CPU','Revisa la carga sostenida y los procesos de mayor consumo.'],
    [/memoria|memory|\bram\b/i,'Memoria','Comprueba la memoria disponible y su evolución.'],
    [/inaccesible|unreachable|icmp|unavailable/i,'Disponibilidad','Valida la conectividad de la sede y del equipo.']
];
for (var i=0;i<rules.length;i++) {
    if (rules[i][0].test(raw)) {category=rules[i][1];advice=rules[i][2];break;}
}
var severity=['Sin clasificar','Información','Aviso','Media','Alta','Desastre'][Number(p.severity)];
var color=closed?'Good':update?'Accent':p.severity==='3'?'Warning':'Attention';
var label=closed?'RESUELTO':update?'ACTUALIZADO':'ABIERTO';
var card={type:'AdaptiveCard',version:'1.2',body:[]};
function line(s,c,b,size,space) {
    if (s) card.body.push({type:'TextBlock',text:s,wrap:true,color:c||'Default',
        weight:b?'Bolder':'Default',size:size||'Default',spacing:space||'Small'});
}
var host=text(p.host,90),ip=text(p.ip,60),detail=text(p.detail,240),start=dateRD(p.start),end=dateRD(p.end);
line((test?'PRUEBA · ':'')+label+' · '+category+' · #'+p.event_id,color,true);
line(text(raw,180)||'Evento de Zabbix','Default',true,'Medium');
line([host,wan && ip?'Gestión '+ip:ip].filter(Boolean).join(' · '),'Default',true);
if (wan) {
    var addr=/^[0-9., ]+ \([0-9/: ]+ RD\)$/.test(wan[2])?text(wan[2],280):'';
    var note=text(wan[3],200);
    line(addr?(closed?'IPv4 WAN al abrir · ':'Última IPv4 WAN · ')+addr:'IPv4 WAN sin lectura','Accent',true);
    if (note && note!=='-') line('Comentario · '+note);
}
line('Severidad · '+severity);
if (closed) {
    var elapsed=(start && end && Number(p.end)>=Number(p.start))?duration(Number(p.end)-Number(p.start)):text(p.duration,60);
    if (elapsed) line('Duración · '+elapsed,'Good',true,'Medium','Medium');
    if (end) line('Fin · '+end+' RD');
}
else if (update) {
    line([dateRD(p.changed),text(p.actor,80),text(p.operation,180)].filter(Boolean).join(' · '),'Accent',true);
}
if (start) line('Inicio · '+start+' RD');
if (!closed && detail) line(detail,'Default',true,'Default','Medium');
if (!closed && !update) line(advice);
if (p.frontend && p.frontend!=='OFF') {
    if (!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?(?:\/[a-z0-9._-]+)*\/?$/i.test(p.frontend)) throw 'Revise frontend o use OFF.';
    if (/^[1-9][0-9]*$/.test(p.trigger_id)) card.actions=[{type:'Action.OpenUrl',title:'Ver incidente en Zabbix',
        url:p.frontend.replace(/\/$/,'')+'/tr_events.php?triggerid='+p.trigger_id+'&eventid='+p.event_id}];
}
var req=new HttpRequest();
req.addHeader('Content-Type: application/json');
try {
    req.post(p.workflow,JSON.stringify({type:'message',attachments:[
        {contentType:'application/vnd.microsoft.card.adaptive',contentUrl:null,content:card}
    ]}));
} catch(e) { throw 'No se pudo contactar con Teams Workflow. Revise DNS, TLS y conectividad HTTPS.'; }
var status=req.getStatus();
if(status<200 || status>=300) throw 'Workflow devolvió HTTP '+status+'. Revise el flujo y su autorización.';
return 'HTTP '+status+' · Solicitud aceptada. Confirme la publicación en el canal.';
