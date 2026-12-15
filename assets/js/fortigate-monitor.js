/* ZabbixFGT · local evidence and operator tools */
class ZabbixFgtMonitor {
	static metadata(alias) {
		const raw = String(alias || '');
		const isp = raw
			.match(/(?:^|[\s|;,])(?:ISP|proveedor|carrier)\s*[:=-]\s*([^|;,]+)/i)?.[1]
			?.split(/\s+(?:role|rol)\s*[:=-]/i)[0]
			.trim();
		const role = raw.match(/\b(principal|primario|primary|backup|respaldo|secundario|secondary)\b/i)?.[1];
		return { isp, role: role && (/^(primary|primario|principal)$/i.test(role) ? 'Principal' : 'Respaldo') };
	}

	static classify(v, d, exact) {
		const fw = exact['fgate.device.firmwares_avail'];
		// The official template can discard unchanged values for twelve hours.
		d.firmwareUpdates = ZabbixFgtMetrics.fresh(fw, v._now(), 780) ? v._num(fw) : null;
		const active = d.active;
		d.route =
			active &&
			!Number(active.state) &&
			active.lastclock > 0 &&
			v._now() - active.lastclock <= 60 * v._payload.settings.stale_minutes
				? String(active.lastvalue).trim()
				: '';
		const byProbe = new Map();
		const validText = (it) => it && !Number(it.state) && it.lastclock > 0 && it.lastclock <= v._now()+60 &&
			v._now()-it.lastclock <= Math.max(125, v._payload.settings.stale_minutes || 15)*60
			? String(it.lastvalue || '').trim() : '';
		const primaries = new Set(d.ha.map((r) => validText(r.primary)).filter(Boolean));
		const checksums = new Set(d.ha.map((r) => validText(r.checksum)).filter(Boolean));
		d.haConflict = primaries.size > 1;
		d.hashMismatch = checksums.size > 1;
		const primary = primaries.size === 1 ? [...primaries][0] : null;
		const known = primary && d.ha.some((r) => validText(r.serial) === primary);
		for (const r of d.ha) {
			const serial = validText(r.serial);
			r.role = known && serial ? (serial === primary ? 'Primario' : 'Secundario') : '—';
			r.hashStatus = checksums.size > 1 ? 'Diferentes' :
				d.ha.length > 1 && d.ha.every((m) => validText(m.checksum)) ? 'Coinciden' : '—';
		}
		for (const r of d.wan) {
			r.contract = { ...this.metadata(r.alias), ...r.contract };
			const rates = [v._num(r.in), v._num(r.out)];
			r.flow = rates.some((x) => x > 0)
				? 'Con tráfico'
				: rates.every((x) => x === 0)
					? 'Sin tráfico'
					: 'Tráfico sin datos';
			r.active = !!d.route && d.route.toLowerCase() === r.name.trim().toLowerCase();
			for (const probe of r.probes || []) byProbe.set(probe.id, r);
		}
		for (const probe of d.sdwan) {
			const wan = byProbe.get(probe.id);
			probe.link = wan;
			if (wan) probe.contract = { ...wan.contract, ...probe.contract };
		}
	}

	static issues(v, d, host) {
		const notes = [],
			settings = v._settings(host);
		const collection = ZabbixFgtMetrics.collection(host, v._now(), settings.stale_minutes);
		if (collection.warning) notes.push(collection.warning);
		if (d.haConflict) notes.push('HA · Referencias de primario contradictorias. Revise el rol en FortiGate.');
		if (d.hashMismatch) notes.push('HA · Checksum global diferente. Revise la sincronización.');
		if (!(host.interfaces_meta || []).some((it) => String(it.type) === '2') && d.source !== 'HTTP API')
			notes.push('Sin interfaz SNMP visible. Revise la interfaz y los permisos del equipo.');
		if (!d.cpu || !d.memory_util)
			notes.push('Faltan CPU o RAM. Verifique las claves y la plantilla vinculada al equipo.');
		for (const it of host.items || []) {
			if (!it.key_.startsWith('zfg.lld.count[')) continue;
			const n = v._num(it);
			if (n === 0 || n === null)
				notes.push(`${it.key_} · ${n === 0 ? 'Tabla vacía' : 'Sin lectura reciente'}. Revise el maestro y la regla si usa esta función.`);
		}
		for (const it of collection.gaps)
			notes.push(
				`${it.key_} · ${Number(it.state) === 1 ? 'No soportado' : 'Sin lectura válida reciente'} · ${v._itemAge(it)}`
			);
		if (!d.interfaces.length)
			notes.push('Sin interfaces visibles. Revise el descubrimiento de puertos y las exclusiones.');
		else if (!d.wan.length) notes.push('Sin enlaces WAN identificados. Seleccione el puerto en el asistente.');
		for (const r of d.wan) {
			if (r.adminDown) continue;
			if (r.sdwan_only) {
				notes.push(
					`${r.name} · Solo SD-WAN. Compruebe el nombre o alias y el descubrimiento de la interfaz.`
				);
				continue;
			}
			const status = v._interfaceStatus(r.status, r);
			const absent = [
				['status', 'estado'],
				['in', 'entrada'],
				['out', 'salida']
			].filter(([k]) => v._num(r[k]) === null);
			if (absent.length)
				notes.push(
					`${r.name} · Sin lectura válida de ${absent.map(([, n]) => n).join(', ')}. Revise Últimos datos.`
				);
			if (['down', 'lower-down', 'not-present'].includes(status.class))
				notes.push(
					`${r.name} · ${status.label}. Revise el puerto y el circuito antes de atribuir la falla al proveedor.`
				);
			const util = ZabbixFgtOps.capacity(v, r).util;
			if (util !== null && util >= settings.bandwidth_warn)
				notes.push(
					`${r.name} · Uso actual ${v._fmt(util)} %. Consulte el histórico para comprobar la duración.`
				);
		}
		const sla = d.sdwan.map((p) => ({ p, s: ZabbixFgtOps.sla(v, p, settings) }));
		for (const { p, s } of sla) {
			const bad = s.values.filter((x) => x.failed || x.warning);
			const info = bad.map((x) => `${x.key} ${v._fmt(x.value)}${x.key === 'loss' ? '%' : ' ms'}`);
			if (s.state !== 'alive') info.push(`sonda ${s.state}`);
			if (s.values.some((x) => x.value === null)) info.push('métricas incompletas');
			if (!info.length) continue;
			const peer = sla.find(
				(x) =>
					x.p.interface !== p.interface && x.p.health === p.health && x.s.level === 'ok' && !x.s.warning
			);
			notes.push(
				`${p.interface} · ${p.health} · ${info.join(', ')}. ${peer ? peer.p.interface + ' cumple la misma prueba. Revise el trayecto de este enlace.' : 'Revise el enlace y el destino de la sonda.'}`
			);
		}
		for (const group of d.vpnGroups) {
			if (group.phase && !['up', 'unknown'].includes(group.outcome))
				notes.push(
					`${group.name} · ${ZabbixFgtVpn.outcomes[group.outcome]} · IKE ${ZabbixFgtVpn.labels[group.ikeState]} · ${group.down} de ${group.rows.length} fases 2 inactivas.`
				);
			if (group.outcome === 'unknown' && group.ikeState === 'down')
				notes.push(`${group.name} · IKE DOWN, faltan lecturas de fase 2.`);
		}
		if (d.vpnStats.missingIke && d.vpnStats.f2Evaluated && !d.vpnGroups.some((g) => g.strict))
			notes.push('SNMP · Fase 2 disponible sin IKE. El trapper opcional recibe datos y no admite Ejecutar ahora.');
		else if (d.vpnStats.missingIke && d.vpnGroups.some((g) => g.strict))
			notes.push(`${d.vpnStats.missingIke} fases 1 sin medición IKE reciente. Compruebe zfg.ike.status.`);
		if (d.vpnStats.unmapped) notes.push(`${d.vpnStats.unmapped} selectores sin fase 1. No cuentan como VPN.`);
		if (d.firmwareUpdates > 0)
			notes.push(
				`FortiOS · ${d.firmwareUpdates} versiones disponibles. Compruebe la ruta de actualización para este modelo.`
			);
		if (d.wan_hidden.length) notes.push('Filtro local de interfaces · ' + d.wan_hidden.join(', '));
		if (d.wan_excluded.length) notes.push('Exclusión del equipo · ' + d.wan_excluded.join(', '));
		return notes;
	}

	static discoveryPanel(scope = 'all') {
		return `<section class="zfg-panel zfg-discovery" data-discovery="${scope}"><h3>Descubrimiento de recursos</h3>
 <p>Se comprueban los ítems maestros y las reglas de Zabbix. Habilitado indica configuración, no confirma una lectura reciente.</p>
 <div data-discovery-body role="status">Consultando Zabbix…</div></section>`;
	}

	static findings(v, h, source) {
		const c = source.counts;
		const items = (h.items || []).filter((it) => it.key_.startsWith(source.prefix));
		const limit =
			source.prefix === 'zfg.vpn.phase['
				? Math.max(125, v._settings(h).stale_minutes)
				: v._settings(h).stale_minutes;
		const fresh = items.filter(
			(it) =>
				!Number(it.state) &&
				Number(it.lastclock) > 0 &&
				it.lastclock <= v._now() + 60 &&
				v._now() - it.lastclock <= limit * 60 &&
				String(it.lastvalue ?? '').trim()
		).length;
		let note = '';
		if (source.master === 'zfg.ike.raw' && Number(v._payload.settings.source_mode) !== 2 && !fresh)
			note = 'Trapper opcional. No admite Ejecutar ahora. Se evalúa IPsec fase 2 por SNMP.';
		else if (source.master_status !== 'Habilitado')
			note = 'Revise el ítem maestro en Recopilación de datos → Equipos → Ítems.';
		else if (source.rule_status !== 'Habilitado')
			note = 'Revise la regla en Recopilación de datos → Equipos → Descubrimiento.';
		else if (!c) note = 'No se pudieron consultar los ítems de estado.';
		else if (c.lost || c.lld_disabled)
			note =
				'Zabbix dejó de detectar recursos. Revise los filtros de la regla y el resultado del ítem maestro antes de reactivar ítems.';
		else if (c.disabled) note = 'Revise los ítems deshabilitados y el estado de los prototipos.';
		else if (c.unsupported) note = 'Consulte el error de los ítems no soportados en Zabbix.';
		else if (!c.enabled)
			note =
				'Sin ítems de estado visibles. Compruebe el resultado de la regla, los filtros y los prototipos.';
		else if (!items.length)
			note = 'Hay ítems habilitados que faltan en el panel. Actualice el widget y revise sus permisos.';
		else if (fresh < items.length) note = 'Hay lecturas atrasadas o vacías. Compruebe Últimos datos.';
		const e = (x) => v._e(x);
		return `<article><strong>${e(source.name)}</strong>
 <div>${e(source.master)} · <b>${e(source.master_status)}</b></div>
 <div>${e(source.rule)} · <b>${e(source.rule_status)}</b></div>
 <p>${c ? `Habilitados sin error ${Number(c.enabled)} · No soportados ${Number(c.unsupported)} · Deshabilitados ${Number(c.disabled)}<br>Perdidos ${Number(c.lost)} · Deshabilitados por descubrimiento ${Number(c.lld_disabled)}` : 'Recuento no disponible'}<br>Lecturas recientes en el panel ${fresh}/${items.length}</p>
 ${note ? `<div class="zfg-discovery-note">${note}</div>` : ''}</article>`;
	}

	static async loadDiscovery(v, container, h) {
		const panel = container.querySelector('[data-discovery]');
		if (!panel) return;
		const target = panel.querySelector('[data-discovery-body]'),
			client = v._client,
			scope = panel.dataset.discovery;
		try {
			const result = await client.cached('discovery:' + h.hostid, async () => {
				const response = await client.request('discovery', h.hostid);
				if (String(response.hostid) !== String(h.hostid) || !Array.isArray(response.sources))
					throw new Error();
				return response;
			});
			if (!panel.isConnected || v._client !== client) return;
			const sources = result.sources.filter((s) => {
				if (scope === 'interfaces' && !s.name.startsWith('Interfaces')) return false;
				if (scope === 'vpn' && !['VPN SNMP', 'Fase 1', 'IKE'].includes(s.name)) return false;
				if (
					s.master_status !== 'No visible' ||
					s.rule_status !== 'No visible' ||
					(s.counts && Object.values(s.counts).some(Boolean))
				)
					return true;
				if (s.name.endsWith('SNMP'))
					return h.items.some((it) => /^(system\.cpu\.|zabbix\[host,snmp|vpn\.tunnel\.)/.test(it.key_));
				if (s.name.endsWith('HTTP')) return h.items.some((it) => it.key_.startsWith('fgate.'));
				return false;
			});
			target.innerHTML =
				sources.map((s) => this.findings(v, h, s)).join('') ||
				'<p>No hay fuentes visibles para esta sección. Revise la plantilla y los permisos.</p>';
		} catch (error) {
			if (!panel.isConnected || v._client !== client || error.name === 'AbortError') return;
			target.innerHTML = '<span>No se pudo consultar el descubrimiento.</span> <button>Reintentar</button>';
			target.querySelector('button').onclick = () => this.loadDiscovery(v, container, h);
		}
	}

	static diagnostics(v, d, h) {
		const e = (x) => v._e(x),
			items = h.items || [],
			notes = this.issues(v, d, h);
		const families = [
			[
				'SNMP · FortiGate / Enterprise',
				['system.cpu.util[fgSysCpuUsage.0]', 'net.if.status[', 'net.if.in[', 'net.if.out[']
			],
			[
				'FortiGate by HTTP',
				[
					'fgate.api.status',
					'fgate.cpu.util',
					'fgate.netif.status[',
					'fgate.netif.in[',
					'fgate.netif.out['
				]
			],
			[
				'SD-WAN',
				[
					'sdwan_health.state[|fgate.sdwan_health.status[',
					'sdwan_health.latency[|fgate.sdwan_health.latency[',
					'sdwan_health.loss[|fgate.sdwan_health.loss[',
					'sdwan_health.jitter[|fgate.sdwan_health.jitter['
				]
			],
			[
				'IPsec · SNMP y Advanced',
				['vpn.tunnel.status[', 'zfg.vpn.phase[', 'vpn.tunnel.in[', 'vpn.tunnel.out[']
			],
			['Opcional · observaciones externas', ['zfg.sdwan.active', 'zfg.ike.status[']]
		];
		const checks = families
			.map(([label, keys]) => {
				const missing = [],
					invalid = [];
				for (const key of keys) {
					const found = items.filter((it) => key.split('|').some((k) => it.key_.startsWith(k)));
					if (!found.length) missing.push(key);
					else if (
						!found.some((it) => {
							const minutes = v._settings(h).stale_minutes;
							const limit = it.key_.startsWith('zfg.vpn.phase[') ? Math.max(125, minutes) : minutes;
							return (
								Number(it.lastclock) > 0 &&
								!Number(it.state) &&
								v._now() - it.lastclock <= limit * 60
							);
						})
					)
						invalid.push(key);
				}
				const count = keys.length - missing.length - invalid.length;
				return `<div class="zfg-check"><b>${label}</b><span>${count}/${keys.length} con lectura reciente</span>
			<small>${missing.length === keys.length ? 'Sin claves detectadas' : e([missing.length ? 'Ausentes · ' + missing.join(', ') : '', invalid.length ? 'Sin lectura reciente · ' + invalid.join(', ') : ''].filter(Boolean).join(' · ') || 'Claves compatibles')}</small></div>`;
			})
			.join('');
		const choices = [...new Set(d.all_interfaces.map((r) => r.name))].sort();
		return `<div class="zfg-audit">${this.discoveryPanel()}
		<section class="zfg-panel"><h3>Diagnóstico · ${e(h.name)}</h3>
		${v._payload.update ? `<p>ZabbixFGT ${e(v._payload.update)} disponible. Actualice desde el servidor web.</p>` : ''}
		<div class="zfg-toolbar"><button data-analysis="WAN">Histórico WAN</button><button data-analysis="SD-WAN">Rutas y sondas</button><button data-analysis="VPN">Histórico VPN</button></div>
		${notes.map((t) => `<div class="zfg-finding">${e(t)}</div>`).join('') || '<p>Sin incidencias identificadas en las mediciones disponibles.</p>'}
		</section>
		<section class="zfg-panel"><h3>Compatibilidad por claves</h3><p>Comprueba los ítems visibles del equipo. HTTP y SNMP son alternativas. Los complementos son opcionales.</p>${checks}</section>
		<section class="zfg-panel zfg-assist"><h3>Asistente de enlaces</h3>
		<p>1. Seleccione un puerto descubierto. 2. Revise los datos. 3. Aplique la selección local o copie las macros de texto en el equipo.</p>
		${
			choices.length
				? `<div class="zfg-fields">
		<label>Interfaz<select data-port>${choices.map((x) => `<option value="${e(x)}">${e(x)}</option>`).join('')}</select></label>
		<label>Proveedor<input data-isp maxlength="100"></label>
		<label>Rol<select data-role><option value="">Sin definir</option><option>Principal</option><option>Respaldo</option></select></label>
		<label>Descarga · Mbps<input type="number" min="0" step="any" data-download></label>
		<label>Subida · Mbps<input type="number" min="0" step="any" data-upload></label></div>
		<div class="zfg-toolbar"><button data-local>Agregar a mis WAN</button><span role="status"></span></div>
		<textarea readonly aria-label="Macros de texto"></textarea>
		<p>Agregar guarda el puerto en este navegador. Las macros se aplican en Recopilación de datos → Equipos → Macros. Conserve los nombres existentes en {$FGT.WAN}.</p>`
				: '<p>Espere al descubrimiento antes de configurar enlaces.</p>'
		}
		</section></div>`;
	}
	static bind(v, container, d, h) {
		this.loadDiscovery(v, container, h);
		container
			.querySelectorAll('[data-analysis]')
			.forEach((b) => (b.onclick = () => ZabbixFgtReports.open(v, [h], b.dataset.analysis)));
		const form = container.querySelector('.zfg-assist');
		if (!form?.querySelector('[data-port]')) return;
		const field = (k) => form.querySelector(`[data-${k}]`),
			port = field('port'),
			out = form.querySelector('textarea');
		const keys = ['isp', 'role', 'download', 'upload'];
		const show = () => {
			const name = port.value,
				values = Object.fromEntries(keys.map((k) => [k, field(k).value.trim()]));
			v._assistant = { hostid: h.hostid, name, values };
			if (
				/[",;{}\\\n]/.test(name) ||
				['download', 'upload'].some((k) => values[k] && !(+values[k] > 0 && +values[k] <= 1e9))
			) {
				out.value = 'Revise el nombre del puerto y las capacidades positivas.';
				return;
			}
			const names = v._nameSet(h.config?.wan);
			names.add(name.toLowerCase());
			out.value = [
				'{$FGT.WAN} = ' + [...names].join(', '),
				...keys
					.filter((k) => values[k])
					.map(
						(k) =>
							`{$FGT.WAN.${k.toUpperCase()}:"${name}"} = ${values[k]}${['download', 'upload'].includes(k) ? 'M' : ''}`
					)
			].join('\n');
		};
		const fill = () => {
			const r = d.all_interfaces.find((x) => x.name === port.value);
			const info = { ...this.metadata(r.alias), ...r.contract };
			for (const k of keys)
				field(k).value = ['download', 'upload'].includes(k)
					? info[k]
						? info[k] / 1e6
						: ''
					: info[k] || '';
			show();
		};
		const prior = v._assistant;
		if (prior?.hostid === h.hostid && d.all_interfaces.some((x) => x.name === prior.name)) {
			port.value = prior.name;
			for (const k of keys) field(k).value = prior.values[k];
			show();
		} else fill();
		port.onchange = fill;
		for (const k of keys) field(k).oninput = show;
		field('local').onclick = () => {
			if (out.value.startsWith('Revise')) return;
			const names = v._hostWanSet(h.hostid);
			names.add(port.value);
			const success = v._saveHostWanSet(h.hostid, [...names].join(','));
			form.querySelector('[role=status]').textContent = success
				? 'Guardado en este navegador'
				: 'No se pudo guardar';
		};
	}

	static executive(v, hosts) {
		let measured = 0,
			renewKnown = 0,
			withPing = 0;
		let wan = 0,
			up = 0,
			over = 0,
			phases = 0,
			confirmed = 0,
			pending = 0,
			ike = 0,
			ikeUp = 0,
			fw = 0,
			checked = 0,
			renew = 0,
			operating = 0,
			unknown = 0;
		for (const host of hosts) {
			const d = v._prepare(host, true),
				s = v._settings(host);
			if (d.ping) withPing++;
			if (d.licenses.some((l) => l.days !== null)) renewKnown++;
			if (
				host.enabled &&
				(host.items || []).some((it) => ZabbixFgtMetrics.collectors.includes(it.key_) && v._num(it) === 1)
			)
				operating++;
			for (const r of d.wan.filter((x) => !x.expected_down && !x.adminDown)) {
				wan++;
				const state = v._interfaceStatus(r.status, r).class;
				if (state.startsWith('up')) up++;
				if (state === 'unknown') unknown++;
				const util = ZabbixFgtOps.capacity(v, r).util;
				if (util !== null) measured++;
				if (util !== null && util >= s.bandwidth_warn) over++;
			}
			phases += d.vpnStats.ikeEvaluated;
			confirmed += d.vpnStats.down;
			pending += d.vpnStats.pending;
			for (const g of d.vpnGroups.filter((g) => g.phase)) {
				if (g.ikeState !== 'unknown') {
					ike++;
					if (g.ikeState === 'up') ikeUp++;
				}
			}
			if (d.firmwareUpdates !== null) {
				checked++;
				if (d.firmwareUpdates > 0) fw++;
			}
			renew += d.licenses.filter(
				(l) => l.days !== null && l.days >= 0 && l.days <= (s.renew_days || 90)
			).length;
		}
		const ratio = (a, b) => (b ? `${a}/${b}` : '—');
		const cards = [
			['Equipos con colector activo', ratio(operating, hosts.length)],
			['WAN activas', ratio(up, wan) + (unknown ? ` · ${unknown} ?` : '')],
			['WAN sobre umbral / medidas', ratio(over, measured)],
			['IKE + F2 caídas / evaluadas', ratio(confirmed, phases) + (pending ? ` · Pendientes ${pending}` : '')],
			['IKE · activas / medidas', ratio(ikeUp, ike)],
			['FortiOS · con versiones / medidos', ratio(fw, checked)],
			['Renovaciones próximas', renewKnown ? renew : '—']
		];
		return `<p>Lecturas actuales · ${hosts.length} equipos · ${withPing} con ítem ICMP · ${renewKnown} con fechas de renovación</p><div class="zfg-exec-grid">${cards.map(([name, n]) => `<div><small>${name}</small><strong>${n}</strong></div>`).join('')}</div>`;
	}
}
