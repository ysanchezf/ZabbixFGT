const assert=require('node:assert/strict');
const m=require('./ZabbixFGT-Teams-Advanced.json').zabbix_export.media_types[0];
assert.equal(m.status,'DISABLED');
assert.equal(m.script,require('fs').readFileSync(__dirname+'/webhook.js','utf8'));
const run=new Function('value','HttpRequest',m.script);
const params=Object.fromEntries(m.parameters.map(p=>[p.name,p.value]));
const workflow='https://test.environment.api.powerplatform.com/test?sig=SECRET';
let card,code=202;
class Mock {
 addHeader(h){assert.equal(h,'Content-Type: application/json')}
 post(url,data){
  assert.equal(url,workflow);
  if(!code)throw Error(url);
  const x=JSON.parse(data); assert.equal(x.type,'message');assert.equal(x.attachments.length,1);
  assert.equal(x.attachments[0].contentType,'application/vnd.microsoft.card.adaptive');
  assert(!card); card=x.attachments[0].content;assert.equal(card.version,'1.2');
 }
 getStatus(){return code}
}
function send(args){
 card=null;run(JSON.stringify({...params,workflow,...args}),Mock);
 return card?.body.map(x=>x.text).join('\n')||'';
}
for(const [event_id,label] of [['TEST_OPEN','ABIERTO'],['TEST_RECOVERY','RESUELTO'],['TEST_UPDATE','ACTUALIZADO']]){
 const t=send({event_id});assert(t.includes('PRUEBA · '+label+' · SD-WAN · #990001'));assert(!card.actions);
 if(event_id==='TEST_RECOVERY')assert.match(t,/0 h 40 min 0 s/);
}
const live={event_id:'123',event_value:'1',update:'0',severity:'3',host:'FGT-LAB',title:'WAN DOWN',ip:'192.0.2.1',trigger_id:'789',frontend:'https://example.org/zabbix/'};
for(const [title,c] of [['ISP DOWN · SD-WAN · pérdida > 30 %','SD-WAN'],['WAN DOWN','WAN'],['IPsec selector is down','VPN'],['VPN data missing','Recopilación'],['HA · Miembro','Alta disponibilidad'],['FortiGate · SNMP sin respuesta','SNMP'],['CPU elevada','CPU'],['Memoria elevada','Memoria'],['IPS blocked','Seguridad'],['Disco lleno','Almacenamiento'],['Otro','Infraestructura']]){
 const t=send({...live,title});assert(t.includes('ABIERTO · '+c+' · #123'));assert(!t.includes('{EVENT.'));
 assert.equal(card.actions[0].url,'https://example.org/zabbix/tr_events.php?triggerid=789&eventid=123');
}
assert.equal(send({...live,severity:'2'}),'');
assert.match(send({...live,event_value:'0',start:'1798569120',end:'1798571520'}),/RESUELTO · WAN · #123[\s\S]*40 min/);
assert.throws(()=>send({...live,workflow:'https://example.net/'}),/HTTPS/);
code=403;assert.throws(()=>send(live),/HTTP 403/);
code=0;assert.throws(()=>send(live),e=>!String(e).includes('SECRET')&&String(e).includes('TLS'));
code=202;
for(const event_value of ['1','0']){
 const t=send({...live,event_value,title:'ISP DOWN · FGT-LAB · wan1 · SD-WAN check · pérdida > 30 % · WAN IPv4 · 203.0.113.20 (28/12/2026 15:45 RD) · Nota · Fibra principal'});
 assert.match(t,/203\.0\.113\.20/);assert.match(t,/Comentario · Fibra principal/);assert.match(t,/Gestión 192\.0\.2\.1/);
}
assert.doesNotMatch(send({...live,title:'WAN DOWN · wan1 · WAN IPv4 · *UNKNOWN* · Nota · -'}),/Comentario|UNKNOWN/);
console.log('OK · pruebas locales sin conexión');
