/* Snapshot calculations only. Counters with no observations stay null. */
class ZabbixFgtSnmp {
	static cards = [
		['snmpUp', 'SNMP ↑'], ['snmpDown', 'SNMP ↓'], ['stale', 'Datos obsoletos'],
		['f2Inactive', 'F2 inactivas'], ['vpnActive', 'VPN activas'], ['vpnPartial', 'VPN parciales'],
		['vpnTotal', 'Grupos VPN'], ['pending', 'VPN pendientes'], ['ha', 'HA sin sincronizar'],
		['ifUp', 'Interfaces ↑'], ['ifDown', 'Interfaces ↓'], ['errors', 'Con errores'],
		['saturated', 'Interfaces saturadas'], ['cpuHigh', 'CPU alta'], ['ramHigh', 'RAM alta'],
		['diskLow', 'Disco crítico'], ['alerts', 'Problemas por equipo'], ['criticalLinks', 'Enlaces críticos ↓']
	];

	static read(v, host, data, settings) {
		const s = data.vpnStats, num = (it) => v._num(it);
		const available = num(data.collectors.find((i) => i.key_ === ZabbixFgtMetrics.collectors[0]));
		const snmp = host.enabled && [1, 0].includes(available);
		const stale = (host.items || []).filter((it) => ZabbixFgtMetrics.core.includes(it.key_)
			&& Number(it.lastclock) > 0 && !Number(it.state));
		const disk = num(data.disk_free_pct), used = num(data.disk_util);
		const threshold = (value, limit) => value === null || limit == null ? null : Number(value >= limit);
		const rows = data.interfaces.filter((r) => !r.expected_down && !r.adminDown);
		const observed = (values, predicate) => {
			const known = values.filter((x) => x !== null);
			return known.length ? known.filter(predicate).length : null;
		};
		const states = rows.map((r) => {
			const state = v._interfaceStatus(r.status, r).class;
			return state === 'unknown' || !r.status ? null : state;
		});
		const down = (x) => ['down', 'not-present', 'lower-down'].includes(x);
		return {
			snmpUp: snmp ? available : null, snmpDown: snmp ? 1 - available : null,
			stale: stale.length ? Number(stale.some((it) => v._now() - it.lastclock > settings.stale_minutes * 60)) : null,
			vpnTotal: s.total || null, f2Inactive: s.f2Evaluated ? s.f2Inactive : null,
			vpnActive: s.evaluated ? s.up + s.active : null, vpnPartial: s.f2Evaluated ? s.partial : null,
			pending: s.total ? s.pending : null,
			ifUp: observed(states, (x) => x === 'up'), ifDown: observed(states, down),
			criticalLinks: observed(states.filter((_, i) => rows[i].critical), down),
			errors: observed(rows.map((r) => {
				const rates = [num(r.in_errors), num(r.out_errors)];
				return rates.some((x) => x > 0) ? 1 : rates.includes(null) ? null : 0;
			}), Boolean),
			saturated: observed(rows.map((r) => threshold(ZabbixFgtOps.capacity(v, r).util, settings.bandwidth_warn)), Boolean),
			cpuHigh: threshold(num(data.cpu), settings.cpu_warn),
			ramHigh: threshold(num(data.memory_util), settings.memory_warn),
			diskLow: threshold(disk !== null ? 100 - disk : used, 100 - settings.disk_free_crit),
			alerts: host.problem_count ?? null,
			ha: data.ha.some((r) => num(r.sync) === 0) ? 1 : data.ha.some((r) => num(r.sync) === 1) ? 0 : null
		};
	}

	static exportView(v, panel, tab, host, d, events) {
		if (!['interfaces', 'vpn', 'ha', 'sdwan', 'inventory'].includes(tab) && !events) return;
		const bar = document.createElement('div');
		bar.className = 'zfg-toolbar zfg-downloads';
		bar.innerHTML = (events ? '<small>Página actual</small>' : '') + ZabbixFgtExport.controls();
		panel.appendChild(bar);
		const num = (it) => v._num(it);
		const snapshot = () => {
			if (events) return [['ID', 'Severidad', 'Inicio UTC', 'Problema', 'Reconocido', 'Suprimido'],
				...events.map((ev) => [ev.eventid, ev.severity, new Date(ev.clock*1000).toISOString(),
					ev.name, ev.acknowledged, ev.suppressed])];
			if (tab === 'interfaces') {
				const links = new Map(d.interfaces.map((r) => [String(r.id), r]));
				const rows = Array.from(panel.querySelectorAll('tr[data-link-id]')).filter((tr) => !tr.hidden);
				return [['Interfaz', 'Alias', 'Estado', 'Entrada bps', 'Salida bps', 'Uso %', 'Velocidad bps'],
					...rows.map((tr) => {
						const r = links.get(tr.dataset.linkId);
						return [r.name, r.alias, v._interfaceStatus(r.status,r).label, num(r.in), num(r.out),
							ZabbixFgtOps.capacity(v,r).util, num(r.speed)];
					})];
			}
			if (tab === 'vpn') {
				const groups = d.vpnGroups.filter((g) => g.phase);
				const visible = Array.from(panel.querySelectorAll('details[data-vpn-group]'))
					.filter((el) => !el.hidden).map((el) => groups[el.dataset.vpnGroup]);
				const loose = panel.querySelector('.zfg-vpn-loose');
				const rows = visible.flatMap((g) => g.rows.map((r) => [g, r]));
				if (loose && !loose.hidden) {
					const ungrouped = d.vpns.filter((r) => !r.phase);
					Array.from(loose.querySelectorAll('tbody tr')).forEach((tr,i) => {
						if (!tr.hidden) rows.push([null, ungrouped[i]]);
					});
				}
				return [['VDOM', 'Fase 1', 'Fase 2', 'Índice', 'Estado F2', 'IKE', 'Fuente', 'Clasificación', 'Entrada bps', 'Salida bps'],
					...rows.map(([g,r]) => [r.vdom, r.phase, r.name, r.index, r.state,
						g?.ikeState ?? null, g?.source ?? 'SNMP', g?.outcome ?? null, num(r.in), num(r.out)])];
			}
			if (tab === 'sdwan') return [['Sonda', 'Enlace', 'Proveedor', 'SLA', 'Latencia ms', 'Jitter ms', 'Pérdida %'],
				...d.sdwan.map((r) => [r.health, r.interface, r.contract?.isp,
					ZabbixFgtOps.sla(v,r,v._settings(host)).label, num(r.latency), num(r.jitter), num(r.loss)])];
			if (tab === 'ha') return [['Miembro', 'Rol', 'Sincronización', 'Checksum', 'CPU %', 'RAM %', 'Sesiones'],
				...d.ha.map((r) => [r.hostname?.lastvalue, r.role, v._syncState(r.sync), r.hashStatus,
					num(r.cpu), num(r.memory), num(r.sessions)])];
			return [['Modelo', 'Serie', 'FortiOS', 'Sede', 'Fuente', 'Uptime s'],
				[d.model, d.serial, d.firmware, host.config?.site || host.inventory?.site_city, d.source, num(d.uptime)]];
		};
		ZabbixFgtExport.bind(bar, () => snapshot().map((row,i) => [i ? host.name : 'Firewall', ...row]),
			'ZabbixFGT · ' + tab, v._payload.settings);
	}

	static controls() {
		return '<div class="zfg-toolbar zfg-if-tools"><input type="search" aria-label="Buscar interfaz" placeholder="Interfaz o alias">' +
			'<select aria-label="Estado de interfaz"><option value="">Todos los estados</option>' +
			'<option value="up">UP</option><option value="down">DOWN</option><option value="disabled">Admin DOWN</option>' +
			'<option value="unknown">Sin datos</option></select>' +
			'<select aria-label="Tipo de interfaz"><option value="">Todas</option><option>WAN</option><option>VLAN</option>' +
			'<option>LAN</option><option value="critical">Críticas</option></select>' +
			'<button data-util>Top %</button></div>';
	}

	static filter(v, container, id) {
		const panel = container.querySelector('.zfg-if-tools');
		if (!panel) return;
		const input = panel.querySelector('input'), [status, type] = panel.querySelectorAll('select');
		const table = panel.parentElement.querySelector('tbody');
		const rows = Array.from(table.rows), rank = panel.querySelector('[data-util]');
		const views = (v._linkViews ??= new Map()), state = views.get(id) || {};
		views.set(id, state);
		input.value = state.search || '';
		status.value = state.status || '';
		type.value = state.type || '';
		const apply = () => {
			Object.assign(state, {search: input.value, status: status.value, type: type.value});
			for (const row of rows) {
				const d = row.dataset;
				row.hidden = !row.cells[0].textContent.toLowerCase().includes(state.search.trim().toLowerCase())
					|| !!state.status && d.state !== state.status
					|| !!state.type && !d.tags.split(' ').includes(state.type);
			}
		};
		const sort = () => {
			const order = [...rows];
			if (state.sort) order.sort((a,b) => +b.dataset.utilization - +a.dataset.utilization);
			table.append(...order);
			rank.setAttribute('aria-pressed', String(!!state.sort));
		};
		input.oninput = status.onchange = type.onchange = apply;
		rank.onclick = () => { state.sort = !state.sort; sort(); };
		if (state.sort) sort();
		apply();
	}
}
