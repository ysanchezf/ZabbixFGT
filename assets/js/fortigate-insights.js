/* Observed availability only. Never count missing selectors or sampling gaps as outages. */
class ZabbixFgtInsights {
	static grouped(rows, from, until, min) {
		if (!rows.length || rows.some((r) => !r.spans?.length)) return null;
		const edges = [];
		for (const r of rows)
			for (const [a, b, up] of r.spans) {
				edges.push([a, 1, Number(up)], [b, -1, -Number(up)]);
			}
		edges.sort((a, b) => a[0] - b[0]);
		let count = 0,
			up = 0,
			seen = 0,
			ok = 0,
			last = from,
			prior = null,
			connections = 0,
			outages = 0,
			last_down = null;
		for (const [time, n, active] of edges) {
			const dt = time - last;
			if (dt > 0) {
				const state = count === rows.length ? up === count : null;
				if (state !== null) {
					seen += dt;
					if (state) ok += dt;
					if (prior === true && !state) {
						outages++;
						last_down = last;
					}
					if (prior === false && state) connections++;
				}
				prior = state;
			}
			count += n;
			up += active;
			last = time;
		}
		const coverage = (100 * seen) / (until - from);
		return {
			coverage,
			sufficient: seen > 0 && coverage >= min,
			percent: seen ? (100 * ok) / seen : null,
			connections,
			outages,
			last_down,
			unstable: outages >= 3
		};
	}

	static phases(v, rows, from, until) {
		const groups = new Map();
		for (const r of rows) {
			if (!r.phase) continue;
			const id = JSON.stringify([r.host.hostid, r.phase]);
			if (!groups.has(id)) groups.set(id, { host: r.host, phase: r.phase, rows: [] });
			groups.get(id).rows.push(r);
		}
		const results = [];
		for (const g of groups.values()) {
			const ike = g.rows.find((r) => r.metric === 'IKE');
			const selectors = g.rows.filter((r) => r.metric === 'Estado');
			const measured = ike && (ike.sufficient || Number(v._payload.settings.source_mode) === 2);
			const status = measured ? ike : this.grouped(selectors, from, until, v._settings(g.host).min_coverage || 95);
			const volume = (direction) => {
				const samples = g.rows.filter((r) => r.metric === direction);
				if (
					!selectors.length ||
					samples.length !== selectors.length ||
					samples.some((r) => !r.sufficient || r.bytes == null)
				)
					return null;
				return samples.reduce((s, r) => s + r.bytes, 0);
			};
			results.push({
				...g,
				source: measured ? 'IKE' : 'Todas las fases 2',
				status,
				rx: volume('↓ bps'),
				tx: volume('↑ bps')
			});
		}
		return results;
	}

	static route(row) {
		const role = (name) =>
			row.roles?.find(([port]) => port.toLowerCase() === String(name).trim().toLowerCase())?.[1] || '';
		const backup = (x) => /^(backup|respaldo|secundario|secondary)$/i.test(role(x));
		const primary = (x) => /^(principal|primary|primario)$/i.test(role(x));
		return (row.events || []).map(([t, next, , prev]) => ({
			t,
			prev,
			next,
			label:
				primary(prev) && backup(next)
					? 'Conmutación a respaldo'
					: backup(prev) && primary(next)
						? 'Retorno al principal'
						: 'Cambio de ruta'
		}));
	}

	static render(v, rows, from, until, past) {
		const e = (x) => v._e(x),
			pct = (n) => (n == null ? '—' : n.toFixed(2) + '%'),
			sections = [];
		const icmp = rows.filter((r) => r.group === 'ICMP');
		if (icmp.length) {
			const valid = icmp.filter((r) => r.sufficient && r.failed != null);
			const sum = (k) => valid.reduce((a, r) => a + r[k], 0);
			const avg = valid.length ? 100 * (1 - sum('failed') / sum('seen')) : null;
			sections.push(
				`<div class="zfg-total">Disponibilidad ICMP ponderada · <b>${pct(avg)}</b> · ${valid.length}/${icmp.length} series con cobertura</div>`
			);
		}
		const bars = (title, values) =>
			`<section><h4>${title}</h4>${values
				.map(
					({ name, value, change }) =>
						`<div class="zfg-bar"><span>${e(name)}</span><span><i style="width:${Math.max(0, Math.min(100, value || 0))}%"></i></span><b>${pct(value)} ${change == null ? '' : (change > 0 ? '↗' : change < 0 ? '↘' : '→') + ' ' + Math.abs(change).toFixed(2) + ' pp'}</b></div>`
				)
				.join('')}</section>`;
		const providers = ZabbixFgtAnalytics.aggregate(rows, 'provider'),
			old = ZabbixFgtAnalytics.aggregate(past, 'provider');
		if (providers.length)
			sections.push(
				bars(
					'Disponibilidad por proveedor',
					providers.map((r) => {
						const prev = old.find((x) => x.name === r.name)?.value;
						return { ...r, change: prev != null && r.value != null ? r.value - prev : null };
					})
				)
			);
		const wan = rows.filter((r) => r.group === 'WAN' && r.metric === 'Estado');
		if (wan.length)
			sections.push(
				bars(
					'Disponibilidad de enlaces',
					wan.map((r) => ({
						name: r.host.name + ' · ' + r.name,
						value: r.sufficient ? r.percent : null
					}))
				)
			);
		const degraded = rows.filter((r) => r.limit != null && r.longest >= 900);
		if (degraded.length)
			sections.push(
				`<section><h4>Degradación sostenida de SD-WAN</h4>${degraded.map((r) => `<p>${e(r.host.name)} · ${e(r.name)} · ${e(r.metric)} por encima de ${Number(r.limit)} durante ${Math.floor(r.longest / 60)} min seguidos.</p>`).join('')}</section>`
			);
		const sustained = rows.filter((r) => r.limit == null && r.longest >= 900);
		if (sustained.length)
			sections.push(
				`<section><h4>Saturación sostenida · al menos 15 min</h4>${sustained.map((r) => `<p>${e(r.host.name)} · ${e(r.name)} ${r.metric} · ${Math.floor(r.longest / 60)} min seguidos al ${Number(r.warn ?? 75)} % o más.</p>`).join('')}</section>`
			);
		for (const r of rows.filter((x) => x.item.key_ === 'zfg.sdwan.active')) {
			const events = this.route(r);
			sections.push(
				`<section><h4>${e(r.host.name)} · Ruta observada · ${r.changes ?? '—'} cambios</h4>${events.map((x) => `<p>${new Date(x.t * 1000).toLocaleString()} · ${x.label} · ${e(x.prev)} → ${e(x.next)}</p>`).join('') || '<p>Sin transiciones confirmadas</p>'}</section>`
			);
		}
		const phases = this.phases(v, rows, from, until);
		const gb = (n) => (n === null ? '—' : (n / 1e9).toFixed(3));
		if (phases.length)
			sections.push(
				`<section class="zfg-phase-report"><h4>IPsec · disponibilidad de IKE o de selectores</h4>${phases
					.map((g) => {
						const s = g.status;
						const age = s?.last_down
							? Math.floor((until - s.last_down) / 60) + ' min antes del cierre'
							: 'Sin interrupción observada';
						return `<div class="zfg-line"><b>${e(g.host.name)} · ${e(g.phase)}</b><span>${g.source} · ${s?.sufficient ? pct(s.percent) : 'Cobertura insuficiente'} · cobertura ${pct(s?.coverage)}</span>
			<span>${s?.sufficient ? `${s.connections} recuperaciones (${g.source}) · ${age}${s.unstable ? ' · Inestable' : ''}` : '—'}</span><span>↓ ${gb(g.rx)} GB · ↑ ${gb(g.tx)} GB</span></div>`;
					})
					.join(
						''
					)}<p>Tráfico estimado según los selectores actuales. Sin IKE se calcula la disponibilidad conjunta de las fases 2. Estas interrupciones no equivalen a caídas completas de la VPN.</p></section>`
			);
		return sections.length ? `<div class="zfg-insights">${sections.join('')}</div>` : '';
	}
}
