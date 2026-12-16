class WidgetZabbixFgtSecurity extends CWidget {
	getUpdateRequestData() {
		const data = super.getUpdateRequestData();
		if (this.period) data.security_days = this.period;
		return data;
	}

	setContents(response) {
		const scroll = this.root?.scrollTop || 0;
		super.setContents(response);
		this.root = this._body.querySelector('.zfs-root');
		if (!this.root) return;
		this.data = response.security;
		this.filters ??= {};
		this.tab ??= 'ips';
		this.page ??= 0;
		this.render();
		this.root.scrollTop = scroll;
		this.root.onchange = e => {
			const field = e.target.dataset.filter;
			if (!field) return;
			if (field === 'days') {
				this.period = Number(e.target.value);
				this.page = 0;
				this._startUpdating();
				return;
			}
			this.filters[field] = e.target.value;
			if (field==='site') delete this.filters.host;
			this.page = 0;
			this.render();
		};
		this.root.onclick = e => {
			const button = e.target.closest('button');
			if (!button) return;
			const {tab, download, step, reset} = button.dataset;
			if (download) return this.#downloadReport(download);
			if (tab) this.tab = tab;
			if (reset) this.filters = {};
			this.page = step ? this.page + Number(step) : 0;
			this.render();
			if (tab) this.root.scrollTop = 0;
		};
	}

	static escape(x) {
		return String(x ?? '').replace(/[&<>"']/g, v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[v]));
	}

	static csv(rows) {
		const quote = x => {
			let s = String(x ?? '').replace(/[\x00-\x1f]/g,' ');
			if (/^\s*[=+@\-＝＋＠－]/u.test(s)) s = "'"+s;
			return '"'+s.replaceAll('"','""')+'"';
		};
		const keys = Object.keys(rows[0] || {});
		return [keys,...rows.map(row=>keys.map(k=>row[k]))].map(r=>r.map(quote).join(',')).join('\r\n');
	}

	#downloadReport(format) {
		const json = format==='json';
		const blob = new Blob([json ? JSON.stringify(this.report,null,2) : '\ufeff'+WidgetZabbixFgtSecurity.csv(this.rows)],
			{type:json?'application/json':'text/csv;charset=utf-8'});
		const link = document.createElement('a');
		link.href = URL.createObjectURL(blob);
		link.download = 'ZabbixFGT-'+this.tab+'-'+this.data.days+'d.'+format;
		link.click();
		setTimeout(()=>URL.revokeObjectURL(link.href),1000);
	}

	static group(rows, keys) {
		const map = new Map();
		for (const e of rows) {
			for (const k of new Set(keys(e))) {
				if (!k) continue;
				if (!map.has(k)) map.set(k,{key:k,count:0,blocks:0,first:e.time,last:e.time,
					hosts:new Set(),sig:new Set(),name:e.name});
				const v = map.get(k);
				v.count++;
				if (e.outcome==='blocked') v.blocks++;
				v.first = Math.min(e.time,v.first);
				v.last = Math.max(e.time,v.last);
				v.hosts.add(e.host);
				if (e.sig) v.sig.add(e.sig);
			}
		}
		return Array.from(map.values()).sort((a,b)=>b.count-a.count || b.blocks-a.blocks);
	}

	render() {
		const d = this.data, f = this.filters, esc = WidgetZabbixFgtSecurity.escape;
		const t = (es,en)=>d.es ? es : en;
		const fmt = new Intl.NumberFormat(d.es?'es':'en',{maximumFractionDigits:2});
		const num = v=>Number.isFinite(v)?fmt.format(v):'—';
		const date = v=>v ? new Date(v*1000).toISOString().slice(0,19).replace('T',' ') : '—';
		const note = s=>`<div class="zfs-note">${s}</div>`;
		this.rows = [];
		this.report = {};
		if (!d.hosts?.length) {
			this.root.innerHTML = note(d.failed ? t('No se pudo consultar Zabbix. Revise los permisos y el registro PHP.','Zabbix query failed. Check permissions and PHP logs.')
				: t('Seleccione de 1 a 250 equipos monitorizados con acceso.','Select 1 to 250 accessible monitored hosts.'));
			return;
		}
		const select = (name,label,options,value=f[name])=>`<label>${label}<select data-filter="${name}">
			${name==='days'?'':`<option value="">${t('Todos','All')}</option>`}
			${options.map(([k,s])=>`<option value="${esc(k)}" ${String(k)===String(value)?'selected':''}>${esc(s)}</option>`).join('')}</select></label>`;
		const options = list=>Array.from(new Set(list.filter(Boolean))).sort().map(s=>[s,s]);
		const group = WidgetZabbixFgtSecurity.group;
		const sites = d.hosts.filter(h=>!f.site || h.site===f.site);
		const hosts = sites.filter(h=>!f.host || h.id===f.host);
		const names = new Map(hosts.map(h=>[h.id,h.name]));
		const events = d.events.filter(e=>names.has(e.host));
		const rows = events.filter(e=>(!f.severity || e.severity===f.severity) && (!f.action || e.outcome===f.action)
			&& (!f.cve || e.cves?.includes(f.cve)));

		const cves = group(rows,e=>e.cves || []);
		const observed = cves.filter(v=>!f.cve || v.key===f.cve);
		const stopped = observed.filter(c=>c.blocks).sort((a,b)=>b.blocks-a.blocks);
		const sigs = group(rows,e=>[e.sig]);
		const sitesLabel = t('Sede','Site'), fw = 'FortiGate', sig = t('Firma IPS','IPS signature');
		const detections = t('Detecciones','Detections'), blocks = t('Bloqueos','Blocks');
		const severity = t('Severidad','Severity'), outcome = t('Acción','Action');
		const addr = t('IP de origen','Source IP'), country = t('País de origen','Source country');
		const levels = {critical:t('Crítica','Critical'),high:t('Alta','High'),medium:t('Media','Medium'),
			low:t('Baja','Low'),info:t('Informativa','Info')};
		const actions = {blocked:t('Bloqueo confirmado','Confirmed block'),detected:t('Solo detección','Detection only'),
			allowed:t('Permitido','Allowed'),reset:'Reset',unknown:t('Sin confirmar','Unknown'),conflict:t('Conflicto','Conflict')};
		const sources = hosts.some(h=>h.sources?.length);
		const hasAction = e=>['blocked','allowed','reset'].includes(e.outcome);
		const hasDecisions = rows.some(hasAction);
		const blockCount = v=>hasDecisions?num(v):'—';
		const hasMap = !!d.intel?.status;
		const mapped = rows.some(e=>e.cves?.length);
		const kpi = (label,v,sub,cls='')=>`<div class="zfs-kpi ${cls}"><span>${label}</span><b>${v}</b><small>${sub}</small></div>`;
		const panel = (label,html,extra='')=>`<section class="${extra}"><h4>${label}</h4>${html}</section>`;
		const empty = t('Sin registros disponibles','No records available');
		const table = (labels,body)=>body.length ? `<div class="zfs-table"><table><thead><tr>${labels.map(l=>`<th>${l}</th>`).join('')}</tr></thead>
			<tbody>${body.map(r=>`<tr>${r.map(c=>`<td>${c||'—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : note(empty);
		const tabs = {ips:t('Resumen IPS','IPS overview'),events:t('Eventos','Events'),intel:t('Inteligencia CVE','CVE intelligence')};
		let html = `<div class="zfs-nav"><strong>◈ &nbsp; IPS</strong>${Object.entries(tabs).map(([key,label])=>
			`<button type="button" data-tab="${key}" aria-pressed="${this.tab===key}">${label}</button>`).join('')}
			<span></span><button type="button" data-download="csv">CSV ↓</button><button type="button" data-download="json">JSON ↓</button></div>
			<div class="zfs-tools">${select('days',t('Período','Period'),[[1,'24 h'],[7,'7 d'],[30,'30 d'],[90,'90 d']],d.days)}
			${select('site',sitesLabel,options(d.hosts.map(h=>h.site)))}${select('host',fw,sites.map(h=>[h.id,h.name]))}`;
		if (this.tab!=='ips') {
			html += select('severity',severity,options(events.map(e=>e.severity)).map(([k])=>[k,Object.hasOwn(levels,k)?levels[k]:k]))
				+select('action',outcome,Object.entries(actions))+select('cve','CVE',options(events.flatMap(e=>e.cves||[])));
		}
		html += `<button type="button" data-reset="1">${t('Limpiar','Clear')}</button><span>${date(d.now)} UTC</span></div>`;
		if (d.truncated || d.invalid) html+=note(t('Eventos parciales. Límite de consulta o registros inválidos.','Partial events. Query limit or invalid records.'));
		if (!hosts.length) {
			this.root.innerHTML = html+note(empty);
			return;
		}
		const scoped = this.tab==='ips' ? events : rows;
		this.report = {periodDays:d.days,until:d.now,partial:d.partial,truncated:d.truncated,invalid:d.invalid,
			hosts,events:scoped,feeds:d.intel?.status,tab:this.tab};
		const countBlockIPs = list=>new Set(list.filter(e=>e.outcome==='blocked').map(e=>e.src).filter(Boolean)).size;
		const ipsNote = t('SNMP · estimación','SNMP · estimate');
		const need = t('IP y firmas requieren traps IPS o registros. Para confirmar bloqueos por IP y conocer el país, añada Syslog o FortiAnalyzer.',
			'IPs and signatures require IPS traps or logs. Add Syslog or FortiAnalyzer for confirmed blocks by IP and country.');
		if (this.tab==='ips') {
			const sum = (get,list=hosts)=>{
				const values = list.map(get).filter(Number.isFinite);
				return values.length?values.reduce((a,b)=>a+b,0):null;
			};
			const total = k=>sum(h=>h.totals[k]);
			const coverage = k=>100*sum(h=>h.coverage[k]||0)/(hosts.length*d.days*86400);
			const det = total('detected'), blk = total('blocked');
			const paired = !d.partial && d.comparable && hosts.every(h=>h.paired) && det>0 && blk!==null && blk<=det;
			const weekly = !d.partial && hosts.every(h=>h.weekSeconds>=574560 && h.priorSeconds>=574560);
			const previous = sum(h=>h.prior), week = sum(h=>h.week);
			const delta = weekly && previous>0 ? (week/previous-1)*100 : null;
			const cover = k=>`${num(coverage(k))}% ${t('cobertura','coverage')}`;
			const range = t('Últimos 7 d vs. 7 d previos','Last 7 d vs prior 7 d');
			const supported = events.some(e=>e.src && hasAction(e));
			const nCve = group(events,e=>e.cves||[]);
			const anySig = group(events,e=>[e.sig]);
			html+=`<div class="zfs-kpis">${kpi(detections,num(det),cover('detected'),'blue')}
				${kpi(blocks,num(blk),cover('blocked'),'green')}
				${kpi(t('Proporción bloqueada','Blocked share'),paired?num(blk*100/det)+'%':'—',paired?'SNMP':t('Verificar comparabilidad','Verify comparability'))}
				${kpi(t('Cambio semanal','Weekly change'),delta===null?'—':(delta>0?'+':'')+num(delta)+'%',range)}
				${kpi(t('IP con bloqueo','Blocked source IPs'),supported?num(countBlockIPs(events)):'—','Syslog · FortiAnalyzer')}
				${kpi(t('Firmas únicas','Unique signatures'),anySig.length||'—',t('Eventos IPS','IPS events'))}
				${kpi(t('CVE observados','Observed CVEs'),nCve.length||'—','FortiGuard')}
				${kpi(t('CVE con bloqueo','CVEs with blocks'),nCve.length&&events.some(e=>hasAction(e)&&e.cves?.length)?num(nCve.filter(x=>x.blocks).length):'—',t('Acción confirmada','Confirmed action'))}</div>`;
			if (d.partial || hosts.some(h=>h.interrupted) || coverage('detected')<95 || coverage('blocked')<95) {
				html+=note(t('Cobertura parcial. Se excluyen huecos y períodos con reinicios o cambios de identidad detectados.',
					'Partial coverage. Missing samples and observed reboot or device changes are excluded.'));
			}
			const bins = Array.from({length:d.days===1?24:d.days},(_,i)=>['detected','blocked'].map(k=>sum(h=>h.bins[i]?.[k])));
			const peak = Math.max(1,...bins.flat().filter(Number.isFinite));
			const start = d.now-d.days*86400, step = d.days===1?3600:86400;
			const chart = `<div class="zfs-legend"><span>● ${detections}</span><span>● ${blocks}</span></div><div class="zfs-chart">
				${bins.map(([a,b],i)=>`<div tabindex="0" title="${date(start+i*step)} UTC · ${detections} ${num(a)} · ${blocks} ${num(b)}">
					${[a,b].map(v=>`<i style="height:${v===null?0:Math.max(1,100*v/peak)}%"></i>`).join('')}</div>`).join('')}</div>
				<div class="zfs-axis"><span>${date(start).slice(0,16)}</span><span>${num(Math.max(0,...bins.flat().filter(Number.isFinite)))} max</span><span>${date(d.now).slice(0,16)}</span></div>`;
			const highest=Math.max(1,...Object.keys(levels).map(total).filter(Number.isFinite));
			html+=`<div class="zfs-grid">${panel(ipsNote+' · '+(step===3600?'1 h':'1 d'), det===null && blk===null?note(empty):chart)}
				${panel(severity,Object.entries(levels).map(([k,label])=>`<div class="zfs-level" title="${cover(k)}">${label}<div><i style="width:${100*(total(k)||0)/highest}%"></i></div><b>${num(total(k))}</b></div>`).join(''))}</div>`;
			const ranked = [...hosts].sort((a,b)=>(b.totals.detected??-1)-(a.totals.detected??-1));
			this.rows = ranked.map(h=>({host:h.name,site:h.site,version:h.version,detected:h.totals.detected,blocked:h.totals.blocked,
				...Object.fromEntries(Object.keys(levels).map(k=>[k,h.totals[k]])),seconds:h.coverage.detected,week:h.week,previous:h.prior,estimate:true}));
			html+=panel(t('Actividad por FortiGate','FortiGate activity'),table([fw,sitesLabel,detections,blocks,t('Cobertura','Coverage'),'7 d','−7 d',t('Base IPS','IPS database'),'UTC'],
				ranked.map(h=>[esc(h.name),esc(h.site),num(h.totals.detected),num(h.totals.blocked),num(100*(h.coverage.detected||0)/(86400*d.days))+'%',num(h.week),num(h.prior),esc(h.version),date(h.versionTime)])));
			html+=note(t('SNMP integra tasas del VDOM configurado. Los eventos se cuentan por separado.','SNMP integrates rates from the configured VDOM. Events are counted separately.')+' '+need);
		}
		else if (this.tab==='events') {
			this.rows = rows.map(e=>({...e,host:names.get(e.host),evidence:JSON.stringify(e.evidence),cves:(e.cves||[]).join(' ')}));
			const top = (title,list)=>panel(title,table([title,detections,blocks],list.slice(0,20).map(v=>[esc(v.key),num(v.count),blockCount(v.blocks)])));
			html+=`<div class="zfs-kpis">${kpi(t('Eventos IPS','IPS events'),sources && events.length?num(rows.length):'—','IPS')}
				${['blocked','detected','reset','allowed','unknown','conflict'].map(k=>kpi(actions[k],rows.length && (k!=='blocked' || hasDecisions) ? num(rows.filter(e=>e.outcome===k).length):'—',t('Eventos','Events'))).join('')}</div>`;
			if (rows.length && !hasDecisions) html+=note(need);
			if (!rows.length) html+=note(empty+' · '+need);
			else {
				const countries=group(rows,e=>[e.country]), known=countries.reduce((s,c)=>s+c.count,0);
				html+=`<div class="zfs-grid">${top(addr,group(rows,e=>[e.src]))}
					${panel(country,table([country,'%',detections,blocks],countries.slice(0,20).map(v=>[esc(v.key),num(v.count*100/known),num(v.count),blockCount(v.blocks)])))}</div>`;
				html+=panel(sig,table(['ID',sig,detections,blocks],sigs.slice(0,50).map(v=>[esc(v.key),esc(v.name),num(v.count),blockCount(v.blocks)])));
				this.page=Math.min(this.page,Math.floor((rows.length-1)/30));
				html+=panel(t('Detalle de eventos','Event details'),rows.slice(this.page*30,this.page*30+30).map(e=>
					`<details><summary>${date(e.time)} · ${esc(names.get(e.host))} · ${esc(e.src)||'—'} · ${esc(e.name||e.sig)} · ${esc(actions[e.outcome])}</summary>
					${table(['UTC','ID',addr,t('Destino','Destination'),country,sig,severity,'VDOM',t('Política','Policy'),outcome,'CVE'],
					[[date(e.time)+' · '+(e.clock==='receipt'?t('recepción','receipt'):fw),esc(e.device),esc(e.src),esc(e.dst),esc(e.country),
					e.sig?`<a rel="noreferrer noopener" target="_blank" href="https://www.fortiguard.com/encyclopedia/ips/${esc(e.sig)}">${esc(e.sig)}</a>`:'',
					esc(e.severity),esc(e.vdom),esc(e.policy),esc(Object.entries(e.evidence).map(([k,v])=>k+' · '+v).join(' / ')),esc(e.cves?.join(', '))+(e.reviewed?' · '+esc(e.reviewed):'')]])}</details>`).join('')+
					`<button type="button" data-step="-1" ${this.page?'':'disabled'}>‹</button> ${this.page+1} / ${Math.ceil(rows.length/30)} <button type="button" data-step="1" ${(this.page+1)*30>=rows.length?'disabled':''}>›</button>`);
			}
		}
		else {
			const records = d.intel?.records || {};
			const link = (url,label)=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`;
			const lists = [[t('Top CVE de la semana · público','Top CVEs this week · public'),(d.intel?.weekly||[]).map(key=>({key})), 'public'],
				[t('Top CVE observados en mi infraestructura','Top CVEs observed in my infrastructure'),observed,'observed'],
				[t('Top CVE con bloqueos confirmados','Top CVEs with confirmed blocks'),stopped,'blocked']];
			html+=note(t('La semana pública es independiente de los filtros. Una firma observada no demuestra explotación ni protección.',
				'The public week is independent of filters. A signature hit proves neither exploitation nor protection.'));
			if (!hasMap) html+=note(t('Catálogo local no disponible. Verifique el temporizador y el acceso de PHP.', 'Local catalog unavailable. Check the timer and PHP access.'));
			if (!hasMap || !mapped) html+=note(t('Para correlacionar se requieren eventos con ID de firma y un mapa FortiGuard revisado.','Correlation requires events with signature IDs and a reviewed FortiGuard mapping.'));
			if (hasMap) html+=note(Object.entries(d.intel.status).map(([k,v])=>esc(k)+' · '+date(v)+(!v || d.now-v>86400?' ⚠':'')).join(' &nbsp; | &nbsp; ')+' UTC');
			for (const [title,list,scope] of lists) {
				const body = list.map(v=>{
					const key=v.key, r=records[key]||{}, ids=[...v.sig||[]], devices=[...v.hosts||[]].map(id=>names.get(id));
					const guidance = r.mitigation || t('Verifique versión y exposición. Consulte al fabricante antes de aplicar la corrección.',
						'Verify version and exposure. Consult vendor guidance before applying the fix.');
					this.rows.push({scope,key,product:r.product,description:r.description,cvss:r.cvss,severity:r.severity,epss:r.epss,kev:r.kev,published:r.published,
						updated:r.updated,added:r.added,psirt:r.psirt,signatures:ids.join(' '),devices:devices.join(' '),detections:v.count,blocks:hasDecisions?v.blocks:null,first:v.first,last:v.last,mitigation:guidance});
					const links=[link('https://nvd.nist.gov/vuln/detail/'+key,'NVD'),link('https://www.first.org/epss/','FIRST'),
						link('https://www.cisa.gov/known-exploited-vulnerabilities-catalog','CISA'),
						...(r.psirt||[]).map(id=>link('https://www.fortiguard.com/psirt/'+id,id)),
						...ids.map(id=>link('https://www.fortiguard.com/encyclopedia/ips/'+id,'IPS '+id))];
					return [`<details><summary>${esc(key)}</summary><div class="zfs-detail"><b>${esc(r.product)||'—'}</b><p>${esc(r.description)||'—'}</p>
						${t('Publicado · actualizado','Published · updated')} &nbsp; ${esc(r.published)||'—'} · ${esc(r.updated)||'—'}<br>
						KEV · ${esc(r.added)||'—'} &nbsp; PSIRT · ${esc(r.advisory)||'—'}<br>
						${t('Primera y última detección','First and last detection')} UTC · ${date(v.first)} — ${date(v.last)}<br>
						FortiGate · ${esc(devices.join(', '))||'—'}<p>${esc(guidance)}</p>${links.join(' &nbsp; ')}</div></details>`,
						num(r.cvss)+(r.version?' / v'+esc(r.version):''),esc(r.severity),Number.isFinite(r.epss)?num(r.epss*100)+'%':'—',
						r.kev===true?t('Sí','Yes'):r.kev===false?'No':'—',num(v.count),blockCount(v.blocks)];
				});
				html+=panel(title,table(['CVE','CVSS',severity,'EPSS','KEV',detections,blocks],body.slice(0,30)));
			}
			this.report.cves=this.rows;
		}
		this.root.innerHTML=html;
	}
}
