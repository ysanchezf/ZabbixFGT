/* ZabbixFGT — MIT. Reuse the widget controller, session and dashboard fields. */
class ZabbixFgtClient {
	constructor(widget) {
		this.widget = widget;
		this.abort = new AbortController();
		this.cache = new Map();
	}

	close() {
		this.abort.abort();
		this.cache.clear();
	}

	// All requests use the widget's session. Never display arbitrary response bodies or exception text.
	static async post(widget, fields, signal, timeout = 30000) {
		const url = new URL('zabbix.php', location.href);
		url.searchParams.set('action', `widget.${widget._type}.view`);
		const ctrl = new AbortController();
		const cancel = () => ctrl.abort();
		if (signal.aborted) cancel();
		signal.addEventListener('abort', cancel, { once: true });
		const timer = setTimeout(cancel, timeout);
		try {
			const response = await fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ ...widget.getUpdateRequestData(), ...fields }),
				signal: ctrl.signal
			});
			if (!response.ok)
				throw new ZabbixFgtQueryError(
					`HTTP ${response.status}. ${[401, 403].includes(response.status) ? 'Revise la sesión y los permisos.' : 'Revise el servidor web y PHP-FPM.'}`
				);
			return await response.json();
		} catch (error) {
			if (signal.aborted || error instanceof ZabbixFgtQueryError) throw error;
			if (ctrl.signal.aborted)
				throw new ZabbixFgtQueryError(
					'Zabbix tardó demasiado en responder. Revise el servidor web y PHP-FPM.'
				);
			if (error instanceof SyntaxError)
				throw new ZabbixFgtQueryError(
					'Respuesta no válida de Zabbix. Compruebe la sesión y el registro de PHP.'
				);
			throw new ZabbixFgtQueryError('No se pudo conectar con el frontend de Zabbix.');
		} finally {
			clearTimeout(timer);
			signal.removeEventListener('abort', cancel);
		}
	}

	async request(mode, hostid, extra = {}, signal = this.abort.signal) {
		const result = await ZabbixFgtClient.post(
			this.widget,
			{ fg_mode: mode, fg_hostid: hostid, ...extra },
			signal,
			mode === 'report' ? 90000 : 30000
		);
		if (!result?.fortigate || result.error || result.fortigate.unavailable)
			throw new ZabbixFgtQueryError('Consulta no disponible. Revise los ítems y permisos en Zabbix.');
		return result.fortigate;
	}

	// Cache only within one widget refresh. A failed request can be retried.
	cached(key, load) {
		if (!this.cache.has(key)) {
			const pending = load().catch((error) => {
				this.cache.delete(key);
				throw error;
			});
			this.cache.set(key, pending);
		}
		return this.cache.get(key);
	}

	detail(hostid) {
		return this.cached('detail:' + hostid, () => this.request('detail', hostid));
	}

	async charts(hostid, items) {
		const ids = [...new Set(items)].sort();
		const data = { history: {}, partial: false };
		for (let i = 0; i < ids.length; i += 12) {
			const chunk = ids.slice(i, i + 12);
			const key = [hostid, ...chunk].join(':');
			const page = await this.cached(key, () =>
				this.request('history', hostid, {
					fg_items: chunk,
					fg_hours: 1
				})
			);
			Object.assign(data.history, page.history);
			data.until = page.until;
			data.partial ||= page.partial;
		}
		return data;
	}
}

class ZabbixFgtQueryError extends Error {}
