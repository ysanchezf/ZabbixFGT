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
			links: this.rates(v, host, wan),
			worst: host.problems?.[0],
			severity: host.problems?.[0]?.severity ?? -1,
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
			haystack: [...values, ...wan.map((r) => r.name), ...(host.groups || []), host.technical_name].join(' ').toLowerCase()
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
	static rates(v, host, wan) {
		if (!host.enabled) return [];
		const read = (item) => {
			const n = v._num(item);
			return n !== null && n >= 0 && ZabbixFgtMetrics.fresh(item, v._now(), v._payload.settings.stale_minutes) ? n : null;
		};
		return wan.filter((r) => !r.expected_down && !r.adminDown).map((r) => {
			const rx = read(r.in), tx = read(r.out);
			const { incoming, outgoing } = ZabbixFgtOps.capacity(v, r);
			const used = [rx === null ? null : incoming, tx === null ? null : outgoing].filter(Number.isFinite);
			return { host, name: r.name, isp: r.contract?.isp || '', rx, tx,
				util: used.length ? Math.max(...used) : null, complete: rx !== null && tx !== null };
		});
	}

	static totals(v, links) {
		const sum = (key) => {
			const values = links.map((l) => l[key]).filter(Number.isFinite);
			return v._bits(values.length ? values.reduce((a, b) => a + b, 0) : null);
		};
		return `<span class="zfg-rx">↓ ${sum('rx')}</span> <span class="zfg-tx">↑ ${sum('tx')}</span>`;
	}

	static pulse(v, box, rows, state, paint) {
		const e = (s) => v._e(s);
		const links = rows.flatMap((r) => r.links);
		const measured = links.filter((l) => l.complete).length;
		const missing = rows.filter((r) => r.host.enabled && !r.links.length).length;
		const alerts = rows.filter((r) => r.host.problem_count > 0)
			.sort((a,b) => b.severity - a.severity || b.host.problem_count - a.host.problem_count);
		const unknown = rows.filter((r) => r.host.problem_count == null).length;
		const load = rows.filter((r) => r.host.enabled && (r.values[5] != null || r.values[6] != null));
		const maximum = (r) => Math.max(r.values[5] ?? -1, r.values[6] ?? -1);
		load.sort((a,b) => maximum(b) - maximum(a));
		const card = (id, title, value, detail) => `<button data-pulse="${id}" aria-expanded="${state.pulse === id}">
			<small>${title}</small><strong>${value}</strong><small>${detail}</small></button>`;
		const segments = ['crit','warn','nodata','maintenance','ok'].map((level) => {
			const n = rows.filter((r) => r.health.level === level).length;
			return n ? `<i class="${level}" style="flex:${n}"></i>` : '';
		}).join('');
		const count = (level) => rows.filter((r) => r.health.level === level).length;
		const selected = state.pulse;
		const issues = rows.filter((r) => r.health.level !== 'ok').sort((a,b) => a.priority - b.priority);
		const summary = `<div class="zfg-pulse-grid">
			${card('health','Estado de la selección',`${count('ok')} / ${rows.length} normales`,
				`<span class="zfg-stripe">${segments}</span>${count('crit')} crít. · ${count('warn')} avisos · ${count('nodata')} sin datos · ${count('maintenance')} mant.`)}
			${card('alerts','Problemas por equipo',unknown === rows.length ? '—' : `${alerts.length} ${alerts.length === 1 ? 'equipo' : 'equipos'}`,
				unknown ? `${unknown} sin consulta de problemas` : alerts.length ? e(alerts[0].host.name) : 'Sin problemas activos')}
			${card('traffic','Tráfico WAN · actual',this.totals(v,links),
				`${measured}/${links.length} WAN con ambas tasas${missing ? ` · ${missing} equipos sin WAN` : ''}`)}
			${card('load','Mayor uso de CPU o RAM',load.length ? (load[0].values[5] === maximum(load[0]) ? 'CPU ' : 'RAM ') + v._fmt(maximum(load[0]))+'%' : '—',
				load.length ? e(load[0].host.name) : 'Sin lecturas recientes')}
		</div>`;
		let content = '';
		const line = (host, label, detail, value, tab = 'overview') => `<button data-jump="${e(host.hostid)}" data-destination="${tab}">
			<span><b>${e(host.name)}</b><small>${e(host.config?.site || host.inventory?.site_city || '')}</small></span>
			<span>${label}${detail}</span><span>${value}</span></button>`;
		if (selected === 'traffic') {
			const providers = [...new Set(links.map((l) => l.isp).filter(Boolean))].sort();
			if (!providers.includes(state.isp)) state.isp = '';
			const subset = links.filter((l) => !state.isp || l.isp === state.isp);
			const key = state.rate || 'rx';
			const ordered = subset.filter((l) => key !== 'missing' || !l.complete)
				.sort((a,b) => (b[key] ?? -1) - (a[key] ?? -1));
			const max = ordered.reduce((m, l) => Math.max(m, l[key] ?? 0), key === 'util' ? 100 : 1);
			content = `<div class="zfg-pulse-tools zfg-toolbar"><select aria-label="Proveedor WAN" data-breakdown="isp"><option value="">Todos los proveedores</option>
				${providers.map((s) => `<option ${s === state.isp ? 'selected' : ''} value="${e(s)}">${e(s)}</option>`).join('')}</select>
				<select aria-label="Orden WAN" data-breakdown="rate">${[['rx','Entrada'],['tx','Salida'],['util','Uso máximo'],['missing','Lecturas incompletas']]
					.map(([k,t]) => `<option value="${k}" ${key === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
				${this.totals(v,subset)} · ${subset.length} enlaces · Últimas tasas por sentido ${key === 'missing' ? '' : key === 'util' ? '· Uso sobre contrato o puerto' : '· Barras relativas al máximo'}</div>`;
			content += this.lines(ordered.map((l) => line(l.host, e(l.name) + ' · ' + e(l.isp || 'Sin proveedor'),
				key === 'missing' || l[key] == null ? '' : `<span class="zfg-stripe"><i style="width:${100*l[key]/max}%"></i></span>`,
				`${this.totals(v,[l])}<small>${l.util == null ? '—' : v._fmt(l.util)+'%'}${l.complete ? '' : ' · Datos incompletos'}</small>`)));
		}
		if (selected === 'alerts') content = this.lines(alerts.map(({host, worst}) => line(host,
			e(worst?.name || 'Ver problemas'), worst ? `<small>${worst.acknowledged ? 'Reconocido' : 'Sin reconocer'} · ${v._age(worst.clock)}</small>` : '',
			`${Number(host.problem_count)} ${host.problem_count === 1 ? 'problema' : 'problemas'}`, 'events')));
		if (selected === 'health') content = this.lines(issues.map((r) => line(r.host, e(r.health.label), '',
			r.health.level === 'nodata' ? 'Diagnóstico ›' : 'Resumen ›', r.health.level === 'nodata' ? 'audit' : 'overview')));
		if (selected === 'load') {
			const pct = (n) => n == null ? '—' : v._fmt(n)+'%';
			content = this.lines(load.map((r) => line(r.host, `CPU ${pct(r.values[5])} · RAM ${pct(r.values[6])}`,
				`<span class="zfg-stripe"><i style="width:${Math.min(100,Math.max(0,maximum(r)))}%"></i></span>`, 'Resumen ›')));
		}
		const scroll = box.dataset.open === selected ? box.querySelector('.zfg-pulse-list')?.scrollTop : 0;
		box.dataset.open = selected || '';
		box.innerHTML = summary + content;
		const list = box.querySelector('.zfg-pulse-list');
		if (list) {
			list.scrollTop = scroll || 0;
			for (const span of list.querySelectorAll('button > span')) span.title = Array.from(span.childNodes, (node) => node.textContent).join(' ');
		}
		box.querySelectorAll('[data-pulse]').forEach((b) => b.onclick = () => {
			state.pulse = selected === b.dataset.pulse ? '' : b.dataset.pulse;
			paint();
			box.querySelector('[data-pulse="'+b.dataset.pulse+'"]').focus({preventScroll:true});
		});
		box.querySelectorAll('[data-breakdown]').forEach((s) => s.onchange = () => {
			state[s.dataset.breakdown] = s.value;
			box.querySelector('.zfg-pulse-list').scrollTop = 0;
			paint();
			box.querySelector('[data-breakdown="'+s.dataset.breakdown+'"]').focus({preventScroll:true});
		});
		box.querySelectorAll('[data-jump]').forEach((b) => b.onclick = () => {
			this.leave(v);
			v._showHost(b.dataset.jump, b.dataset.destination);
		});
	}
	static lines(items) {
		return `<div class="zfg-pulse-list">${items.join('') || '<p>Sin coincidencias en la selección</p>'}</div>`;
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
    <div class="zfg-content zfg-fleet"><div class="zfg-pulse"></div><div class="zfg-summary"></div><div data-fleet-body></div></div>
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
			if (!state.noc) this.pulse(v, main.querySelector('.zfg-pulse'), filtered, state, paint);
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
			Object.assign(state, { isp: '', rate: 'rx', pulse: '', filter: '', group: '', site: '', firmware: '', model: '' });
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
