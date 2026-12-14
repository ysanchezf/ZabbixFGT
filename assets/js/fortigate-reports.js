/* ZabbixFGT · history is only requested on explicit generation */
class ZabbixFgtReports {
	static jobs(v, hosts, scope) {
		const jobs = [];
		for (const host of hosts) {
			const d = v._prepare(host);
			const add = (group, name, metric, item, provider = '', limit = null) => {
				if (!item || (scope && scope !== group)) return;
				jobs.push({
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
			for (const row of d.interfaces.filter((r) => r.is_wan && !r.expected_down)) {
				for (const [key, label] of [
					['status', 'Estado'],
					['in', '↓ bps'],
					['out', '↑ bps']
				])
					add('WAN', row.name, label, row[key], row.contract?.isp);
			}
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
			for (const row of d.vpns) {
				for (const [key, label] of [
					['status', 'Estado'],
					['in', '↓ bps'],
					['out', '↑ bps']
				])
					add('VPN', row.name, label, row[key]);
			}
			for (const row of d.ha) {
				const name = row.hostname?.lastvalue || row.id;
				add('HA', name, 'Sincronización', row.sync);
				add('HA', name, 'Primario', row.primary);
			}
		}
		return jobs;
	}
	static range(until, days) {
		if (days) return [until - days * 86400, until];
		const date = new Date(until * 1000),
			y = date.getFullYear(),
			m = date.getMonth();
		return [new Date(y, m - 1, 1).getTime() / 1000, new Date(y, m, 1).getTime() / 1000];
	}
	static open(v, hosts) {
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
   <div class="zfg-modal-title"><h3>Informes</h3><button class="zfg-modal-close" aria-label="Cerrar">×</button></div>
   <div class="zfg-toolbar">
   <select data-window aria-label="Periodo"><option value="1">24 h</option><option value="7">7 d</option>
    <option value="30">30 d</option><option value="0">Mes anterior</option></select>
   <select data-scope aria-label="Métrica"><option value="">Todas</option>${['ICMP', 'WAN', 'SD-WAN', 'VPN', 'HA'].map((x) => `<option>${x}</option>`).join('')}</select>
   <button data-run>Generar</button><button data-stop hidden>Cancelar</button>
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
			progress.textContent = `${hosts.length} · ${jobs.length} consultas`;
		};
		scope.onchange = duration.onchange = reset;
		reset();
		stop.onclick = () => v._chartRequest?.abort();
		run.onclick = async () => {
			const jobs = this.jobs(v, hosts, scope.value);
			const [from, until] = this.range(v._payload.generated_at, Number(duration.value));
			const ctrl = (v._chartRequest = new AbortController());
			run.disabled = duration.disabled = scope.disabled = true;
			stop.hidden = false;
			result.replaceChildren();
			const rows = [];
			let failed = 0;
			try {
				for (const job of jobs) {
					if (ctrl.signal.aborted) break;
					progress.textContent = `${rows.length + 1} / ${jobs.length}`;
					try {
						const data = await v._client.request(
							'report',
							job.host.hostid,
							{
								fg_from: from,
								fg_until: until,
								fg_limit: String(job.limit ?? 0),
								fg_items: [String(job.item.itemid)]
							},
							ctrl.signal
						);
						rows.push({ ...job, ...data });
					} catch (error) {
						if (ctrl.signal.aborted) break;
						rows.push({ ...job, error: true });
						if (++failed >= 3) break;
					}
				}
				if (!modal.isConnected) return;
				progress.textContent = `${rows.length} / ${jobs.length} · ${failed} errores${ctrl.signal.aborted || rows.length < jobs.length ? ' · Parcial' : ''}`;
				result.dataset.total = jobs.length;
				if (rows.length) this.paint(v, result, rows, from, until);
			} finally {
				run.disabled = duration.disabled = scope.disabled = false;
				stop.hidden = true;
			}
		};
		v._translate(modal);
	}
	static paint(v, el, rows, from, until) {
		const e = (x) => v._e(x),
			date = (x) => (x ? new Date(x * 1000).toLocaleString() : null);
		const period = date(from) + ' — ' + date(until);
		const completion =
			rows.some((row) => row.error || row.partial) || rows.length < Number(el.dataset.total)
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
    ${ZabbixFgtExport.controls()}</div><div class="zfg-table-wrap"></div>`;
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
			'Muestras'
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
						: r.failed > 0
							? 'Con fallos'
							: r.percent === null
								? 'Datos'
								: 'OK',
			round(r.coverage),
			round(r.percent),
			r.failed,
			r.count && r.failed != null ? r.outages : null,
			r.count && r.bytes == null ? r.changes : null,
			date(r.last_up),
			date(r.last_down),
			r.bytes == null ? null : round(r.bytes / 1e9),
			round(r.p95),
			r.count
		];
		let visible = [];
		const render = () => {
			const rank = el.querySelector('[data-rank]').value;
			visible = rows.filter((r) =>
				Array.from(el.querySelectorAll('[data-by]')).every((s) => !s.value || r[s.dataset.by] === s.value)
			);
			if (rank)
				visible = visible
					.filter((r) => (rank === 'outages' ? r.outages > 0 : r.group === 'WAN' && r.bytes != null))
					.sort((a, b) => b[rank] - a[rank])
					.slice(0, 10);
			const events = (r) =>
				`<details><summary>${r.changes}</summary>${r.events
					.map(
						([time, state]) =>
							`<div>${e(date(time))} · ${e(state === true ? 'UP' : state === false ? 'DOWN' : state)}</div>`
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
			period
		);
		render();
	}
}
