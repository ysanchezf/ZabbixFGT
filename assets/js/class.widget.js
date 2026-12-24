/* Obsernia FortiGate Overview — Copyright (C) 2026 Pablo Lisaso — Obsernia
   https://obsernia.com/ */

class WidgetObserniaFortiGateOverview extends CWidget {
	onInitialize() {
		super.onInitialize();
		Object.assign(this, ZabbixFgtCharts);
		this._eventPages = new Map();
		this._vpnViews = new Map();
		this._ifFilters = new Map();
		this._language = ZabbixFgtI18n.language();
		this._selected_hostid = null;
		this._selected_tab = 'overview';
		this._payload = null;
		this._query = '';
		this._fleet = false;
		this._client = null;
		this._modal = null;
		this._modalResizeHandler = null;
		this._sidebar_collapsed = false;
		this._rotationTimer = null;
		this._chartObserver =
			typeof ResizeObserver === 'function' ? new ResizeObserver(() => this._scheduleChartDraw()) : null;
		this._chartFrame = null;
	}

	getUpdateRequestData() {
		const fields = super.getUpdateRequestData();
		if (this._selected_hostid) fields.fg_hostid = this._selected_hostid;
		return fields;
	}

	async promiseUpdate() {
		const signal = this._update_abort_controller.signal;
		try {
			const result = await ZabbixFgtClient.post(this, { fg_mode: 'summary' }, signal);
			if (signal.aborted) return;
			if (result?.error) {
				this.processUpdateErrorResponse(result.error);
				throw new ZabbixFgtQueryError(
					'Zabbix rechazó la consulta. Revise el mensaje del widget y los permisos.'
				);
			}
			if (!Array.isArray(result?.fortigate?.hosts))
				throw new ZabbixFgtQueryError(
					'Respuesta incompleta. Verifique la versión del módulo y recargue la página.'
				);
			this.processUpdateResponse(result);
		} catch (error) {
			if (signal.aborted) throw error;
			this._cleanup();
			this._payload = null;
			this._body.innerHTML = `<div class="obsernia-fortigate-root"><div class="zfg-empty" role="alert"><strong>Panel no disponible</strong><span>${this._e(error instanceof ZabbixFgtQueryError ? error.message : 'Error al mostrar los datos. Verifique los archivos del módulo y recargue la página.')}</span><button data-retry>Reintentar</button></div></div>`;
			this._body.querySelector('[data-retry]').onclick = () => this._startUpdating();
			// A resolved cycle lets Zabbix remove its loading indicator and keep the configured refresh interval.
		}
	}

	setContents(response) {
		const restore = ZabbixFgtOps.capture(this);
		super.setContents(response);
		this._client?.close();
		this._client = new ZabbixFgtClient(this);
		this._payload = response.fortigate;
		for (const host of this._payload?.hosts || []) {
			host.interfaces_meta = Object.values(host.interfaces_meta || {});
			if (Array.isArray(host.items?.[0])) {
				host.items = host.items.map(([itemid, key_, lastvalue, lastclock, state, name, units]) =>
					({ itemid, key_, lastvalue, lastclock, state, name, units, hostid: host.hostid }));
			}
		}
		this._received = Date.now();
		ZabbixFgtEnterprise.track(this);
		if (!this._payload?.hosts?.some((host) => host.hostid === this._selected_hostid)) this._closeModal();
		if (this._reportHosts?.some((id) => !this._payload?.hosts?.some((h) => h.hostid === id)))
			this._closeModal();
		this._renderWidget();
		restore();
		this._restartHostRotation();
	}

	async promiseReady() {
		await super.promiseReady();
		if (this._executive) await this._executive;
	}
	onResize() {
		super.onResize();
		this._scheduleChartDraw();
	}

	_scheduleChartDraw() {
		if (this._chartFrame !== null) return;
		this._chartFrame = window.requestAnimationFrame(() => {
			this._chartFrame = null;
			this._drawAllCharts();
		});
	}

	_cleanup() {
		ZabbixFgtFleet.leave(this);
		this._paintFleet = null;
		this._chartObserver?.disconnect();
		if (this._chartFrame !== null) window.cancelAnimationFrame(this._chartFrame);
		this._chartFrame = null;
		this._client?.close();
		this._stopHostRotation();
		this._closeModal();
	}

	onDeactivate() {
		this._cleanup();
		super.onDeactivate();
	}

	onClearContents() {
		this._cleanup();
		super.onClearContents();
	}

	_now() {
		return this._payload?.generated_at && this._received
			? this._payload.generated_at + Math.floor((Date.now() - this._received) / 1000)
			: Math.floor(Date.now() / 1000);
	}

	_renderWidget() {
		this._chartObserver?.disconnect();
		const root = this._body.querySelector('.obsernia-fortigate-root');
		if (!root) return;
		if (!this._payload) {
			ZabbixFgtFleet.leave(this);
			root.innerHTML = this._empty('Datos no disponibles', 'Actualice el widget.');
			return;
		}

		const hosts = this._payload.hosts || [];
		if (!hosts.length) {
			ZabbixFgtFleet.leave(this);
			root.innerHTML = `<div class="zfg-empty"><strong>Seleccione al menos un FortiGate.</strong><span>Edite el widget y elija los hosts vinculados con la plantilla oficial FortiGate by HTTP o by SNMP.</span></div>`;
			return;
		}

		if (!hosts.some((host) => host.hostid === this._selected_hostid)) {
			this._selected_hostid = hosts[0].hostid;
		}

		const config = this._payload.settings;
		this._executive = null;
		if (/^#[0-9a-f]{6}$/i.test(config.accent)) root.style.setProperty('--zfg-accent', config.accent);
		if (Number(config.executive) > 0) {
			this._executive = ZabbixFgtAnalytics.executive(this, root, hosts, Number(config.executive));
			return;
		}
		const rotationEnabled = Number(this._payload.settings.enable_auto_rotation) === 1;
		const rotation = Math.max(0, Number(this._payload.settings.page_display_period) || 0);
		const effectiveRotation =
			!this._fleet && rotationEnabled && rotation > 0 ? Math.max(5, Math.min(3600, rotation)) : 0;
		root.innerHTML = `
			<div class="zfg-shell ${this._sidebar_collapsed ? 'is-sidebar-collapsed' : ''}">
				<div class="zfg-sidebar" role="navigation" aria-label="Firewalls">
					<div class="zfg-sidebar-top"><div class="zfg-brand">${ZabbixFgtEnterprise.logo(this, config.logo) || this._brandMark()}<div><strong>${this._e(config.brand || 'ZabbixFGT')}</strong><small>FortiGate Overview</small></div></div><button class="zfg-sidebar-toggle" title="${this._sidebar_collapsed ? 'Ampliar menú' : 'Plegar menú'}">${this._sidebar_collapsed ? '›' : '‹'}</button></div>
					<label class="zfg-search"><span>⌕</span><input type="search" placeholder="Buscar firewall…"></label>
					${this._payload.update ? `<span class="zfg-release">Actualización · ${this._e(this._payload.update)}</span>` : ''}
					<button class="zfg-fleet-button ${this._fleet ? 'is-active' : ''}" title="Todos los firewalls">▦ <span>Todos los firewalls</span></button>
					<div class="zfg-host-list">${hosts.map((host) => this._hostButton(host)).join('')}</div>
					<select data-lang aria-label="Idioma">${['es', 'en', 'pt'].map((lang) => `<option ${lang === this._language ? 'selected' : ''} value="${lang}">${lang.toUpperCase()}</option>`).join('')}</select>
                    <div class="zfg-rotation" title="Periodo de visualización automática"><span>↻</span><b>${effectiveRotation > 0 && hosts.length > 1 ? `${effectiveRotation}s` : 'OFF'}</b><small>Rotación automática</small></div>
				</div>
				<div class="zfg-main"></div>
			</div>`;

		root.querySelectorAll('.zfg-host').forEach((button) =>
			button.addEventListener('click', () => {
				this._showHost(button.dataset.hostid);
			})
		);
		root.querySelector('.zfg-fleet-button')?.addEventListener('click', () => {
			this._fleet = true;
			this._stopHostRotation();
			this._renderWidget();
		});

		root.querySelector('.zfg-sidebar-toggle').addEventListener('click', () => {
			this._sidebar_collapsed = !this._sidebar_collapsed;
			this._renderWidget();
		});

		root.querySelector('[data-lang]').onchange = (event) => {
			this._language = event.target.value;
			try {
				localStorage.setItem('zabbixfgt.locale', this._language);
			} catch {}
			this._renderWidget();
		};
		const search = root.querySelector('.zfg-search input');
		search.value = this._query;
		search.addEventListener('input', () => {
			this._query = search.value;
			if (this._fleet) this._paintFleet?.();
			this._filterSearch(root);
		});

		const main = root.querySelector('.zfg-main');
		if (this._fleet) this._renderFleet(main, hosts);
		else this._renderHost(main);
		this._filterSearch(root);
		this._translate(root);
	}

	_showHost(hostid, tab = 'overview') {
		ZabbixFgtFleet.leave(this);
		this._paintFleet = null;
		this._selected_hostid = hostid;
		this._selected_tab = tab;
		this._fleet = false;
		this._renderWidget();
		this._restartHostRotation();
	}

	_filterSearch(root) {
		const needle = this._query.trim().toLowerCase();
		root.querySelectorAll('.zfg-host').forEach((row) => {
			row.hidden = !row.textContent.toLowerCase().includes(needle);
		});
	}

	_renderFleet(main, hosts) {
		ZabbixFgtFleet.render(this, main, hosts);
	}

	_translate(root) {
		ZabbixFgtI18n.translate(root, this._language);
	}

	_settings(host) {
		return { ...this._payload.settings, ...host.config?.thresholds };
	}

	async _loadDetail(main, host) {
		const client = this._client;
		main.innerHTML = this._empty('Cargando detalle…', host.name);
		try {
			const result = await client.detail(host.hostid);
			if (client !== this._client || !main.isConnected || host.hostid !== this._selected_hostid) return;
			if (
				String(result.hostid) !== String(host.hostid) ||
				!Array.isArray(result.items) ||
				(!result.items.length && host.items?.length)
			) {
				client.cache.delete('detail:' + host.hostid);
				throw new ZabbixFgtQueryError(
					'Detalle incompleto. Verifique Últimos datos y los permisos del host.'
				);
			}
			host.items = result.items;
			host.query_failed = false;
			host.detail = true;
			this._renderHost(main);
		} catch (error) {
			if (
				error.name === 'AbortError' ||
				client !== this._client ||
				!main.isConnected ||
				host.hostid !== this._selected_hostid
			)
				return;
			client.cache.delete('detail:' + host.hostid);
			main.innerHTML = `<div class="zfg-empty" role="alert"><strong>Detalle no disponible</strong><span>${this._e(error instanceof ZabbixFgtQueryError ? error.message : 'Error al presentar el detalle.')}</span><button data-retry>Reintentar</button><a href="zabbix.php?action=latest.view&filter_set=1&hostids%5B%5D=${this._e(host.hostid)}" target="_blank">Últimos datos</a></div>`;
			main.querySelector('[data-retry]').onclick = () => this._loadDetail(main, host);
		}
	}

	_hostButton(host) {
		const health = this._hostHealth(host);
		const model = this._pick(host, ['system.hw.model', 'fgate.device.model'])?.lastvalue || 'FortiGate';
		return `<button class="zfg-host ${!this._fleet && host.hostid === this._selected_hostid ? 'is-active' : ''}"
				data-hostid="${this._e(host.hostid)}" title="${this._e(host.name)} · ${this._e(model)}">
			<span class="zfg-dot ${health.level}"></span><span class="zfg-host-info"><strong>${this._e(host.name)}</strong>
			<small>${this._e(model)} · ${health.label}</small></span>
			${host.problem_count ? `<b class="zfg-count">${host.problem_count}</b>` : ''}
		</button>`;
	}

	_renderHost(container) {
		const host = this._payload.hosts.find((row) => row.hostid === this._selected_hostid);
		if (!host.detail) return this._loadDetail(container, host);
		const data = this._prepare(host);
		const settings = this._settings(host);
		const count = host.problem_count ?? '—';
		const tabs = this._tabs(data, settings);
		if (!tabs.some((tab) => tab.id === this._selected_tab)) this._selected_tab = tabs[0]?.id || 'overview';

		const health = this._hostHealth(host);
		const collection = ZabbixFgtMetrics.collection(host, this._now(), settings.stale_minutes);
		const last = collection.last ? this._age(collection.last) : 'sin lectura';
		const warning = collection.warning
			? `<div class="zfg-finding" role="status"><strong>${this._e(collection.warning)}</strong> Última métrica principal · ${last} ${this._e(collection.status)} ${host.query_failed ? '<button data-retry>Reintentar detalle</button>' : ''}</div>`
			: '';
		const address =
			(host.interfaces_meta || []).find((row) => String(row.main) === '1' && String(row.type) === '2') ||
			(host.interfaces_meta || [])[0];
		container.innerHTML = `
			<div class="zfg-header">
				<div class="zfg-title"><span class="zfg-status-icon ${health.level}">◆</span><div><h2>${this._e(host.name)}</h2><p>${this._e(data.model || host.technical_name)} · ${this._e(data.firmware || 'FortiOS sin datos')} · ${this._e(address ? (String(address.useip) === '0' ? address.dns : address.ip) : '')} <span class="zfg-source">${this._e(data.source)} · ${['Auto', 'SNMP Only', 'IKE + IPsec'][Number(settings.source_mode) || 0]}</span></p></div></div>
				<div class="zfg-header-actions"><button data-report>Informes</button><span class="zfg-health ${health.level}">${this._e(health.label)}</span><a href="zabbix.php?action=problem.view&filter_set=1&hostids%5B%5D=${this._e(host.hostid)}" target="_blank">Problemas ${count}</a><a href="zabbix.php?action=latest.view&filter_set=1&hostids%5B%5D=${this._e(host.hostid)}" target="_blank">Últimos datos</a></div>
			</div>
			<nav class="zfg-tabs">${tabs.map((tab) => `<button data-tab="${tab.id}" class="${this._selected_tab === tab.id ? 'is-active' : ''}">${tab.icon}<span>${tab.label}</span>${tab.count !== null ? `<b>${tab.count}</b>` : ''}</button>`).join('')}</nav>
			<div class="zfg-content">${warning}${this._tabContent(this._selected_tab, data, host, settings)}</div>
			<div class="zfg-footer"><span>Panel ${this._age(this._payload.generated_at)} · Última métrica principal ${last}</span><span>Vista: 1 h · histórico disponible: ${settings.history_hours} h</span><a class="zfg-obsernia" href="https://obsernia.com/" target="_blank" rel="noopener">obsernia.com</a></div>`;

		container
			.querySelector('[data-retry]')
			?.addEventListener('click', () => this._loadDetail(container, host));
		container.querySelector('[data-vpn-open]')?.addEventListener('click', () => {
			this._vpnViews.delete(host.hostid);
			this._selected_tab = 'vpn';
			this._renderHost(container);
		});
		ZabbixFgtSnmp.filter(this, container, host.hostid);
		container.querySelector('[data-report]').onclick = () => ZabbixFgtReports.open(this, [host]);
		container.querySelectorAll('[data-chart-items]').forEach((el) => {
			if (el.tagName !== 'BUTTON') {
				el.tabIndex = 0;
				if (el.tagName !== 'TR') el.setAttribute('role', 'button');
				el.setAttribute('aria-label', el.dataset.chartTitle);
				el.onkeydown = (e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						el.click();
					}
				};
			}
		});
		container.querySelectorAll('.zfg-tabs button').forEach((button) =>
			button.addEventListener('click', () => {
				this._selected_tab = button.dataset.tab;
				this._renderHost(container);
			})
		);
		container.querySelectorAll('[data-chart-items]').forEach((element) =>
			element.addEventListener('click', () => {
				this._openChart(
					element.dataset.chartTitle,
					element.dataset.chartItems.split(','),
					element.dataset.chartUnits || ''
				);
			})
		);
		container.querySelectorAll('[data-if-filter]').forEach((button) =>
			button.addEventListener('click', () => {
				const map = button.closest('.zfg-interface-map');
				if (!map) return;
				map.querySelectorAll('[data-if-filter]').forEach((candidate) =>
					candidate.classList.toggle('is-active', candidate === button)
				);
				const filter = button.dataset.ifFilter;
				this._ifFilters.set(host.hostid, filter);
				map.querySelectorAll('.zfg-port').forEach((port) => {
					port.hidden = filter !== 'all' && !(port.dataset.ifTags || '').split(' ').includes(filter);
				});
			})
		);
		ZabbixFgtMonitor.bind(this, container, data, host);
		this._bindWanEditor(container, host, data);
		this._bindInterfaceEditor(container, host);
		if (this._selected_tab === 'vpn') ZabbixFgtVpn.bind(this, container, data, host.hostid);
		ZabbixFgtSnmp.exportView(this, container.querySelector('.zfg-content'), this._selected_tab, host, data);
		const active = this._ifFilters.get(host.hostid);
		if (active) container.querySelector(`[data-if-filter="${active}"]`)?.click();
		if (this._selected_tab === 'events')
			ZabbixFgtOps.events(this, container, host, this._eventPages.get(host.hostid) || 1);
		this._translate(container);
		this._loadCharts(container, host.hostid);
	}

	_tabs(data, settings) {
		const tabs = [];
		if (settings.show_overview) tabs.push({ id: 'overview', label: 'Resumen', icon: '◈', count: null });
		if (settings.show_interfaces)
			tabs.push({ id: 'interfaces', label: 'Interfaces', icon: '⇄', count: data.interfaces.length });
		if (settings.show_sdwan && data.sdwan.length)
			tabs.push({ id: 'sdwan', label: 'SD-WAN', icon: '⌁', count: data.sdwan.length });
		if (settings.show_vpn && (data.vpnGroups.length || data.vpn_active || data.vpn_users))
			tabs.push({ id: 'vpn', label: 'VPN', icon: '◇', count: data.vpnStats.total || null });
		if (settings.show_security && data.security.length)
			tabs.push({ id: 'security', label: 'Seguridad', icon: '⬡', count: null });
		if (settings.show_ha && data.ha.length)
			tabs.push({ id: 'ha', label: 'HA', icon: '⛓', count: data.ha.length });
		if (settings.show_sensors && data.sensors.length)
			tabs.push({ id: 'sensors', label: 'Sensores', icon: '♨', count: data.sensors.length });
		if (settings.show_vdom && data.vdom.length)
			tabs.push({ id: 'vdom', label: 'VDOM', icon: '▦', count: data.vdom.length });
		tabs.push(
			{ id: 'audit', label: 'Diagnóstico', icon: '◎', count: null },
			{ id: 'inventory', label: 'Inventario', icon: '▤', count: data.licenses.length || null },
			{ id: 'events', label: 'Problemas', icon: '!', count: null }
		);
		return tabs;
	}

	_tabContent(tab, data, host, settings) {
		switch (tab) {
			case 'audit':
				return ZabbixFgtMonitor.diagnostics(this, data, host);
			case 'inventory':
				return ZabbixFgtEnterprise.calendar(this, [host]) + ZabbixFgtOps.inventory(this, data, host);
			case 'events':
				return '<div class="zfg-panel" data-events role="status">Cargando…</div>';
			case 'interfaces':
				return this._interfacesView(data, settings);
			case 'sdwan':
				return ZabbixFgtEnterprise.sdwan(this, data, settings) + this._sdwanView(data, settings);
			case 'vpn':
				return ZabbixFgtVpn.render(this, data);
			case 'security':
				return this._securityView(data);
			case 'ha':
				return ZabbixFgtEnterprise.ha(this, data) + ZabbixFgtOps.ha(this, data) + this._haView(data);
			case 'sensors':
				return this._sensorsView(data, settings);
			case 'vdom':
				return this._vdomView(data);
			default:
				return this._overviewView(data, host, settings);
		}
	}

	_overviewView(data, host, settings) {
		const count = host.problem_count ?? '—';
		const cpu = this._num(data.cpu);
		const memory = this._num(data.memory_util);
		const free = this._num(data.disk_free_pct);
		const used =
			this._num(data.disk_util) !== null ? this._num(data.disk_util) : free === null ? null : 100 - free;
		const memoryTotal = this._num(data.memory_total);
		const memoryUsed =
			this._num(data.memory_used) ??
			(memoryTotal !== null && memory !== null ? (memoryTotal * memory) / 100 : null);
		const wan = data.wan;
		const rates = ZabbixFgtFleet.rates(this, host, wan);
		const kpis = [
			this._metricCard('CPU', cpu, '%', settings.cpu_warn, settings.cpu_crit, data.cpu, 'Uso de CPU'),
			this._metricCard(
				'Memoria',
				memory,
				'%',
				settings.memory_warn,
				settings.memory_crit,
				data.memory_util,
				'Uso de memoria',
				`${this._bytes(memoryUsed)} / ${this._bytes(memoryTotal)}`
			),
			this._metricCard(
				'Disco utilizado',
				used,
				'%',
				100 - settings.disk_free_warn,
				100 - settings.disk_free_crit,
				data.disk_util || data.disk_free_pct,
				data.disk_util ? 'Disco utilizado' : 'Disco libre',
				`${this._bytes(this._num(data.disk_free))} libres`
			)
		];
		if (data.sessions)
			kpis.push(
				this._numberCard('Sesiones activas', this._num(data.sessions), data.sessions, 'Sesiones IPv4')
			);
		if (settings.show_vpn && (data.vpnGroups.length || data.vpn_active)) {
			const s = data.vpnStats;
			const level = s.down ? 'crit' : s.f2Inactive || s.partial || s.conflict ? 'warn' : !s.evaluated || s.pending || s.unmapped ? 'nodata' : 'ok';
			const note = s.total
				? `Evaluadas · ${s.evaluated} de ${s.total} · Pendientes · ${s.pending}`
				: data.vpns.length
					? 'Faltan asociaciones de fase 1'
					: 'Sin selectores. Ver diagnóstico';
			kpis.push(
				`<button class="zfg-kpi ${level}" data-vpn-open><div class="zfg-kpi-head"><span>VPN · F2 inactivas / IKE caídas</span><b class="zfg-dot ${level}"></b></div><strong>${ZabbixFgtVpn.count(s)}</strong><p>${note}</p></button>`
			);
		}
		if (settings.show_vpn && data.vpn_active)
			kpis.push(
				this._numberCard(
					'IPsec activos',
					this._num(data.vpn_active),
					data.vpn_active,
					'Activos según FortiGate'
				)
			);
		if (settings.show_vpn && data.vpn_users)
			kpis.push(
				this._numberCard(
					'Usuarios SSL-VPN',
					this._num(data.vpn_users),
					data.vpn_users,
					'Usuarios conectados'
				)
			);
		return `
			<div class="zfg-kpis">${kpis.join('')}</div>
			${settings.show_interface_map && data.interfaces.length ? this._interfaceMap(data, settings) : ''}
			<div class="zfg-two-columns ${wan.length ? '' : 'no-wan'}">
				<article class="zfg-panel zfg-wan-panel"><div class="zfg-panel-title"><div><h3>Consumo de interfaces WAN</h3><p>Entrada y salida durante la última hora · clic para ampliar</p></div><div class="zfg-panel-actions"><span class="zfg-chip">${wan.length} WAN</span><button class="zfg-config-button" data-analysis="WAN">Disponibilidad</button><button class="zfg-config-button" data-wan-editor-toggle title="Personalizar las interfaces WAN únicamente para ${this._e(host.name)}">⚙ Configurar WAN</button></div></div>
					${rates.length ? `<div class="zfg-pulse-tools">${this._e(host.name)} · WAN actuales ${ZabbixFgtFleet.totals(this, rates)} · ${rates.filter((l) => l.complete).length}/${rates.length} WAN con ambas tasas</div>` : ''}
					<div class="zfg-wan-editor" hidden><label>Interfaces adicionales de <strong>${this._e(host.name)}</strong><input type="text" data-wan-editor-input value="${this._e([...this._hostWanSet(host.hostid)].join(', '))}" placeholder="port1, port12, x4"></label><small>Separe los nombres con comas. Esta selección sólo afecta a este firewall y se conserva al recargar.</small><div><button data-wan-editor-save>Guardar</button><button data-wan-editor-clear>Limpiar</button><button data-wan-editor-cancel>Cancelar</button></div></div>
					${data.wan_excluded.length ? `<p class="zfg-wan-note">SD-WAN excluidas por {$FGT.EXCLUDE} · ${this._e(data.wan_excluded.join(', '))}</p>` : ''}
					${data.wan_hidden.length ? `<p class="zfg-wan-note">SD-WAN ocultas por el filtro local de Interfaces · ${this._e(data.wan_hidden.join(', '))}</p>` : ''}
					${wan.length ? wan.map((row) => this._wanCard(row, settings, host)).join('') : this._empty('No se identificaron interfaces WAN', data.discoveredInterfaces ? 'Revise las exclusiones o añada nombres en Configurar WAN.' : 'Sin ítems de interfaz visibles. Consulte Interfaces → Descubrimiento de recursos.')}
				</article>
				<article class="zfg-panel"><div class="zfg-panel-title"><div><h3>Estado operativo</h3><p>Disponibilidad, plataforma y eventos</p></div></div>
					<div class="zfg-facts">
						${this._fact('ICMP', this._num(data.ping) === null ? 'Sin datos' : this._num(data.ping) === 1 ? 'Disponible' : 'No disponible', this._num(data.ping) === 1 ? 'ok' : this._num(data.ping) === 0 ? 'crit' : 'neutral')}
						${data.collectors
							.map((item) => {
								const value = this._num(item);
								return this._fact(
									item.key_ === 'fgate.api.status' ? 'API HTTP' : 'SNMP',
									value === 1 ? 'Disponible' : value === 0 ? 'Sin respuesta' : 'Sin datos',
									value === 1 ? 'ok' : value === 0 ? 'crit' : 'neutral'
								);
							})
							.join('')}
						${this._fact('Modo HA', this._haMode(data.ha_mode), 'neutral')}
						${this._fact('Uptime', this._uptime(this._num(data.uptime)), 'neutral')}
						${this._fact('Serial', data.serial || 'Sin datos', 'neutral')}
						${this._fact('Problemas actuales', String(count), host.problem_count === null ? 'neutral' : count ? 'warn' : 'ok')}
					</div>
					${
						host.problem_count === null
							? '<p>No se pudieron consultar los eventos de Zabbix.</p>'
							: count
								? `<div class="zfg-problems">${host.problems.map((p) => this._problemRow(p)).join('')}</div>`
								: '<div class="zfg-all-good">Sin eventos abiertos en Zabbix</div>'
					}
				</article>
			</div>`;
	}

	_interfaceMap(data, settings) {
		const rows = [...data.interfaces].sort((a, b) => this._naturalCompare(a.name, b.name));
		const states = rows.map((row) => ({ row, state: this._interfaceStatus(row.status, row) }));
		const up = states.filter((entry) => entry.state.class.split(' ').includes('up')).length;
		const expected = states.filter((entry) => entry.state.class === 'expected').length;
		const down = states.filter((entry) =>
			['down', 'not-present', 'lower-down'].includes(entry.state.class)
		).length;
		const known = states.some((entry) => entry.state.class !== 'unknown');
		const measured = rows.some((r) => this._num(r.in_errors) !== null || this._num(r.out_errors) !== null);
		const errors = rows.filter(
			(row) => (this._num(row.in_errors) || 0) + (this._num(row.out_errors) || 0) > 0
		).length;
		return `<article class="zfg-panel zfg-wide zfg-interface-map">
			<div class="zfg-panel-title zfg-map-title"><div><h3>Mapa de interfaces</h3><p>Estado actual, tráfico y función de cada puerto · clic para abrir el histórico</p></div>
				<div class="zfg-map-controls"><div class="zfg-map-summary"><span><i class="up"></i>${known ? up : '—'} UP</span><span><i class="down"></i>${known ? down : '—'} DOWN</span><span><i class="expected"></i>${expected} esperadas</span><span><i class="errors"></i>${measured ? errors : '—'} con errores</span>${data.hidden_interfaces ? `<span>${data.hidden_interfaces} ocultas</span>` : ''}${data.grouped_interfaces ? `<span>${data.grouped_interfaces} agrupadas</span>` : ''}</div><button class="zfg-config-button" data-interface-editor-toggle>⚙ Filtrar mapa</button></div>
			</div>
			${this._interfaceEditor(data)}
 ${!rows.length ? (data.discoveredInterfaces ? '<p>Hay interfaces ocultas. Revise Filtrar y la macro de exclusión del equipo.</p>' : ZabbixFgtMonitor.discoveryPanel('interfaces')) : ''}
			<div class="zfg-map-filters">
				${[
					['up', 'UP'],
					['all', 'Todas'],
					['physical', 'Físicas'],
					['wan', 'WAN'],
					['sdwan', 'SD-WAN'],
					['down', 'DOWN'],
					['traffic', 'Con tráfico'],
					['errors', 'Con errores']
				]
					.map(
						([id, label]) =>
							`<button data-if-filter="${id}" class="${id === 'up' ? 'is-active' : ''}">${label}</button>`
					)
					.join('')}
			</div>
			<div class="zfg-port-grid">${rows.map((row) => this._portCard(row, settings)).join('')}</div>
			<div class="zfg-map-legend"><span><i class="up"></i>Operativa</span><span><i class="idle"></i>UP sin tráfico</span><span><i class="down"></i>Falla</span><span><i class="expected"></i>DOWN esperado</span><span><i class="wan"></i>WAN</span><span><i class="sdwan"></i>SD-WAN</span></div>
		</article>`;
	}

	_portCard(row, settings) {
		const state = this._interfaceStatus(row.status, row);
		const input = this._num(row.in),
			output = this._num(row.out),
			speed = this._num(row.speed);
		const traffic = Math.max(input || 0, output || 0);
		const errors = (this._num(row.in_errors) || 0) + (this._num(row.out_errors) || 0);
		const util = ZabbixFgtOps.capacity(this, row).util;
		const level = this._levelHigh(util, settings.bandwidth_warn, settings.bandwidth_crit);
		const ids = [row.in?.itemid, row.out?.itemid].filter(Boolean);
		const stateClass = state.class.split(' ')[0];
		const tags = [
			'all',
			row.is_physical ? 'physical' : 'virtual',
			row.is_wan ? 'wan' : '',
			row.is_sdwan ? 'sdwan' : '',
			stateClass === 'up'
				? 'up'
				: ['down', 'not-present', 'lower-down'].includes(stateClass)
					? 'down'
					: stateClass,
			traffic > 0 ? 'traffic' : '',
			errors > 0 ? 'errors' : ''
		]
			.filter(Boolean)
			.join(' ');
		const title = `${row.name}${row.alias ? ` · ${row.alias}` : ''}${row.duplicate_count > 1 ? `\n${row.duplicate_count} índices SNMP agrupados` : ''}\n${state.label} · ${state.detail}\n↓ ${this._bits(input)} · ↑ ${this._bits(output)}\nVelocidad ${this._bits(speed)} · Utilización ${util === null ? '—' : this._fmt(util) + '%'}\nErrores ${this._compact(errors)}`;
		const badges = [
			row.duplicate_count > 1 ? `<em>×${row.duplicate_count}</em>` : '',
			row.is_sdwan ? '<b>SD</b>' : row.is_wan ? '<b>WAN</b>' : ''
		]
			.filter(Boolean)
			.join('');
		return `<button class="zfg-port ${stateClass} ${traffic > 0 ? 'has-traffic' : 'is-idle'} ${row.is_wan ? 'is-wan' : ''} ${row.is_sdwan ? 'is-sdwan' : ''} ${level}" data-if-tags="${tags}" title="${this._e(title)}" ${stateClass === 'up' ? '' : 'hidden'} ${ids.length ? `data-chart-items="${ids.join(',')}" data-chart-title="Interfaz ${this._e(row.name)}" data-chart-units="bps"` : 'disabled'}>
			<span class="zfg-port-top"><strong>${this._e(row.name)}</strong>${badges ? `<span class="zfg-port-tags">${badges}</span>` : ''}</span>
			<span class="zfg-port-jack"><i></i><i></i><i></i><i></i><i></i><i></i></span>
			<small>${this._e(row.alias || (row.is_physical ? 'Puerto físico' : 'Interfaz lógica'))}</small>
			<span class="zfg-port-rate"><span>↓ ${this._bits(input)}</span><span>↑ ${this._bits(output)}</span></span>
		</button>`;
	}

	_metricCard(label, value, unit, warn, crit, item, title, detail = '') {
		const level = this._levelHigh(value, warn, crit);
		const itemid = item?.itemid || '';
		return `<button class="zfg-kpi ${level}" ${itemid ? `data-chart-items="${itemid}" data-chart-title="${this._e(title)}" data-chart-units="${unit}"` : ''}>
			<div class="zfg-kpi-head"><span>${label}</span><b class="zfg-dot ${level}"></b></div><strong>${value === null ? '—' : this._fmt(value)}<small>${unit}</small></strong>
			<div class="zfg-meter"><i style="width:${Math.max(0, Math.min(100, value || 0))}%"></i></div><p>${detail || `Advertencia ${warn}${unit} · Crítico ${crit}${unit}`}</p>
		</button>`;
	}

	_numberCard(label, value, item, detail) {
		const itemid = item?.itemid || '';
		return `<button class="zfg-kpi neutral" ${itemid ? `data-chart-items="${itemid}" data-chart-title="${this._e(label)}"` : ''}><div class="zfg-kpi-head"><span>${label}</span><b class="zfg-dot ${value === null ? 'nodata' : 'ok'}"></b></div><strong>${value === null ? '—' : this._compact(value)}</strong><p>${detail}</p></button>`;
	}

	_wanCard(row, settings, host) {
		if (row.sdwan_only) {
			const states = row.probes.map((probe) => this._sdwanState(probe.state));
			const active = states.filter((s) => s === 'alive').length;
			const unknown = states.filter((s) => s === 'unknown').length;
			return `<div class="zfg-wan nodata zfg-wan-missing">
				<div class="zfg-wan-head"><div><strong>${this._e(row.name)}</strong><small>Solo SD-WAN · Sondas activas ${active}/${states.length}${unknown ? ` · ${unknown} sin datos` : ''}</small></div>
				<span class="zfg-state unknown">Sin datos de interfaz</span></div>
				<p>Revise el descubrimiento de interfaces y los ítems de estado y tráfico en Últimos datos.</p>
			</div>`;
		}
		const input = this._num(row.in),
			output = this._num(row.out);
		const { down, up, util, incoming, outgoing } = ZabbixFgtOps.capacity(this, row);
		const pct = (x) => (x === null ? '—' : this._fmt(x) + '%');
		const level = this._levelHigh(util, settings.bandwidth_warn, settings.bandwidth_crit);
		const ids = [row.in?.itemid, row.out?.itemid].filter(Boolean);
		const state = this._interfaceStatus(row.status, row);
		return `<div class="zfg-wan ${level}" ${ids.length ? `data-chart-items="${ids.join(',')}" data-chart-title="${this._e([host?.name, host?.config?.site || host?.inventory?.site_city, 'WAN ' + row.name, row.contract?.isp].filter(Boolean).join(' · '))}" data-chart-units="bps"` : ''}>
			<div class="zfg-wan-head"><div>${ZabbixFgtEnterprise.logo(this, row.contract?.logo)}<strong>${this._e(row.name)}</strong><small>${row.is_sdwan ? 'SD-WAN · ' : ''}${this._e(row.contract?.isp || row.alias || 'Interfaz WAN')}</small><small>${this._e([row.contract?.role, row.active ? 'Ruta activa' : '', row.flow].filter(Boolean).join(' · '))}</small></div><span class="zfg-state ${state.class}" title="${this._e(state.detail)}">${this._e(state.label)}</span></div>
			<div class="zfg-traffic-values"><span>↓ ${this._bits(input)}</span><span>↑ ${this._bits(output)}</span><b>${util === null ? '—' : this._fmt(util) + '%'}</b></div>
			${ids.length ? `<canvas class="zfg-chart" data-series="${ids.join(',')}"></canvas>` : '<p>Sin ítems de tráfico de interfaz</p>'}<p>↓ ${this._bits(down)} (${pct(incoming)}) ${row.contract?.download ? 'contrato' : 'puerto'} · ↑ ${this._bits(up)} (${pct(outgoing)}) ${row.contract?.upload ? 'contrato' : 'puerto'}</p>
		</div>`;
	}

	_interfacesView(data, settings) {
		const rows = [...data.interfaces].sort(
			(a, b) => Number(b.is_wan) - Number(a.is_wan) || a.name.localeCompare(b.name)
		);
		return `<article class="zfg-panel zfg-wide"><div class="zfg-panel-title"><div><h3>Interfaces de red</h3><p>WAN destacadas, tráfico, velocidad y errores</p></div><div class="zfg-panel-actions"><span class="zfg-chip">${rows.length} visibles</span><button class="zfg-config-button" data-interface-editor-toggle>⚙ Filtrar</button></div></div>
			${this._interfaceEditor(data)}${ZabbixFgtSnmp.controls()}
 ${!rows.length ? (data.discoveredInterfaces ? '<p>Hay interfaces ocultas. Revise Filtrar y la macro de exclusión del equipo.</p>' : ZabbixFgtMonitor.discoveryPanel('interfaces')) : ''}
			<div class="zfg-table-wrap"><table class="zfg-table"><thead><tr><th>Interfaz</th><th>Tipo</th><th>Estado</th><th>Velocidad</th><th>Entrada</th><th>Salida</th><th>Utilización</th><th>Errores/s</th><th>Descartes/s</th></tr></thead><tbody>
			${rows
				.map((row) => {
					const speed = this._num(row.speed),
						input = this._num(row.in),
						output = this._num(row.out);
					const util = ZabbixFgtOps.capacity(this, row).util;
					const level = this._levelHigh(util, settings.bandwidth_warn, settings.bandwidth_crit);
					const ids = [row.in?.itemid, row.out?.itemid].filter(Boolean);
					const state = this._interfaceStatus(row.status, row);
					const total = (a, b) => [a,b].includes(null) ? '—' : this._fmt(a + b);
					const tags = [row.is_wan && 'WAN', row.lan && 'LAN', row.vlan && 'VLAN', row.critical && 'critical'].filter(Boolean);
					const status = ['not-present','lower-down'].includes(state.class) ? 'down' : state.class.split(' ')[0];
					return `<tr data-link-id="${this._e(row.id)}" data-utilization="${util ?? -1}" data-state="${status}" data-tags="${tags.join(' ')}" ${ids.length ? `data-chart-items="${ids.join(',')}" data-chart-title="Interfaz ${this._e(row.name)}" data-chart-units="bps"` : ''}><td><strong>${this._e(row.name)}</strong><small>${this._e(row.alias)}</small></td><td>${row.critical ? '★ ' : ''}${row.vlan ? 'VLAN ' : ''}${row.lan ? 'LAN ' : ''}${row.is_wan ? '<span class="zfg-chip wan">WAN</span>' : row.is_sdwan ? '<span class="zfg-chip sdwan">SD-WAN</span>' : row.is_physical ? 'Física' : 'Lógica / Otra'}</td><td><span class="zfg-state ${state.class}" title="${this._e(state.detail)}">${this._e(state.label)}</span></td><td>${this._bits(speed)}</td><td class="in">↓ ${this._bits(input)}</td><td class="out">↑ ${this._bits(output)}</td><td><span class="zfg-util ${level}"><i style="width:${Math.min(100, util || 0)}%"></i></span>${util === null ? '—' : this._fmt(util) + '%'}</td><td>${total(this._num(row.in_errors), this._num(row.out_errors))}</td><td>${total(this._num(row.in_discards), this._num(row.out_discards))}</td></tr>`;
				})
				.join('')}</tbody></table></div></article>`;
	}

	_sdwanView(data, settings) {
		const ranked = [...data.sdwan].sort((a,b) =>
			(this._num(a.loss) ?? Infinity) - (this._num(b.loss) ?? Infinity)
			|| (this._num(a.latency) ?? Infinity) - (this._num(b.latency) ?? Infinity));
		return `<p>Orden por pérdida y latencia · la selección de ruta requiere una medición independiente</p><div class="zfg-sdwan-grid">${ranked
			.map((row) => {
				const latency = this._num(row.latency),
					jitter = this._num(row.jitter),
					loss = this._num(row.loss);
				const link = row.link;
				const sla = ZabbixFgtOps.sla(this, row, settings),
					level = sla.warning ? 'warn' : sla.level;
				const ids = [row.latency?.itemid, row.jitter?.itemid, row.loss?.itemid].filter(Boolean);
				return `<article class="zfg-panel zfg-sdwan ${level}" ${ids.length ? `data-chart-items="${ids.join(',')}" data-chart-title="SLA ${this._e(row.health)} · ${this._e(row.interface)}"` : ''}>
				<div class="zfg-panel-title"><div><h3>${this._e(row.health)}</h3><p>${this._e(row.interface)}</p></div><span class="zfg-state ${this._sdwanState(row.state)}">${this._sdwanState(row.state)}</span></div>
				<div class="zfg-toolbar"><span class="zfg-health ${level}">${sla.label}${sla.warning ? ' · Advertencia' : ''}</span>${this._e(row.contract?.isp || '')}</div>
				${link ? `<p>${this._interfaceStatus(link.status, link).label} · ↓ ${this._bits(this._num(link.in))} · ↑ ${this._bits(this._num(link.out))} ${link.active ? '· Ruta activa' : ''}</p>` : ''}
                <div class="zfg-sla-values"><div><span>Latencia</span><strong>${latency === null ? '—' : this._fmt(latency)} ms</strong><small>≤ ${sla.values[0].target} ms</small></div><div><span>Jitter</span><strong>${jitter === null ? '—' : this._fmt(jitter)} ms</strong><small>≤ ${sla.values[1].target} ms</small></div><div><span>Pérdida</span><strong>${loss === null ? '—' : this._fmt(loss)}%</strong><small>≤ ${sla.values[2].target}%</small></div></div>
				<canvas class="zfg-chart tall" data-series="${ids.join(',')}"></canvas><p class="zfg-note">Promedios calculados por el health-check de FortiGate sobre sus últimas sondas.</p>
			</article>`;
			})
			.join('')}</div>`;
	}

	_securityView(data) {
		return `<article class="zfg-panel zfg-wide"><div class="zfg-panel-title"><div><h3>Actividad IPS</h3><p>Contadores agregados por segundo; no sustituye el detalle de FortiAnalyzer</p></div></div><div class="zfg-security-grid">${data.security.map((item) => `<div><span>${this._e(this._securityLabel(item.key_))}</span><strong>${this._num(item) === null ? '—' : this._compact(this._num(item))}</strong><small>${this._itemAge(item)}</small></div>`).join('')}</div></article>`;
	}

	_haView(data) {
		return `<div class="zfg-ha-summary"><span>Modo <strong>${this._e(this._haMode(data.ha_mode))}</strong></span><span>Grupo <strong>${this._e(data.ha_group_name?.lastvalue || data.ha_group_id?.lastvalue || '—')}</strong></span><span>Auto-sync <strong>${this._yesNo(data.ha_auto_sync)}</strong></span></div><div class="zfg-ha-grid">${data.ha.map((row) => `<article class="zfg-panel"><div class="zfg-panel-title"><div><h3>${this._e(row.hostname?.lastvalue || `Miembro ${row.id}`)}</h3><p>${this._e(row.serial?.lastvalue || 'Serial sin datos')}</p></div><span class="zfg-state ${this._syncState(row.sync)}">${this._syncState(row.sync)}</span></div><div class="zfg-sla-values"><div><span>CPU</span><strong>${this._value(row.cpu, '%')}</strong></div><div><span>RAM</span><strong>${this._value(row.memory, '%')}</strong></div><div><span>Sesiones</span><strong>${this._compact(this._num(row.sessions))}</strong></div></div><div class="zfg-facts">${this._fact('Ancho de banda', this._bits(this._num(row.network)), 'neutral')}${this._fact('Paquetes/s', this._compact(this._num(row.packets)), 'neutral')}${this._fact('Eventos IPS/s', this._compact(this._num(row.ips)), 'neutral')}</div></article>`).join('')}</div>`;
	}

	_sensorsView(data, settings) {
		return `<article class="zfg-panel zfg-wide"><div class="zfg-panel-title"><div><h3>Sensores físicos</h3><p>El estado de alarma nativo tiene prioridad; los límites °C se aplican a valores identificados como temperatura</p></div><span class="zfg-chip">${data.sensors.length}</span></div><div class="zfg-sensor-grid">${data.sensors
			.map((row) => {
				const numeric = this._sensorNumber(row.value?.lastvalue);
				const isTemp = /(temp|thermal|hotspot)/i.test(row.name);
				const alarm = this._num(row.status) === 1;
				const level = alarm
					? 'crit'
					: !row.value || row.value.state
						? 'nodata'
						: isTemp
							? this._levelHigh(numeric, settings.temperature_warn, settings.temperature_crit)
							: 'ok';
				return `<div class="zfg-sensor ${level}"><span class="zfg-sensor-icon">${isTemp ? '♨' : /(fan)/i.test(row.name) ? '✣' : /(psu|power|voltage)/i.test(row.name) ? 'ϟ' : '●'}</span><div><strong>${this._e(row.name)}</strong><span>${this._e(row.value?.lastvalue || 'Sin datos')}</span><small>${alarm ? 'Alarma reportada por el equipo' : level === 'nodata' ? 'Sin datos' : isTemp ? `Warn ${settings.temperature_warn}°C · Crit ${settings.temperature_crit}°C` : 'Estado normal'}</small></div></div>`;
			})
			.join('')}</div></article>`;
	}

	_vdomView(data) {
		return `<article class="zfg-panel zfg-wide"><div class="zfg-panel-title"><div><h3>Dominios virtuales</h3><p>Recursos y sesiones por VDOM</p></div></div><div class="zfg-table-wrap"><table class="zfg-table"><thead><tr><th>VDOM</th><th>Modo</th><th>HA</th><th>CPU</th><th>RAM</th><th>Sesiones</th><th>Sesiones/s</th></tr></thead><tbody>${data.vdom.map((row) => `<tr><td><strong>${this._e(row.name)}</strong></td><td>${this._e(this._vdomMode(row.mode))}</td><td>${this._e(row.ha?.lastvalue || '—')}</td><td>${this._value(row.cpu, '%')}</td><td>${this._value(row.memory, '%')}</td><td>${this._compact(this._num(row.sessions))}</td><td>${this._compact(this._num(row.rate))}</td></tr>`).join('')}</tbody></table></div></article>`;
	}

	_prepare(host, sharedOnly = false) {
		const d = {
			hostid: host.hostid,
			interfaces: [],
			all_interfaces: [],
			hidden_interfaces: 0,
			grouped_interfaces: 0,
			sdwan: [],
			vpns: [],
			ha: [],
			sensors: [],
			vdom: [],
			security: []
		};
		const exact = Object.create(null);
		const groups = Object.fromEntries(
			['interfaces', 'sdwan', 'vpns', 'ha', 'sensors', 'vdom'].map((k) => [k, Object.create(null)])
		);
		const wanRegex = this._regex(this._payload.settings.wan_regex);
		const manualWan = sharedOnly ? new Set() : this._hostWanSet(host.hostid);
		const shared = this._nameSet(host.config?.wan),
			exclude = this._nameSet(host.config?.exclude);
		const links = host.config?.links || {};
		const linkFor = (name) => {
			const key = name.trim().toLowerCase();
			return Object.hasOwn(links, key) ? links[key] : null;
		};
		const criticalIf = this._nameSet(this._payload.settings.critical_if);
		const expectedDownRegex = this._regex(this._payload.settings.expected_down_regex || '(?!)');

		(host.items || []).forEach((item) => {
			exact[item.key_] = item;
			const key = item.key_;
			let match;
			if (
				(key.startsWith('net.if.') || key.startsWith('fgate.netif.')) &&
				(match = key.match(/\[([^\]]+)\]$/))
			) {
				const id = ZabbixFgtMetrics.index(key, match[1]),
					row = (groups.interfaces[id] ||= { id, name: `Interfaz ${id}`, alias: '' });
				const identity = this._interfaceIdentity(item.name);
				if (identity.name) {
					row.name = identity.name;
					row.alias = identity.alias;
				}
				if (key.startsWith('net.if.status[') || key.startsWith('fgate.netif.status[')) row.status = item;
				else if (key.startsWith('net.if.adminstatus[') || key.startsWith('fgate.netif.admin_status['))
					row.admin_status = item;
				else if (key.startsWith('net.if.speed[') || key.startsWith('fgate.netif.speed[')) row.speed = item;
				else if (key.startsWith('net.if.in.errors[') || key.startsWith('fgate.netif.in_errors['))
					row.in_errors = item;
				else if (key.startsWith('net.if.out.errors[') || key.startsWith('fgate.netif.out_errors['))
					row.out_errors = item;
				else if (key.startsWith('net.if.in.discards[')) row.in_discards = item;
				else if (key.startsWith('net.if.out.discards[')) row.out_discards = item;
				else if (key.startsWith('net.if.type[') || key.startsWith('fgate.netif.type[')) row.type = item;
				else if (key.startsWith('net.if.in[') || key.startsWith('fgate.netif.in[')) row.in = item;
				else if (key.startsWith('net.if.out[') || key.startsWith('fgate.netif.out[')) row.out = item;
			} else if (
				(key.startsWith('sdwan_health.') || key.startsWith('fgate.sdwan_health.')) &&
				(match = key.match(/\[([^\]]+)\]$/))
			) {
				const id = ZabbixFgtMetrics.index(key, match[1]),
					identity = this._sdwanIdentity(item.name),
					row = (groups.sdwan[id] ||= {
						id,
						health: `Health-check ${id}`,
						interface: `Miembro ${id}`
					});
				if (identity.interface) Object.assign(row, identity, { named: true });
				if (key.includes('.state[') || key.includes('.status[')) row.state = item;
				else if (key.includes('.latency[')) row.latency = item;
				else if (key.includes('.jitter[')) row.jitter = item;
				else if (key.includes('.loss[')) row.loss = item;
				else if (key.includes('.sent[')) row.sent = item;
				else if (key.includes('.received[')) row.received = item;
			} else if (key.startsWith('vpn.tunnel.status[')) {
				const name = (item.name.match(/^VPN\s+(.+):\s+/) || [null, item.name])[1];
				groups.vpns[key] = { name: name.trim(), status: item };
			} else if (key.startsWith('ha.') && (match = key.match(/\[fgHaStats\w+\.([\d.]+)\]$/))) {
				const id = match[1],
					row = (groups.ha[id] ||= { id });
				if (key.startsWith('ha.checksum.global[')) row.checksum = item;
				else if (key.startsWith('ha.primary.serialnumber[')) row.primary = item;
				else if (key.startsWith('ha.uptime[')) row.uptime = item;
				else if (key.startsWith('ha.firmware[')) row.firmware = item;
				else if (key.startsWith('ha.serialnumber[')) row.serial = item;
				else if (key.startsWith('ha.hostname[')) row.hostname = item;
				else if (key.startsWith('ha.cpu.usage[')) row.cpu = item;
				else if (key.startsWith('ha.mem.usage[')) row.memory = item;
				else if (key.startsWith('ha.net.usage[')) row.network = item;
				else if (key.startsWith('ha.session.count[')) row.sessions = item;
				else if (key.startsWith('ha.packets.rate[')) row.packets = item;
				else if (key.startsWith('ha.ips.events[')) row.ips = item;
				else if (key.startsWith('ha.sync.status[')) row.sync = item;
			} else if (key.startsWith('hw.sensor.') && (match = key.match(/\.(\d+)\]$/))) {
				const id = match[1],
					name = (item.name.match(/^Sensor\s+(.+?):/) || [null, `Sensor ${id}`])[1],
					row = (groups.sensors[id] ||= { id, name });
				if (key.startsWith('hw.sensor.value[')) row.value = item;
				else if (key.startsWith('hw.sensor.status[')) row.status = item;
			} else if (key.startsWith('vdom.') && (match = key.match(/\.(\d+)\]$/))) {
				const id = match[1],
					name = (item.name.match(/^VDOM\s+(.+?):/) || [null, `VDOM ${id}`])[1],
					row = (groups.vdom[id] ||= { id, name });
				if (key.startsWith('vdom.op_mode[')) row.mode = item;
				else if (key.startsWith('vdom.ha.state[')) row.ha = item;
				else if (key.startsWith('vdom.cpu.usage[')) row.cpu = item;
				else if (key.startsWith('vdom.mem.usage[')) row.memory = item;
				else if (key.startsWith('vdom.sessions.rate[')) row.rate = item;
				else if (key.startsWith('vdom.sessions[')) row.sessions = item;
			}
			if (key.startsWith('ips.blocked[') || key.startsWith('ips.detected.')) d.security.push(item);
		});

		const items = host.items || [];
		const pick = (keys, names = null) => this._pick(host, keys, names);
		const http = items.some((item) => item.key_.startsWith('fgate.'));
		const snmp = items.some((item) =>
			/^(vpn\.tunnel\.|sdwan_health\.|system\.cpu\.|zabbix\[host,snmp|net\.if\.|vm\.memory\.)/.test(item.key_)
		);
		Object.assign(d, {
			source: http && snmp ? 'HTTP + SNMP' : http ? 'HTTP API' : snmp
				? (exact['zfg.lld.count[interfaces]'] ? 'SNMP · Enterprise' :
					items.some((it) => it.key_.startsWith('zfg.vpn.phase[')) ? 'SNMP + Advanced' : 'SNMP')
				: 'Sin fuente',
			model: pick(['system.hw.model', 'fgate.device.model'], /device model|hardware model/i)?.lastvalue,
			firmware: pick(['system.hw.firmware', 'fgate.device.firmware'], /firmware version/i)?.lastvalue,
			serial: pick(['system.hw.serialnumber', 'fgate.device.serialnumber'], /serial number/i)?.lastvalue,
			uptime: pick(['system.uptime[fgSysUpTime.0]', 'fgate.uptime'], /system uptime/i),
			cpu: pick(['system.cpu.util[fgSysCpuUsage.0]', 'fgate.cpu.util'], /^CPU utilization$/i),
			memory_total: pick(['vm.memory.total[fgSysMemCapacity.0]', 'fgate.memory.total'], /^Total memory$/i),
			memory_util: pick(
				['vm.memory.util[memoryUsedPercentage.0]', 'fgate.memory.util'],
				/^Memory utilization$/i
			),
			memory_used: pick(['vm.memory.used[fgSysMemUsage.0]'], /^Used memory$/i),
			disk_free_pct: pick(['vfs.fs.pfree'], /^Free disk percentage$/i),
			disk_util: pick(['fgate.fs.util'], /^Disk utilization$/i),
			disk_free: pick(['vfs.fs.free', 'fgate.fs.free'], /^Free disk space$/i),
			sessions: pick(['net.ipv4.sessions[fgSysSesCount.0]'], /IPv4 Active sessions/i),
			ping: pick(['icmpping'], /^ICMP ping$/i),
			collectors: items.filter((item) => ZabbixFgtMetrics.collectors.includes(item.key_)),
			vpn_active: exact['vpn.tunnel.active[fgVpnTunnelUpCount.0]'],
			vpn_users: exact['vpn.users.count[fgVpnSslStatsLoginUsers.0]'],
			ha_mode: exact['ha.mode[fgHaSystemMode.0]'],
			ha_group_name: exact['ha.cluster.group_name[fgHaGroupName.0]'],
			ha_group_id: exact['ha.cluster.group_id[fgHaGroupId.0]'],
			ha_auto_sync: exact['ha.auto.sync[fgHaAutoSync.0]']
		});
		const interfaces = Object.values(groups.interfaces);
		d.discoveredInterfaces = interfaces.length;
		const members = ZabbixFgtOps.sdwanMembers(interfaces, Object.values(groups.sdwan));
		d.all_interfaces = interfaces
			.filter((row) => !exclude.has(row.name.trim().toLowerCase()))
			.map((row) => {
				const identity = `${row.name} ${row.alias}`.trim();
				const typeValue = String(row.type?.lastvalue || '').toLowerCase();
				const name = row.name.trim().toLowerCase();
				const isManualWan = manualWan.has(name);
				const member = members.get(name);
				return {
					...row,
					contract: linkFor(row.name),
					is_wan:
						!!member ||
						isManualWan ||
						shared.has(name) ||
						!!linkFor(row.name) ||
						wanRegex.test(identity),
					is_wan_manual: isManualWan,
					is_sdwan: !!member,
					probes: member?.probes,
					is_physical:
						/physical|ethernet|gigabit|fastether|^0$/.test(typeValue) ||
						((!row.type || typeValue === '6') && /^(port|wan|lan|dmz|x)\d+$/i.test(row.name)),
					critical: criticalIf.has(name),
					adminDown: row.admin_status?.key_?.startsWith('net.if.') && this._num(row.admin_status) === 2,
					vlan: typeValue === '135' || /^vlan/i.test(name),
					lan: /^lan(?:[0-9]|$)/i.test(name),
					expected_down: expectedDownRegex.test(identity)
				};
			});
		const filteredInterfaces = sharedOnly
			? d.all_interfaces
			: this._filterInterfaces(d.all_interfaces, host.hostid);
		d.hidden_interfaces = d.all_interfaces.length - filteredInterfaces.length;
		const interfacePreferences = sharedOnly ? { deduplicate: true } : this._interfacePreferences(host.hostid);
		d.interfaces = interfacePreferences.deduplicate
			? this._deduplicateInterfaces(filteredInterfaces)
			: filteredInterfaces;
		d.grouped_interfaces = filteredInterfaces.length - d.interfaces.length;
		// Keep probe-only members separate from discovered ports and their traffic histories.
		const missing = [];
		d.wan_excluded = [];
		for (const [name, member] of members) {
			if (exclude.has(name)) d.wan_excluded.push(member.name);
			else if (!member.matched) {
				missing.push({
					name: member.name,
					alias: '',
					probes: member.probes,
					sdwan_only: true,
					is_sdwan: true,
					is_wan: true,
					contract: linkFor(member.name),
					expected_down: expectedDownRegex.test(member.name)
				});
			}
		}
		const visible = sharedOnly || !missing.length ? missing : this._filterInterfaces(missing, host.hostid);
		d.wan = [...d.interfaces.filter((r) => r.is_wan), ...visible];
		d.wan_hidden = [];
		if (!sharedOnly) {
			const shown = new Set(d.wan.map((r) => r.name.trim().toLowerCase()));
			d.wan_hidden = [...members]
				.filter(([key]) => !shown.has(key) && !exclude.has(key))
				.map(([, m]) => m.name);
		}
		d.licenses = ZabbixFgtOps.licenses(this, host);
		d.sdwan = Object.values(groups.sdwan).map((r) => ({ ...r, contract: linkFor(r.interface) }));
		d.vpns = Object.values(groups.vpns).map((r) => ({
			...r,
			in: exact[r.status.key_.replace('.status[', '.in[')],
			out: exact[r.status.key_.replace('.status[', '.out[')]
		}));
		d.active = exact['zfg.sdwan.active'];
		d.ha = Object.values(groups.ha).map((r) => ({ ...r, synced: exact[`zfg.ha.synced[${r.id}]`] }));
		d.vpnGroups = ZabbixFgtVpn.prepare(this, d.vpns, exact, host.config, host.hostid);
		d.vpnStats = ZabbixFgtVpn.stats(d.vpnGroups);
		ZabbixFgtMonitor.classify(this, d, exact);
		d.sensors = Object.values(groups.sensors);
		d.vdom = Object.values(groups.vdom);
		return d;
	}

	_pick(host, keys, names = null) {
		const items = host.items || [];
		const matches = keys.map((key) => items.find((item) => item.key_ === key)).filter(Boolean);
		return (
			matches.find((item) => this._num(item) !== null) ||
			matches[0] ||
			(names ? items.find((item) => names.test(item.name)) : null)
		);
	}
	_regex(value) {
		try {
			return new RegExp(value, 'i');
		} catch (_) {
			return /(wan|internet|isp|outside|uplink|broadband|sdwan)/i;
		}
	}
	_nameSet(value) {
		return new Set(
			String(value || '')
				.split(/[,;\n]+/)
				.map((name) => name.trim().toLowerCase())
				.filter(Boolean)
		);
	}
	_storageScope() {
		const node = this._body?.closest?.(
			'.dashboard-grid-widget,[data-widgetid],[data-widget-id],[data-uniqueid]'
		);
		return String(
			this._widgetid ||
				node?.dataset?.widgetid ||
				node?.dataset?.widgetId ||
				node?.dataset?.uniqueid ||
				node?.id ||
				this._body?.id ||
				'default'
		);
	}
	_brandMark() {
		return `<span class="zfg-shield" title="Obsernia"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" aria-hidden="true"><path d="M 83.483 44.096 A 34 34 0 1 1 55.904 16.517" fill="none" stroke="currentColor" stroke-width="12" stroke-linecap="round"/><circle cx="74.042" cy="25.958" r="6" fill="currentColor"/><circle cx="50" cy="50" r="6" fill="currentColor"/></svg></span>`;
	}
	_hostWanKey(hostid) {
		return `obsernia.fortigate.wan.v1:${location.pathname}:${this._storageScope()}:${hostid}`;
	}
	_hostWanSet(hostid) {
		try {
			const value = JSON.parse(localStorage.getItem(this._hostWanKey(hostid)) || '[]');
			return this._nameSet(Array.isArray(value) ? value.join(',') : '');
		} catch (_) {
			return new Set();
		}
	}
	_saveHostWanSet(hostid, value) {
		const names = [...this._nameSet(value)];
		try {
			localStorage.setItem(this._hostWanKey(hostid), JSON.stringify(names));
		} catch (_) {
			return false;
		}
		return true;
	}
	_clearHostWanSet(hostid) {
		try {
			localStorage.removeItem(this._hostWanKey(hostid));
			return true;
		} catch (_) {
			return false;
		}
	}
	_bindWanEditor(container, host, data) {
		const editor = container.querySelector('.zfg-wan-editor'),
			toggle = container.querySelector('[data-wan-editor-toggle]');
		if (!editor || !toggle) return;
		const input = editor.querySelector('[data-wan-editor-input]');
		toggle.addEventListener('click', () => {
			editor.hidden = !editor.hidden;
			if (!editor.hidden) {
				input.focus();
				input.select();
			}
		});
		editor.querySelector('[data-wan-editor-cancel]').addEventListener('click', () => {
			editor.hidden = true;
		});
		editor.querySelector('[data-wan-editor-save]').addEventListener('click', () => {
			if (this._saveHostWanSet(host.hostid, input.value)) this._renderHost(container);
		});
		editor.querySelector('[data-wan-editor-clear]').addEventListener('click', () => {
			if (this._clearHostWanSet(host.hostid)) this._renderHost(container);
		});
		input.addEventListener('keydown', (event) => {
			if (event.key === 'Enter') {
				event.preventDefault();
				editor.querySelector('[data-wan-editor-save]').click();
			}
			if (event.key === 'Escape') editor.hidden = true;
		});
	}
	_interfacePreferenceKey(hostid) {
		return `obsernia.fortigate.interfaces.v1:${location.pathname}:${this._storageScope()}:${hostid}`;
	}
	_interfacePreferenceDefaults() {
		return {
			hide_vlan: true,
			hide_logical: false,
			hide_down_idle: false,
			deduplicate: true,
			exclude_regex: ''
		};
	}
	_interfacePreferences(hostid) {
		const defaults = this._interfacePreferenceDefaults();
		try {
			const saved = JSON.parse(localStorage.getItem(this._interfacePreferenceKey(hostid)) || '{}');
			return { ...defaults, ...(saved && typeof saved === 'object' ? saved : {}) };
		} catch (_) {
			return defaults;
		}
	}
	_saveInterfacePreferences(hostid, preferences) {
		try {
			localStorage.setItem(
				this._interfacePreferenceKey(hostid),
				JSON.stringify({ ...this._interfacePreferenceDefaults(), ...preferences })
			);
			return true;
		} catch (_) {
			return false;
		}
	}
	_filterInterfaces(rows, hostid) {
		const preferences = this._interfacePreferences(hostid);
		let exclude = null;
		if (preferences.exclude_regex) {
			try {
				exclude = new RegExp(preferences.exclude_regex, 'i');
			} catch (_) {
				exclude = null;
			}
		}
		return rows.filter((row) => {
			const identity = `${row.name || ''} ${row.alias || ''}`.trim();
			if (exclude?.test(identity)) return false;
			if (preferences.hide_vlan && !row.is_wan && /\bvlan\s*\d*/i.test(identity)) return false;
			if (preferences.hide_logical && !row.is_physical && !row.is_wan && !row.is_sdwan) return false;
			if (preferences.hide_down_idle && !row.is_wan && !row.is_sdwan) {
				const state = this._interfaceStatus(row.status, row).class.split(' ')[0];
				const traffic = Math.max(this._num(row.in) || 0, this._num(row.out) || 0);
				if (state !== 'up' && traffic <= 0) return false;
			}
			return true;
		});
	}
	_interfaceScore(row) {
		const state = this._interfaceStatus(row.status, row).class.split(' ')[0];
		const traffic = Math.max(this._num(row.in) || 0, this._num(row.out) || 0);
		const lastclock = Math.max(
			Number(row.status?.lastclock || 0),
			Number(row.in?.lastclock || 0),
			Number(row.out?.lastclock || 0)
		);
		return (
			(state === 'up' ? 1e15 : 0) +
			(traffic > 0 ? 1e14 : 0) +
			(row.is_wan ? 1e13 : 0) +
			(row.is_sdwan ? 1e12 : 0) +
			Math.min(traffic, 1e11) +
			lastclock
		);
	}
	_deduplicateInterfaces(rows) {
		const groups = new Map();
		rows.forEach((row) => {
			const key = String(row.name || row.id)
				.trim()
				.toLowerCase();
			const group = groups.get(key) || [];
			group.push(row);
			groups.set(key, group);
		});
		return [...groups.values()].map((group) => {
			const selected = [...group].sort((a, b) => this._interfaceScore(b) - this._interfaceScore(a))[0];
			return { ...selected, duplicate_count: group.length };
		});
	}
	_interfaceEditor(data) {
		const preferences = this._interfacePreferences(data.hostid);
		const checked = (value) => (value ? ' checked' : '');
		return `<div class="zfg-interface-editor" hidden>
			<div class="zfg-interface-options">
				<label><input type="checkbox" data-interface-option="hide_vlan"${checked(preferences.hide_vlan)}> Ocultar VLAN</label>
				<label><input type="checkbox" data-interface-option="hide_logical"${checked(preferences.hide_logical)}> Ocultar lógicas y túneles</label>
				<label><input type="checkbox" data-interface-option="hide_down_idle"${checked(preferences.hide_down_idle)}> Ocultar DOWN sin tráfico</label>
				<label><input type="checkbox" data-interface-option="deduplicate"${checked(preferences.deduplicate)}> Agrupar nombres repetidos</label>
			</div>
			<label class="zfg-interface-regex">Excluir por nombre o alias (expresión regular)<input type="text" data-interface-exclude value="${this._e(preferences.exclude_regex)}" placeholder="^(Vlan|ssl\\.|loopback|tunnel)"></label>
			<small>${data.all_interfaces.length} detectadas · ${data.interfaces.length} visibles${data.hidden_interfaces ? ` · ${data.hidden_interfaces} ocultas` : ''}${data.grouped_interfaces ? ` · ${data.grouped_interfaces} repetidas agrupadas` : ''}. La configuración pertenece sólo a este FortiGate y navegador.</small>
			<p class="zfg-interface-error" hidden></p>
			<div class="zfg-interface-editor-actions"><button data-interface-save>Guardar</button><button data-interface-reset>Restablecer</button><button data-interface-cancel>Cancelar</button></div>
		</div>`;
	}
	_bindInterfaceEditor(container, host) {
		const editor = container.querySelector('.zfg-interface-editor'),
			toggle = container.querySelector('[data-interface-editor-toggle]');
		if (!editor || !toggle) return;
		const regex = editor.querySelector('[data-interface-exclude]'),
			error = editor.querySelector('.zfg-interface-error');
		toggle.addEventListener('click', () => {
			editor.hidden = !editor.hidden;
			if (!editor.hidden) regex.focus();
		});
		editor.querySelector('[data-interface-cancel]').addEventListener('click', () => {
			editor.hidden = true;
		});
		editor.querySelector('[data-interface-save]').addEventListener('click', () => {
			const value = regex.value.trim();
			if (value) {
				try {
					new RegExp(value, 'i');
				} catch (exception) {
					error.textContent = `Expresión no válida: ${exception.message}`;
					error.hidden = false;
					return;
				}
			}
			const preferences = { exclude_regex: value };
			editor
				.querySelectorAll('[data-interface-option]')
				.forEach((input) => (preferences[input.dataset.interfaceOption] = input.checked));
			if (this._saveInterfacePreferences(host.hostid, preferences)) this._renderHost(container);
		});
		editor.querySelector('[data-interface-reset]').addEventListener('click', () => {
			try {
				localStorage.removeItem(this._interfacePreferenceKey(host.hostid));
				this._renderHost(container);
			} catch (_) {
				error.textContent = 'No fue posible restablecer la configuración local.';
				error.hidden = false;
			}
		});
		regex.addEventListener('keydown', (event) => {
			if (event.key === 'Enter') {
				event.preventDefault();
				editor.querySelector('[data-interface-save]').click();
			}
			if (event.key === 'Escape') editor.hidden = true;
		});
	}
	_interfaceIdentity(name) {
		const m = name.match(/^Interface\s+\[?(.+?)\((.*?)\)\]?:/);
		if (m) return { name: m[1], alias: m[2] };
		const simple = name.match(/^Interface\s+\[?([^:\]]+)\]?:/);
		return simple ? { name: simple[1], alias: '' } : { name: '', alias: '' };
	}
	_sdwanIdentity(name) {
		const m = name.match(/^SD-WAN\s+\[([^\]]+)\]\s*:\s*\[([^\]]+)\]\s*:/i);
		return m ? { health: m[1].trim(), interface: m[2].trim() } : {};
	}
	_num(item) {
		// Static values such as link capacity can have hourly change-only heartbeats.
		const key = item?.key_ || '';
		if (
			/^(?:fgate\.service\.(?:expire|license)|(?:fgate\.netif|net\.if)\.speed)\[/.test(key) &&
			!ZabbixFgtMetrics.fresh(item, this._now(), Math.max(125, this._payload.settings.stale_minutes))
		)
			return null;
		const live =
			/^(?:ha\.(?:cpu\.usage|mem\.usage|net\.usage|session\.count|packets\.rate)|hw\.sensor\.|vdom\.|ips\.(?:blocked|detected\.))/.test(key) ||
			ZabbixFgtMetrics.core.includes(key) ||
			ZabbixFgtMetrics.collectors.includes(key) ||
			/^(icmpping$|(?:fgate\.netif|net\.if)\.(?:in|out|status|adminstatus|admin_status|(?:in|out)\.(?:errors|discards))\[|vfs\.fs\.|fgate\.fs\.|zfg\.lld\.|(?:fgate\.)?sdwan_health\.|vpn\.(?:tunnel\.(?:active|status|in|out)|users\.count)\[|ha\.(?:sync\.status|uptime)\[)/.test(
				key
			);
		if (live && !ZabbixFgtMetrics.fresh(item, this._now(), this._payload.settings.stale_minutes)) return null;
		return ZabbixFgtMetrics.numeric(item);
	}
	_value(item, unit = '') {
		const value = this._num(item);
		return value === null ? '—' : `${this._fmt(value)}${unit}`;
	}
	_fmt(value) {
		return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value);
	}
	_compact(value) {
		return value === null || value === undefined
			? '—'
			: new Intl.NumberFormat(undefined, {
					notation: Math.abs(value) >= 10000 ? 'compact' : 'standard',
					maximumFractionDigits: 1
				}).format(value);
	}
	_bytes(value) {
		if (value === null || value === undefined) return '—';
		const u = ['B', 'KB', 'MB', 'GB', 'TB'];
		let i = 0;
		while (Math.abs(value) >= 1024 && i < u.length - 1) {
			value /= 1024;
			i++;
		}
		return `${this._fmt(value)} ${u[i]}`;
	}
	_bits(value) {
		if (value === null || value === undefined) return '—';
		const u = ['bps', 'Kbps', 'Mbps', 'Gbps', 'Tbps'];
		let i = 0;
		while (Math.abs(value) >= 1000 && i < u.length - 1) {
			value /= 1000;
			i++;
		}
		return `${this._fmt(value)} ${u[i]}`;
	}
	_levelHigh(value, warn, crit) {
		return value === null ? 'nodata' : value >= crit ? 'crit' : value >= warn ? 'warn' : 'ok';
	}
	_worst(levels) {
		return levels.includes('crit')
			? 'crit'
			: levels.includes('warn')
				? 'warn'
				: levels.includes('nodata')
					? 'nodata'
					: 'ok';
	}
	_interfaceStatus(item, row = null) {
		const v = this._num(item),
			isHttp = item?.key_?.startsWith('fgate.netif.');
		const admin = this._num(row?.admin_status);
		if (row?.adminDown || (!isHttp && admin === 2))
			return { class: 'disabled', label: 'Admin DOWN', detail: 'Interfaz deshabilitada administrativamente' };
		if (item && v === null)
			return {
				class: 'unknown',
				label: 'Sin datos',
				detail: 'Estado no soportado o sin muestras recientes'
			};
		if (isHttp) {
			if (v === 1) return { class: 'up', label: 'UP', detail: 'HTTP API · estado 1 (enlace activo)' };
			if (v === 0 && row?.expected_down)
				return {
					class: 'expected',
					label: 'DOWN esperado',
					detail: 'Enlace inactivo excluido mediante la expresión de interfaces esperadas DOWN'
				};
			if (v === 0) return { class: 'down', label: 'DOWN', detail: 'HTTP API · estado 0 (enlace inactivo)' };
		} else {
			const states = {
				1: { class: 'up', label: 'UP', text: 'enlace activo' },
				2: { class: 'down', label: 'DOWN', text: 'enlace inactivo' },
				3: { class: 'testing', label: 'TESTING', text: 'en pruebas' },
				4: { class: 'unknown', label: 'UNKNOWN', text: 'estado desconocido' },
				5: { class: 'dormant', label: 'DORMANT', text: 'esperando un evento externo' },
				6: { class: 'not-present', label: 'NOT PRESENT', text: 'componente no presente' },
				7: { class: 'lower-down', label: 'LOWER DOWN', text: 'capa inferior inactiva' }
			};
			if (states[v]) {
				const state = states[v];
				if (v !== 1 && row?.expected_down)
					return {
						class: 'expected',
						label: 'DOWN esperado',
						detail: `SNMP ifOperStatus ${v} · excluida mediante configuración`
					};
				return {
					class: state.class,
					label: state.label,
					detail: `SNMP ifOperStatus ${v} · ${state.text}${admin === 2 ? ' · administrativamente DOWN' : ''}`
				};
			}
		}
		const traffic = Math.max(this._num(row?.in) || 0, this._num(row?.out) || 0);
		if (!item && traffic > 0)
			return {
				class: 'up inferred',
				label: 'UP*',
				detail: 'Estado inferido por tráfico reciente; no existe ítem de estado'
			};
		return {
			class: 'unknown',
			label: 'UNKNOWN',
			detail: item ? `Valor de estado no reconocido: ${item.lastvalue}` : 'Sin ítem de estado disponible'
		};
	}
	_naturalCompare(a, b) {
		return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
	}
	_problemRow(problem) {
		const target = `tr_events.php?triggerid=${encodeURIComponent(problem.triggerid)}&eventid=${encodeURIComponent(problem.eventid)}`;
		const note = [problem.acknowledged ? 'Reconocido' : 'Sin reconocer', problem.suppressed ? 'Suprimido' : '']
			.filter(Boolean)
			.join(' · ');
		return `<div title="${this._e(problem.name)}">
			<span class="sev-${problem.severity}"></span>
			<strong><a href="${this._e(target)}" target="_blank" rel="noopener">${this._e(problem.name)}</a></strong>
			<small>${note} · ${this._age(problem.clock)}</small></div>`;
	}
	_sdwanState(item) {
		const v = this._num(item);
		return v === 0 ? 'alive' : v === 1 ? 'dead' : v === 2 ? 'error' : 'unknown';
	}
	_vpnState(item) {
		const v = this._num(item);
		return v === 2 ? 'up' : v === 1 ? 'down' : 'unknown';
	}
	_syncState(item) {
		const v = this._num(item);
		return v === 1 ? 'sincronizado' : v === 0 ? 'sin sincronizar' : 'desconocido';
	}
	_haMode(item) {
		const v = this._num(item);
		return v === 1
			? 'Standalone'
			: v === 2
				? 'Activo-Activo'
				: v === 3
					? 'Activo-Pasivo'
					: item?.lastvalue || 'Sin datos';
	}
	_vdomMode(item) {
		const v = this._num(item);
		return v === 1 ? 'NAT' : v === 2 ? 'Transparente' : item?.lastvalue || '—';
	}
	_yesNo(item) {
		const v = this._num(item);
		if (item?.key_ === 'ha.auto.sync[fgHaAutoSync.0]')
			return v === 2 ? 'Habilitado' : v === 1 ? 'Deshabilitado' : '—';
		return v === 1 ? 'Habilitado' : v === 0 ? 'Deshabilitado' : '—';
	}
	_uptime(seconds) {
		if (seconds === null) return '—';
		const d = Math.floor(seconds / 86400),
			h = Math.floor((seconds % 86400) / 3600),
			m = Math.floor((seconds % 3600) / 60);
		return `${d}d ${h}h ${m}m`;
	}
	_itemAge(item) {
		return item?.lastclock ? this._age(item.lastclock) : 'Sin datos';
	}
	_age(clock) {
		const s = Math.max(0, Math.floor(this._now() - clock));
		if (s < 60) return `hace ${s}s`;
		if (s < 3600) return `hace ${Math.floor(s / 60)}m`;
		if (s < 86400) return `hace ${Math.floor(s / 3600)}h`;
		return `hace ${Math.floor(s / 86400)}d`;
	}
	_sensorNumber(value) {
		const m = String(value ?? '').match(/-?\d+(?:[.,]\d+)?/);
		return m ? Number(m[0].replace(',', '.')) : null;
	}
	_securityLabel(key) {
		const labels = {
			'ips.blocked[fgIpsIntrusionsBlocked.0]': 'Intrusiones bloqueadas',
			'ips.detected.total[fgIpsIntrusionsDetected.0]': 'Detecciones totales',
			'ips.detected.crit[fgIpsCritSevDetections.0]': 'Críticas',
			'ips.detected.high[fgIpsHighSevDetections.0]': 'Altas',
			'ips.detected.med[fgIpsMedSevDetections.0]': 'Medias',
			'ips.detected.low[fgIpsLowSevDetections.0]': 'Bajas',
			'ips.detected.info[fgIpsInfoSevDetections.0]': 'Informativas',
			'ips.detected.anomaly[fgIpsAnomalyDetections.0]': 'Anomalías',
			'ips.detected.sign[fgIpsSignatureDetections.0]': 'Firmas'
		};
		return labels[key] || key;
	}
	_hostHealth(host) {
		return ZabbixFgtFleet.row(this, host).health;
	}
	_fact(label, value, level) {
		return `<div><span>${label}</span><strong class="${level}">${this._e(value)}</strong></div>`;
	}
	_empty(title, text) {
		return `<div class="zfg-empty small"><strong>${this._e(title)}</strong><span>${this._e(text)}</span></div>`;
	}
	_e(value) {
		return String(value ?? '').replace(
			/[&<>'"]/g,
			(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c]
		);
	}

	_restartHostRotation() {
		const hosts = this._payload?.hosts || [],
			enabled = Number(this._payload?.settings?.enable_auto_rotation) === 1,
			seconds = Math.max(0, Number(this._payload?.settings?.page_display_period) || 0);
		if (this._executive || this._fleet || !enabled || hosts.length < 2 || seconds === 0)
			return this._stopHostRotation();
		const period = Math.max(5, Math.min(3600, seconds)) * 1000;
		if (this._rotationTimer !== null && this._rotationPeriod === period) return;
		this._stopHostRotation();
		this._rotationPeriod = period;
		this._rotationTimer = window.setInterval(() => {
			const hosts = this._payload?.hosts || [];
			if (hosts.length < 2 || this._fleet) return;
			if (
				this._modal ||
				this._query ||
				this._body.querySelector('.zfg-search input:focus') ||
				this._body.querySelector('.zfg-interface-editor:not([hidden]), .zfg-wan-editor:not([hidden])')
			)
				return;
			const current = hosts.findIndex((host) => host.hostid === this._selected_hostid);
			this._selected_hostid = hosts[(current + 1 + hosts.length) % hosts.length].hostid;
			this._selected_tab = 'overview';
			this._renderWidget();
		}, period);
	}
	_stopHostRotation() {
		if (this._rotationTimer !== null) {
			window.clearInterval(this._rotationTimer);
			this._rotationTimer = null;
		}
	}
	_closeModal() {
		this._reportHosts = null;
		this._chartRequest?.abort();
		if (this._resizeChart) window.removeEventListener('resize', this._resizeChart);
		this._resizeChart = this._modalResizeHandler = null;
		this._modal?.remove();
		this._modal = null;
		this._previousFocus?.focus?.();
		this._previousFocus = null;
	}
}
