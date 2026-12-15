/* Dashboard components. All network and inventory text is escaped at the rendering boundary. */
class ZabbixFgtEnterprise {
	static logo(v, url) {
		return /^\/(?!\/)[\w./-]+\.(png|jpg|jpeg|webp)$/i.test(url || '') && !url.includes('..')
			? `<img class="zfg-logo" src="${v._e(url)}" alt="">`
			: '';
	}
	static track(v) {
		const last = v._recent || new Map();
		v._recent = new Map();
		for (const host of v._payload?.hosts || []) {
			const history = last.get(host.hostid) || [];
			const item = (host.items || []).find((it) =>
				['system.cpu.util[fgSysCpuUsage.0]', 'fgate.cpu.util'].includes(it.key_)
			);
			const value = v._num(item);
			if (value !== null && item.lastclock !== history.at(-1)?.[0]) history.push([item.lastclock, value]);
			if (value !== null) v._recent.set(host.hostid, history.slice(-20));
		}
	}
	static spark(v, host) {
		const points = v._recent?.get(host.hostid) || [];
		if (points.length < 2) return '';
		const gap = points.at(-1)[1] - points[0][1];
		const xy = points
			.map(([, n], i) => `${(i * 65) / (points.length - 1)},${19 - Math.min(100, Math.max(0, n)) * 0.17}`)
			.join(' ');
		return `<span class="zfg-spark" title="CPU · ${points.length} muestras · Δ ${v._fmt(gap)} pp"><svg viewBox="0 0 65 20" aria-hidden="true"><polyline points="${xy}" /></svg>${gap > 0 ? '↗' : gap < 0 ? '↘' : '→'}</span>`;
	}
	static prefs(v) {
		if (v._prefs) return v._prefs;
		let current = {};
		try {
			current = JSON.parse(localStorage.getItem('zabbixfgt.look.' + v._storageScope())) || {};
		} catch {}
		return (v._prefs = {
			hide: Array.isArray(current.hide) ? current.hide : [],
			widths: current.widths || {},
			cardSize: Math.min(230, Math.max(100, Number(current.cardSize) || 135)),
			cards: Array.isArray(current.cards) ? current.cards : [],
			accent: /^#[a-f0-9]{6}$/i.test(current.accent) ? current.accent : ''
		});
	}
	static save(v) {
		try {
			localStorage.setItem('zabbixfgt.look.' + v._storageScope(), JSON.stringify(v._prefs));
		} catch {}
	}
	static cards = [
		...ZabbixFgtSnmp.cards.slice(0, 2),
		['f2Inactive', 'F2 inactivas'],
		['vpn', 'IKE caídas / evaluadas'],
		['ha', 'HA sin sincronizar'],
		['alive', 'ICMP ↑'],
		['offline', 'ICMP ↓'],
		['reach', 'Alcance ICMP'],
		['crit', 'Críticos'],
		['warn', 'Advertencias'],
		['nodata', 'Sin datos'],
		['wan', 'WAN ↑'],
		...ZabbixFgtSnmp.cards.filter(([id]) => !['f2Inactive', 'snmpUp', 'snmpDown', 'ha'].includes(id)),
		['sla', 'Fuera de SLA'],
		['license', 'Licencias en aviso']
	];
	static summary(v, all, state) {
		const prefs = this.prefs(v);
		const total = (key) => all.reduce((n, r) => n + r.stats[key], 0);
		const sum = (idx) =>
			all
				.map((r) => r.values[idx])
				.filter((x) => typeof x === 'string' && x.includes('/'))
				.reduce(
					([a, b], s) => {
						const [x, y] = s.split('/');
						return [a + parseInt(x), b + parseInt(y)];
					},
					[0, 0]
				);
		return this.cards
			.filter(([id]) => !prefs.cards.includes(id) &&
				(!state.noc || ['snmpUp','snmpDown','crit','f2Inactive','vpn','ha','sla'].includes(id)) &&
				(Number(v._payload.settings.source_mode) !== 1 || !['alive','offline','reach','vpn','license'].includes(id)))
			.map(([id, label]) => {
				if (ZabbixFgtSnmp.cards.some(([key]) => key === id)) {
					const values = all.map((r) => r.stats[id]).filter((x) => x != null);
					const n = values.reduce((a,b) => a+b, 0);
					const level = !values.length ? 'nodata' : !n || ['snmpUp','ifUp','vpnActive','vpnTotal'].includes(id)
						? 'ok' : ['snmpDown','criticalLinks'].includes(id) ? 'crit' : 'warn';
					return `<button class="${level} ${state.filter === id ? 'chosen' : ''}" data-condition="${id}"
						title="${values.length}/${all.length} equipos con datos"><small>${label}</small><b>${values.length ? n : '—'}</b></button>`;
				}
				const count = ['offline', 'alive'].includes(id)
					? total(id)
					: all.filter((r) => r.health.level === id || r.flags.includes(id)).length;
				const ratio =
					id === 'wan' ? sum(7) : id === 'vpn' ? [total('vpnDown'), total('vpnEvaluated')] : null;
				const sampled = total('alive') + total('offline');
				const unknown = (['offline', 'alive'].includes(id) && !sampled) ||
					(id === 'sla' && !all.some((r) => r.values[11] !== null)) ||
					(id === 'license' && !all.some((r) => r.values[13] !== null));
				const value = unknown ? '—' :
					id === 'reach'
						? sampled
							? ((total('alive') * 100) / sampled).toFixed(1) + '%'
							: '—'
						: ratio
							? ratio[1]
								? ratio.join('/')
								: '—'
							: id === 'alive'
								? total('alive')
								: count;
				const level =
					id === 'vpn' && !count && (!ratio[1] || total('vpnPending'))
						? 'nodata'
						: id === 'alive' || !count
							? 'ok'
							: ['crit', 'offline'].includes(id)
								? 'crit'
								: id === 'nodata'
									? 'nodata'
									: 'warn';
				const caption =
					id === 'reach'
						? 'Disponibilidad instantánea entre equipos con ICMP reciente · ' +
							sampled +
							' / ' +
							all.length
						: id === 'vpn'
							? `IKE y todas las fases 2 caídas / evaluadas · ${total('vpnPending')} pendientes de confirmar`
							: ratio
								? 'Filtrar caídas · ' + count + ' equipos'
								: label;
				return `<button class="${level} ${state.filter === id ? 'chosen' : ''}" title="${caption}" data-condition="${id === 'reach' ? 'offline' : id}" ><small>${label}</small><b>${value}</b></button>`;
			})
			.join('');
	}
	static drawer(v, main, html) {
		main.querySelector('.zfg-drawer')?.remove();
		const panel = document.createElement('div');
		panel.className = 'zfg-drawer';
		panel.setAttribute('role', 'dialog');
		panel.innerHTML = `<div class="zfg-toolbar"><button data-dismiss>Cerrar ×</button></div>${html}`;
		main.append(panel);
		const button = panel.querySelector('[data-dismiss]'),
			prior = document.activeElement;
		button.onclick = () => {
			panel.remove();
			prior?.focus();
		};
		panel.onkeydown = (e) => {
			if (e.key === 'Escape') button.click();
		};
		button.focus();
		return panel;
	}
	static bind(v, main, all, redraw) {
		const prefs = this.prefs(v);
		main.style.setProperty('--zfg-choice', prefs.accent || 'var(--zfg-accent)');
		main.querySelector('[data-layout]').onclick = () => {
			const fields = (list, key) =>
				list
					.map(
						([id, name]) =>
							`<label><input type="checkbox" data-${key} value="${id}" ${prefs[key].includes(id) ? '' : 'checked'}> ${name}</label>`
					)
					.join('');
			const panel = this.drawer(
				v,
				main,
				`<h3>Personalizar vista</h3><div class="zfg-options"><label>Color <input type="color" value="${prefs.accent || '#087453'}"></label>
   <label>Ancho de tarjetas <input type="range" data-card-size min="100" max="230" value="${prefs.cardSize || 135}"></label><h4>Indicadores</h4>${fields(this.cards, 'cards')}<h4>Columnas</h4>${fields(ZabbixFgtFleet.columns.map((c, i) => [i, c]).slice(2), 'hide')}</div>
   <div class="zfg-toolbar"><button data-defaults>Restablecer</button></div>`
			);
			panel.onchange = () => {
				prefs.cardSize = +panel.querySelector('[data-card-size]').value;
				prefs.accent = panel.querySelector('[type=color]').value;
				for (const k of ['cards', 'hide'])
					prefs[k] = [...panel.querySelectorAll(`[data-${k}]:not(:checked)`)].map((c) =>
						k === 'hide' ? +c.value : c.value
					);
				this.save(v);
				v._paintFleet();
			};
			panel.querySelector('[data-defaults]').onclick = () => {
				v._prefs = { hide: [], widths: {}, cards: [], accent: '' };
				this.save(v);
				redraw();
			};
		};
		main.querySelector('[data-renewals]').onclick = () => {
			const rows = all.map((r) => r.host);
			this.drawer(
				v,
				main,
				this.calendar(v, rows) +
					`<h3>Versiones FortiOS</h3>${[...new Set(all.map((r) => r.values[4]))].map((ver) => `<p>${v._e(ver || 'Sin datos')} · ${all.filter((r) => r.values[4] === ver).length}</p>`).join('')}`
			);
		};
	}
	static bindRows(v, body, rows) {
		const prefs = this.prefs(v),
			main = body.closest('.zfg-main');
		main.style.setProperty('--zfg-choice', prefs.accent || 'var(--zfg-accent)');
		body.querySelectorAll('[data-info]').forEach(
			(b) =>
				(b.onclick = () => {
					const r = rows.find((x) => x.host.hostid === b.dataset.info);
					const host = r.host;
					const panel = this.drawer(
						v,
						main,
						`<h3>${v._e(host.name)}</h3><div class="zfg-toolbar"><button data-open>Abrir equipo</button><button data-history>Informes</button></div>
   ${ZabbixFgtFleet.columns.map((c, i) => `<div class="zfg-line"><span>${c}</span><b>${v._e(r.values[i] ?? '—')}</b></div>`).join('')}
   ${this.calendar(v, [host])}`
					);
					panel.querySelector('[data-open]').onclick = () => v._showHost(host.hostid);
					panel.querySelector('[data-history]').onclick = () => ZabbixFgtReports.open(v, [host]);
				})
		);
		body.querySelectorAll('th [data-sort]').forEach((button) => {
			const th = button.parentElement,
				id = button.dataset.sort;
			const handle = document.createElement('span');
			handle.className = 'zfg-grip';
			handle.tabIndex = 0;
			handle.setAttribute('role', 'separator');
			handle.setAttribute('aria-orientation', 'vertical');
			const apply = (width) => {
				prefs.widths[id] = Math.min(500, Math.max(70, width));
				th.style.minWidth = prefs.widths[id] + 'px';
				handle.setAttribute('aria-valuenow', prefs.widths[id]);
			};
			if (Number.isFinite(prefs.widths[id])) apply(prefs.widths[id]);
			handle.onpointerdown = (e) => {
				e.preventDefault();
				handle.setPointerCapture(e.pointerId);
				const x = e.clientX,
					start = th.offsetWidth;
				handle.onpointermove = (ev) => apply(start + ev.clientX - x);
				handle.onlostpointercapture = () => {
					handle.onpointermove = null;
					this.save(v);
				};
			};
			handle.onkeydown = (e) => {
				if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
					e.preventDefault();
					apply(th.offsetWidth + (e.key === 'ArrowRight' ? 10 : -10));
					this.save(v);
				}
			};
			th.append(handle);
		});
	}
	static calendar(v, hosts) {
		const entries = hosts
			.flatMap((h) =>
				ZabbixFgtOps.licenses(v, h)
					.filter((l) => l.days !== null)
					.map((l) => ({ ...l, host: h.name }))
			)
			.sort((a, b) => a.expire - b.expire);
		let prev = '';
		return `<section class="zfg-calendar"><h3>Renovaciones y fin de soporte</h3>${
			entries
				.map((l) => {
					const date = new Date(l.expire * 1000),
						month = date.toLocaleDateString('es', { month: 'long', year: 'numeric', timeZone: 'UTC' });
					const title = month !== prev ? `<h4>${month}</h4>` : '';
					prev = month;
					return `${title}<div class="zfg-line"><span>${v._e(l.host)} · ${v._e(l.name)}</span><b class="zfg-health ${l.level}">${date.toISOString().slice(0, 10)} · ${l.days} d</b></div>`;
				})
				.join('') || '<p>Sin fechas disponibles</p>'
		}</section>`;
	}
	static score(v, row, settings) {
		const sla = ZabbixFgtOps.sla(v, row, settings);
		if (['dead', 'error'].includes(v._sdwanState(row.state))) return 0;
		if (sla.level === 'nodata') return null;
		const cost = sla.values.map((x) => (x.target > 0 ? Math.max(0, x.value / x.target) : x.value ? 4 : 0));
		return Math.max(0, Math.round(100 - 25 * (0.3 * cost[0] + 0.2 * cost[1] + 0.5 * cost[2])));
	}
	static sdwan(v, d, settings) {
		const active =
			d.active && !Number(d.active.state) && v._now() - d.active.lastclock <= settings.stale_minutes * 60
				? d.active.lastvalue
				: null;

		const graphs = ['latency', 'jitter', 'loss']
			.map((key, i) => {
				const ids = d.sdwan
					.map((r) => r[key]?.itemid)
					.filter(Boolean)
					.slice(0, 12);
				return ids.length > 1
					? `<button data-chart-items="${ids.join(',')}" data-chart-title="SD-WAN · ${key}" data-chart-units="${i === 2 ? '%' : 'ms'}">Comparar ${key}</button>`
					: '';
			})
			.join('');
		return `<div class="zfg-panel zfg-section"><div class="zfg-toolbar"><button data-analysis="SD-WAN">Cambios de ruta</button></div><h3>Ruta activa · ${v._e(active || 'Sin datos')}</h3><div class="zfg-toolbar">${graphs}</div>
  ${d.sdwan
		.map((row) => {
			const score = this.score(v, row, settings);
			return `<div class="zfg-line"><b>${v._e(row.interface)} · ${v._e(row.health)}</b><span>${v._e(row.contract?.role || 'Sin rol')}</span>
     <meter min="0" max="100" low="60" high="85" optimum="100" value="${score ?? 0}"></meter><strong>${score ?? '—'} / 100</strong></div>`;
		})
		.join('')}<p>Calidad estimada · consulte Informes → SD-WAN para ver cambios y tendencias.</p></div>`;
	}
	static ha(v, d) {
		return `<div class="zfg-cluster">${d.ha
			.map((r) => {
				const serial = r.serial?.lastvalue;
				const sync = v._num(r.synced);
				return `<article class="zfg-panel"><strong>${v._e(r.hostname?.lastvalue || serial || r.id)} · ${r.role}</strong>
    ${[
		['CPU', r.cpu],
		['RAM', r.memory]
	]
		.map(
			([name, item]) =>
				`<div class="zfg-line">${name}<meter value="${v._num(item) ?? 0}" min="0" max="100"></meter>${v._value(item, '%')}</div>`
		)
		.join('')}
    <small>Checksum · ${r.hashStatus}</small><small>Última sincronización correcta · ${sync > 0 && sync <= v._now() ? v._age(sync) : 'Sin datos'}</small></article>`;
			})
			.join('')}</div>`;
	}
}
