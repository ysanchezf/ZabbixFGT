const assert=require('node:assert/strict');
const medium=require('./teams-b.json').zabbix_export.media_types[0];
assert.equal(medium.status,'DISABLED');
assert.equal(medium.script,require('fs').readFileSync(__dirname+'/thread.js','utf8'));
let sent=[],code=202;
class Request {
 addHeader() {}
 post(url,payload){sent.push(JSON.parse(payload));}
 getStatus(){return code;}
}
const run=new Function('value','HttpRequest',medium.script);
const base={workflow:'https://example.environment.api.powerplatform.com/fake',frontend:'https://example.invalid/zabbix',
 event_id:'990001',trigger_id:'101',host:'FGT-LAB',ip:'192.0.2.15',severity:'4',title:'WAN1 · ISP DOWN',
 start_date:'2026.12.29', start_time:'14:32:00',updated:'1798569300',message:'Operador · Reconocido',
 age:'30m',end_date:'2026.12.29',end_time:'15:12:00',duration:'40m'};
const call=(mode,patch={})=>run(JSON.stringify({...base,mode,...patch}),Request);
for(const mode of ['OPEN','UPDATE','E15','E30','E60','RECOVERY']){
 call(mode);
 const c=sent.at(-1).attachments[0].content;
 assert.equal(c.zfg.key,'ZFG1-990001');
 assert.equal(c.zfg.mode,mode);
 assert.equal(c.zfg.reply.type,'AdaptiveCard');
 assert(!JSON.stringify(c).includes('powerplatform'));
 assert(c.actions[0].url.endsWith('eventid=990001'));
}
assert.match(JSON.stringify(sent.at(-1)),/40m/);
assert.equal(sent.at(-1).attachments[0].content.body[0].color,'Good');
call('OPEN',{severity:'2'});
assert.equal(sent.length,6);
assert.throws(()=>call('OPEN',{workflow:'https://bad.invalid/'}));
assert.throws(()=>call('OPEN',{event_id:"2' or 1"}));
assert.throws(()=>call('X'));
call('OPEN',{frontend:'OFF',title:'VPN "HQ"\n↓'});
assert(!sent.at(-1).attachments[0].content.actions);
code=403;
assert.throws(()=>call('OPEN'),/403/);
console.log('OK · seis estados, ID, severidad, datos simulados y errores HTTP. Sin tráfico externo.');
