/* Analytics over real observations. [from,until) in whole seconds, no extrapolation over long gaps. */
class ZabbixFgtSeries {
	constructor(job, settings, from, until) {
		this.job = job;
		this.from = from;
		this.until = until;
		this.key = job.item.key_;
		this.category = this.key.startsWith('ha.primary.') || this.key === 'zfg.sdwan.active';
		this.traffic = /\.(in|out)\[/.test(this.key);
		this.binary = !this.category && !this.traffic;
		this.gap = Math.max(this.key.startsWith('ha.primary.') ? 21900 : 0, 60 * (settings.stale_minutes || 15));
		this.min = settings.min_coverage || 95;
		this.saturation = job.capacity > 0 ? (job.capacity * (job.warn ?? 75)) / 100 : null;
		this.seen =
			this.bad =
			this.count =
			this.bytes =
			this.sat =
			this.outages =
			this.changes =
			this.repairs =
			this.repairTime =
			this.connections =
				0;
		this.last = this.state = this.begin = this.up = this.down = null;
		this.events = [];
		this.spans = job.phase && this.key.startsWith('vpn.tunnel.status[') ? [] : null;
		this.streak = this.longest = 0;
		this.values = [];
		this.histogram = null;
		this.days = new Map();
	}
	decode(x) {
		if (this.category) return String(x) || null;
		if (!Number.isFinite(x)) return null;
		if (this.traffic) return x >= 0 ? x : null;
		if (this.job.limit != null) return x <= this.job.limit;
		if (this.key.startsWith('vpn.')) return [1, 2].includes(x) ? x === 2 : null;
		if (this.key.startsWith('net.if.')) return [1, 2, 6, 7].includes(x) ? x === 1 : null;
		if (this.key.includes('sdwan_health.')) return [0, 1, 2].includes(x) ? x === 0 : null;
		return [0, 1].includes(x) ? x === 1 : null;
	}
	hold(end) {
		if (this.state === null) return;
		const dt = Math.min(this.gap, end - this.last);
		this.seen += dt;
		if (this.spans && dt > 0) {
			const last = this.spans.at(-1);
			if (last && last[1] === this.last && last[2] === this.state) last[1] += dt;
			else this.spans.push([this.last, this.last + dt, this.state]);
		}
		if (this.state === false) this.bad += dt;
		if (this.traffic) {
			this.bytes += (this.state * dt) / 8;
			if (this.saturation !== null && this.state >= this.saturation) this.sat += dt;
		}
	}
	bucket(x) {
		const k =
			x === 0 ? 0 : Math.sign(x) * Math.pow(1.005, Math.round(Math.log(Math.abs(x)) / Math.log(1.005)));
		this.histogram.set(k, (this.histogram.get(k) || 0) + 1);
	}
	record(t, x) {
		if (this.last !== null && t <= this.last) return;
		const state = this.decode(x);
		this.hold(t);
		if (this.saturation !== null || this.job.limit != null) {
			const high = (x) => (this.job.limit != null ? x === false : x !== null && x >= this.saturation);
			const dt = t - this.last;
			this.streak = high(state) && high(this.state) && dt <= Math.min(180, this.gap) ? this.streak + dt : 0;
			this.longest = Math.max(this.longest, this.streak);
		}
		if (this.last === null || t - this.last > this.gap || state === null || this.state === null)
			this.begin = null;
		else if (!this.traffic && state !== this.state) {
			this.changes++;
			let length = null;
			if (state === false) {
				this.outages++;
				this.begin = this.down = t;
			}
			if (state === true) {
				this.up = t;
				this.connections++;
				if (this.begin !== null) {
					length = t - this.begin;
					this.repairs++;
					this.repairTime += length;
				}
				this.begin = null;
			}
			this.events.push([t, state, length, this.state]);
			if (this.events.length > 100) this.events.shift();
		}
		if (state !== null && (this.traffic || this.job.limit != null)) {
			if (this.values.length >= 100000 && !this.histogram) {
				this.histogram = new Map();
				for (const v of this.values) this.bucket(v);
				this.values = [];
			}
			if (this.histogram) this.bucket(x);
			else this.values.push(x);
			const day = Math.floor((t - this.from) / 86400);
			const row = this.days.get(day) || [0, 0];
			row[0] += x;
			row[1]++;
			this.days.set(day, row);
		}
		this.count++;
		this.last = t;
		this.state = state;
	}
	p95() {
		if (!this.histogram)
			return this.values.sort((a, b) => a - b)[Math.ceil(this.values.length * 0.95) - 1] ?? null;
		let target = Math.ceil([...this.histogram.values()].reduce((a, b) => a + b, 0) * 0.95);
		for (const [v, n] of [...this.histogram].sort((a, b) => a[0] - b[0])) if ((target -= n) <= 0) return v;
		return null;
	}
	finish() {
		this.hold(this.until);
		const coverage = (100 * this.seen) / (this.until - this.from),
			sufficient = coverage >= this.min;
		const percent = this.binary && this.seen ? 100 * (1 - this.bad / this.seen) : null;
		const daily = [...this.days].map(([d, [sum, n]]) => [d, sum / n]);
		const forecast = ZabbixFgtAnalytics.forecast(daily, this.job.capacity, sufficient);
		return {
			...this.job,
			count: this.count,
			coverage,
			sufficient,
			seen: this.seen,
			percent,
			failed: percent === null ? null : this.bad,
			changes: this.changes,
			outages: this.outages,
			last_up: this.up,
			last_down: this.down,
			events: this.events,
			spans: this.spans,
			longest: (this.saturation === null && this.job.limit == null) || !this.seen ? null : this.longest,
			bytes: this.traffic && this.seen ? this.bytes : null,
			p95: this.p95(),
			estimated: !!this.histogram,
			saturation: this.saturation === null || !this.seen ? null : this.sat,
			mttr: this.repairs ? this.repairTime / this.repairs : null,
			mtbf: this.outages ? (this.seen - this.bad) / this.outages : null,
			connections: this.binary ? this.connections : null,
			contract:
				this.job.target != null && sufficient && percent !== null
					? percent >= this.job.target
						? 'Cumple'
						: 'Incumple'
					: null,
			trend: forecast.slope,
			forecast: forecast.days,
			unstable: this.outages >= 3
		};
	}
}

class ZabbixFgtAnalytics {
	static forecast(days, capacity, valid) {
		if (days.length < 7 || !valid) return {};
		const n = days.length,
			mean = (col) => days.reduce((s, r) => s + r[col], 0) / n,
			x = mean(0),
			y = mean(1);
		const slope =
			days.reduce((s, [d, v]) => s + (d - x) * (v - y), 0) / days.reduce((s, [d]) => s + (d - x) ** 2, 0);
		const last = y + slope * (days.at(-1)[0] - x);
		const remaining = capacity > 0 && slope > 0 ? Math.max(0, Math.ceil((capacity - last) / slope)) : null;
		return { slope, days: remaining !== null && remaining <= 365 ? remaining : null };
	}
	static batches(jobs) {
		const groups = new Map();
		for (const job of jobs) {
			const key = job.host.hostid;
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key).push(job);
		}
		const batches = [];
		for (const group of groups.values())
			for (let i = 0; i < group.length; i += 12) batches.push(group.slice(i, i + 12));
		return batches;
	}
	static async collect(v, jobs, from, until, signal, progress = () => {}) {
		const batches = this.batches(jobs),
			rows = [];
		let cursor = 0,
			errors = 0;
		const worker = async () => {
			while (cursor < batches.length && !signal.aborted) {
				const batch = batches[cursor++],
					host = batch[0].host;
				const streams = batch.map((job) => new ZabbixFgtSeries(job, v._settings(host), from, until));
				let start = from;
				try {
					while (start < until) {
						if (signal.aborted) return;
						const end = Math.min(start + 32 * 86400, until);
						const response = await v._client.request(
							'report',
							host.hostid,
							{
								fg_items: batch.map((j) => String(j.item.itemid)),
								fg_from: start,
								fg_until: end,
								fg_batch: 1
							},
							signal
						);
						if (signal.aborted) return;
						const { next, series } = response;
						if (!Number.isInteger(next) || next <= start || next > end)
							throw new Error('Rango inválido');
						for (const stream of streams) {
							const packed = series[stream.job.item.itemid];
							if (!Array.isArray(packed) || packed.length % 2) throw new Error('Serie incompleta');
							for (let i = 0; i < packed.length; i += 2)
								stream.record(start + packed[i], packed[i + 1]);
						}
						start = next;
						progress(rows.length, jobs.length, errors, start);
					}
					rows.push(...streams.map((s) => s.finish()));
				} catch (e) {
					if (signal.aborted) return;
					errors += batch.length;
					rows.push(...batch.map((j) => ({ ...j, error: true })));
				}
				progress(rows.length, jobs.length, errors, until);
			}
		};
		await Promise.all([worker(), worker()]);
		return rows.sort((a, b) => String(a.host.name).localeCompare(b.host.name));
	}
	static aggregate(rows, field) {
		const groups = new Map();
		for (const r of rows) {
			if (field === 'provider' ? r.group !== 'WAN' || r.metric !== 'Estado' : r.group !== 'ICMP') continue;
			const name = r[field] || 'Sin identificar';
			const g = groups.get(name) || {
				name,
				seen: 0,
				failed: 0,
				outages: 0,
				breaches: 0,
				missing: 0,
				total: 0
			};
			g.total++;
			if (!r.sufficient || r.failed == null) g.missing++;
			else {
				g.seen += r.seen;
				g.failed += r.failed;
				g.outages += r.outages;
				g.breaches += Number(r.contract === 'Incumple');
			}
			groups.set(name, g);
		}
		return [...groups.values()]
			.map((g) => ({ ...g, value: g.seen ? 100 * (1 - g.failed / g.seen) : null }))
			.sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
	}
	static summary(v, rows, previous = []) {
		return ['site', 'provider']
			.map((field) => {
				const data = this.aggregate(rows, field),
					prior = this.aggregate(previous, field);
				if (!data.length) return '';
				return `<section><h3>${field === 'site' ? 'Disponibilidad por sede · ICMP' : 'Proveedores · WAN'}</h3>${data
					.map((row) => {
						const old = prior.find((r) => r.name === row.name)?.value;
						const change =
							old != null && row.value != null ? ' · Δ ' + (row.value - old).toFixed(2) + ' pp' : '';
						return `<div class="zfg-line"><b>${v._e(row.name)}</b><span>${row.value == null ? 'Sin cobertura' : row.value.toFixed(3) + '%'}${change}</span>
    <span>${row.outages} caídas${field === 'provider' ? ' · ' + row.breaches + ' incumplimientos' : ''}${row.missing ? ' · ' + row.missing + ' sin evaluar' : ''}</span></div>`;
					})
					.join('')}</section>`;
			})
			.join('');
	}
	static calendar(now, mode, back = 0) {
		const date = new Date(now * 1000),
			y = date.getFullYear(),
			m = date.getMonth(),
			d = date.getDate();
		if (mode === 3)
			return [new Date(y, m - 1 - back, 1), new Date(y, m - back, 1)].map((x) => x.getTime() / 1000);
		const span = mode === 2 ? 7 : 1,
			base = d - (mode === 2 ? (date.getDay() + 6) % 7 : 0) - span * back;
		return [new Date(y, m, base - span), new Date(y, m, base)].map((x) => x.getTime() / 1000);
	}
	static async executive(v, root, hosts, mode) {
		const settings = v._payload.settings,
			now = v._payload.generated_at;
		const [from, until] = this.calendar(now, mode),
			prior = this.calendar(now, mode, 1);
		const jobs = ZabbixFgtReports.jobs(v, hosts, '').filter(
			(j) => ['ICMP', 'WAN'].includes(j.group) && j.metric === 'Estado'
		);
		const signal = v._client.abort.signal;
		root.innerHTML = `<div class="zfg-executive"><div class="zfg-title">${ZabbixFgtEnterprise.logo(v, settings.logo)}<h2>${v._e(settings.brand)} · Disponibilidad</h2></div>
  <p>${new Date(from * 1000).toLocaleDateString()} — ${new Date(until * 1000 - 1).toLocaleDateString()} · Δ periodo anterior · cobertura mínima ${Number(settings.min_coverage) || 95}%</p><div role="status">Preparando informe…</div></div>`;
		const status = root.querySelector('[role=status]');
		try {
			const current = await this.collect(v, jobs, from, until, signal);
			if (signal.aborted) return;
			const past = await this.collect(v, jobs, ...prior, signal);
			if (signal.aborted) return;
			const absent = hosts.filter((h) => !jobs.some((j) => j.host === h)).length;
			const incomplete = [...current, ...past].filter((r) => !r.sufficient).length;
			status.innerHTML = `<p>${hosts.length} equipos · ${absent} sin series · ${incomplete} series sin evaluar entre ambos periodos</p>
   <div class="zfg-consolidated">${this.summary(v, current, past) || 'Sin series ICMP o WAN'}</div>`;
			const panel = root.querySelector('.zfg-executive');
			if (panel.scrollHeight > panel.clientHeight + 1)
				panel.querySelector('p').prepend('Contenido recortado · amplíe el widget o filtre las sedes. ');
		} catch {
			status.textContent = 'Informe incompleto. Verifique la conexión y los permisos.';
		}
	}
}
