const test = require('node:test');
const assert = require('node:assert/strict');
const exp = require('../templates/ZabbixFGT-Enterprise-SNMP-Standalone.json').zabbix_export;
const [template] = exp.templates;
const rules = template.discovery_rules;
const keys = new Map(template.items.map((it) => [it.key, it]));
const code = (obj) => new Function('value', obj.preprocessing.find((p) => p.type === 'JAVASCRIPT').parameters[0]);

test('standalone identities, graphs, dependencies, dashboard and OIDs are self-contained', () => {
	assert.equal(exp.version, '8.0');
	assert.equal(template.templates, undefined);
	const seen = new Set();
	JSON.stringify(exp, (key, value) => {
		if (key === 'uuid') {
			assert.match(value, /^[0-9a-f]{32}$/);
			assert(!seen.has(value));
			seen.add(value);
		}
		return value;
	});
	assert.equal(keys.size, template.items.length);
	const graphKeys = [...exp.graphs];
	const all = new Set(keys.keys());
	for (const it of keys.values()) {
		if (it.type === 'TRAP' || it.type === 'SIMPLE') assert.equal(it.status, 'DISABLED');
		if (it.type === 'DEPENDENT') assert(keys.has(it.master_item.key));
		assert(!it.key.startsWith('fgate.'));
	}
	for (const rule of rules) {
		assert.equal(rule.lifetime_type,'DELETE_NEVER');
		assert.equal(rule.enabled_lifetime, ['vpn.tunnel.discovery','zfg.vpn.discovery','zfg.ipsec.discovery'].includes(rule.key)?'1h':'7d');
		assert(!all.has(rule.key));
		all.add(rule.key);
		let master = keys.get(rule.master_item.key);
		assert(master);
		if (master.type === 'DEPENDENT') master = keys.get(master.master_item.key);
		graphKeys.push(...(rule.graph_prototypes || []));
		const oids = master.snmp_oid?.slice(5, -1).split(',');
		const covered = (oid) => oids.some((base) => oid === base || oid.startsWith(base + '.'));
		if (oids) {
			const params = rule.preprocessing[0].parameters;
			for (let i=1; i<params.length; i+=3) assert(covered(params[i]));
		}
		for (const p of rule.item_prototypes) {
			assert(!all.has(p.key), p.key);
			all.add(p.key);
			if (p.type === 'TRAP') {
				assert.equal(p.status, 'DISABLED');
				continue;
			}
			if (p.key.startsWith('zfg.wan.')) {
				assert.equal(p.master_item.key,'zfg.wan.address.walk');
				assert.equal(p.preprocessing[0].type,'JSONPATH');
				assert(keys.has(p.master_item.key));
				continue;
			}
			assert.deepEqual(p.master_item,rule.master_item);
			if (oids && rule.key !== 'zfg.ipsec.discovery') assert(covered(p.preprocessing[0].parameters[0]));
			if (p.valuemap) assert(template.valuemaps.some((m) => m.name === p.valuemap.name));
		}
	}
	for (const g of graphKeys) for (const {item} of g.graph_items) {
		assert.equal(item.host, template.template);
		assert(all.has(item.key));
	}
	for (const widget of template.dashboards[0].pages[0].widgets) assert(keys.has(widget.fields[0].value.key));
});

test('empty, duplicated and malformed discovery batches fail before LLD', () => {
	for (const r of rules.filter((r) => !['zfg.ike.discovery','zfg.ipsec.discovery'].includes(r.key))) {
		const guard = code(r);
		for (const raw of ['[]', '{}', 'null', '[{}]', '[{"{#SNMPINDEX}":"x"}]', 'bad']) {
			assert.throws(() => guard(raw));
		}
		const row = {'{#SNMPINDEX}':'1.7'};
		r.preprocessing[0].parameters.forEach((x,i) => { if (!(i%3)) row[x] = '1'; });
		assert.equal(JSON.parse(guard(JSON.stringify([row]))).length,1);
		assert.throws(() => guard(JSON.stringify([row,row])));
	}
	const guard = code(rules.find((r) => r.key === 'net.if.discovery'));
	const data = Array.from({ length:100 }, (_, i) => ({
		'{#SNMPINDEX}': String(i+1), '{#IFOPERSTATUS}': i<72 ? '1':'2', '{#IFADMINSTATUS}':i<97?'1':'2',
		'{#IFALIAS}':i===1?'Internet':'', '{#IFNAME}':i ? 'port'+i : ''
	}));
	const out = JSON.parse(guard(JSON.stringify(data)));
	assert.equal(out.length,100);
	assert.equal(out[0]['{#IFNAME}'],'ifIndex-1');
	assert.equal(out[1]['{#ZFG.ROLE}'],'wan');
	assert.equal(out.filter((x)=>x['{#IFADMINSTATUS}']==='2').length,3);
});

test('optional IKE rejects ambiguous, absent or invalid observations', () => {
	const parse = code(keys.get('zfg.ike.raw'));
	for (const text of ['[]','[{"phase":"a","up":"0"}]','[{"phase":"a","up":2}]',
		'[{"phase":"a","up":0},{"phase":"a","up":1}]']) assert.throws(()=>parse(text));
	assert.equal(parse('[{"phase":"A","up":0}]'),'[{"phase":"A","up":0}]');
});

test('VPN groups survive renumbering and never convert missing rows to down', () => {
 for (const variant of ['Standalone','Migration']) {
    const t=require('../templates/ZabbixFGT-Enterprise-SNMP-'+variant+'.json').zabbix_export.templates[0];
    const snap=code(t.items.find(i=>i.key==='zfg.ipsec.snapshot'));
    const lld=t.discovery_rules.find(r=>r.key==='zfg.ipsec.discovery');
    const discover=code(lld);
    const row=(i,s,p='HQ')=>({'{#SNMPINDEX}':i,'{#PHASE1}':p,'{#VPN.STATUS}':s});
    const raw=(...rows)=>snap(JSON.stringify(rows));
    const data=raw(row('49.1',1),row('49.2',2));
    const groups=JSON.parse(discover(data));
    assert.equal(groups.length,1);
    const id=groups[0]['{#GROUPID}'];
    const proto=lld.item_prototypes[0];
    const evaluate=new Function('value',proto.preprocessing[0].parameters[0].replace('{#GROUPID}',id));
    assert.equal(evaluate(data),1);
    assert.equal(evaluate(raw(row('87.1',1),row('87.2',1))),0);
    assert.equal(evaluate(raw(row('49.1',1,'Another'))),2);
    assert.equal(evaluate(raw()),2);
    assert.throws(()=>discover(raw()));
    assert.throws(()=>raw(row('1',1),row('1',2)));
    assert.throws(()=>raw(row('1','')));
    assert.throws(()=>raw(row('1',1,'')));
    assert.equal(t.macros.find(m=>m.macro==='{$ZFG.VPN.ALWAYS.UP}').value,'0');
    assert.match(proto.trigger_prototypes[0].expression,/count\(.*5m\)>=3 and max\(.*5m\)=0 and nodata/);
    assert.equal(lld.enabled_lifetime,'1h');
    assert.equal(lld.lifetime_type,'DELETE_NEVER');
 }
});

test('both Enterprise variants raise High only above 30% and require fresh recovery', () => {
	const migration = require('../templates/ZabbixFGT-Enterprise-SNMP-Migration.json').zabbix_export.templates[0];
	for (const t of [template, migration]) {
		const rule = t.discovery_rules.find(r => r.key === 'sdwan_health.discovery');
		const loss = rule.item_prototypes.find(p => p.key.startsWith('sdwan_health.loss['));
		const high = loss.trigger_prototypes.filter(tr => tr.priority === 'HIGH');
		assert.equal(high.length, 1);
		const [tr] = high;
		assert.match(tr.name, /ISP DOWN.*\{HOST.NAME\}.*\{#IFNAME\}.*\{#HNAME\}/);
		const ref = '/' + t.template + '/' + loss.key;
		assert.equal(tr.expression, 'last('+ref+')>30 and last('+ref+')<=100 and nodata('+ref+',3m)=0');
		assert.equal(tr.recovery_mode, 'RECOVERY_EXPRESSION');
		assert.equal(tr.recovery_expression, 'last('+ref+')>=0 and last('+ref+')<=30 and nodata('+ref+',3m)=0');
	}
});

test('both variants detect physical WAN and dead probes independently from loss', () => {
	for (const t of [template,require('../templates/ZabbixFGT-Enterprise-SNMP-Migration.json').zabbix_export.templates[0]]) {
		const rule = key => t.discovery_rules.find(r=>r.key===key);
		const [wan] = rule('net.if.discovery').trigger_prototypes;
		assert.equal(wan.priority,'HIGH');
		assert.match(wan.expression,/2,6,7.*adminstatus.*=1 and nodata/);
		assert.match(wan.expression,/ZFG.WAN.MONITOR/);
		assert.equal(t.macros.find(m=>m.macro==='{$ZFG.WAN.MONITOR}').value,'2');
		const [dead] = rule('sdwan_health.discovery').item_prototypes.find(p=>p.key.startsWith('sdwan_health.state[')).trigger_prototypes;
		assert.equal(dead.priority,'HIGH');
		assert.match(dead.expression,/last\(.*\)=1 and nodata/);
		assert.match(dead.recovery_expression,/last\(.*\)=0 and nodata/);
	}
});

test('IPv4 owner is ifIndex, not the probe index. Ambiguous aliases and missing addresses are ignored',()=>{
 const walk=keys.get('zfg.wan.address.walk');
 const rows=[{name:'wan1',alias:'Fiber',descr:'Principal'},{name:'wan2',alias:'Fiber',descr:'wan2'},{name:'port3',alias:'LTE'}]
   .map((r,i)=>({...r,'{#SNMPINDEX}':String(i+1)}));
 const addr=(ip,owner)=>({'{#SNMPINDEX}':ip,owner});
 const out=JSON.parse(code(walk)(JSON.stringify([...rows,addr('192.0.2.1',2),addr('192.0.2.2',2),addr('0.0.0.0',1),addr('203.0.113.9',3)])));
 assert.equal(out['n:wan1'].ip,undefined);
 assert.equal(out['n:wan1'].note,'Principal');
 assert.equal(out['n:wan2'].note,'-');
 assert.match(out['n:wan2'].ip,/^192.0.2.1, 192.0.2.2 /);
 assert.equal(out['n:Fiber'],undefined);
 assert.equal(out['n:LTE'].ip,out['n:port3'].ip);
 for(const t of [template,require('../templates/ZabbixFGT-Enterprise-SNMP-Migration.json').zabbix_export.templates[0]]){
  assert(t.macros.some(x=>x.macro==='{$ZFG.WAN.COMMENT}'));
  const events=JSON.stringify(t).match(/WAN IPv4 ·/g);
  assert.equal(events.length,3);
 }
});
