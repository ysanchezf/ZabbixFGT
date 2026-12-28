const test = require('node:test');
const assert = require('node:assert/strict');
const read = (name) => require('../templates/ZabbixFGT-' + name + '.json').zabbix_export;
const original = read('Advanced');
const standalone = read('Enterprise-SNMP-Standalone');
const migration = read('Enterprise-SNMP-Migration');
const [target] = migration.templates;
const rules = new Map(target.discovery_rules.map((rule) => [rule.key, rule]));
const items = new Map(target.items.map((item) => [item.key, item]));
const find = (owner, key) => rules.get(owner).item_prototypes.find((p) => p.key === key);

test('migration preserves Advanced LLD ownership, masters and data types', () => {
	for (const old of original.templates[0].discovery_rules) {
		const rule = rules.get(old.key);
		assert.deepEqual(rule.master_item, old.master_item);
		for (const previous of old.item_prototypes) {
			const p = find(old.key, previous.key);
			assert.ok(p, previous.key + ' must remain under ' + old.key);
			for (const key of ['type', 'value_type', 'master_item']) {
				assert.deepEqual(p[key], previous[key], previous.key + ' ' + key);
			}
		}
	}
	for (const [copy, raw] of [['zfg.vpn.walk','vpn.tunnel.walk'], ['zfg.ha.walk','ha.members.walk']]) {
		assert.equal(items.get(copy).master_item.key, raw);
		assert.equal(items.get(raw).type, 'SNMP_AGENT');
	}
});

test('existing sensor keys, HA IDs, VDOM spelling and official numeric types survive', () => {
	for (const [key, col, label] of [['hw.sensor.discovery', 'SENSOR.ID', 'SENSOR.NAME'],
		['ha.discovery', 'HA.ID', 'HA.SN']]) {
		const script = rules.get(key).preprocessing.find((p) => p.type === 'JAVASCRIPT');
		const guard = new Function('value', script.parameters[0]);
		const row = {'{#SNMPINDEX}': '2', ['{#'+label+'}']: 'sample'};
		const id = '{#'+col+'}';
		assert.equal(JSON.parse(guard(JSON.stringify([row])))[0][id], '2');
		row[id] = '70';
		assert.equal(JSON.parse(guard(JSON.stringify([row])))[0][id], '70');
		assert.throws(() => guard('[]'));
	}
	assert.ok(find('hw.sensor.discovery','hw.sensor.status[fgHwSensorEntAlarmStatus.{#SENSOR.ID}]'));
	const mem = find('vdom.discovery','vdom.mem.usage[fgVdEntCpuUsage.{#SNMPINDEX}]');
	assert.equal(mem.value_type, 'FLOAT');
	assert.match(mem.preprocessing[0].parameters[0], /\.6\.\{#SNMPINDEX\}$/);
	assert.equal(find('net.if.discovery','net.if.in[ifHCInOctets.{#SNMPINDEX}]').value_type,'UNSIGNED');
	assert.equal(items.get('vm.memory.used[fgSysMemUsage.0]').value_type, 'FLOAT');
	assert.equal(items.get('system.cpu.util[fgSysCpuUsage.0]').history, '{$ZFG.HISTORY.SYSTEM}');
	assert.ok(target.macros.some((m) => m.macro === '{$SNMP.TIMEOUT}'));
});

test('migration has independent UUIDs, no duplicate keys and graph prototypes in the correct LLD', () => {
	const ids = new Set();
	for (const doc of [original,standalone,migration]) {
		JSON.stringify([doc.templates, doc.graphs], (k, v) => {
			if (k === 'uuid') {
				assert(!ids.has(v),v);
				ids.add(v);
			}
			return v;
		});
	}
	const keys = new Set();
	for (const obj of [...target.items,...target.discovery_rules,
		...target.discovery_rules.flatMap((rule) => rule.item_prototypes)]) {
		assert(!keys.has(obj.key), obj.key);
		keys.add(obj.key);
		if (obj.master_item) assert(items.has(obj.master_item.key));
	}
	for (const rule of rules.values()) {
		for (const graph of rule.graph_prototypes || []) {
			for (const {item} of graph.graph_items) {
				assert.equal(item.host, target.template);
				assert.ok(find(rule.key,item.key));
			}
		}
	}
	assert(!JSON.stringify(migration).includes(standalone.templates[0].template));
});

test('legacy VPN monitor fallback is identical across Enterprise and the isolated pilot', () => {
	const [pilot] = read('VPN-Compatibility').templates;
	for (const t of [pilot, target, standalone.templates[0]]) {
		const macros = t.macros.filter(m => m.macro === '{$ZFG.VPN.MONITOR}');
		assert.equal(macros.length, 1);
		assert.equal(macros[0].value, '1');
	}
	assert.equal(pilot.macros.length, 1);
	for (const key of ['items', 'discovery_rules', 'triggers', 'templates']) {
		assert.equal(pilot[key], undefined);
	}
});

for (const template of [standalone.templates[0], target]) {
 test(template.name + ' selective retention', () => {
  const values = Object.fromEntries(template.macros.map(m => [m.macro, m.value]));
  const all = template.items.concat(template.discovery_rules.flatMap(r => r.item_prototypes));
  for (const item of all) {
   if (item.history !== '0') assert.ok(values[item.history], item.key);
   if (['TEXT','CHAR'].includes(item.value_type)) assert.equal(item.trends, '0');
   else assert.ok(values[item.trends], item.key);
  }
  const days = key => values[all.find(i => i.key.startsWith(key)).history];
  assert.equal(days('vpn.tunnel.status'), '7d');
  assert.equal(days('vpn.tunnel.in'), '7d');
  assert.equal(days('ips.blocked'), '15d');
  assert.equal(days('net.if.in'), '7d');
  assert.equal(days('sdwan_health.loss'), '30d');
  const rule = template.discovery_rules.find(r => r.key === 'net.if.discovery');
  const run = new Function('value', rule.preprocessing.find(p=>p.type==='JAVASCRIPT').parameters[0]);
  const input = ['wan1','port2','tunnel'].map((name,i)=>({'{#SNMPINDEX}':i+1,'{#IFNAME}':name,'{#IFOPERSTATUS}':1,'{#ZFG.IFTYPE}':[131,6,131][i]}));
  assert.deepEqual(JSON.parse(run(JSON.stringify(input))).map(r=>r['{#ZFG.RETENTION}']), ['WAN','LAN','VIRTUAL']);
  assert.deepEqual(rule.overrides.map(r=>[values[r.operations[0].history],values[r.operations[0].trends]]), [['30d','365d'],['7d','90d']]);
 });
}
