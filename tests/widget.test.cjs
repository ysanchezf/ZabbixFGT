const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const manifest = require('../manifest.json');
const scripts = manifest.assets.js.map((name) =>
	fs.readFileSync(path.join(__dirname, '../assets/js', name), 'utf8')
);
const { Widget, Metrics, Client, Ops, Export, Reports, Fleet } = new Function(
	'CWidget',
	scripts.join('\n') +
		'\nreturn {Widget: ' +
		manifest.widget.js_class +
		', Metrics: ZabbixFgtMetrics, Client: ZabbixFgtClient, Ops: ZabbixFgtOps, Export: ZabbixFgtExport, Reports: ZabbixFgtReports, Fleet: ZabbixFgtFleet};'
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

test('contract capacity in each direction, site thresholds, exclusions, SLA and license windows', () => {
	const v = widget();
	const source = {
		...host,
		config: {
			exclude: 'port1',
			thresholds: { cpu_warn: 62 },
			links: {
				port2: { download: 100e6, upload: 50e6, latency: 12, isp: 'Fibra' }
			}
		},
		items: [
			item('net.if.in[ifHCInOctets.1]', 33, 'Interface port1(): Input'),
			item('net.if.in[ifHCInOctets.2]', 50e6, 'Interface port2(): Input'),
			item('net.if.out[ifHCOutOctets.2]', 45e6, 'Interface port2(): Output'),
			item(
				'sdwan_health.latency[fgVWLHealthCheckLinkLatency.8.2]',
				13,
				'SD-WAN [Internet]:[port2]: latency'
			),
			item('fgate.service.expire["fw"]', now + 4 * 86400, 'Service [FortiCare]: Expiry'),
			item('fgate.service.license["fw"]', 1, 'Service [FortiCare]: License')
		]
	};
	const data = v._prepare(source);
	assert.equal(v._settings(source).cpu_warn, 62);
	assert.equal(data.interfaces.length, 1);
	assert.equal(data.interfaces[0].is_wan, true);
	assert.equal(Ops.capacity(v, data.interfaces[0]).util, 90);
	assert.equal(Ops.sla(v, data.sdwan[0], v._settings(source)).level, 'crit');
	assert.equal(data.licenses[0].level, 'crit');
	assert.equal(data.licenses[0].days, 4);
	assert.equal(data.licenses[0].name, 'FortiCare');
	assert.equal(Reports.jobs(v, [source], 'WAN').length, 2);
});

test('gaps, hourly trends, leap month, CSV formula handling', () => {
	assert.equal(
		Metrics.segments(
			[
				[1, 1],
				[60, 3],
				[2000, 4]
			],
			3600,
			15
		).length,
		2
	);
	assert.equal(
		Metrics.segments(
			[
				[1, 1, 0, 2, 60, true],
				[3601, 2, 0, 2, 60, true]
			],
			43200,
			15
		).length,
		1
	);
	const [a, b] = Reports.range(new Date(2024, 2, 15).getTime() / 1000, 0);
	assert.equal(new Date(a * 1000).getMonth(), 1);
	assert.equal(new Date(b * 1000).getMonth(), 2);
	assert.equal(Export.csv([['=1+1', 'a"b', -4]]), '"\'=1+1","a""b","-4"');
});

test('fleet ordering and NOC priority across 10, 50 and 100 simulated hosts', () => {
	const v = widget();
	for (const n of [10, 50, 100]) {
		const rows = Array.from({ length: n }, (_, i) =>
			Fleet.row(v, {
				...host,
				hostid: String(i + 1),
				name: 'FGT' + i,
				items: [item(cpu), item('icmpping', i === n - 1 ? '0' : '1')]
			})
		);
		const sorted = Fleet.sorted(rows, { sort: 1 });
		assert.equal(sorted[0].host.hostid, String(n));
		const page = Fleet.nocRows(sorted, { _nocPage: 1 });
		assert.equal(page[0].host.hostid, String(n));
		assert.ok(page.length <= 8);
	}
});

const { Series, Analytics, Enterprise, Insights, Monitor } = new Function(
	'CWidget',
	scripts.join('\n') +
		'\nreturn {Series:ZabbixFgtSeries,Analytics:ZabbixFgtAnalytics,Enterprise:ZabbixFgtEnterprise,Insights:ZabbixFgtInsights,Monitor:ZabbixFgtMonitor}'
)(class {});
test('operational impact even without open trigger events, session-independent scope', () => {
	const v = widget(),
		wan = item('net.if.status[ifOperStatus.2]', '2', 'Interface wan1(ISP): Status');
	const h = { ...host, items: [item(api), wan] };
	v._interfacePreferences = () => ({ exclude_regex: 'wan' });
	assert.equal(v._prepare(h).interfaces.length, 0);
	assert.equal(Fleet.row(v, h).health.level, 'crit');
	assert.equal(Reports.jobs(v, [h], 'WAN').length, 1);
	assert.equal(Fleet.row(v, { ...h, maintenance: true }).health.level, 'maintenance');
	assert.equal(
		Fleet.row(v, {
			...host,
			items: [item(api), item('vpn.tunnel.status[fgVpnTunEntStatus.1]', '1', 'VPN dc: Status')]
		}).health.level,
		'nodata'
	);
});
test('short coverage, complete recoveries, gaps, availability and contract', () => {
	const job = { item: item('vpn.tunnel.status[1]'), target: 99 };
	const s = new Series(job, { stale_minutes: 1 }, 0, 600);
	s.record(0, 2);
	s.record(60, 2);
	const partial = s.finish();
	assert.equal(partial.coverage, 20);
	assert.equal(partial.sufficient, false);
	assert.equal(partial.contract, null);
	const full = new Series(job, settings, 0, 600);
	for (const [t, val] of [
		[0, 2],
		[100, 1],
		[140, 2],
		[500, 1]
	])
		full.record(t, val);
	const r = full.finish();
	assert.equal(r.failed, 140);
	assert.equal(r.mttr, 40);
	assert.equal(r.mtbf, 230);
	assert.equal(r.contract, 'Incumple');
	assert.equal(r.connections, 1);
	const other = new Series(job, { stale_minutes: 1 }, 0, 200);
	other.record(0, 2);
	other.record(10, 1);
	other.record(120, 2);
	assert.equal(other.finish().mttr, null);
});
test('directional saturation and measured capacity forecast', () => {
	const s = new Series({ item: item('net.if.in[1]'), capacity: 100, warn: 80 }, settings, 0, 600);
	s.record(0, 80);
	s.record(300, 30);
	const r = s.finish();
	assert.equal(r.saturation, 300);
	assert.equal(r.p95, 80);
	assert.equal(r.bytes, 4125);
	assert.equal(
		Analytics.forecast(
			Array.from({ length: 8 }, (_, i) => [i, i * 10]),
			100,
			true
		).days,
		3
	);
	assert.equal(
		Analytics.forecast(
			[
				[0, 1],
				[1, 2]
			],
			100,
			true
		).days,
		undefined
	);
	assert.equal(Enterprise.logo(widget(), 'https://site.invalid/a.png'), '');
	assert.equal(Enterprise.logo(widget(), '//site.invalid/a.png'), '');
});
test('batch pagination beyond 50,000, no artificial change at a page boundary', async () => {
	const v = widget(),
		jobs = ['1', '2'].map((id) => ({ host, item: { ...item('icmpping'), itemid: id } }));
	let requests = 0;
	v._client = {
		request: async (mode, id, { fg_items, fg_from, fg_until }) => {
			requests++;
			assert.equal(fg_items.length, 2);
			const next = Math.min(fg_from + 10000, fg_until),
				points = [];
			for (let i = fg_from; i < next; i++) points.push(i - fg_from, i === 20000 ? 0 : 1);
			return { next, series: { 1: points, 2: points } };
		}
	};
	const result = await Analytics.collect(v, jobs, 1, 55001, new AbortController().signal);
	assert.equal(requests, 6);
	assert.equal(result[0].count, 55000);
	assert.equal(result[0].failed, 1);
	assert.equal(result[0].outages, 1);
	assert.equal(result[1].mttr, 1);
});
test('calendar, traps, HA timestamp preprocessing and SNMP octet counters', () => {
	const t = JSON.parse(fs.readFileSync('templates/ZabbixFGT-Advanced.json')).zabbix_export.templates[0];
	const prototypes = t.discovery_rules.flatMap((d) => d.item_prototypes);
	const sync = prototypes.find((p) => p.key.startsWith('zfg.ha.synced'));
	const decode = new Function('value', sync.preprocessing[1].parameters[0].replace('{$ZFG.UTC.MINUTES}', '0'));
	assert.equal(decode('07 E9 03 01 0C 00 00 00 2D 04 00'), Date.UTC(2025, 2, 1, 16) / 1000);
	assert.equal(prototypes.filter((p) => p.units === 'bps').length, 2);
	assert.equal(t.items.find((p) => p.key === 'zfg.sdwan.active').status, 'DISABLED');
	const [a, b] = Analytics.calendar(new Date(2024, 2, 15) / 1000, 3);
	assert.equal(new Date(a * 1000).getMonth(), 1);
	assert.equal(new Date(b * 1000).getMonth(), 2);
});

test('IPsec groups selectors by exact per-host phase 1, keeping reports and failures', () => {
	const v = widget();
	const selector = (index, status, name = 'LAN') =>
		item(`vpn.tunnel.status[fgVpnTunEntStatus.${index}]`, status, `VPN ${name}: Tunnel Status`);
	const phase = (index, name) => item(`zfg.vpn.phase[${index}]`, name);
	const h = {
		...host,
		config: { vpn: { office: 'Centro' }, phase1: { LAN: 'Fallback' } },
		items: [
			item(api),
			selector('1.1', 2),
			selector('1.2', 1),
			phase('1.2', 'Office'),
			{ ...phase('1.1', ' Office '), lastclock: now - 3601 },
			item('zfg.vpn.peer[1.1]', '192.0.2.1'),
			item('zfg.vpn.peer[1.2]', '192.0.2.2')
		]
	};
	const [g] = v._prepare(h).vpnGroups;
	assert.equal(g.phase, 'Office');
	assert.equal(g.selectorState, 'partial');
	assert.equal(g.up, 1);
	assert.deepEqual(g.sites, ['Centro']);
	assert.equal(g.rows[1].peer, '192.0.2.2');
	assert.equal(Fleet.row(v, h).values[10], 'F2 0/1');
	assert.equal(Fleet.row(v, h).health.label, 'VPN parcial');
	assert.deepEqual(
		Reports.jobs(v, [h], 'VPN').map((job) => job.name),
		['Office › LAN #1.1', 'Office › LAN #1.2']
	);
	for (const [first, second, expected] of [
		[1, 1, 'down'],
		[2, 2, 'up'],
		[2, 0, 'unknown'],
		[1, 0, 'partial'],
		[0, 0, 'unknown']
	]) {
		h.items[1].lastvalue = first;
		h.items[2].lastvalue = second;
		assert.equal(v._prepare(h).vpnGroups[0].selectorState, expected);
	}
	h.items[3].lastvalue = 'office';
	assert.equal(v._prepare(h).vpnGroups.length, 2);
	h.items[3].state = 1;
	h.items[4].lastclock = now - 8000;
	assert.equal(v._prepare(h).vpnGroups[0].name, 'Fallback');
	h.config = {};
	assert.equal(v._prepare(h).vpnGroups.length, 2);
	h.items[3] = phase('1.2', '<script>');
	assert.match(v._tabContent('vpn', v._prepare(h), h, settings), /&lt;script&gt;/);
});

test('SD-WAN adds named interfaces once to WAN indicators and reports, including VLAN and multiple probes', () => {
	const v = widget();
	const h = {
		...host,
		items: [
			item(api),
			item('net.if.status[ifOperStatus.7]', 1, 'Interface port7(Fibra): Operational status'),
			item('net.if.in[ifHCInOctets.7]', 500, 'Interface port7(Fibra): Bits received'),
			item('net.if.status[ifOperStatus.70]', 1, 'Interface port70(Fibra): Operational status'),
			item('fgate.netif.status[8]', 0, 'Interface [VLAN200(Datos)]: Link status'),
			item('fgate.sdwan_health.status["1.8"]', 1, 'SD-WAN [Office]:[VLAN200]: Interface status'),
			item('sdwan_health.state[fgVWLHealthCheckLinkState.1.7]', 0, 'SD-WAN [Office]:[port7]: State'),
			item('sdwan_health.state[fgVWLHealthCheckLinkState.2.7]', 0, 'SD-WAN [Internet]:[ PORT7 ]: State')
		]
	};
	const d = v._prepare(h);
	assert.deepEqual(
		d.interfaces.filter((r) => r.is_wan).map((r) => r.name),
		['port7', 'VLAN200']
	);
	assert.deepEqual(
		d.wan.map((r) => r.name),
		['port7', 'VLAN200']
	);
	assert.equal(d.sdwan.length, 3);
	assert.equal(Fleet.row(v, h).values[7], '1/2');
	assert.equal(Reports.jobs(v, [h], 'WAN').length, 3);
	assert.equal(Reports.jobs(v, [h], 'SD-WAN').length, 3);
	assert.equal(v._prepare({ ...h, items: h.items.slice(0, 5) }).wan.length, 0);
	v._interfacePreferences = () => ({ exclude_regex: '^port7 ', deduplicate: true });
	assert.deepEqual(
		v._prepare(h).wan.map((r) => r.name),
		['VLAN200']
	);
	assert.equal(Fleet.row(v, h).values[7], '1/2');
	h.config = { exclude: 'VLAN200' };
	assert.equal(v._prepare(h).wan.length, 0);
	assert.equal(Fleet.row(v, h).values[7], '1/1');
});

test('SD-WAN-only rows expose missing interface telemetry without inferring link state or duplicating reports', () => {
	const v = widget();
	const h = {
		...host,
		items: [
			item(api),
			item('sdwan_health.state[fgVWLHealthCheckLinkState.11]', 0, 'SD-WAN [Probe]:[LTE]: State'),
			item('fgate.sdwan_health.status["2.3"]', 1, 'SD-WAN [Backup]:[lte]: Interface status'),
			item('sdwan_health.latency[fgVWLHealthCheckLinkLatency.10]', 12, 'No name')
		]
	};
	const d = v._prepare(h);
	assert.equal(d.interfaces.length, 0);
	assert.equal(d.wan.length, 1);
	assert.equal(d.wan[0].name, 'LTE');
	assert.equal(d.wan[0].probes.length, 2);
	assert.equal(Fleet.row(v, h).values[7], null);
	assert.equal(Reports.jobs(v, [h], 'WAN').length, 0);
	assert.equal(v._prepare({ ...h, config: { exclude: 'lte' } }).wan.length, 0);
});

test('only unique aliases resolve SD-WAN names, exact port names always win', () => {
	const v = widget();
	const h = {
		...host,
		items: [
			item('net.if.status[ifOperStatus.1]', 1, 'Interface port1(Carrier): Status'),
			item('sdwan_health.state[fgVWLHealthCheckLinkState.1]', 0, 'SD-WAN [Remote]: [Carrier]: State')
		]
	};
	assert.deepEqual(
		v._prepare(h).wan.map((r) => r.name),
		['port1']
	);
	h.items.push(item('net.if.status[ifOperStatus.2]', 1, 'Interface port2(Carrier): Status'));
	assert.equal(v._prepare(h).wan[0].sdwan_only, true);
	h.items.push(item('net.if.status[ifOperStatus.3]', 1, 'Interface Carrier(): Status'));
	assert.deepEqual(
		v._prepare(h).wan.map((r) => r.name),
		['Carrier']
	);
	assert.equal(v._prepare(h).wan[0].is_sdwan, true);
});

test('IKE evidence is independent of selectors, stale readings, ambiguous peers and raw dumps', () => {
	const v = widget();
	const h = {
		...host,
		items: [
			item(api),
			item('zfg.ike.status["Office"]', 0),
			item('zfg.vpn.phase[1]', 'Office'),
			item('zfg.vpn.peer[1]', '192.0.2.1'),
			item('vpn.tunnel.status[fgVpnTunEntStatus.1]', 2, 'VPN LAN: Status')
		]
	};
	v._payload.hosts = [h, { hostid: '2', name: 'Remote', interfaces_meta: [{ ip: '192.0.2.1' }] }];
	const g = v._prepare(h).vpnGroups[0];
	assert.equal(g.ikeState, 'down');
	assert.equal(g.selectorState, 'up');
	assert.equal(Fleet.row(v, h).health.label, 'IKE y F2 inconsistentes');
	assert.deepEqual(g.sites, ['Remote']);
	assert.equal(Reports.jobs(v, [h], 'VPN').length, 2);
	v._payload.hosts.push({ name: 'Other', interfaces_meta: [{ ip: '192.0.2.1' }] });
	h.items[1].lastclock = now - 901;
	assert.equal(v._prepare(h).vpnGroups[0].ikeState, 'unknown');
	assert.deepEqual(v._prepare(h).vpnGroups[0].sites, []);
	const only = v._prepare({ ...host, items: [item('zfg.ike.status["Branch"]', 1)] });
	assert.equal(only.vpnGroups[0].ikeState, 'up');
	assert.equal(only.vpnGroups[0].selectorState, 'unknown');
});
test('phase availability is the intersection of observed periods without reconnecting across gaps', () => {
	const rows = [
		{
			spans: [
				[0, 20, true],
				[20, 40, false],
				[40, 90, true]
			]
		},
		{
			spans: [
				[0, 30, true],
				[30, 45, false],
				[45, 80, true],
				[85, 100, false]
			]
		}
	];
	const status = Insights.grouped(rows, 0, 100, 95);
	assert.equal(status.coverage, 85);
	assert.equal(status.sufficient, false);
	assert.equal(status.connections, 1);
	assert.equal(status.outages, 1);
	assert.equal(status.last_down, 20);
	assert.ok(Math.abs(status.percent - (100 * 55) / 85) < 0.001);
	assert.equal(Insights.grouped([...rows, { error: true }], 0, 100, 90), null);
	const series = new Series({ phase: 'A', item: item('vpn.tunnel.status[1]') }, settings, 0, 100);
	[0, 10, 40].forEach((t) => series.record(t, 2));
	series.record(60, 1);
	assert.deepEqual(series.finish().spans, [
		[0, 60, true],
		[60, 100, false]
	]);
	const phases = Insights.phases(
		widget(),
		[
			{ host, phase: 'A', metric: 'IKE', percent: 75, sufficient: true },
			{ host, phase: 'A', metric: 'Estado', spans: [[0, 100, true]] },
			{ host, phase: 'A', metric: '↓ bps', sufficient: true, bytes: 1250 }
		],
		0,
		100
	);
	assert.equal(phases[0].status.percent, 75);
	assert.equal(phases[0].rx, 1250);
	assert.equal(phases[0].tx, null);
});
test('sustained saturation requires contiguous readings and explicit route transitions use known roles', () => {
	const series = new Series({ item: item('net.if.in[1]'), capacity: 100, warn: 80 }, settings, 0, 2000);
	for (let t = 0; t <= 900; t += 60) series.record(t, 85);
	series.record(1400, 85);
	series.record(1460, 85);
	assert.equal(series.finish().longest, 900);
	const route = new Series(
		{
			item: item('zfg.sdwan.active'),
			roles: [
				['a', 'Principal'],
				['b', 'Respaldo']
			]
		},
		{ stale_minutes: 1 },
		0,
		500
	);
	route.record(0, 'a');
	route.record(30, 'b');
	route.record(60, 'a');
	route.record(300, 'b');
	assert.deepEqual(
		Insights.route(route.finish()).map((x) => x.label),
		['Conmutación a respaldo', 'Retorno al principal']
	);
});
test('provider metadata uses labelled aliases, macros take precedence and firmware expires', () => {
	const v = widget(),
		h = {
			...host,
			items: [
				item('net.if.in[ifHCInOctets.7]', 88, 'Interface wan1(ISP: Fiber | backup): In'),
				item('zfg.sdwan.active', 'wan1'),
				item('fgate.device.firmwares_avail', 2)
			]
		};
	const d = v._prepare(h);
	assert.equal(d.wan[0].contract.isp, 'Fiber');
	assert.equal(d.wan[0].contract.role, 'Respaldo');
	assert.equal(d.wan[0].flow, 'Con tráfico');
	assert.equal(d.wan[0].active, true);
	assert.equal(d.firmwareUpdates, 2);
	h.config = { links: { wan1: { isp: 'Explicit' } } };
	h.items[2].lastclock = now - 86400;
	assert.equal(v._prepare(h).firmwareUpdates, null);
	assert.equal(Reports.jobs(v, [h], 'WAN')[0].provider, 'Explicit');
	assert.equal(Monitor.metadata('LAN A').isp, undefined);
});

test('sustained probe degradation, real time windows and no inference on missing metadata', () => {
	const series = new Series({ item: item('sdwan_health.loss[1]'), limit: 5 }, settings, 0, 1200);
	for (let t = 0; t <= 900; t += 60) series.record(t, 12);
	series.record(960, 0);
	assert.equal(series.finish().longest, 900);
	assert.deepEqual(Reports.range(now, -3), [now - 3600, now]);
	assert.equal(new Date(Reports.range(now, -2)[0] * 1000).getDate(), 1);
	assert.equal(new Date(Reports.range(now, -1)[0] * 1000).getHours(), 0);
});

test('51 named VPNs with 35 inactive selectors and only three complete outages', () => {
	const v = widget();
	const h = { ...host, items: [item(snmp)] };
	for (let i = 1; i <= 51; i++) {
		h.items.push(
			item(`zfg.ike.status["P${i}"]`, i <= 3 ? 0 : 1),
			item(`zfg.vpn.phase[${i}]`, `P${i}`),
			item(`vpn.tunnel.status[fgVpnTunEntStatus.${i}]`, i <= 35 ? 1 : 2)
		);
	}
	const d = v._prepare(h);
	assert.equal(d.vpnStats.total, 51);
	assert.equal(d.vpnStats.idle, 32);
	assert.equal(d.vpnStats.up, 16);
	assert.equal(d.vpnStats.down, 3);
	assert.equal(d.vpnStats.evaluated, 51);
	assert.equal(d.vpnGroups[0].outcome, 'down');
	assert.equal(Fleet.row(v, h).values[10], 'F2 35/51 · IKE 3/51');
	assert.match(v._tabContent('vpn', d, h, settings), /Caídas confirmadas · 3/);
	assert.match(v._tabContent('vpn', d, h, settings), /Inactivos 35/);
	h.items = h.items.filter((it) => !it.key_.startsWith('zfg.ike.'));
	assert.equal(v._prepare(h).vpnStats.pending, 0);
	assert.equal(v._prepare(h).vpnStats.ikeEvaluated, 0);
	assert.equal(v._prepare(h).vpnStats.inactive, 35);
	assert.equal(v._prepare(h).vpnStats.active, 16);
	assert.equal(v._prepare(h).vpnStats.unverifiedDown, 35);
	assert.equal(Fleet.row(v, h).flags.includes('vpn'), false);
	assert.equal(Fleet.row(v, h).values[10], 'F2 35/51');
	v._payload.settings = { ...settings, source_mode: 2 };
	assert.equal(v._prepare(h).vpnStats.pending, 51);
	assert.equal(Fleet.row(v, h).values[10], 'F2 35/51 · Pendientes 51');
});

test('incomplete, orphaned and contradictory observations never confirm a VPN outage', () => {
	const v = widget();
	const base = [
		item(snmp),
		item('zfg.ike.status[Site]', 0),
		item('zfg.vpn.phase[1]', 'Site'),
		item('zfg.vpn.phase[2]', 'Site'),
		item('vpn.tunnel.status[fgVpnTunEntStatus.1]', 1),
		item('vpn.tunnel.status[fgVpnTunEntStatus.2]', 1)
	];
	const read = (items) => v._prepare({ ...host, items }).vpnStats;
	assert.equal(read(base).down, 1);
	for (const [idx, field, val] of [
		[1, 'state', 1],
		[1, 'lastclock', 0],
		[1, 'lastclock', now - 901],
		[1, 'lastclock', now + 3600],
		[5, 'state', 1],
		[5, 'lastclock', now - 901],
		[5, 'lastvalue', 0],
		[5, 'lastvalue', 2],
		[1, 'lastvalue', 1]
	]) {
		const rows = base.map((x) => ({ ...x }));
		rows[idx][field] = val;
		assert.equal(read(rows).down, 0);
		assert.equal(Fleet.row(v, { ...host, items: rows }).flags.includes('vpn'), false);
	}
	assert.equal(read(base.slice(0, 4)).evaluated, 0);
	const orphan = read(base.slice(4));
	assert.equal(orphan.unmapped, 2);
	assert.equal(orphan.total, 0);
});

test('collection checks retain separate timestamps for CPU and collector even when alerts have priority', () => {
	const snapshot = Metrics.collection(
		{ ...host, items: [item(snmp, 0), { ...item(cpu), lastclock: now - 1800 }] },
		now,
		15
	);
	assert.equal(snapshot.last, now - 1800);
	assert.match(snapshot.status, /SNMP · no disponible/);
	assert.match(snapshot.warning, /sin actualizar/);
	assert.match(Metrics.collection({ ...host, items: [], query_failed: true }, now, 15).warning, /Consulta/);
	assert.equal(
		widget()._num({ ...item('vpn.tunnel.active[fgVpnTunnelUpCount.0]', 3), lastclock: now - 901 }),
		null
	);
});

test('client limits loading time and distinguishes user cancellation from timeout and HTML', async (t) => {
	const view = { _type: 'demo', getUpdateRequestData: () => ({}) };
	const before = global.location;
	t.after(() => {
		global.location = before;
	});
	global.location = { href: 'https://demo.invalid/' };
	const mock = t.mock.method(
		global,
		'fetch',
		(_, opts) =>
			new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(opts.signal.reason)))
	);
	const ac = new AbortController();
	await assert.rejects(Client.post(view, {}, ac.signal, 5), /tardó demasiado/);
	const pending = Client.post(view, {}, ac.signal, 1000);
	ac.abort();
	await assert.rejects(pending, { name: 'AbortError' });
	mock.mock.mockImplementation(async () => new Response('<html>secret</html>'));
	await assert.rejects(Client.post(view, {}, new AbortController().signal), /Respuesta no válida/);
});

test('SNMP fallback, strict IKE, stale selectors, repeated names and VDOM isolation', () => {
	const v = widget();
	const members = [item(snmp), item('zfg.ike.status["Site"]',0)];
	for (const id of [1,2]) {
		members.push(item(`zfg.vpn.phase[${id}]`, 'Site'),
			item(`vpn.tunnel.status[fgVpnTunEntStatus.${id}]`,2,'VPN Repeated: Status'),
			item(`vpn.tunnel.in[fgVpnTunEntStatus.${id}]`,0),
			item(`vpn.tunnel.out[fgVpnTunEntStatus.${id}]`,0));
	}
	const h = {...host, items:members, config:{dynamic:'Site'}};
	const read = (mode) => {
		v._payload.settings = {...settings, source_mode:mode, critical_vpn:'Site'};
		return v._prepare(h);
	};
	assert.equal(read(0).vpnStats.conflict,1);
	assert.equal(read(2).vpnStats.evaluated,0);
	const g = read(1).vpnGroups[0];
	assert(g.duplicate && g.dynamic && g.critical);
	assert.equal(g.rate,0);
	assert.equal(g.ike,undefined);
	assert.equal(g.outcome,'active');
	members[1].lastclock = now-901;
	assert.equal(read(0).vpnStats.active,1);
	assert.equal(read(2).vpnStats.pending,1);
	members[3].lastvalue = 1;
	assert.equal(read(0).vpnStats.partial,1);
	members[3].lastclock = now-901;
	assert.equal(read(0).vpnStats.stale,1);
	assert.equal(read(0).vpnStats.evaluated,0);
	members[3].lastclock = members[1].lastclock = now;
	h.config.vdom = {'1':'north','2':'south'};
	const d = read(0);
	assert.equal(d.vpnGroups.length,2);
	assert.equal(d.vpnStats.down,0);
	assert.equal(d.vpnStats.ikeEvaluated,0);
	assert.equal(d.vpnStats.f2Inactive,1);
	assert(d.vpnGroups.every((group) => group.ambiguous));
	assert.equal(new Set(Reports.jobs(v,[h],'VPN').map((r) => r.phase)).size,2);
});

test('disabled ports and missing rates are never counted as measured failures', () => {
	const v = widget();
	const h = {...host,items:[item(snmp),item('net.if.status[ifOperStatus.9]',2,'Interface wan9(): State'),
		item('net.if.adminstatus[ifAdminStatus.9]',2,'Interface wan9(): Admin')]};
	const r = Fleet.row(v,h);
	assert.equal(r.stats.errors,null);
	assert.equal(r.stats.ifDown,null);
	assert.equal(r.down,0);
	assert.equal(r.stats.vpnTotal,null);
	assert.equal(r.stats.snmpUp,1);
	h.items[1].status = 1;
	assert.equal(v._num(h.items[1]), null);
	h.items[1].status = 0;
	h.items[2].lastvalue = 1;
	assert.equal(Fleet.row(v,h).stats.ifDown,1);
});

test('conflicting HA references do not assign a role or assume matching checksums', () => {
	const v = widget();
	const items = [item(snmp)];
	for (let i=1;i<=2;i++) {
		items.push(item(`ha.serialnumber[fgHaStatsSerial.${i}]`, 'SN'+i),
			item(`ha.primary.serialnumber[fgHaStatsMasterSerial.${i}]`,'SN'+i),
			item(`ha.checksum.global[fgHaStatsGlobalChecksum.${i}]`,'hash'+i));
	}
	const d = v._prepare({...host,items});
	assert(d.haConflict && d.hashMismatch);
	assert(d.ha.every((row)=>row.role==='—'));
});
