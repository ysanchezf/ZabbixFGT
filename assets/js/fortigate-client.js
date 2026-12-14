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

	async request(mode, hostid, extra = {}, signal = this.abort.signal) {
		const url = new URL('zabbix.php', location.href);
		url.searchParams.set('action', `widget.${this.widget._type}.view`);
		const response = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				...this.widget.getUpdateRequestData(),
				fg_mode: mode,
				fg_hostid: hostid,
				...extra
			}),
			signal
		});
		if (!response.ok) throw new Error('Error de conexión con Zabbix');
		const result = await response.json();
		if (!result.fortigate || result.error || result.fortigate.unavailable) {
			throw new Error('Consulta no disponible');
		}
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
