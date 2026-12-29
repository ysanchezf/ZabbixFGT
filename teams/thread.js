// Zabbix webhook (ES5). The workflow URL is configured locally in the media type.
var p=JSON.parse(value), mode=String(p.mode), id=String(p.event_id);
function clean(v,n) {
    var t=String(v||'').replace(/[\x00-\x1f]+/g,' ').trim();
    if (/^\{[A-Z$][^}]*\}$|^\*UNKNOWN\*$/i.test(t)) return '';
    return t.slice(0,n||150).replace(/[<>\[\]*_`~\\]/g,function(x){return '\\'+x;});
}
function line(text,color,size,bold,spacing) {
    return {type:'TextBlock',text:text,wrap:true,color:color||'Default',size:size||'Default',
        weight:bold?'Bolder':'Default',spacing:spacing||'Small'};
}
function card(body,actions) {
    var c={type:'AdaptiveCard',version:'1.2',body:body};
    if (actions.length) c.actions=actions;
    return c;
}
var modes={OPEN:['ABIERTA','Attention'],UPDATE:['ACTUALIZACIÓN','Accent'],
    E15:['15 MIN','Warning'],E30:['30 MIN','Warning'],E60:['60 MIN','Attention'],
    RECOVERY:['RESUELTA','Good']};
if (!/^(OPEN|UPDATE|E15|E30|E60|RECOVERY)$/.test(mode)) throw 'Asunto incorrecto. Revise las operaciones B.';
if (!/^[1-9][0-9]{0,19}$/.test(id)) throw 'Se requiere EVENT.ID original.';
if (!/^https:\/\/[a-z0-9.-]+\.(?:api\.powerplatform\.com|logic\.azure\.com)(?::443)?\/[^\s#]+$/i.test(p.workflow))
    throw 'Revise la URL HTTPS del flujo B.';
if (!/^[345]$/.test(p.severity) && mode!=='RECOVERY' && mode!=='UPDATE') return 'Fuera de alcance';
var title=clean(p.title,190)||'Incidente de Zabbix', host=clean(p.host,80)||'Equipo sin identificar',
    ip=clean(p.ip,60), severity=['','Información','Aviso','Media','Alta','Desastre'][Number(p.severity)]||'',
    state=modes[mode][0], tone=modes[mode][1], eventTime=clean(p.start_date)+' '+clean(p.start_time),
    extra=clean(p.detail,250), actions=[], category='Infraestructura', hint='Revisa los datos y el impacto del evento.';
if (/wan|isp|p[eé]rdida/i.test(title)) {
    category='WAN'; hint='Comprueba la sonda y el tráfico del enlace alternativo.';
} else if (/ipsec|vpn|ike/i.test(title)) {
    category='VPN'; hint='Comprueba IKE y los selectores en ambos extremos.';
} else if (/\b(ips|waf)\b|anomal/i.test(title)) {
    category='Seguridad'; hint='Verifica la acción y el destino en FortiAnalyzer.';
} else if (/disco|almacenamiento|ra[ií]z|volumen/i.test(title)) {
    category='Capacidad'; hint='Revisa el espacio libre y el crecimiento de los registros.';
}
if (p.frontend && p.frontend!=='OFF') {
    if (!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?(?:\/[a-z0-9._-]+)*\/?$/i.test(p.frontend))
        throw 'Use una URL HTTPS de Zabbix sin parámetros o indique OFF.';
    if (/^[1-9][0-9]*$/.test(p.trigger_id)) actions.push({type:'Action.OpenUrl',title:'Ver incidente en Zabbix',
        url:p.frontend.replace(/\/$/,'')+'/tr_events.php?triggerid='+p.trigger_id+'&eventid='+id});
}
if (mode==='OPEN' && severity==='Media') tone='Warning';
var prefix=state+' · '+category+' · #'+id;
var body=[line(prefix,tone,'Default',true),line(title,'Default','Medium',true),
    line(host+(ip?' · '+ip:''),'Default','Default',true),line('Inicio · '+eventTime+' · '+severity)];
var note='';
if (mode==='RECOVERY') {
    note='Fin · '+clean(p.end_date)+' '+clean(p.end_time);
    if (clean(p.duration)) note+=' · Duración '+clean(p.duration);
    body.push(line(note,'Good','Default',true,'Medium'));
} else {
    if (mode==='UPDATE') note=clean(p.message,340)||'Incidente actualizado';
    else if (mode!=='OPEN') note='Sigue abierto · '+(clean(p.age)||mode.slice(1)+' min');
    if (note) body.push(line(note,tone,'Default',true,'Medium'));
    if (extra) body.push(line(extra));
    body.push(line(hint,'Default','Default',false,'Medium'));
}
var token=mode;
if (mode==='UPDATE') {
    if (!/^[0-9]{9,12}$/.test(p.updated)) throw 'Falta EVENT.UPDATE.TIMESTAMP.';
    token+='-'+p.updated;
}
var root=card(body,actions);
root.zfg={key:'ZFG1-'+id,mode:mode,token:token,
    reply:card([line(prefix,tone,'Default',true),line(host),line(note||title)],[])};
var request=new HttpRequest();
request.addHeader('Content-Type: application/json');
try {
    request.post(p.workflow, JSON.stringify({type:'message',attachments:[
        {contentType:'application/vnd.microsoft.card.adaptive',contentUrl:null,content:root}
    ]}));
} catch(e) {throw 'Fallo de conexión al flujo B. Revise DNS, TLS y acceso HTTPS.';}
var status=request.getStatus();
if (status<200 || status>=300) throw 'Flujo B rechazó la solicitud. HTTP '+status;
return 'Solicitud aceptada por Power Automate. Compruebe el historial del flujo.';
