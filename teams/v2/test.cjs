const assert=require('node:assert/strict'),fs=require('fs');
const source=fs.readFileSync(__dirname+'/webhook.js','utf8');
const run=new Function('value','HttpRequest',source);
const base=require('../advanced/ZabbixFGT-Teams-Advanced.json').zabbix_export.media_types[0];
const defaults=Object.fromEntries(base.parameters.map(p=>[p.name,p.value]));
const workflow='https://test.environment.api.powerplatform.com/test?sig=SECRET';
let card,code=202,cards=[];
class Mock {
 addHeader(h){assert.equal(h,'Content-Type: application/json')}
 post(url,data){
  assert.equal(url,workflow);assert(!card);assert(Buffer.byteLength(data)<26000);
  if(!code)throw Error(url);
  const x=JSON.parse(data);assert.equal(x.type,'message');assert.equal(x.attachments.length,1);
  assert.equal(x.attachments[0].contentType,'application/vnd.microsoft.card.adaptive');
  card=x.attachments[0].content;assert.equal(card.version,'1.2');cards.push(card);
 }
 getStatus(){return code}
}
function send(args) {
 card=null;run(JSON.stringify({...defaults,workflow,...args}),Mock);
 if(!card)return '';
 const texts=[];JSON.stringify(card,(k,v)=>{if(k==='text'){assert(v);texts.push(v)}return v;});
 const out=texts.join('\n'); assert(!/SECRET|\{EVENT\.|UNKNOWN|undefined/.test(out));return out;
}
for(const test of ['OPEN','WAN','PROBE','VPN','PHASE2','CPU','MEMORY','HA','DISK','IPS','WAF','ANOMALY','SNMP','OFFLINE','DATA','GENERIC']){
 for(const step of ['','_UPDATE','_RECOVERY']){
  const t=send({event_id:'TEST_'+test+step});assert.match(t,/PRUEBA/);assert(!card.actions);
  if(step==='_RECOVERY'){assert.match(t,/2 min/);assert.equal(card.body[0].style,'good');}
  if(step==='_UPDATE')assert.equal(card.body[0].style,'accent');
  if(test==='PHASE2')assert.doesNotMatch(t,/VPN CAÍDA|Caída confirmada/);
 }
}
assert.match(send({event_id:'TEST_RECOVERY'}),/ENLACE RECUPERADO/);
assert.match(send({event_id:'TEST_UPDATE'}),/RECONOCIDO/);
const live={event_id:'914',event_value:'1',update:'0',severity:'4',host:'NAGUA',ip:'192.0.2.20',trigger_id:'789',frontend:'https://example.org/zabbix/',
title:'ISP DOWN · NAGUA · lan3 · SD-WAN INTERNET_HEALTH · pérdida > 30 % · WAN IPv4 · 203.0.113.25 (29/12/2026 15:30 RD) · Nota · Circuito. No. LAB-1545',detail:'Pérdida: 53 %',start:'1798572600',end:'1798572720'};
const open=send(live);assert.match(open,/53 %/); assert.match(open,/Circuito\nLAB-1545/);
assert.equal(card.actions[0].url,'https://example.org/zabbix/tr_events.php?triggerid=789&eventid=914');
const closed=send({...live,event_value:'0'});assert.match(closed,/ENLACE RECUPERADO/);assert.match(closed,/2 min/);assert.match(closed,/203\.0\.113\.25/);assert.doesNotMatch(closed,/ISP DOWN|53 %/);
assert.equal(send({...live,severity:'2'}),'');
assert.doesNotMatch(send({...live,title:'WAN DOWN · X · wan1 · WAN IPv4 · *UNKNOWN* · Nota · -'}),/Comentario|UNKNOWN/);
assert.throws(()=>send({...live,workflow:'https://example.net/'}),/HTTPS/);
code=403;assert.throws(()=>send(live),/HTTP 403/);
code=0;assert.throws(()=>send(live),e=>!String(e).includes('SECRET')&&String(e).includes('TLS'));
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(cards));
console.log('OK',cards.length,'tarjetas con transporte simulado');
