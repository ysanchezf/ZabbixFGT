/* ZabbixFGT · multi-site overview */
class ZabbixFgtFleet {
	static columns = [
		'Firewall',
		'Estado',
		'Sede',
		'Modelo',
		'FortiOS',
		'CPU %',
		'RAM %',
		'WAN ↑',
		'Uso WAN %',
		'Proveedor',
		'F2 inactivas · IKE caídas',
		'SLA',
		'HA',
		'Licencias',
		'Problemas'
	];
	static row(v, host) {
		const data = v._prepare(host, true),
			health = ZabbixFgtMetrics.health(host, v._now(), v._payload.settings.stale_minutes),
			settings = v._settings(host);
		const wan = data.wan.filter((r) => !r.expected_down && !r.adminDown);
		const levels = wan.map((r) => v._interfaceStatus(r.status, r).class.split(' ')[0]);
		const down = levels.filter((s) => ['down', 'not-present', 'lower-down'].includes(s)).length;
		const traffic = wan.map((r) => ZabbixFgtOps.capacity(v, r).util).filter((x) => x !== null);
		const peak = traffic.length ? Math.max(...traffic) : null;
		const vpn = data.vpnStats;
		const active = v._num(data.vpn_active);
		const absent = {
			7: !wan.length ? (data.discoveredInterfaces ? 'Sin WAN asignada' : 'Sin interfaces') : null,
			8: wan.length && peak === null ? 'Sin tasa o capacidad' : null,
			10: !vpn.total ? (vpn.unmapped ? 'Sin fase 1' : active > 0 ? 'Sin selectores' : null) : null,
			11: !data.sdwan.length ? 'Sin sondas' : null,
			12: !data.ha.length && [2, 3].includes(v._num(data.ha_mode)) ? 'Sin miembros' : null
		};
		const review =
			vpn.conflict ||
			vpn.partial ||
			vpn.inactive ||
			vpn.idle ||
			data.vpnGroups.some((g) => g.ikeState === 'down' && g.outcome === 'unknown');
		const vpnFault = vpn.down || review;
		const sla = data.sdwan.map((r) => ZabbixFgtOps.sla(v, r, settings).level);
		const sync = data.ha.map((r) => {
			const state = v._num(r.sync);
			return [0, 1].includes(state) ? state : null;
		});
		const alerts = data.licenses.filter((l) => ['warn', 'crit'].includes(l.level)).length;
		const bad = sla.includes('crit'),
			badSync = sync.includes(0);
		const ratio = (values, match, unknown) =>
			values.some((x) => x !== unknown)
				? `${values.filter((x) => x === match).length}/${values.length}${values.includes(unknown) ? ' ?' : ''}`
				: null;
		const cpu = v._num(data.cpu),
			memory = v._num(data.memory_util);
		const providers = [...new Set(wan.map((r) => r.contract?.isp).filter(Boolean))].join(', ');
		const site = host.config?.site || host.inventory?.site_city || null;
		const values = [
			host.name,
			health.label,
			site,
			data.model,
			data.firmware,
			cpu,
			memory,
			ratio(levels, 'up', 'unknown'),
			peak,
			providers || null,
			ZabbixFgtVpn.count(vpn) + (vpn.pending ? ` · Pendientes ${vpn.pending}` : ''),
			ratio(sla, 'ok', 'nodata'),
			ratio(sync, 1, null),
			data.licenses.length ? alerts : null,
			host.problem_count
		];
		const flags = [];
		const counters = ZabbixFgtSnmp.read(v, host, data, settings);
		for (const [id] of ZabbixFgtSnmp.cards) if (counters[id] > 0 && id !== 'ha') flags.push(id);
		if (down) flags.push('wan');
		if (data.firmwareUpdates > 0) flags.push('firmware');
		if (vpn.down) flags.push('vpn');
		if (review) flags.push('vpnReview');
		if (bad) flags.push('sla');
		if (badSync) flags.push('ha');
		if (alerts) flags.push('license');
		if (peak !== null && peak >= settings.bandwidth_warn) flags.push('load');
		const ping = v._num(data.ping);
		const alive = Number(
			host.enabled && ping === 1 && ZabbixFgtMetrics.fresh(data.ping, v._now(), settings.stale_minutes)
		);
		const allDown = wan.length > 0 && down === wan.length;
		const alert = down || bad || badSync || vpnFault || alerts || flags.includes('load');
		if (host.enabled && !host.maintenance && health.level === 'ok' &&
			(counters.criticalLinks || counters.diskLow || counters.cpuHigh || counters.ramHigh)) {
			Object.assign(health, { level: counters.criticalLinks || counters.diskLow ? 'crit' : 'warn',
				label: counters.criticalLinks ? 'Enlace crítico caído' : counters.diskLow ? 'Disco crítico' :
					counters.cpuHigh ? 'CPU alta' : 'RAM alta' });
		}
		if (host.enabled && !host.maintenance && health.level !== 'crit') {
			if (allDown) Object.assign(health, { level: 'crit', label: 'Todas las WAN caídas' });
			else if (alert && health.level === 'ok')
				Object.assign(health, {
					level: 'warn',
					label: down
						? 'WAN caída'
						: vpnFault
							? vpn.down
								? 'VPN caída'
								: vpn.conflict
									? 'IKE y F2 inconsistentes'
									: vpn.partial
										? 'VPN parcial'
										: vpn.idle || vpn.inactive
											? 'F2 inactivas'
											: 'Revisar IKE'
							: badSync
								? 'HA sin sincronizar'
								: bad
									? 'Fuera de SLA'
									: alerts
										? 'Revisar licencias'
										: 'WAN saturada'
				});
			else if (
				health.level === 'ok' &&
				(levels.includes('unknown') ||
					(active > 0 && !data.vpns.length) ||
					vpn.pending ||
					vpn.unmapped ||
					sync.includes(null) ||
					sla.includes('nodata'))
			)
				Object.assign(health, { level: 'nodata', label: 'Datos incompletos' });
		}
		values[1] = health.label;
		if (host.problem_count > 0) flags.push('events');
		return {
			host,
			health,
			site,
			values,
			absent,
			flags,
			peak,
			down,
			priority: ['crit', 'warn', 'nodata', 'maintenance', 'ok'].indexOf(health.level),
			issues: flags.filter((x) => !['ifUp','vpnActive','vpnTotal','snmpUp'].includes(x)).length,
			stats: {
				...counters,
				vpnDown: vpn.down,
				vpnEvaluated: vpn.ikeEvaluated,
				vpnPending: vpn.pending,
				alive,
				offline: Number(
					host.enabled &&
						ping === 0 &&
						ZabbixFgtMetrics.fresh(data.ping, v._now(), settings.stale_minutes)
				)
			},
			haystack: [...values, ...(host.groups || []), host.technical_name].join(' ').toLowerCase()
		};
	}
	static sorted(rows, state) {
		const dir = state.desc ? -1 : 1;
		return [...rows].sort((a, b) => {
			const k = state.sort;
			if (k === 1)
				return (
					dir *
					(a.priority - b.priority || b.issues - a.issues || b.host.problem_count - a.host.problem_count)
				);
			const x = a.values[k],
				y = b.values[k];
			if (x == null || y == null) return Number(x == null) - Number(y == null);
			return (
				dir *
				(typeof x === 'number' && typeof y === 'number'
					? x - y
					: String(x).localeCompare(String(y), undefined, { numeric: true }))
			);
		});
	}
	static render(v, main, hosts) {
		const state = (v._fleetState ??= {
			sort: 1,
			desc: false,
			filter: '',
			group: '',
			model: '',
			firmware: '',
			site: '',
			map: false,
			noc: false
		});
		const all = hosts.map((host) => this.row(v, host));
		for (const [key, read] of [
			['group', (r) => r.host.groups || []],
			['model', (r) => [r.values[3]]],
			['firmware', (r) => [r.values[4]]],
			['site', (r) => [r.site]]
		]) {
			if (state[key] && !all.some((r) => read(r).includes(state[key]))) state[key] = '';
		}
		const e = (x) => v._e(x);
		const select = (
			key,
			caption,
			values
		) => `<select aria-label="${e(caption)}" data-choice="${key}"><option value="">${e(caption)}</option>
    ${values.map(([id, label]) => `<option value="${e(id)}" ${state[key] === id ? 'selected' : ''}>${e(label)}</option>`).join('')}</select>`;
		const list = (f) => [...new Set(all.flatMap(f).filter(Boolean))].sort().map((a) => [a, a]);
		const levels = [
			['crit', 'Críticos'],
			['warn', 'Advertencias'],
			['nodata', 'Sin datos'],
			['maintenance', 'Mantenimiento'],
			['ok', 'Normales']
		];
		const conditions = [
			...levels,
			...ZabbixFgtSnmp.cards.filter(([id]) => id !== 'ha'),
			['alive', 'ICMP activo'],
			['offline', 'ICMP caído'],
			['wan', 'WAN caída'],
			['vpn', 'VPN caídas confirmadas'],
			['vpnReview', 'Revisar IKE o fase 2'],
			['firmware', 'FortiOS disponible'],
			['sla', 'Fuera de SLA'],
			['ha', 'Sin sincronizar'],
			['license', 'Licencias en aviso'],
			['load', 'WAN saturada'],
			['events', 'Con problemas']
		];
		main.classList.toggle('zfg-noc', state.noc);
		main.closest('.zfg-shell').classList.toggle('zfg-wide-mode', state.noc);
		main.innerHTML = `<div class="zfg-header"><div class="zfg-title"><h2>${state.noc ? 'NOC' : 'Todos los firewalls'}</h2>
  <span class="zfg-chip">${hosts.length}</span></div><div class="zfg-toolbar">
    <button data-noc>${state.noc ? 'Salir de NOC' : 'NOC'}</button><button data-map>${state.map ? 'Tabla' : 'Mapa'}</button>
    <button data-executive>Ejecutivo</button><button data-layout>Vista</button><button data-renewals>Calendario</button><button data-global-report>Informes</button>${ZabbixFgtExport.controls()}</div></div>
    <div class="zfg-toolbar zfg-filters">${select('filter', 'Todos los estados', conditions)}
    ${select(
		'group',
		'Grupo',
		list((r) => r.host.groups || [])
	)}${select(
		'site',
		'Sede',
		list((r) => r.site)
	)}
    ${select(
		'model',
		'Modelo',
		list((r) => r.values[3])
	)}${select(
		'firmware',
		'FortiOS',
		list((r) => r.values[4])
	)}
    <button data-reset>Limpiar</button></div>
    <div class="zfg-content zfg-fleet"><div class="zfg-summary"></div><div data-fleet-body></div></div>
    <div class="zfg-footer"><span data-visible></span><span data-pagination></span><span>↑ activos / total · ? sin datos · HA sincronizados · SLA cumplidos</span></div>`;
		const body = main.querySelector('[data-fleet-body]');
		const redraw = () => this.render(v, main, hosts);
		let filtered = [];
		const paint = () => {
			main.style.setProperty('--zfg-card-width', (ZabbixFgtEnterprise.prefs(v).cardSize || 135) + 'px');
			main.querySelector('.zfg-summary').innerHTML = ZabbixFgtEnterprise.summary(v, all, state);
			const matches = all.filter(
				(r) =>
					(!state.filter ||
						r.stats[state.filter] === 1 ||
						r.flags.includes(state.filter) ||
						r.health.level === state.filter) &&
					(!state.group || r.host.groups?.includes(state.group)) &&
					(!state.site || state.site === r.site) &&
					(!state.model || state.model === r.values[3]) &&
					(!state.firmware || state.firmware === r.values[4]) &&
					r.haystack.includes(v._query.trim().toLowerCase())
			);
			filtered = this.sorted(matches, state.noc ? { sort: 1 } : state);
			const size = Number(v._payload.settings.fleet_size) || 50;
			const pages = Math.max(1, Math.ceil(filtered.length / size));
			if (state.search !== v._query) state.page = 0;
			state.search = v._query;
			state.page = Math.min(state.page || 0, pages - 1);
			const visible = state.noc ? this.nocRows(filtered, v) : filtered.slice(state.page * size, (state.page + 1) * size);
			const pager = main.querySelector('[data-pagination]');
			pager.hidden = state.noc || pages === 1;
			pager.innerHTML = `<button data-back ${!state.page ? 'disabled' : ''}>Anterior</button> ${state.page+1} / ${pages} <button data-forward ${state.page+1 >= pages ? 'disabled' : ''}>Siguiente</button>`;
			pager.querySelector('[data-back]').onclick = () => { state.page--; paint(); };
			pager.querySelector('[data-forward]').onclick = () => { state.page++; paint(); };
			main.querySelector('[data-visible]').textContent =
				`${filtered.length} / ${hosts.length} · ${v._age(v._payload.generated_at)}`;
			const cols = state.noc
				? [0, 1, 2, 5, 6, 7, 8, 10, 11, 12, 14]
				: this.columns
						.map((_, i) => i)
						.filter((i) => i < 2 || !ZabbixFgtEnterprise.prefs(v).hide.includes(i));
			body.innerHTML =
				(state.map ? this.map(v, filtered) : '') +
				`<div class="zfg-table-wrap"><table class="zfg-table"><thead><tr>
    ${cols.map((i) => `<th aria-sort="${(state.noc ? 1 : state.sort) !== i ? 'none' : !state.noc && state.desc ? 'descending' : 'ascending'}"><button data-sort="${i}" ${state.noc ? 'disabled' : ''}>${this.columns[i]}${(state.noc ? 1 : state.sort) === i ? (!state.noc && state.desc ? ' ▾' : ' ▴') : ''}</button></th>`).join('')}</tr></thead>
    <tbody>${visible
		.map(
			(r) =>
				`<tr>${cols
					.map((i) => {
						const value = r.values[i];
						if (!i)
							return `<td><button data-info="${e(r.host.hostid)}" title="Vista rápida" aria-label="Vista rápida">⋯</button><button data-select="${e(r.host.hostid)}">${e(value)}</button></td>`;
						if (i === 5)
							return `<td>${value == null ? '—' : v._fmt(value)} ${ZabbixFgtEnterprise.spark(v, r.host)}</td>`;
						if (i === 1)
							return `<td><span class="zfg-health ${r.health.level}">${e(value)}</span></td>`;
						if (r.absent[i])
							return `<td><button class="zfg-inspect" data-inspect="${e(r.host.hostid)}" title="Abrir diagnóstico">${r.absent[i]}</button></td>`;
						const flag = {
							7: 'wan',
							8: 'load',
							10: 'vpn',
							11: 'sla',
							12: 'ha',
							13: 'license',
							14: 'events'
						}[i];
						return `<td class="${r.flags.includes(flag) ? 'zfg-alert' : ''}">${e(typeof value === 'number' ? v._fmt(value) : (value ?? '—'))}</td>`;
					})
					.join('')}</tr>`
		)
		.join('')}</tbody></table></div>`;
			body.querySelectorAll('[data-sort]').forEach(
				(b) =>
					(b.onclick = () => {
						if (state.noc) return;
						const col = Number(b.dataset.sort);
						state.desc = state.sort === col ? !state.desc : false;
						state.sort = col;
						state.page = 0;
						paint();
					})
			);
			body.querySelectorAll('[data-inspect]').forEach(
				(b) =>
					(b.onclick = () => {
						this.leave(v);
						v._showHost(b.dataset.inspect, 'audit');
					})
			);
			body.querySelectorAll('[data-select]').forEach(
				(b) =>
					(b.onclick = () => {
						this.leave(v);
						v._showHost(b.dataset.select);
					})
			);
			body.querySelectorAll('circle[data-select]').forEach(
				(circle) =>
					(circle.onkeydown = (event) => {
						if (event.key === 'Enter' || event.key === ' ') {
							event.preventDefault();
							circle.onclick();
						}
					})
			);
			ZabbixFgtEnterprise.bindRows(v, body, visible);
			v._translate(main);
		};
		v._paintFleet = paint;
		main.querySelectorAll('[data-choice]').forEach(
			(s) =>
				(s.onchange = () => {
					state[s.dataset.choice] = s.value;
					state.page = 0;
					paint();
				})
		);
		main.querySelector('.zfg-summary').onclick = (e) => {
			const b = e.target.closest('[data-condition]');
			if (!b) return;
			state.filter = state.filter === b.dataset.condition ? '' : b.dataset.condition;
			state.page = 0;
			main.querySelector('[data-choice="filter"]').value = state.filter;
			paint();
		};
		ZabbixFgtEnterprise.bind(v, main, all, redraw);
		main.querySelector('[data-reset]').onclick = () => {
			Object.assign(state, { filter: '', group: '', site: '', firmware: '', model: '' });
			v._query = '';
			v._renderWidget();
		};
		main.querySelector('[data-map]').onclick = () => {
			state.map = !state.map;
			redraw();
		};
		main.querySelector('[data-noc]').onclick = () => {
			if (state.noc) this.leave(v);
			else {
				state.noc = true;
				state.map = false;
				v._nocPage = 0;
				v._body.parentElement.requestFullscreen?.().catch(() => {});
				v._nocTimer = window.setInterval(
					() => {
						v._nocPage++;
						if (v._fleet && !v._modal) v._paintFleet?.();
					},
					Math.max(10, Number(v._payload.settings.page_display_period) || 30) * 1000
				);
			}
			redraw();
		};
		main.querySelector('[data-executive]').onclick = () =>
			ZabbixFgtReports.open(
				v,
				filtered.map((r) => r.host),
				'Executive'
			);
		main.querySelector('[data-global-report]').onclick = () =>
			ZabbixFgtReports.open(
				v,
				filtered.map((r) => r.host)
			);
		ZabbixFgtExport.bind(
			main,
			() => [this.columns, ...filtered.map((r) => r.values)],
			'ZabbixFGT · ' + new Date().toLocaleDateString(),
			v._payload.settings
		);
		paint();
	}
	static nocRows(rows, v) {
		if (rows.length <= 8) return rows;
		const pinned = rows.filter((r) => r.health.level === 'crit').slice(0, 3);
		const others = rows.filter((r) => !pinned.includes(r)),
			n = 8 - pinned.length,
			start = (v._nocPage % Math.ceil(others.length / n)) * n;
		return pinned.concat(others.slice(start, start + n));
	}
	static leave(v) {
		if (!v._fleetState?.noc) return;
		v._fleetState.noc = false;
		clearInterval(v._nocTimer);
		if (document.fullscreenElement === v._body.parentElement) document.exitFullscreen().catch(() => {});
	}
	static map(v, rows) {
		const sites = [];
		for (const r of rows) {
			const { location_lat: lat, location_lon: lon } = r.host.inventory || {};
			if (
				!String(lat ?? '').trim() ||
				!String(lon ?? '').trim() ||
				!(Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180)
			)
				continue;
			sites.push({ r, x: (+lon + 180) * 10, y: (90 - lat) * 10 });
		}
		if (!sites.length)
			return v._empty('Sin coordenadas', 'Configure latitud y longitud en el inventario de Zabbix.');
		const xs = sites.map((s) => s.x),
			ys = sites.map((s) => s.y);
		const width = Math.max(
			25,
			(Math.max(...xs) - Math.min(...xs)) * 1.28,
			(Math.max(...ys) - Math.min(...ys)) * 2.56
		);
		const left = (Math.max(...xs) + Math.min(...xs) - width) / 2,
			top = (Math.max(...ys) + Math.min(...ys) - width / 2) / 2;
		return `<div class="zfg-geo"><svg viewBox="${left} ${top} ${width} ${width / 2}" aria-label="Mapa de sedes">
    <path fill="var(--zfg-border)" d="${ZabbixFgtLand}"/>
    ${sites
		.map((source) =>
			v
				._prepare(source.r.host, true)
				.vpnGroups.map((t) =>
					t.sites
						.map((site) => {
							const peers = sites.filter(
								(other) =>
									other !== source && (other.r.site === site || other.r.host.name === site)
							);
							if (peers.length !== 1) return '';
							const dest = peers[0],
								state = ZabbixFgtVpn.style(t.outcome);
							return `<line class="${state}" x1="${source.x}" y1="${source.y}" x2="${dest.x}" y2="${dest.y}"><title>${v._e(t.name)} · ${ZabbixFgtVpn.outcomes[t.outcome]} · IKE ${t.ikeState}</title></line>`;
						})
						.join('')
				)
				.join('')
		)
		.join('')}
    ${sites.map(({ r, x, y }) => `<circle cx="${x}" cy="${y}" r="${width / 100}" class="${r.health.level}" role="button" tabindex="0" aria-label="${v._e(r.host.name)}" data-select="${v._e(r.host.hostid)}"><title>${v._e(r.host.name)} · ${r.health.label}</title></circle>`).join('')}</svg>
    <small>${sites.length} / ${rows.length} · Natural Earth</small></div>`;
	}
}
