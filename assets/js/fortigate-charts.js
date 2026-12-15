/* ZabbixFGT · chart methods, see LICENSE */
const ZabbixFgtCharts = {
	async _loadCharts(container, hostid) {
		const canvases = [...container.querySelectorAll('canvas.zfg-chart')];
		this._chartObserver?.disconnect();
		for (const canvas of canvases) this._chartObserver?.observe(canvas);
		const ids = canvases.flatMap((canvas) => canvas.dataset.series.split(',').filter(Boolean));
		this._compactHistory = { history: {}, message: 'Cargando…' };
		if (!ids.length) {
			this._compactHistory.message = 'Sin series';
			this._drawAllCharts();
			return;
		}
		this._drawAllCharts();
		const current = () => canvases[0].isConnected && this._selected_hostid === hostid;
		try {
			const data = await this._client.charts(hostid, ids);
			if (!current()) return;
			this._compactHistory = data;
		} catch (error) {
			if (error.name === 'AbortError' || !current()) return;
			this._compactHistory = { history: {}, message: 'Histórico no disponible' };
		}
		this._drawAllCharts();
	},

	_drawAllCharts() {
		if (!this._compactHistory) return;
		this._body.querySelectorAll('canvas.zfg-chart').forEach((canvas) => {
			this._drawChart(canvas, canvas.dataset.series.split(',').filter(Boolean), 1, {
				compact: true,
				data: this._compactHistory
			});
		});
	},

	_drawChart(canvas, itemids, hours = null, options = {}) {
		const rect = canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return;
		const dpr = window.devicePixelRatio || 1;
		canvas.width = Math.floor(rect.width * dpr);
		canvas.height = Math.floor(rect.height * dpr);
		const ctx = canvas.getContext('2d');
		ctx.scale(dpr, dpr);
		const w = rect.width,
			h = rect.height;
		const data = options.data;
		const maxT = data.until || this._now();
		const from = data.from ?? maxT - (hours || 1) * 3600;
		hours = (maxT - from) / 3600;
		const colors = [
			'#18a8e0',
			'#f38b2a',
			'#8467df',
			'#2eaf72',
			'#d65579',
			'#a59542',
			'#6697cd',
			'#bd8acc',
			'#3cbdb5',
			'#e9b148',
			'#b46736',
			'#a4c94b'
		];
		const series = itemids
			.map((id, index) => ({
				id,
				item: this._findItem(id),
				points: (data.history[id] || []).filter((p) => p[0] >= from),
				color: colors[index % colors.length]
			}))
			.filter((s) => s.points.length);
		const compact = options.compact === true,
			style = getComputedStyle(this._body),
			muted = style.getPropertyValue('--zfg-muted').trim() || '#64748b',
			grid = style.getPropertyValue('--zfg-grid').trim() || 'rgba(128,128,128,.16)';
		const pad = compact ? { l: 0, r: 0, t: 3, b: 1 } : { l: 54, r: 14, t: 14, b: 27 },
			pw = Math.max(1, w - pad.l - pad.r),
			ph = Math.max(1, h - pad.t - pad.b);
		ctx.clearRect(0, 0, w, h);
		ctx.font = compact ? '9px sans-serif' : '10px sans-serif';
		if (!series.length) {
			ctx.fillStyle = muted;
			ctx.fillText(data.message || 'Sin histórico', compact ? 8 : pad.l, compact ? h / 2 : pad.t + ph / 2);
			return;
		}
		const all = series.flatMap((s) => s.points.map((p) => p[1])),
			minT = from;
		if (data.partial && compact) {
			ctx.fillStyle = muted;
			ctx.fillText('Datos parciales', 5, 10);
		}
		let maxV = Math.max(1, ...all),
			minV = Math.min(0, ...all),
			unit = options.unit || this._chartUnit(series[0].item, '');
		if (unit === '%') {
			const isLoss = series.some((s) =>
				/\.loss\[|packets loss/i.test(`${s.item?.key_ || ''} ${s.item?.name || ''}`)
			);
			maxV = isLoss ? Math.max(maxV * 1.15, Number(this._payload.settings.loss_crit) || 20) : 100;
			minV = 0;
		} else {
			maxV = maxV === minV ? maxV + 1 : maxV + (maxV - minV) * 0.1;
		}
		ctx.strokeStyle = grid;
		ctx.lineWidth = 1;
		ctx.fillStyle = muted;
		ctx.textBaseline = 'middle';
		for (let i = 0; i <= 4; i++) {
			const y = pad.t + (ph * i) / 4;
			ctx.beginPath();
			ctx.moveTo(pad.l, y);
			ctx.lineTo(pad.l + pw, y);
			ctx.stroke();
			if (!compact) {
				const value = maxV - ((maxV - minV) * i) / 4;
				ctx.textAlign = 'right';
				ctx.fillText(this._axisValue(value, unit), pad.l - 7, y);
			}
		}
		if (!compact) {
			ctx.textAlign = 'center';
			ctx.textBaseline = 'top';
			for (let i = 0; i <= 4; i++) {
				const x = pad.l + (pw * i) / 4,
					time = new Date((minT + ((maxT - minT) * i) / 4) * 1000);
				ctx.fillText(
					hours >= 24
						? time.toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit' })
						: time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
					x,
					pad.t + ph + 8
				);
			}
		}
		series.forEach((s) => {
			for (const segment of ZabbixFgtMetrics.segments(
				s.points,
				maxT - from,
				this._payload.settings.stale_minutes
			)) {
				const points = segment.map((p) => ({
					x: pad.l + ((p[0] - minT) / Math.max(1, maxT - minT)) * pw,
					y: pad.t + ph - ((p[1] - minV) / Math.max(1, maxV - minV)) * ph
				}));
				if (!points.length) return;
				const fill = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
				fill.addColorStop(0, `${s.color}30`);
				fill.addColorStop(1, `${s.color}03`);
				ctx.beginPath();
				points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
				ctx.lineTo(points[points.length - 1].x, pad.t + ph);
				ctx.lineTo(points[0].x, pad.t + ph);
				ctx.closePath();
				ctx.fillStyle = fill;
				ctx.fill();
				ctx.beginPath();
				ctx.strokeStyle = s.color;
				ctx.lineWidth = compact ? 1.8 : 2.2;
				ctx.lineJoin = 'round';
				ctx.lineCap = 'round';
				points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
				ctx.stroke();
				if (!compact || points.length === 1) {
					const last = points[points.length - 1];
					ctx.beginPath();
					ctx.fillStyle = s.color;
					ctx.arc(last.x, last.y, compact ? 1.3 : 3, 0, Math.PI * 2);
					ctx.fill();
				}
			}
		});
	},

	_openChart(title, itemids, units) {
		this._closeModal();
		const max = Math.max(1, Number(this._payload.settings.history_hours) || 1),
			periods = [1, 3, 6, 12, 24, 72, 168, 720, 2160].filter((h) => h <= max);
		if (!periods.includes(max)) periods.push(max);
		const initial = periods.includes(1) ? 1 : periods[0];
		const range = this._payload.dashboard;
		if (range && range[1] - range[0] <= max * 3600) periods.push(0);
		const groups = this._chartGroups(itemids, units);
		this._modal = document.createElement('div');
		this._modal.className = 'zfg-modal';
		this._modal.setAttribute('role', 'dialog');
		this._modal.setAttribute('aria-label', title);
		this._modal.setAttribute('aria-modal', 'true');
		this._previousFocus = document.activeElement;
		const theme = getComputedStyle(this._body);
		[
			'--zfg-panel',
			'--zfg-panel-soft',
			'--zfg-text',
			'--zfg-muted',
			'--zfg-border',
			'--zfg-grid',
			'--zfg-accent',
			'--zfg-blue',
			'--zfg-green',
			'--zfg-amber',
			'--zfg-red'
		].forEach((name) => this._modal.style.setProperty(name, theme.getPropertyValue(name)));
		this._modal.innerHTML = `<div class="zfg-modal-card"><div class="zfg-modal-title"><div><h3>${this._e(title)}</h3><p data-history-status role="status"></p></div><button class="zfg-modal-close" title="Cerrar">×</button></div><div class="zfg-periods">${periods.map((h) => `<button data-hours="${h}" class="${h === initial ? 'is-active' : ''}">${!h ? 'Dashboard' : h < 24 ? h + 'h' : h / 24 + 'd'}</button>`).join('')}</div><div class="zfg-modal-charts">${groups.map((group, index) => `<div class="zfg-modal-section"><div class="zfg-chart-heading"><strong>${this._e(this._groupTitle(group.unit))}</strong><span>${this._e(group.unit || 'valor')}</span></div><canvas class="zfg-modal-chart" data-group="${index}"></canvas><div class="zfg-chart-stats" data-stats="${index}"></div></div>`).join('')}</div></div>`;
		(document.fullscreenElement || document.body).appendChild(this._modal);
		this._translate(this._modal);
		const modal = this._modal;
		const hostid = this._selected_hostid;
		const status = modal.querySelector('[data-history-status]');
		const buttons = [...modal.querySelectorAll('[data-hours]')];
		const close = modal.querySelector('.zfg-modal-close');
		const render = (data, hours) =>
			groups.forEach((group, index) => {
				this._drawChart(modal.querySelector(`[data-group="${index}"]`), group.itemids, hours, {
					unit: group.unit,
					data
				});
				modal.querySelector(`[data-stats="${index}"]`).innerHTML = this._chartStats(
					group.itemids,
					data,
					group.unit
				);
			});
		const load = async (hours) => {
			this._chartRequest?.abort();
			const request = (this._chartRequest = new AbortController());
			buttons.forEach((b) => b.classList.toggle('is-active', Number(b.dataset.hours) === hours));
			status.textContent = 'Cargando histórico…';
			let data = { history: {}, message: 'Cargando…' };
			this._modalResizeHandler = () => render(data, hours);
			render(data, hours);
			try {
				const result = await this._client.request(
					'history',
					hostid,
					{
						fg_items: itemids,
						fg_hours: hours || 1,
						...(!hours ? { fg_dashboard: 1 } : {})
					},
					request.signal
				);
				if (request.signal.aborted) return;
				data = result;
				status.textContent = data.partial
					? 'Datos parciales. Reduzca el periodo.'
					: `${hours ? hours + ' h' : 'Dashboard'} · ${new Date((data.from ?? data.until - hours * 3600) * 1000).toLocaleString()} — ${new Date(data.until * 1000).toLocaleString()}`;
			} catch (error) {
				if (request.signal.aborted) return;
				data = { history: {}, message: 'Consulta no disponible' };
				status.textContent = 'No se pudo cargar el histórico. Seleccione el periodo para reintentar.';
			}
			render(data, hours);
		};
		close.addEventListener('click', () => this._closeModal());
		modal.addEventListener('click', (event) => {
			if (event.target === modal) this._closeModal();
		});
		modal.addEventListener('keydown', (event) => {
			if (event.key === 'Escape') this._closeModal();
			if (event.key === 'Tab') {
				const last = buttons[buttons.length - 1];
				if (event.shiftKey && event.target === close) {
					event.preventDefault();
					last.focus();
				} else if (!event.shiftKey && event.target === last) {
					event.preventDefault();
					close.focus();
				}
			}
		});
		buttons.forEach((button) => button.addEventListener('click', () => load(Number(button.dataset.hours))));
		this._resizeChart = () => this._modalResizeHandler?.();
		window.addEventListener('resize', this._resizeChart);
		close.focus();
		load(initial);
	},

	_chartGroups(itemids, fallback = '') {
		const groups = [];
		itemids.forEach((id) => {
			const unit = this._chartUnit(this._findItem(id), fallback),
				group = groups.find((row) => row.unit === unit);
			group ? group.itemids.push(id) : groups.push({ unit, itemids: [id] });
		});
		return groups;
	},
	_chartUnit(item, fallback = '') {
		const key = item?.key_ || '',
			name = item?.name || '',
			unit = (item?.units || '').trim();
		if (/netif\.(in|out)\[|net\.if\.(in|out)\[/.test(key)) return 'bps';
		if (/\.loss\[|packets loss/i.test(`${key} ${name}`)) return '%';
		if (/\.latency\[|\.jitter\[|latency|jitter/i.test(`${key} ${name}`)) return 'ms';
		return unit || fallback || '';
	},
	_groupTitle(unit) {
		return unit === 'bps'
			? 'Tráfico de red'
			: unit === 'ms'
				? 'Latencia y jitter'
				: unit === '%'
					? 'Porcentaje'
					: 'Medición';
	},
	_axisValue(value, unit) {
		if (unit === 'bps') return this._bits(value);
		if (unit === 'B') return this._bytes(value);
		if (unit === '%') return `${this._fmt(value)}%`;
		if (unit === 'ms') return `${this._fmt(value)} ms`;
		return this._compact(value);
	},
	_shortItemName(name) {
		return String(name || '')
			.replace(/^SD-WAN\s+\[[^\]]+\]:\[[^\]]+\]:\s*/i, '')
			.replace(/^Interface\s+\[[^\]]+\]:\s*/i, '');
	},
	_chartStats(itemids, data, unit) {
		const colors = [
			'#18a8e0',
			'#f38b2a',
			'#8467df',
			'#2eaf72',
			'#d65579',
			'#a59542',
			'#6697cd',
			'#bd8acc',
			'#3cbdb5',
			'#e9b148',
			'#b46736',
			'#a4c94b'
		];
		return itemids
			.map((id, index) => {
				const item = this._findItem(id);
				const stats = ZabbixFgtMetrics.statistics(data.history[id] || []);
				const head = `<div><i style="background:${colors[index % colors.length]}"></i>
				<strong>${this._e(item?.key_?.includes('sdwan_health.') ? item.name : this._shortItemName(item?.name || id))}</strong>`;
				if (!stats) return head + `<span>${this._e(data.message || 'Sin histórico')}</span></div>`;
				const values = [
					['Actual', this._num(item)],
					['Mín', stats.min],
					['Prom', stats.avg],
					['Máx', stats.max]
				];
				return (
					head +
					values
						.map(
							([name, value]) =>
								`<span>${name} <b>${value === null ? '—' : this._e(this._axisValue(value, unit))}</b></span>`
						)
						.join('') +
					'</div>'
				);
			})
			.join('');
	},

	_findItem(itemid) {
		for (const host of this._payload.hosts) {
			const item = host.items.find((x) => x.itemid === itemid);
			if (item) return item;
		}
		return null;
	}
};
