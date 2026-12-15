/* ZabbixFGT · IPsec selectors and their phase 1 parents */
class ZabbixFgtVpn {
	static labels = { up: 'UP', down: 'DOWN', partial: 'Parcial', unknown: 'Sin datos' };

	static outcomes = {
		down: 'Caída confirmada',
		conflict: 'Inconsistente',
		partial: 'Parcial',
		unknown: 'Sin confirmar',
		idle: 'F2 inactivas',
		up: 'Activa'
	};

	static classify(g) {
		if (!g.phase || !g.rows.length) return 'unknown';
		if (g.ikeState === 'down' && g.up) return 'conflict';
		if (g.up && g.down) return 'partial';
		if (g.unknown || g.ikeState === 'unknown') return 'unknown';
		if (g.selectorState === 'down') return g.ikeState === 'down' ? 'down' : 'idle';
		return 'up';
	}

	static stats(groups) {
		const s = {
			total: 0,
			down: 0,
			up: 0,
			idle: 0,
			partial: 0,
			unknown: 0,
			conflict: 0,
			unmapped: 0,
			missingIke: 0,
			unverifiedDown: 0,
			evaluated: 0
		};
		for (const g of groups) {
			if (!g.phase) {
				s.unmapped += g.rows.length;
				continue;
			}
			s.total++;
			s[g.outcome]++;
			if (g.ikeState === 'unknown') s.missingIke++;
			if (g.ikeState === 'unknown' && g.selectorState === 'down') s.unverifiedDown++;
			if (g.rows.length && !g.unknown && g.ikeState !== 'unknown' && g.outcome !== 'conflict') s.evaluated++;
		}
		s.pending = s.total - s.evaluated;
		return s;
	}

	static count(s) {
		return s.evaluated ? `${s.down}/${s.evaluated}` : '—';
	}

	static prepare(v, rows, exact, config = {}, hostid) {
		const parents = new Map(),
			groups = [];
		const text = (item) => {
			// The template suppresses unchanged metadata for an hour.
			if (
				!item ||
				Number(item.state ?? 0) !== 0 ||
				!(Number(item.lastclock) > 0) ||
				Number(item.lastclock) > v._now() + 60 ||
				v._now() - Number(item.lastclock) > Math.max(125, v._payload.settings.stale_minutes || 0) * 60
			)
				return '';
			return String(item.lastvalue ?? '').trim();
		};
		const lookup = (map, key) => (key && map && Object.hasOwn(map, key) ? map[key] : '');
		for (const row of rows) {
			const index = row.status.key_.match(/\[fgVpnTunEntStatus\.(\d+(?:\.\d+)*)\]$/)?.[1];
			row.index = index || row.status.itemid;
			row.state = v._vpnState(row.status);
			row.peer = index ? text(exact[`zfg.vpn.peer[${index}]`]) : '';
			row.phase = (index && text(exact[`zfg.vpn.phase[${index}]`])) || lookup(config.phase1, row.name);
			row.site = lookup(config.vpn, row.name.toLowerCase()) || lookup(config.vpn, row.phase.toLowerCase());
			// An unknown parent must never group unrelated selectors.
			let group = parents.get(row.phase);
			if (!group) {
				group = { phase: row.phase, name: row.phase || row.name, rows: [], up: 0, down: 0, unknown: 0 };
				if (row.phase) parents.set(row.phase, group);
				groups.push(group);
			}
			group.rows.push(row);
			group[row.state]++;
		}
		// IKE states are explicit observations and use 1=up, 0=down.
		for (const [key, item] of Object.entries(exact)) {
			const m = key.match(/^zfg\.ike\.status\[(?:"([^"]+)"|([^\]"]+))\]$/);
			if (!m) continue;
			const phase = (m[1] || m[2]).trim();
			if (!phase) continue;
			let g = parents.get(phase);
			if (!g) {
				g = { name: phase, phase, rows: [], up: 0, down: 0, unknown: 0 };
				groups.push(g);
				parents.set(phase, g);
			}
			g.ike = item;
		}
		// Build the peer index only once per dashboard response.
		const hosts = v._payload.hosts || [];
		let addresses =
			v._peerIndex?.hosts === hosts && v._peerIndex.size === hosts.length ? v._peerIndex.addresses : null;
		if (!addresses) {
			addresses = new Map();
			for (const host of v._payload.hosts || []) {
				for (const it of Object.values(host.interfaces_meta || {})) {
					if (String(it.useip) === '0') continue;
					const ip = String(it.ip || '').trim();
					if (!ip || ['0.0.0.0', '::', '127.0.0.1', '::1'].includes(ip)) continue;
					if (!addresses.has(ip)) addresses.set(ip, host);
					else if (addresses.get(ip) !== host) addresses.set(ip, null);
				}
			}
			v._peerIndex = { hosts, size: hosts.length, addresses };
		}
		for (const r of rows)
			if (!r.site && addresses.get(r.peer) && addresses.get(r.peer).hostid !== hostid)
				r.site = addresses.get(r.peer).name;
		for (const g of groups) {
			const value = ZabbixFgtMetrics.fresh(g.ike, v._now(), v._payload.settings.stale_minutes)
				? v._num(g.ike)
				: null;
			g.ikeState = value === 1 ? 'up' : value === 0 ? 'down' : 'unknown';
			g.selectorState = !g.rows.length
				? 'unknown'
				: g.down === g.rows.length
					? 'down'
					: g.down
						? 'partial'
						: g.unknown
							? 'unknown'
							: 'up';
			g.outcome = this.classify(g);
			g.sites = [...new Set(g.rows.map((r) => r.site).filter(Boolean))];
			if (!g.sites.length && g.phase) {
				const site = lookup(config.vpn, g.phase.toLowerCase());
				if (site) g.sites.push(site);
			}
		}
		const order = Object.keys(this.outcomes);
		return groups.sort((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome));
	}

	static badge(state) {
		return `<span class="zfg-state ${state}">${this.labels[state]}</span>`;
	}

	static table(v, rows) {
		return `<div class="zfg-table-wrap"><table class="zfg-table"><thead><tr>
			<th>Fase 2</th><th>Extremo remoto</th><th>Estado</th><th>↓</th><th>↑</th><th>Último dato</th>
			</tr></thead><tbody>${rows
				.map(
					(r) => `<tr><td><strong>${v._e(r.name)}</strong> <small>#${v._e(r.index)}</small></td>
			<td>${v._e([r.site, r.peer].filter(Boolean).join(' · ') || '—')}</td><td>${this.badge(r.state)}</td>
			<td>${v._bits(v._num(r.in))}</td><td>${v._bits(v._num(r.out))}</td><td>${v._itemAge(r.status)}</td></tr>`
				)
				.join('')}</tbody></table></div>`;
	}

	static summary(v, g, i) {
		const speed = (key) => {
			if (!g.rows.length) return '—';
			const values = g.rows.map((r) => v._num(r[key]));
			return values.includes(null) ? '—' : v._bits(values.reduce((a, b) => a + b, 0));
		};
		const peers = [...new Set(g.rows.map((r) => r.peer).filter(Boolean))];
		const destination = [...g.sites, peers.length > 1 ? `${peers.length} extremos` : peers[0]]
			.filter(Boolean)
			.join(' · ');
		return `<details class="zfg-vpn-group" data-vpn-group="${i}"><summary>
			<span class="zfg-vpn-name"><strong>${v._e(g.name)}</strong>${destination ? `<small>${v._e(destination)}</small>` : ''}</span>
			<span class="zfg-state ${['idle', 'conflict'].includes(g.outcome) ? 'partial' : g.outcome}">${this.outcomes[g.outcome]}</span>
			<span class="zfg-vpn-count"><small>IKE · ${this.labels[g.ikeState]}</small>F2 activas · <b>${g.up}/${g.rows.length}</b>${g.down ? ` · Inactivas ${g.down}` : ''}${g.unknown ? ` · ${g.unknown} sin datos` : ''}</span>
			<span class="zfg-vpn-rate">↓ ${speed('in')}</span><span class="zfg-vpn-rate">↑ ${speed('out')}</span>
			</summary></details>`;
	}

	static render(v, d) {
		const cards = `<div class="zfg-kpis zfg-vpn-cards">${v._numberCard('IPsec activos', v._num(d.vpn_active), d.vpn_active, 'Contador FortiGate')}${v._numberCard('Usuarios SSL-VPN', v._num(d.vpn_users), d.vpn_users, 'Sesiones actuales')}</div>`;
		if (!d.vpnGroups.length)
			return (
				cards +
				v._empty(
					'Sin túneles descubiertos',
					'El contador IPsec activo no identifica fases 1 ni confirma caídas. Revise vpn.tunnel.walk y vpn.tunnel.discovery.'
				) +
				ZabbixFgtMonitor.discoveryPanel('vpn')
			);
		const s = d.vpnStats,
			groups = d.vpnGroups.filter((g) => g.phase),
			loose = d.vpns.filter((r) => !r.phase);
		return (
			cards +
			`<article class="zfg-panel zfg-wide zfg-vpn">
			<div class="zfg-panel-title"><div><h3>IPsec por fase 1</h3>
			<p>Caída confirmada solo con IKE y todas las fases 2 asociadas en DOWN con datos recientes.</p>
 <p><strong>Caídas confirmadas · ${s.evaluated ? s.down : '—'}</strong> · ${s.evaluated} de ${s.total} evaluadas · Pendientes ${s.pending}</p>
 ${s.missingIke ? `<p>Sin medición IKE reciente · ${s.missingIke}. Revise zfg.ike.status en Últimos datos.</p>` : ''}
 <p>Fase 2 · Selectores ${d.vpns.length} · Activos ${d.vpns.filter((r) => r.state === 'up').length} · Inactivos ${d.vpns.filter((r) => r.state === 'down').length} · Sin datos ${d.vpns.filter((r) => r.state === 'unknown').length}</p></div></div>
			<div class="zfg-toolbar zfg-vpn-tools">
				<button data-analysis="VPN">Histórico por fase 1</button><strong>Fase 1 · ${groups.length}</strong><select aria-label="Estado VPN"><option value="">Todos los estados</option>${s.unverifiedDown ? `<option value="check">F2 inactivas sin IKE medido · ${s.unverifiedDown}</option>` : ''}${Object.entries(
					this.outcomes
				)
					.map(([key, label]) => `<option value="${key}">${label} · ${s[key]}</option>`)
					.join('')}</select>
				<input type="search" aria-label="Buscar VPN" placeholder="Fase 1, fase 2, sede o IP">
			</div>
			${groups.map((g, i) => this.summary(v, g, i)).join('')}
			${
				loose.length
					? `<section class="zfg-vpn-loose"><h3>Selectores excluidos del conteo por falta de fase 1 · ${loose.length}</h3>
				<p>Vincule ZabbixFGT Advanced y compruebe los ítems «Fase 1» en Últimos datos.</p>${this.table(v, loose)}</section>`
					: ''
			}
			<p data-vpn-empty hidden>Sin coincidencias</p></article>`
		);
	}

	static bind(v, container, d, id) {
		const panel = container.querySelector('.zfg-vpn');
		if (!panel) return;
		const groups = d.vpnGroups.filter((g) => g.phase);
		const state = v._vpnViews.get(id) || { open: new Set(), query: '' };
		v._vpnViews.set(id, state);
		const details = panel.querySelectorAll('details');
		const loose = panel.querySelector('.zfg-vpn-loose');
		const looseRows = d.vpns.filter((r) => !r.phase);
		const input = panel.querySelector('input');
		for (const el of details) {
			const g = groups[el.dataset.vpnGroup];
			const populate = () => {
				if (el.open && el.childElementCount === 1) {
					el.insertAdjacentHTML(
						'beforeend',
						g.rows.length ? this.table(v, g.rows) : '<p>Sin fases 2 asociadas</p>'
					);
					v._translate(el);
				}
			};
			el.open = state.open.has(g.phase);
			populate();
			el.ontoggle = () => {
				if (!panel.contains(el) || !panel.isConnected) return;
				if (el.open) state.open.add(g.phase);
				else state.open.delete(g.phase);
				populate();
			};
		}
		const filter = panel.querySelector('select');
		filter.value = state.filter || '';
		if (filter.selectedIndex < 0) filter.value = '';
		filter.onchange = () => input.oninput();
		input.value = state.query;
		input.oninput = () => {
			state.filter = filter.value;
			state.query = input.value;
			const q = input.value.trim().toLowerCase();
			const matches = (r) => [r.phase, r.name, r.site, r.peer].some((x) => x.toLowerCase().includes(q));
			let found = false;
			for (const el of details) {
				const g = groups[el.dataset.vpnGroup];
				const selected =
					state.filter === 'check'
						? g.ikeState === 'unknown' && g.selectorState === 'down'
						: !state.filter || g.outcome === state.filter;
				el.hidden = !selected || (!g.rows.some(matches) && !g.name.toLowerCase().includes(q));
				if (!el.hidden) found = true;
			}
			if (loose) {
				loose.hidden = !!state.filter || !looseRows.some(matches);
				loose.querySelectorAll('tbody tr').forEach((tr, i) => (tr.hidden = !matches(looseRows[i])));
				if (!loose.hidden) found = true;
			}
			panel.querySelector('[data-vpn-empty]').hidden = found;
		};
		input.oninput();
	}
}
