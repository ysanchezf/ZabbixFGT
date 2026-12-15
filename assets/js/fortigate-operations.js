/* ZabbixFGT · operational metrics and detail pages */
class ZabbixFgtOps {
	static capture(v) {
		const root = v._body,
			hostid = v._selected_hostid;
		const scroll = ['.zfg-content', '.zfg-host-list', '.zfg-table-wrap', '.zfg-tabs'].map((q) => {
			const el = root.querySelector(q);
			return [q, el?.scrollLeft || 0, el?.scrollTop || 0];
		});
		const editors = ['.zfg-interface-editor', '.zfg-wan-editor', '.zfg-search', '.zfg-vpn-tools'].map((q) => {
			const el = root.querySelector(q);
			if (!el || el.hidden) return null;
			return [
				q,
				Array.from(el.querySelectorAll('input,textarea'), (f) => [
					f.value,
					f.checked,
					f === document.activeElement,
					f.selectionStart,
					f.selectionEnd
				])
			];
		});
		return () => {
			if (v._selected_hostid !== hostid) return;
			for (const [q, x, y] of scroll) root.querySelector(q)?.scrollTo(x, y);
			for (const [q, fields] of editors.filter(Boolean)) {
				const el = root.querySelector(q);
				if (!el) continue;
				el.hidden = false;
				el.querySelectorAll('input,textarea').forEach((f, i) => {
					if (!fields[i]) return;
					const [value, checked, focus, start, end] = fields[i];
					f.value = value;
					f.checked = checked;
					if (focus) {
						f.focus({ preventScroll: true });
						if (start !== null) f.setSelectionRange(start, end);
					}
				});
			}
		};
	}
	// Probe indices belong to health checks, not to the interface table.
	static sdwanMembers(interfaces, probes) {
		const names = new Map(),
			aliases = new Map(),
			members = new Map();
		for (const row of interfaces) {
			const key = row.name.trim().toLowerCase(),
				alias = row.alias.trim().toLowerCase();
			names.set(key, row.name.trim());
			if (!alias) continue;
			if (!aliases.has(alias)) aliases.set(alias, key);
			else if (aliases.get(alias) !== key) aliases.set(alias, null);
		}
		for (const probe of probes) {
			if (!probe.named) continue;
			const label = probe.interface.toLowerCase();
			const key = names.has(label) ? label : aliases.get(label) || label;
			if (!members.has(key))
				members.set(key, {
					name: names.get(key) || probe.interface,
					matched: names.has(key),
					probes: []
				});
			members.get(key).probes.push(probe);
		}
		return members;
	}

	static capacity(view, row) {
		const speed = view._num(row.speed);
		const link = row.contract || {};
		const down = link.download || speed,
			up = link.upload || speed;
		const pct = (value, limit) => (value !== null && limit > 0 ? (value * 100) / limit : null);
		const incoming = pct(view._num(row.in), down),
			outgoing = pct(view._num(row.out), up);
		const levels = [incoming, outgoing].filter((v) => v !== null);
		return { down, up, incoming, outgoing, util: levels.length ? Math.max(...levels) : null };
	}
	static sla(view, row, settings) {
		const state = view._sdwanState(row.state);
		const values = ['latency', 'jitter', 'loss'].map((key) => {
			const target = row.contract?.[key] ?? settings[key + '_crit'];
			const value = view._num(row[key]);
			const warn = settings[key + '_warn'];
			return {
				key,
				target,
				value,
				failed: value !== null && value > target,
				warning: value !== null && value >= warn && warn < target
			};
		});
		const bad = values.filter((v) => v.failed);
		const level =
			['dead', 'error'].includes(state) || bad.length
				? 'crit'
				: values.some((v) => v.value === null) || state === 'unknown'
					? 'nodata'
					: 'ok';
		return {
			level,
			values,
			warning: level === 'ok' && values.some((x) => x.warning),
			label: level === 'ok' ? 'Cumple' : level === 'crit' ? 'Incumple' : 'Sin datos'
		};
	}
	static licenses(view, host) {
		const entries = new Map();
		const labels = [
			'Activada',
			'Licenciada',
			'Registrada',
			'Evaluación',
			'Gratuita',
			'Válida',
			'Activación pendiente',
			'Error de acceso',
			'Sin activar',
			'Iniciando sesión',
			'Vencida',
			'Por vencer',
			'Gratuita agotada',
			'Licencia agotada',
			'Sin licencia',
			'No compatible',
			'Sin registrar',
			'Pendiente',
			'No disponible',
			'Actualización manual',
			'Actualización push',
			'Actualización programada',
			'Vencida',
			'Vencida',
			'Por vencer',
			'Gracia',
			'Inválida',
			'Validando',
			'Validación pendiente'
		];
		for (const item of host.items || []) {
			const m = item.key_.match(/^fgate\.service\.(expire|license)\[(.+)\]$/);
			if (!m) continue;
			const id = m[2],
				name = item.name.match(/^Service \[(.+?)\]:/)?.[1] || id.replaceAll('"', '');
			const row = entries.get(id) || { name };
			row[m[1]] = view._num(item);
			entries.set(id, row);
		}
		const notice = Number(view._payload.settings.renew_days) || 90;
		for (const [key, label] of Object.entries({
			forticare: 'FortiCare',
			fortiguard: 'FortiGuard',
			support: 'Soporte',
			eos: 'Fin de soporte'
		})) {
			const day = host.config?.[key];
			if (!/^\d{4}-\d\d-\d\d$/.test(day)) continue;
			const stamp = Date.parse(day + 'T23:59:59Z');
			if (Number.isFinite(stamp) && new Date(stamp).toISOString().startsWith(day))
				entries.set('manual:' + key, { name: label + ' · inventario', expire: stamp / 1000 });
		}
		return [...entries.values()]
			.map((row) => {
				const days = row.expire > 0 ? Math.ceil((row.expire - view._now()) / 86400) : null;
				const code = row.license;
				const alert =
					days !== null ? [7, 30, 60, notice].filter((x) => x <= notice).find((d) => days <= d) : null;
				const level =
					[10, 12, 13, 14, 22, 23, 26, 28].includes(code) ||
					(days !== null && days <= Math.min(7, notice))
						? 'crit'
						: alert || [7, 8, 11, 15, 16, 18, 24, 25].includes(code)
							? 'warn'
							: [0, 1, 2, 5].includes(code) || days > notice
								? 'ok'
								: 'nodata';
				return {
					...row,
					days,
					level,
					state: labels[code] || 'Sin datos',
					window:
						days === null
							? '—'
							: row.expire <= view._now()
								? 'Vencida'
								: alert
									? '≤ ' + alert + ' d'
									: '> ' + notice + ' d'
				};
			})
			.sort((a, b) => (a.days ?? Infinity) - (b.days ?? Infinity));
	}
	static inventory(v, d, host) {
		const e = (x) => v._e(x),
			ts = (n) => new Date(n * 1000).toLocaleString();
		const uptime = v._num(d.uptime);
		const facts = [
			['Sede', host.config?.site || host.inventory?.site_city],
			['Modelo', d.model],
			['FortiOS', d.firmware],
			['Versiones disponibles', String(d.firmwareUpdates ?? '—')],
			['Serial', d.serial],
			['Uptime', v._uptime(uptime)],
			['Último inicio estimado', uptime === null ? null : ts(d.uptime.lastclock - uptime)],
			['Grupos', (host.groups || []).join(' · ')],
			['Fuente', d.source]
		];
		return `<div class="zfg-panel"><div class="zfg-facts">${facts.map(([label, val]) => v._fact(label, val || '—', 'neutral')).join('')}</div></div>
      <div class="zfg-panel zfg-section"><h3>Licencias y servicios</h3>
      <p>Aviso desde ${Number(v._payload.settings.renew_days) || 90} días antes del vencimiento</p>
      ${
			d.licenses.length
				? `<div class="zfg-table-wrap"><table class="zfg-table"><thead><tr><th>Servicio</th><th>Estado</th><th>Vencimiento</th><th>Días</th><th>Aviso</th></tr></thead>
      <tbody>${d.licenses.map((l) => `<tr><td>${e(l.name)}</td><td>${e(l.state)}</td><td>${l.days === null ? '—' : e(ts(l.expire))}</td><td>${l.days ?? '—'}</td><td><span class="zfg-health ${l.level}">${l.window}</span></td></tr>`).join('')}</tbody></table></div>`
				: v._empty(
						'Sin datos de licencias',
						'Compruebe el descubrimiento de servicios de FortiGate by HTTP.'
					)
		}</div>`;
	}
	static async events(v, container, host, page = 1) {
		const target = container.querySelector('[data-events]');
		if (!target) return;
		const key = host.hostid;
		const current = () =>
			target.isConnected && v._selected_hostid === key && target.dataset.page === String(page);
		target.dataset.page = page;
		target.setAttribute('aria-busy', 'true');
		try {
			const severity = Number(v._severity || 0);
			const result = await v._client.request('events', key, { fg_page: page, fg_severity: severity });
			if (!current()) return;
			v._eventPages.set(key, result.page);
			const pages = Math.max(1, Math.ceil(result.total / 20));
			target.innerHTML = `<div class="zfg-toolbar"><strong>Problemas abiertos · ${result.total}</strong>
        <select data-severity aria-label="Severidad"><option value="0">Todas</option><option value="2">≥ Warning</option><option value="3">≥ Average</option><option value="4">≥ High</option><option value="5">Disaster</option></select>
        <button data-previous ${result.page <= 1 ? 'disabled' : ''}>Anterior</button>
        <span>${result.page} / ${pages}</span>
        <button data-next ${result.page >= pages ? 'disabled' : ''}>Siguiente</button></div>
        <div class="zfg-problems zfg-event-list">${result.events.map((p) => v._problemRow(p)).join('') || 'Sin eventos abiertos en Zabbix'}</div>`;
			target.querySelector('[data-severity]').value = String(severity);
			target.querySelector('[data-severity]').onchange = (event) => {
				v._severity = Number(event.target.value);
				this.events(v, container, host, 1);
			};
			ZabbixFgtSnmp.exportView(v, target, 'events', host, null, result.events);
			target.querySelector('[data-next]').onclick = () => this.events(v, container, host, result.page + 1);
			target.querySelector('[data-previous]').onclick = () =>
				this.events(v, container, host, result.page - 1);
			v._translate(target);
		} catch (error) {
			if (current() && error.name !== 'AbortError') target.textContent = 'Eventos no disponibles';
		} finally {
			if (current()) target.removeAttribute('aria-busy');
		}
	}
	static ha(v, data) {
		const versions = new Set(data.ha.map((r) => r.firmware?.lastvalue).filter(Boolean));

		return `<div class="zfg-panel zfg-section"><h3>Roles en la última sincronización</h3>
     ${versions.size > 1 ? '<span class="zfg-health warn">Versiones de firmware distintas</span>' : ''}
     <div class="zfg-table-wrap"><table class="zfg-table"><thead><tr><th>Miembro</th><th>Rol</th><th>FortiOS</th><th>Uptime</th><th>Sincronización</th></tr></thead>
     <tbody>${data.ha
			.map((row) => {
				const serial = row.serial?.lastvalue;

				return `<tr><td>${v._e(row.hostname?.lastvalue || serial || row.id)}</td><td>${row.role}</td>
       <td>${v._e(row.firmware?.lastvalue || '—')}</td><td>${v._uptime(v._num(row.uptime))}</td><td>${v._syncState(row.sync)}</td></tr>`;
			})
			.join('')}</tbody></table></div></div>`;
	}
}
