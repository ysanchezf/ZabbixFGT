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
		assert.equal(rule.enabled_lifetime, '7d');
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
			assert.deepEqual(p.master_item,rule.master_item);
			if (oids) assert(covered(p.preprocessing[0].parameters[0]));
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
	for (const r of rules.filter((r) => r.key !== 'zfg.ike.discovery')) {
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
