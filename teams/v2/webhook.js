// ZabbixFGT Teams Advanced · Diseño 2.0.0 · Zabbix 8 / ES5
var p=JSON.parse(value);
var samples={
    OPEN:['ISP DOWN · NAGUA · lan3 · SD-WAN INTERNET_HEALTH · pérdida > 30 %','Pérdida: 53 %'],
    WAN:['WAN DOWN · NAGUA · lan3 (Fibra)','Estado operativo: down'],
    PROBE:['Sonda SD-WAN DOWN · NAGUA · lan3 · INTERNET_HEALTH',''],
    VPN:['VPN IPsec [VPN-BOCA_CHICA1] · caída confirmada','Fase 1: Inactiva | Fase 2: Sin actividad'],
    PHASE2:['VPN IPsec [VPN-BOCA_CHICA1] · Fase 2 [46.1] inactiva',''],
    CPU:['FortiGate · CPU elevada','Uso: 94 % | Umbral: 85 %'],
    MEMORY:['FortiGate · Memoria elevada','Uso: 91 % | Umbral: 80 %'],
    HA:['HA · Miembro LAB02 sin sincronización',''],
    DISK:['Disco /var · espacio bajo','Uso: 93 % | Disponible: 5 GB'],
    IPS:['IPS · Ataque bloqueado','Ataque: Firma de prueba | Origen: 192.0.2.8 | País: DO | Destino: 203.0.113.8 | Acción: dropped'],
    WAF:['WAF · Firma detectada','Acción: detected'],
    ANOMALY:['Anomalía · Tráfico inusual','Acción: deny'],
    SNMP:['FortiGate · SNMP sin respuesta durante 5 min',''],
    OFFLINE:['FortiGate inaccesible','Sin respuesta durante 5 min'],
    DATA:['FortiGate · Sin inventario de interfaces',''],
    GENERIC:['Servicio con tiempo de respuesta elevado','Latencia: 3 s']
};
var demo=/^TEST_([A-Z0-9]+)(?:_(RECOVERY|UPDATE))?$/.exec(p.event_id);
if (demo) {
    var scenario=demo[1],mode=demo[2]||scenario;
    if (scenario==='RECOVERY'||scenario==='UPDATE') scenario='OPEN';
    if (!Object.prototype.hasOwnProperty.call(samples,scenario)) throw 'Prueba no válida. Usa TEST_OPEN.';
    var vpnSample=scenario==='VPN'||scenario==='PHASE2';
    p.event_id=String(990001+Object.keys(samples).indexOf(scenario));
    p.event_value=mode==='RECOVERY'?'0':'1'; p.update=mode==='UPDATE'?'1':'0';
    p.host=vpnSample?'SCJ':'NAGUA'; p.ip='192.0.2.20'; p.frontend='OFF';
    p.severity=scenario==='MEMORY'?'3':'4';
    p.title=samples[scenario][0]; p.detail=samples[scenario][1];
    if (/^(OPEN|WAN|PROBE)$/.test(scenario))
        p.title+=' · WAN IPv4 · 203.0.113.25 (29/12/2026 15:30 RD) · Nota · Circuito. No. LAB-1545';
    p.start='1798572600'; p.end='1798572720'; p.changed='1798572660';
    p.actor='Operador de prueba'; p.operation='Reconocido'; p.duration='2 min';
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
    var h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;
    return [h?h+' h':'',m?m+' min':'',s||!sec?s+' s':''].filter(Boolean).join(' ');
}
function clean(v) {
    var s=String(v||'').replace(/[\x00-\x1f]+/g,' ').trim();
    return !s || s==='-' || /\*UNKNOWN\*|\{[?$#A-Z][^}]*\}/i.test(s)?'':s;
}
var raw=String(p.title||'').slice(0,2400), op=String(p.detail||'').slice(0,1600);
var meta=raw.match(/^((?:WAN DOWN|ISP DOWN|Sonda SD-WAN DOWN|SD-WAN).*?) · WAN IPv4 · (.*?) · Nota · ([\s\S]*)$/i);
if (meta) raw=meta[1];
var title=clean(raw)||'Evento de Zabbix',parts=title.split(/\s+·\s+/);
var host=clean(p.host),mgmt=clean(p.ip),start=dateRD(p.start),end=dateRD(p.end);
var startDate=start.slice(0,10),sameDay=closed && start && end && startDate===end.slice(0,10);
var fields=[],extra=[],detail=clean(op),main=title,caption='',iface='',probe='',hint='';
var category='Infraestructura',label='Incidente abierto',resolved='Incidente resuelto';
var avg=String(p.severity)==='3',deg=avg,network=false;
var severity=['Sin clasificar','Información','Aviso','Media','Alta','Desastre'][Number(p.severity)];
function add(list,k,v) { if (clean(v)) list.push([k,clean(v)]); }
function pair(k,v) {add(extra,k,v);}
function attr(pattern) {
    var pieces=op.split(/\s*[|\n;·]\s*/);
    for(var j=0;j<pieces.length;j++) {
        var match=pieces[j].match(/^([^:=]{1,32})\s*[:=]\s*(.+)$/);
        if (match && pattern.test(match[1].trim())) return clean(match[2]);
    }
    return '';
}
function pct(s) {
    var m=String(s).match(/^\s*(\d{1,3}(?:[.,]\d+)?)\s*%\s*$/);
    return m && Number(m[1].replace(',','.'))<=100 ? m[1]+' %':'';
}
var wanLoss=/^ISP DOWN\b/i.test(title),wanPort=/^WAN DOWN\b/i.test(title),wanProbe=/^Sonda SD-WAN DOWN\b/i.test(title);
var metric=attr(/^(uso|utilización|consumo|valor|used|usage|utilization)$/i)||detail;
var vpnName=title.match(/(?:IPsec|VPN|IKE)\s*\[([^\]]+)\]/i);
var missing=/sin inventario|inventario reciente|sin lecturas|data missing|sin datos|nodata|no data/i;
if (wanLoss||wanPort||wanProbe) {
    network=true;
    category=wanPort?'WAN':'SD-WAN';
    iface=(parts[2]||'').replace(/\s*\(.*\)$/,'');
    probe=wanProbe?parts[3]:wanLoss?(parts[3]||'').replace(/^SD-WAN\s+/i,''):'';
    label=wanProbe?'Sonda sin respuesta':'Enlace caído';
    resolved=wanProbe?'Sonda recuperada':'Enlace recuperado';
    if (wanLoss) {
        var loss=pct(attr(/^p[eé]rdida(?: simulada| de paquetes)?$|^loss$/i)||detail);
        var limit=title.match(/>\s*(\d+(?:[.,]\d+)?)\s*%/);
        if (loss && (!limit || parseFloat(loss.replace(',','.'))>Number(limit[1].replace(',','.')))) {
            main=loss; caption='Pérdida de paquetes'; detail='';
            if(limit) hint='Umbral superado · '+limit[1]+' %';
        } else {
            main=limit?'Pérdida > '+limit[1]+' %':'Pérdida elevada';
            if(loss) pair('Última lectura',loss);
            if(loss)detail='';
        }
    } else { main=wanProbe?(probe||'Sonda SD-WAN'):(iface||'Puerto WAN'); caption=wanProbe?'Sonda afectada':'Interfaz afectada'; }
    if (!iface) pair('Evento',title);
    var alias=wanPort && (parts[2]||'').match(/\((.+)\)$/);
    if(alias) pair('Alias',alias[1]);
} else if (missing.test(title)) {
    category='Recopilación'; label='Datos incompletos';resolved='Incidencia resuelta';
} else if (vpnName||/ipsec|\bvpn\b|\bike\b/i.test(title)) {
    category='IPsec';
    var phase=title.match(/(?:fase 2|selector)\s*\[([^\]]+)\]/i);
    var partial=phase||/sin selectores activos|fase 2 inactiva/i.test(title);
    var full=!partial && /caída confirmada|vpn confirmada abajo|túnel caído|vpn down/i.test(title);
    label=partial?'Fase 2 inactiva':full?'VPN caída':'Incidente VPN';
    resolved=partial?'Fase 2 recuperada':full?'VPN recuperada':'Incidente VPN resuelto';
    if (vpnName) {
        main=vpnName[1];caption='Túnel afectado';
        if (!partial && !full) pair('Evento',title);
    }
    if (phase) pair('Selector',phase[1]);
    if (partial) hint='Verificar el estado de la fase 1';
    if (full) hint='Caída confirmada';
    var one=attr(/^fase 1$/i),two=attr(/^fase 2$/i);
    if(!closed && (one||two)){pair('Fase 1',one);pair('Fase 2',two);detail='';}
} else if (/\bips\b|\bwaf\b|anomal[ií]a|intrusi[oó]n/i.test(title)) {
    category=/\bwaf\b/i.test(title)?'WAF':/anomal/i.test(title)?'Anomalía':'IPS';
    label='Alerta de seguridad';resolved='Alerta resuelta';
    var attack=attr(/^(ataque|attack|firma)$/i);
    if (attack) {main=attack;caption=title;if(closed)pair('Ataque',attack);}
    if(!closed) {
        pair('Origen',attr(/^(origen|srcip)$/i));pair('País',attr(/^(país|pais|srccountry)$/i));
        pair('Destino',attr(/^(destino|dstip)$/i));pair('Acción',attr(/^(acción|accion|action)$/i));
        if(extra.length||attack)detail='';
    }
} else if (/sd[- ]?wan|\bisp\b|\bwan\d*\b/i.test(title)) {
    category='WAN';label='Incidente de enlace';resolved='Incidente resuelto';
    if(/pérdida elevada|degradaci[oó]n/i.test(title)){label='Enlace degradado';deg=true;}
} else if (/\bha\b|alta disponibilidad/i.test(title)) {
    category='HA'; label='Alerta de clúster'; resolved='Incidente HA resuelto';
    var member=title.match(/miembro\s+(\S+)\s+sin sincronizaci[oó]n/i);
    if (member) {main=member[1];caption='Miembro sin sincronización';resolved='Sincronización recuperada';}
} else if (/snmp/i.test(title)) {
    category='SNMP';label='Alerta SNMP';resolved='Incidente SNMP resuelto';
    if(/sin respuesta/i.test(title)){label='SNMP sin respuesta';resolved='SNMP recuperado';}
} else if (/disco|almacenamiento|volumen|disk space|filesystem|\bcpu\b|memoria|memory|\bram\b/i.test(title)) {
    category=/\bcpu\b/i.test(title)?'CPU':/memoria|memory|\bram\b/i.test(title)?'Memoria':'Almacenamiento';
    label='Alerta de '+category;resolved=category+' · Resuelto';
    var percent=pct(metric);
    if(!closed) {
        if(percent){main=percent;caption=title;detail='';}
        pair('Umbral',attr(/^(umbral|threshold)$/i));
        pair('Disponible',attr(/^(disponible|free)$/i));
    }
} else if (/inaccesible|unreachable|icmp|unavailable/i.test(title)) {
    category='Disponibilidad';label='Alerta de conectividad';resolved='Conectividad recuperada';
} else if (/sensor/i.test(title)) {category='Sensores';label='Alarma de sensor';}
if(meta) {
    var addr=meta[2].match(/^([\d., ]+) \(([\d/: ]+ RD)\)$/);
    var note=clean(meta[3]);
    if(addr) {
        add(fields,closed?'IP WAN al inicio':'Última IP WAN',addr[1]);
        if(!start || addr[2]!==start+' RD') add(fields,'Lectura IP',addr[2]);
    }
}
add(fields,'Gestión',mgmt);
if (meta && note) {
    var circuit=note.match(/^circuito[.:\s]+(?:no[.:\s]+)?(.+)$/i);
    add(fields,circuit?'Circuito':'Comentario',circuit?circuit[1]:note);
}
if(probe && (closed||probe!==main)) add(fields,'Sonda',probe);
fields=fields.concat(extra);
if (!closed && detail && detail!==main) add(fields,'Datos',detail);
var who=[host,iface].filter(Boolean).join(' · ')||category;
if (!closed && !update && wanPort && iface && host) who=host;
var when=[];
if (start) add(when,'Inicio RD',sameDay?start.slice(11):start);
if (closed) {
    var elapsed=start && end && Number(p.end)>=Number(p.start)?duration(Number(p.end)-Number(p.start)):clean(p.duration);
    if (end) add(when,'Cierre RD',sameDay?end.slice(11):end);
    if (!network) {
        if (vpnName && category==='IPsec') add(when,'Túnel',vpnName[1]);
        else add(when,'Incidente',title);
    }
    main=elapsed||'Resuelto';caption=elapsed?'Duración del incidente':'';
    hint=sameDay?startDate+' · Hora RD':'';
    label=resolved;
} else if (update) {
    var operation=clean(p.operation);
    label=/^(acknowledged|reconocido|reconocida)$/i.test(operation)?'Reconocido':'Actualizado';
    add(when,'Cambio RD',dateRD(p.changed));add(when,'Operador',p.actor);add(when,'Acción',operation);
}
fields=when.concat(fields);
add(fields,'Severidad',severity);
var tone=closed?'good':update?'accent':deg?'warning':'attention';
var icon=closed?'✓':update?'↻':deg?'▲':'!';
function block(v,size,bold,color,space) {
    return {type:'TextBlock',text:text(v,320),wrap:true,size:size||'default',weight:bold?'bolder':'default',
        color:color||'default',spacing:space||'small'};
}
function column(width,items){return {type:'Column',width:width,items:items,verticalContentAlignment:'center'};}
var card={type:'AdaptiveCard',version:'1.2',body:[]};
var heading=block((demo?'PRUEBA · ':'')+label.toUpperCase(),'medium',true,tone);
var header=[heading,block(who,'large',true),block(category+'  ·  #'+p.event_id,'small')];
card.body.push({type:'Container',style:tone,bleed:true,items:[
    {type:'ColumnSet',columns:[column('auto',[block(icon,'extraLarge',true,tone)]),column('stretch',header)]}
]});
var big=main.length<12?'extraLarge':main.length<34?'large':'medium';
var summary=[block(main,big,true,big==='extraLarge'?tone:'default')];
if (caption) summary.push(block(caption,'default',true));
if (hint) summary.push(block(hint,'small',false,update?'accent':closed?'default':tone));
card.body.push({type:'Container',spacing:'medium',items:summary});
var rows=[];
for (var i=0;i<fields.length;i++) {
    var left=block(fields[i][0],'small'),right=block(fields[i][1],'default',true);
    left.isSubtle=true;
    rows.push({type:'ColumnSet',spacing:'small',columns:[column(39,[left]),column(61,[right])]});
}
card.body.push({type:'Container',spacing:'medium',separator:true,items:rows});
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
