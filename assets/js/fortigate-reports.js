/* ZabbixFGT · history is only requested on explicit generation */
class ZabbixFgtReports {
	static jobs(v, hosts, scope) {
		const jobs = [];
		const executive = scope === 'Executive';
		if (executive) scope = '';
		for (const host of hosts) {
			const d = v._prepare(host, true);
			const add = (group, name, metric, item, provider = '', limit = null, extra = {}) => {
				if (!item || (scope && scope !== group)) return;
				jobs.push({
					...extra,
					host,
					group,
					name,
					metric,
					item,
					provider,
					limit,
					site: host.config?.site || host.inventory?.site_city || ''
				});
			};
			add('ICMP', 'ICMP', 'Estado', d.ping);
			for (const row of d.interfaces.filter((r) => r.is_wan && !r.expected_down && !r.adminDown)) {
				for (const [key, label] of [
					['status', 'Estado'],
					['in', '↓ bps'],
					['out', '↑ bps']
				])
					add('WAN', row.name, label, row[key], row.contract?.isp, null, {
						capacity:
							key === 'status' ? null : ZabbixFgtOps.capacity(v, row)[key === 'in' ? 'down' : 'up'],
						warn: v._settings(host).bandwidth_warn,
						target: key === 'status' ? row.contract?.sla : null
					});
			}
			add('SD-WAN', 'Ruta', 'Activo', d.active, '', null, {
				roles: d.wan.map((r) => [r.name, r.contract?.role])
			});
			for (const row of d.sdwan) {
				const name = row.interface + ' · ' + row.health;
				add('SD-WAN', name, 'Estado', row.state, row.contract?.isp);
				for (const { key, target } of ZabbixFgtOps.sla(v, row, v._settings(host)).values)
					add(
						'SD-WAN',
						name,
						key + (key === 'loss' ? ' %' : ' ms'),
						row[key],
						row.contract?.isp,
						target
					);
			}
			for (const group of d.vpnGroups)
				if (group.ike) add('VPN', group.name, 'IKE', group.ike, '', null, { phase: group.name });
			for (const row of d.vpns) {
				for (const [key, label] of [
					['status', 'Estado'],
					['in', '↓ bps'],
					['out', '↑ bps']
				])
					add(
						'VPN',
						`${row.phase ? row.group + ' › ' : ''}${row.name} #${row.index}`,
						label,
						row[key],
						'',
						null,
						{ phase: row.phase ? row.group : '' }
					);
			}
			for (const row of d.ha) {
				const name = row.hostname?.lastvalue || row.id;
				add('HA', name, 'Sincronización', row.sync);
				add('HA', name, 'Primario', row.primary);
			}
		}
		return executive ? jobs.filter((j) => ['WAN', 'ICMP'].includes(j.group) && j.metric === 'Estado') : jobs;
	}
	static range(until, days) {
		if (days === -3) return [until - 3600, until];
		if (days === -1 || days === -2) {
			const start = new Date(until * 1000);
			start.setHours(0, 0, 0, 0);
			if (days === -2) start.setDate(1);
			return [start.getTime() / 1000, until];
		}
		if (days) return [until - days * 86400, until];
		const date = new Date(until * 1000),
			y = date.getFullYear(),
			m = date.getMonth();
		return [new Date(y, m - 1, 1).getTime() / 1000, new Date(y, m, 1).getTime() / 1000];
	}
	static open(v, hosts, initial = '') {
		const executive = initial === 'Executive';
		v._closeModal();
		v._reportHosts = hosts.map((h) => h.hostid);
		v._previousFocus = document.activeElement;
		const modal = (v._modal = document.createElement('div')),
			style = getComputedStyle(v._body);
		modal.className = 'zfg-modal zfg-report';
		modal.setAttribute('role', 'dialog');
		modal.setAttribute('aria-label', 'Informes');
		modal.setAttribute('aria-modal', 'true');
		for (const key of style)
			if (key.startsWith('--zfg-')) modal.style.setProperty(key, style.getPropertyValue(key));
		modal.innerHTML = `<div class="zfg-modal-card">
   <div class="zfg-modal-title"><h3>${executive ? 'Panel ejecutivo' : 'Informes'}</h3><button class="zfg-modal-close" aria-label="Cerrar">×</button></div>
   ${executive ? ZabbixFgtMonitor.executive(v, hosts) : ''}
   <div class="zfg-toolbar">
   <select data-window aria-label="Periodo"><option value="1">24 h</option><option value="-3">Última hora</option><option value="7">7 d</option>
    <option value="30">30 d</option><option value="90">90 d</option><option value="0">Mes anterior</option><option value="-1">Hoy</option><option value="-2">Mes en curso</option><option value="365">365 d</option></select>
   <select data-scope aria-label="Métrica">${executive ? '<option value="Executive">Disponibilidad ICMP y WAN</option>' : ''}<option value="">Todas</option>${['ICMP', 'WAN', 'SD-WAN', 'VPN', 'HA'].map((x) => `<option>${x}</option>`).join('')}</select>
   <label><input type="checkbox" data-compare> Comparar los dos últimos meses completos</label><button data-run>Generar</button><button data-stop hidden>Cancelar</button>
   <span data-progress role="status"></span></div>
   <p>Disponibilidad y SLA sobre tiempo observado. Cobertura según muestras y límite de antigüedad. El volumen es estimado.</p>
   <div data-result></div></div>`;
		(document.fullscreenElement || document.body).appendChild(modal);
		const find = (q) => modal.querySelector(q),
			close = find('.zfg-modal-close'),
			run = find('[data-run]'),
			stop = find('[data-stop]'),
			duration = find('[data-window]'),
			scope = find('[data-scope]'),
			progress = find('[data-progress]'),
			result = find('[data-result]');
		scope.value = initial;
		if (executive) duration.value = '0';
		close.onclick = () => v._closeModal();
		close.focus();
		modal.onclick = (e) => {
			if (e.target === modal) v._closeModal();
		};
		modal.onkeydown = (e) => {
			if (e.key === 'Escape') v._closeModal();
			if (e.key === 'Tab') {
				const controls = Array.from(modal.querySelectorAll('button,select,summary')).filter(
					(b) => !b.disabled && b.getClientRects().length
				);
				if (e.shiftKey && e.target === close) {
					e.preventDefault();
					controls.at(-1).focus();
				} else if (!e.shiftKey && e.target === controls.at(-1)) {
					e.preventDefault();
					close.focus();
				}
			}
		};
		const reset = () => {
			const jobs = this.jobs(v, hosts, scope.value);
			result.replaceChildren();
			run.disabled = !jobs.length;
			progress.textContent = `${hosts.length} · ${jobs.length} series · ${ZabbixFgtAnalytics.batches(jobs).length} lotes iniciales`;
		};
		scope.onchange = duration.onchange = reset;
		find('[data-compare]').onchange = (e) => {
			duration.disabled = e.target.checked;
			if (duration.disabled) duration.value = '0';
			reset();
		};
		reset();
		stop.onclick = () => v._chartRequest?.abort();
		run.onclick = async () => {
			const jobs = this.jobs(v, hosts, scope.value);
			const compare = find('[data-compare]');
			const now = v._payload.generated_at;
			const [from, until] = compare.checked
				? ZabbixFgtAnalytics.calendar(now, 3)
				: this.range(now, Number(duration.value));
			if (until <= from) {
				progress.textContent = 'Periodo aún sin observaciones';
				return;
			}
			const ctrl = (v._chartRequest = new AbortController());
			run.disabled = duration.disabled = scope.disabled = compare.disabled = true;
			stop.hidden = false;
			stop.focus();
			result.replaceChildren();
			try {
				const query = (a, b, label) =>
					ZabbixFgtAnalytics.collect(v, jobs, a, b, ctrl.signal, (n, total, failed, time) => {
						progress.textContent = `${label} · ${n} / ${total} · ${failed} errores · ${new Date(time * 1000).toLocaleDateString()}`;
					});
				const rows = await query(from, until, 'Informe');
				const past =
					compare.checked && !ctrl.signal.aborted
						? await query(...ZabbixFgtAnalytics.calendar(now, 3, 1), 'Comparativa')
						: [];
				if (!modal.isConnected) return;
				const failures = rows.filter((r) => r.error).length;
				progress.textContent = `${rows.length} / ${jobs.length} · ${failures} errores${ctrl.signal.aborted ? ' · Parcial' : ''}`;
				result.dataset.total = jobs.length;
				if (rows.length) this.paint(v, result, rows, from, until, past);
			} finally {
				run.disabled = scope.disabled = compare.disabled = false;
				duration.disabled = compare.checked;
				if (
					modal.isConnected &&
					(document.activeElement === stop || document.activeElement === document.body)
				)
					run.focus();
				stop.hidden = true;
			}
		};
		v._translate(modal);
	}
	static paint(v, el, rows, from, until, past = []) {
		const e = (x) => v._e(x),
			date = (x) => (x ? new Date(x * 1000).toLocaleString() : null);
		const period = date(from) + ' — ' + date(until);
		const completion =
			rows.some((row) => row.error || row.partial || !row.sufficient) ||
			rows.length < Number(el.dataset.total)
				? 'Parcial'
				: 'Completo';
		const select = (
			key
		) => `<select data-by="${key}" aria-label="${key === 'site' ? 'Sede' : 'Proveedor'}"><option value="">${key === 'site' ? 'Sede' : 'Proveedor'}</option>
      ${[...new Set(rows.map((r) => r[key]).filter(Boolean))]
			.sort()
			.map((x) => `<option value="${e(x)}">${e(x)}</option>`)
			.join('')}</select>`;
		el.innerHTML = `<div class="zfg-toolbar"><strong>${e(period)}</strong>${select('site')}${select('provider')}
    <select data-rank aria-label="Orden"><option value="">Todo</option><option value="bytes">Top 10 WAN · GB</option>
    <option value="outages">Top 10 · Caídas</option><option value="p95">Top 10 WAN · P95</option></select>
    ${ZabbixFgtExport.controls()}</div><div data-insights></div><div class="zfg-table-wrap"></div>`;
		el.insertAdjacentHTML('beforeend', '<div class="zfg-consolidated"></div>');
		const before = new Map(past.map((r) => [r.item.itemid, r]));
		const header = [
			'Sede',
			'Firewall',
			'Grupo',
			'Enlace',
			'Proveedor',
			'Métrica',
			'Límite',
			'Estado',
			'Cobertura %',
			'OK %',
			'Fallo s',
			'Caídas',
			'Cambios',
			'Último UP',
			'Último DOWN',
			'GB',
			'P95',
			'Muestras',
			'SLA',
			'Saturación s',
			'Máx. continuo s',
			'MTTR s',
			'MTBF s',
			'Recuperaciones',
			'TB',
			'Tendencia / día',
			'Días hasta capacidad',
			'Δ OK pp',
			'P95 estimado',
			'UP s',
			'Inestable',
			'Capacidad bps',
			'SLA objetivo %',
			'Tendencia de calidad'
		];
		const round = (x) => (x == null ? null : +x.toFixed(3));
		const values = (r) => [
			r.site,
			r.host.name,
			r.group,
			r.name,
			r.provider,
			r.metric,
			r.limit,
			r.error
				? 'Error'
				: r.partial
					? 'Parcial'
					: !r.count
						? 'Sin datos'
						: !r.sufficient
							? 'Cobertura insuficiente'
							: r.failed > 0
								? 'Con fallos'
								: r.percent === null
									? 'Datos'
									: 'OK',
			round(r.coverage),
			r.sufficient ? round(r.percent) : null,
			r.failed,
			r.count && r.failed != null ? r.outages : null,
			r.count && r.bytes == null ? r.changes : null,
			date(r.last_up),
			date(r.last_down),
			r.bytes == null ? null : round(r.bytes / 1e9),
			round(r.p95),
			r.count,
			r.contract,
			r.saturation,
			r.longest,
			round(r.mttr),
			round(r.mtbf),
			r.connections,
			r.bytes == null ? null : round(r.bytes / 1e12),
			round(r.trend),
			r.forecast,
			r.sufficient &&
			r.percent != null &&
			before.get(r.item.itemid)?.sufficient &&
			before.get(r.item.itemid).percent != null
				? round(r.percent - before.get(r.item.itemid).percent)
				: null,
			r.estimated ? 'Sí' : null,
			r.failed == null ? null : r.seen - r.failed,
			r.unstable ? 'Sí' : null,
			r.capacity,
			r.target,
			r.limit != null && r.trend != null
				? r.trend > 0
					? 'Deterioro'
					: r.trend < 0
						? 'Mejora'
						: 'Estable'
				: null
		];
		let visible = [];
		const render = () => {
			const rank = el.querySelector('[data-rank]').value;
			visible = rows.filter((r) =>
				Array.from(el.querySelectorAll('[data-by]')).every((s) => !s.value || r[s.dataset.by] === s.value)
			);
			el.querySelector('[data-insights]').innerHTML = ZabbixFgtInsights.render(
				v,
				visible,
				from,
				until,
				past
			);
			el.querySelector('.zfg-consolidated').innerHTML = ZabbixFgtAnalytics.summary(
				v,
				visible,
				past.filter((r) => visible.some((a) => a.item.itemid === r.item.itemid))
			);
			if (rank)
				visible = visible
					.filter((r) =>
						rank === 'outages'
							? r.sufficient && r.outages > 0
							: r.sufficient && r.group === 'WAN' && r.bytes != null
					)
					.sort((a, b) => b[rank] - a[rank])
					.slice(0, 10);
			const events = (r) =>
				`<details><summary>${r.changes}</summary>${r.events
					.map(
						([time, state, length]) =>
							`<div>${e(date(time))} · ${e(state === true ? 'UP' : state === false ? 'DOWN' : state)}${length == null ? '' : ' · ' + length + ' s'}</div>`
					)
					.join('')}</details>`;
			el.querySelector('.zfg-table-wrap').innerHTML =
				`<table class="zfg-table"><thead><tr>${header.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>
     ${visible
			.map(
				(r) =>
					`<tr>${values(r)
						.map((x, i) => `<td>${i === 12 && r.events?.length ? events(r) : e(x ?? '—')}</td>`)
						.join('')}</tr>`
			)
			.join('')}</tbody></table>`;
			v._translate(el);
		};
		el.querySelectorAll('select').forEach((s) => (s.onchange = render));
		ZabbixFgtExport.bind(
			el,
			() => [
				[...header, 'Desde', 'Hasta', 'Informe'],
				...visible.map((r) => [...values(r), date(from), date(until), completion])
			],
			period,
			v._payload.settings
		);
		render();
	}
}
