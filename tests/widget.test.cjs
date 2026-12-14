const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const manifest = require('../manifest.json');
const scripts = manifest.assets.js.map((name) =>
	fs.readFileSync(path.join(__dirname, '../assets/js', name), 'utf8')
);
const { Widget, Metrics, Client } = new Function(
	'CWidget',
	scripts.join('\n') +
		'\nreturn {Widget: ' +
		manifest.widget.js_class +
		', Metrics: ZabbixFgtMetrics, Client: ZabbixFgtClient};'
)(
	class {
		onInitialize() {}
	}
);

const now = 1700000000;
const settings = { stale_minutes: 15, wan_regex: 'wan|uplink', expected_down_regex: '^ssl' };
const cpu = 'fgate.cpu.util';
const api = 'fgate.api.status';
const snmp = 'zabbix[host,snmp,available]';
const item = (key_, lastvalue = '1', name = key_) => ({ key_, lastvalue, name, state: 0, lastclock: now });
const host = { enabled: true, hostid: '10', problem_count: 0, problems: [] };
const health = (items, extra = {}) => Metrics.health({ ...host, items, ...extra }, now, 15);
function widget() {
	const view = new Widget();
	view.onInitialize();
	view._now = () => now;
	view._payload = { settings, hosts: [] };
	return view;
}

test('empty, unsupported, stale and malformed values never imply normal', () => {
	assert.equal(health([]).label, 'Sin datos');
	assert.equal(health([{ ...item(api), state: '1' }]).level, 'nodata');
	assert.equal(health([{ ...item(api), lastclock: now - 901 }]).label, 'Datos obsoletos');
	assert.equal(health([item('icmpping')]).level, 'nodata');
	for (const value of [' ', null, 'Infinity', 'abc']) assert.equal(Metrics.numeric(item(cpu, value)), null);
	assert.equal(widget()._num({ ...item(cpu), lastclock: 0 }), null);
});

test('HTTP, SNMP, mixed availability and host modes', () => {
	assert.equal(health([item(api)]).level, 'ok');
	assert.equal(health([item(snmp)]).level, 'ok');
	assert.equal(health([item(api), item(snmp, '0')]).level, 'warn');
	assert.equal(health([item(api), item('icmpping', '0')]).level, 'crit');
	assert.equal(health([item(api)], { problem_count: null }).level, 'nodata');
	assert.equal(health([], { maintenance: true }).level, 'maintenance');
	assert.equal(health([], { enabled: false }).label, 'Deshabilitado');
});

test('an UP interface does not resolve an open Zabbix event', () => {
	const problem = {
		name: 'Interface wan1(ISP): Link down',
		eventid: '123',
		triggerid: '45',
		severity: 5,
		acknowledged: true,
		clock: now - 50
	};
	assert.equal(health([item(api), item('fgate.netif.status[wan1]')], { problems: [problem] }).level, 'crit');
	const row = widget()._problemRow(problem);
	assert.match(row, /triggerid=45&amp;eventid=123/);
	assert.match(row, /Reconocido/);
	assert.doesNotMatch(row, /Recuperad/);
});

test('SNMP interface metrics share an index even with deduplication disabled', () => {
	const view = widget();
	view._interfacePreferences = () => ({ deduplicate: false });
	const name = 'Interface wan1(Proveedor): ';
	const data = view._prepare({
		...host,
		items: [
			item('net.if.status[ifOperStatus.7]', '1', name + 'Operational status'),
			item('net.if.in[ifHCInOctets.7]', '50', name + 'Bits received'),
			item('net.if.out[ifHCOutOctets.7]', '60', name + 'Bits sent'),
			item('net.if.speed[ifHighSpeed.7]', '100', name + 'Speed'),
			item('fgate.netif.status[7]', '0', 'Interface [wan2(B)]: Link status')
		]
	});
	assert.equal(data.interfaces.length, 2);
	const [wan, other] = data.interfaces;
	assert.equal(view._num(wan.in), 50);
	assert.equal(view._num(wan.out), 60);
	assert.equal(view._num(wan.speed), 100);
	assert.equal(view._interfaceStatus(wan.status).class, 'up');
	assert.equal(view._interfaceStatus(other.status).class, 'down');
	assert.equal(wan.is_wan, true);
});

test('SD-WAN keeps composite indices and exact HTTP parameters', () => {
	const view = widget();
	const name = 'SD-WAN [Probe]:[wan1]: ';
	const data = view._prepare({
		...host,
		items: [
			item('sdwan_health.latency[fgVWLHealthCheckLinkLatency.8.1]', '20', name + 'Latency'),
			item('sdwan_health.loss[fgVWLHealthCheckLinkPacketLoss.8.1]', '0', name + 'Loss'),
			item('sdwan_health.loss[fgVWLHealthCheckLinkPacketLoss.9.1]', '2', name + 'Loss'),
			item('fgate.sdwan_health.latency["8.1"]', '23', name + 'Latency')
		]
	});
	assert.equal(data.sdwan.length, 3);
	assert.equal(view._num(data.sdwan[0].loss), 0);
	assert.equal(view._num(data.sdwan[0].latency), 20);
});

test('weighted averages preserve extrema and use latest item for Actual', () => {
	const points = [
		[100, 10, 1, 21, 59],
		[110, 70, 70, 70, 1]
	];
	assert.deepEqual(Metrics.statistics(points), { avg: 11, count: 60, min: 1, max: 70 });
	const view = widget();
	view._findItem = () => item(cpu, 42);
	assert.match(view._chartStats(['1'], { history: { 1: points } }, '%'), /Actual <b>42%/);
});

test('charts batch requests, deduplicate IDs and reuse results for one refresh', async () => {
	const client = new Client({});
	const calls = [];
	client.request = async (mode, id, body) => {
		calls.push(body.fg_items);
		return { history: {}, until: now };
	};
	const ids = Array.from({ length: 13 }, (_, i) => String(i + 1));
	await client.charts('10', [...ids, '1']);
	await client.charts('10', ids);
	assert.deepEqual(
		calls.map((chunk) => chunk.length),
		[12, 1]
	);
	client.close();
	assert.equal(client.cache.size, 0);
});
