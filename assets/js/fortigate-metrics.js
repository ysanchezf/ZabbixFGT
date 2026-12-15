/* ZabbixFGT — MIT. See LICENSE. */
class ZabbixFgtMetrics {
	static collectors = ['zabbix[host,snmp,available]', 'fgate.api.status'];
	static core = [
		'system.cpu.util[fgSysCpuUsage.0]',
		'fgate.cpu.util',
		'vm.memory.util[memoryUsedPercentage.0]',
		'fgate.memory.util',
		'system.uptime[fgSysUpTime.0]',
		'fgate.uptime',
		'net.ipv4.sessions[fgSysSesCount.0]'
	];

	static segments(points, duration, stale) {
		const result = [];
		let prev = null;
		for (const point of points) {
			const hourly = point[5] || prev?.[5];
			const limit = Math.max((stale || 15) * 60, (duration / 320) * 1.6, hourly ? 5400 : 0);
			if (!prev || point[0] - prev[0] > limit) result.push([]);
			result.at(-1).push(point);
			prev = point;
		}
		return result;
	}
	static numeric(item) {
		if (
			!item ||
			Number(item.status ?? 0) !== 0 ||
			Number(item.lastclock) === 0 ||
			Number(item.state ?? 0) !== 0 ||
			!String(item.lastvalue ?? '').trim()
		)
			return null;
		const value = Number(item.lastvalue);
		return Number.isFinite(value) ? value : null;
	}

	static fresh(item, now, minutes) {
		return (
			this.numeric(item) !== null &&
			Number(item.lastclock) > 0 &&
			Number(item.lastclock) <= now + 60 &&
			now - Number(item.lastclock) <= minutes * 60
		);
	}

	static collection(host, now, minutes) {
		const core = (host.items || []).filter((it) => this.core.includes(it.key_));
		const sources = (host.items || []).filter((it) => this.collectors.includes(it.key_));
		const last = core.reduce((n, it) => Math.max(n, Number(it.lastclock) || 0), 0);
		const current = (it) => this.fresh(it, now, minutes);
		const describe = (it) =>
			Number(it.state) === 1
				? 'no soportado'
				: !Number(it.lastclock)
					? 'sin lectura'
					: !current(it)
						? 'sin lectura reciente'
						: this.numeric(it) === 1
							? 'disponible'
							: this.numeric(it) === 0
								? 'no disponible'
								: 'estado desconocido';
		const status = sources
			.map((it) => (it.key_ === this.collectors[0] ? 'SNMP' : 'API HTTP') + ' · ' + describe(it))
			.join(' · ');
		const gaps = core.filter((it) => !current(it));
		let warning = '';
		if (host.query_failed)
			warning = 'Consulta de ítems incompleta. Revise los permisos y el servicio web de Zabbix.';
		else if (!host.enabled) warning = 'Monitorización deshabilitada.';
		else if (!core.length)
			warning =
				'Sin métricas principales visibles. Revise la plantilla, los ítems habilitados y los permisos.';
		else if (gaps.length === core.length)
			warning = last
				? 'Métricas sin actualizar. Revise el servidor o proxy y la cola de Zabbix.'
				: 'Sin lecturas válidas. Revise los errores de los ítems en Últimos datos.';
		else if (gaps.length) warning = 'Recogida parcial. Revise las métricas atrasadas en Últimos datos.';
		else if (sources.some((it) => !current(it) || this.numeric(it) !== 1))
			warning = 'Compruebe la disponibilidad del colector en Zabbix.';
		return { last, status, warning, gaps };
	}

	static health(host, now, minutes) {
		if (!host.enabled) return { level: 'nodata', label: 'Deshabilitado' };
		if (host.maintenance) return { level: 'maintenance', label: 'Mantenimiento' };
		const events = host.problems || [];
		const items = host.items || [];
		const current = (item) => this.fresh(item, now, minutes);
		const ping = items.find((item) => item.key_ === 'icmpping');
		if (current(ping) && this.numeric(ping) === 0) return { level: 'crit', label: 'No disponible' };
		if (events.some((p) => p.severity >= 4)) return { level: 'crit', label: 'Crítico' };
		if (events.some((p) => p.severity >= 2)) return { level: 'warn', label: 'Advertencia' };
		if (host.problem_count === null) return { level: 'nodata', label: 'Eventos no disponibles' };

		if (host.query_failed) return { level: 'nodata', label: 'Consulta incompleta' };
		const collectors = items.filter((item) => this.collectors.includes(item.key_));
		const core = items.filter((item) => this.core.includes(item.key_));
		const samples = [...collectors, ...core];
		if (!samples.some(current)) {
			return samples.some((item) => this.numeric(item) !== null && Number(item.lastclock) > 0)
				? { level: 'warn', label: 'Datos obsoletos' }
				: { level: 'nodata', label: 'Sin datos' };
		}
		if (collectors.some((item) => !current(item) || this.numeric(item) !== 1)) {
			if (collectors.some((item) => current(item) && this.numeric(item) === 1)) {
				return { level: 'warn', label: 'Recogida parcial' };
			}
			return { level: 'nodata', label: 'Sin monitorización' };
		}
		if (core.length && !core.some(current)) {
			return { level: 'warn', label: 'Métricas sin actualizar' };
		}
		if (core.some((it) => !current(it))) return { level: 'warn', label: 'Recogida parcial' };
		return { level: 'ok', label: 'Normal' };
	}

	// ifOperStatus.7 and ifHCInOctets.7 describe the same port.
	// Keep composite LLD indices and HTTP identifiers (including dots) intact.
	static index(key, parameter) {
		return key.startsWith('fgate.')
			? 'http:' + parameter
			: 'snmp:' + parameter.replace(/^[a-zA-Z][a-zA-Z0-9_]*\.(?=\d)/, '');
	}

	static statistics(points) {
		let count = 0,
			sum = 0,
			min = Infinity,
			max = -Infinity;
		for (const [, value, low = value, high = value, weight = 1] of points) {
			sum += value * weight;
			count += weight;
			min = Math.min(min, low);
			max = Math.max(max, high);
		}
		return count ? { min, max, avg: sum / count, count } : null;
	}
}
