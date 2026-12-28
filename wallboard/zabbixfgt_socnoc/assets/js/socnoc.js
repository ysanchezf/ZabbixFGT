/* ZabbixFGT · Centro de operaciones. All data comes from the current Zabbix session. */
class WidgetZabbixFgtSocNoc extends CWidget {
	#board;
	#root;
	#timer;
	#selected = null;
	#stamp = 0;
	#page = 0;
	#focus;
	#esc(value) {
		return String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
	}

	#time(timestamp,seconds=false) {
		return new Date(timestamp*1000).toTimeString().slice(0,seconds?8:5);
	}

	#tick() {
		if (!this.#root || !this.#board) return;
		const elapsed = Math.max(0,Math.floor((Date.now()-this.#stamp)/1000));
		const clock = this.#root.querySelector('.zw-clock');
		if (!clock) return;
		clock.textContent = this.#time(this.#board.now+elapsed,true);
		const rate = this.getRfRate();
		const stale = elapsed>Math.max(90,rate*2+10);
		this.#root.classList.toggle('zw-late',stale);
		this.#root.querySelector('.zw-refresh').textContent = stale ? 'Sin actualizar · '+this.#time(this.#board.now,true)
			: rate>0 ? 'Actualización cada '+rate+' s' : 'Actualización manual';
	}

	onActivate() {
		super.onActivate();
		clearInterval(this.#timer);
		this.#timer = setInterval(()=>this.#tick(),1000);
	}

	onDeactivate() {
		clearInterval(this.#timer);
		super.onDeactivate();
	}

	onDestroy() {
		clearInterval(this.#timer);
		super.onDestroy();
	}

	setContents(response) {
		const position=this.#root?.querySelector('.zw-alerts .zw-scroll')?.scrollTop || 0;
		super.setContents(response);
		this.#root = this._body.querySelector('.zwn');
		if (!this.#root) return;
		this.#board = response.socnoc;
		this.#stamp = Date.now();
		if (!this.#board?.hosts?.length) {
			this.#root.innerHTML = `<div class="zw-blank">${this.#esc(this.#board?.error || 'Sin datos disponibles')}</div>`;
			return;
		}
		this.#root.onclick = e=>{
			if (e.target.closest('[data-close]') || e.target.matches('.zw-overlay')) return this.#close();
			const b=e.target.closest('button');
			if (!b) return;
			if (b.dataset.page) {
				this.#page+=Number(b.dataset.page);
				this.#render();
				return;
			}
			if (b.dataset.open) {
				this.#selected=b.dataset.open;
				this.#focus=b;
				this.#detail(true);
			}
		};
		this.#root.onkeydown = e=>{
			if (e.key==='Escape' && this.#selected) {
				e.stopPropagation();
				this.#close();
			}
		};
		this.#render();
		const list=this.#root.querySelector('.zw-alerts .zw-scroll');
		if (list) list.scrollTop=position;
	}

	#icon(name) {
		const paths={
			brand:'M12 1 2 5v6q0 8 10 12 10-4 10-12V5z M3 12h5l2-4 3 8 2-4h6',
			issues:'M12 8v5m0 3v.2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
			wan:'M10 13a5 5 0 0 0 7 .2l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.2l-4 4a5 5 0 0 0 7 7l2-2',
			vpn:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 5v2',
			ips:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6',
			alert:'M10.5 4a1.7 1.7 0 0 1 3 0L23 20H1zM12 9v5m0 3v.2'
		};
		return `<svg class="zw-icon" stroke="currentColor" viewBox="0 0 24 24" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
	}

	#stat(icon,title,value,sub,color,action) {
		return `<button type="button" class="zw-box zw-kpi zw-${color}" data-open="${action}">
			${this.#icon(icon)}<span><span class="zw-title">${title}</span><strong class="${String(value).replace(/<[^>]+>/g,'').length>9?'zw-long':''}">${value}</strong><small title="${this.#esc(sub)}">${sub}</small></span></button>`;
	}

	#totals() {
		const d=this.#board, hosts=d.hosts;
		const sum=(fn)=>hosts.reduce((n,h)=>n+fn(h),0);
		const counts=key=>({total:sum(h=>h[key].total),up:sum(h=>h[key].up),
			down:sum(h=>h[key].down.length),pending:sum(h=>h[key].pending)});
		const wan=counts('wan'), vpn=counts('vpn'), loose=sum(h=>h.vpn.unmapped), partial=sum(h=>h.vpn.partial);
		const backup=sum(h=>Number(h.wan.down.length>0 && h.wan.up>0));
		const ratio=v=>v.total?`${v.up}<em> / ${v.total}</em>`:'—';
		const critical=d.issues?.filter(p=>p.severity>=4).length||0;
		const warning=d.issues?.filter(p=>p.severity>=2 && p.severity<4).length||0;
		const info=(d.issues?.length||0)-critical-warning;
		const note=(v,missing,normal,fault,extra='')=>{
			if (!v.total) return missing;
			return [v.down?fault:'',v.pending?`${v.pending} sin confirmar`:'',extra].filter(Boolean).join(' · ')||normal;
		};
		const color=v=>v.down?'warn':!v.total||v.pending?'unknown':'ok';
		const ips=d.ips;
		const blocks=ips.blocked===null?'—':(ips.actions?(ips.limited?'≥ ':''):'≈ ')+this.#num(ips.blocked);
		return this.#stat('issues',d.issues?.some(p=>p.children||p.observed)?'Problemas agrupados':'Problemas abiertos',d.issues?.length??'—',
			d.issues?[critical+' crítico'+(critical===1?'':'s'),warning+' aviso'+(warning===1?'':'s'),info?info+' inf.':''].filter(Boolean).join(' · '):'Consulta no disponible',
			!d.issues?'unknown':critical?'crit':warning?'warn':info?'unknown':'ok','issues')+
		this.#stat('wan','Enlaces WAN',ratio(wan),note(wan,'Sin enlaces evaluables','Enlaces activos',
			wan.down+' DOWN'+(backup?' · '+backup+' con alternativa':'')),color(wan),'wan')+
		this.#stat('vpn','VPN operativas',ratio(vpn),note(vpn,loose?'Sin asociación de fase 1':'Sin túneles evaluables','Fase 1 agrupada',
			vpn.down+' caída'+(vpn.down===1?'':'s')+' confirmada'+(vpn.down===1?'':'s'),
			[partial?partial+' parciales':'',loose?loose+' F2 sin grupo':''].filter(Boolean).join(' · ')),color(vpn),'vpn')+
		this.#stat('ips','Bloqueos IPS',blocks,ips.resetAt?(ips.waiting?'Esperando muestras':'Desde '+this.#time(ips.resetAt)+' · '+(ips.actions?'Logs':'SNMP')):ips.actions?'Últimas 24 h'+(ips.partial?' · Muestra parcial':''):
			ips.blocked===null?'Sin datos en 24 h':'24 h · SNMP · '+Math.round(100*ips.coverage)+' % de cobertura',ips.blocked===null||ips.waiting?'unknown':'ok','ips');
	}

	#num(v) {
		return Number.isFinite(v)?v.toLocaleString('es-DO',{maximumFractionDigits:1}):'—';
	}

	#chart() {
		const {lines,now,trafficPartial}=this.#board;
		const high=Math.max(...lines.in,...lines.out,0);
		const unit=high>=1e12?4:high>=1e9?3:high>=1e6?2:high>=1e3?1:0;
		const scale=1000**unit, label=['bps','Kb/s','Mb/s','Gb/s','Tb/s'][unit];
		const val=v=>v===null?'—':(v/scale).toFixed(2)+' '+label;
		const max=Math.max(3,Math.ceil(high/scale/3)*3)*scale;
		const uid='zwn'+String(this.getUniqueId()).replace(/[^a-z0-9_-]/gi,'');
		const series=(k,color)=>{
			let start=0,path='',out='';
			const id=uid+k;
			for (let i=0;i<=60;i++) {
				const v=lines[k][i];
				if (!Number.isFinite(v)) {
					if (!path) continue;
					const end=(i-1)*1000/59;
					out+=`<path d="${path} L${end},200 L${start},200 Z" fill="url(#${id})"/>
						<path d="${path}" stroke="${color}" fill="none" stroke-width="2.5" vector-effect="non-scaling-stroke"/>`;
					if (end===start) out+=`<path d="${path}h1" stroke="${color}" stroke-width="4" vector-effect="non-scaling-stroke"/>`;
					path='';
					continue;
				}
				const x=i*1000/59;
				if (!path) start=x;
				path+=(path?' L':'M')+x.toFixed(1)+','+(200-v*200/max).toFixed(2);
			}
			return `<defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="${color}" stop-opacity=".42"/><stop offset="1" stop-color="${color}" stop-opacity=".02"/></linearGradient></defs>${out}`;
		};
		const legend=(k,title,c)=>{
			const end=lines[k].slice(-3).filter(Number.isFinite).at(-1);
			return `<span class="zw-key"><i style="--c:${c}"></i>${title} <b>${val(end??null)}</b></span>`;
		};
		const hasData=lines.in.some(Number.isFinite)||lines.out.some(Number.isFinite);
		return `<section class="zw-box zw-chart"><div class="zw-head"><h3>Tráfico WAN · 1 h</h3><div class="zw-keys">${legend('in','Entrada','#50b5ff')}${legend('out','Salida','#41efbf')}</div></div>
			${hasData?`<div class="zw-graph"><div class="zw-y">${[3,2,1,0].map(n=>'<span>'+this.#num(max*n/3/scale)+' '+label+'</span>').join('')}</div>
			<div class="zw-area"><svg viewBox="0 0 1000 200" preserveAspectRatio="none" role="img" aria-label="Tráfico WAN agregado por minuto">
			${series('in','#50b5ff')}${series('out','#41efbf')}</svg></div>
			<div class="zw-x">${[60,45,30,15,0].map(n=>'<span>'+this.#time(now-n*60)+'</span>').join('')}</div></div>`
			:'<div class="zw-empty">Sin historial de tráfico WAN</div>'}
			${trafficPartial?'<div class="zw-note">Cobertura parcial · solo enlaces con lecturas</div>':''}</section>`;
	}

	#age(seconds) {
		const n=Math.max(0,seconds);
		return n<60?Math.floor(n)+' s':n<3600?Math.floor(n/60)+' min':n<86400?Math.floor(n/3600)+' h':Math.floor(n/86400)+' d';
	}

	#issue(p) {
		const names=p.hosts.map(id=>this.#board.hosts.find(h=>h.id===id)?.name).filter(Boolean).join(', ');
		const cls=p.severity>=4?'crit':p.severity>=2?'warn':'unknown';
		if (p.observed) return `<button type="button" class="zw-event zw-crit" title="${this.#esc(names+' · '+p.name)}" data-open="device-${p.hosts[0]}">
			${this.#icon('alert')}<span><b>${this.#esc(names)}</b> · ${this.#esc(p.name)}</span>
			<small>Lectura WAN</small></button>`;
		const title=this.#esc(names+' · '+p.name);
		return `<button type="button" class="zw-event zw-${cls}" data-open="event-${p.id}" title="${title}">
			${this.#icon('alert')}<span><b>${this.#esc(names)}</b> · ${this.#esc(p.name)}</span>
			<small>${p.ack?'✓ ':''}${this.#age(this.#board.now-p.time)}</small></button>`;
	}

	#wanNotice() {
		const affected=this.#board.hosts.filter(h=>h.wan.down.length);
		if (!affected.length) return '';
		const h=affected[0], count=affected.reduce((sum,host)=>sum+host.wan.down.length,0);
		const text=h.name+' · '+(h.wan.outages?.[0]||h.wan.down[0]);
		return `<button type="button" class="zw-outage" data-open="wan" title="Lectura WAN · ${this.#esc(text)}">
			<b>WAN ↓ ${count}</b><span>${this.#esc(text)}</span><small>Ver enlaces ›</small></button>`;
	}

	#problems() {
		const events=this.#board.issues, visible=events?.filter(p=>!p.observed), n=events?.filter(p=>p.ack===false).length;
		return `<section class="zw-box zw-problems"><div class="zw-head"><h3>Problemas activos</h3>
			${events?`<button class="zw-ack ${n?'zw-urgent':''}" data-open="issues" type="button">${n?n+' sin reconocer':'Ver todos'}</button>`:''}</div>
			${this.#wanNotice()}
			${visible?.length?`<div class="zw-events">${visible.slice(0,3).map(p=>this.#issue(p)).join('')}</div>`:
				`<div class="zw-empty">${events?'Sin eventos abiertos en Zabbix':'Problemas no disponibles'}</div>`}
			${events?.length>3?`<button type="button" class="zw-more" data-open="issues">Ver los ${events.length} problemas</button>`:''}</section>`;
	}

	#fleet() {
		const hosts=this.#board.hosts, size=50, pages=Math.ceil(hosts.length/size);
		this.#page=Math.max(0,Math.min(this.#page,pages-1));
		const legend=['ok','warn','crit','unknown'].map((level,i)=>{
			const n=hosts.filter(h=>h.level===level).length;
			return `<span class="zw-key zw-${level}"><i></i>${n} ${['normal'+(n===1?'':'es'),'aviso'+(n===1?'':'s'),'crítico'+(n===1?'':'s'),'sin datos'][i]}</span>`;
		}).join('');
		const offset=this.#page*size, visible=hosts.slice(offset,offset+size);
		const cells=visible.map((h,i)=>{
			const id=String(i+1+offset).padStart(2,'0');
			const label=this.#esc(id+' · '+h.name+' · '+({ok:'Normal',crit:'Crítico',warn:'Aviso',unknown:'Sin datos'})[h.level]);
			return `<button type="button" class="zw-cell zw-${h.level}" data-open="device-${h.id}" aria-label="${label}" title="${label}">${id}${h.maintenance?'<sup>M</sup>':''}</button>`;
		}).join('');
		const columns=visible.length<=5?visible.length:visible.length<=20?Math.ceil(visible.length/Math.ceil(visible.length/7)):10;
		return `<section class="zw-box zw-fleet"><div class="zw-head"><h3><button class="zw-fleet-open" type="button" data-open="fleet" title="Ver lista de equipos">Estado de ${hosts.length} FortiGate ›</button></h3>
			<div class="zw-keys">${legend}</div></div>
			<div class="zw-matrix" style="--cols:${columns};--rows:${Math.ceil(visible.length/columns)}">${cells}</div>
			${pages>1?`<div class="zw-pages"><button type="button" data-page="-1" ${this.#page?'':'disabled'}>‹ Anterior</button> ${this.#page+1}/${pages} <button type="button" data-page="1" ${this.#page+1<pages?'':'disabled'}>Siguiente ›</button></div>`:''}</section>`;
	}

	#donut() {
		const ips=this.#board.ips;
		const values=Object.entries(ips.parts);
		const total=values.reduce((sum,[,v])=>sum+v,0);
		const colors={'Bloqueos':'#3cf3bd','Solo detección':'#ffca46','Reset':'#b49cff','Permitidos':'#51b8ff',
			'Sin confirmar':'#8ba8c3','Conflictos':'#ff7185','Críticas':'#ff6068','Altas':'#ff9942',
			'Medias':'#ffd148','Bajas':'#59b7ff','Información':'#a3a3f2'};
		let offset=0;
		const arcs=[],labels=[],legend=[];
		for (const [key,v] of values) {
			const portion=total?100*v/total:0, color=colors[key];
			if (portion) {
				arcs.push(`<circle cx="100" cy="100" r="75" stroke="${color}" stroke-width="43" fill="none" pathLength="100" stroke-dasharray="${portion} 100" stroke-dashoffset="${-offset}" transform="rotate(-90 100 100)"/>`);
				const a=(offset+portion/2)*Math.PI/50;
				if (portion>=6) labels.push(`<text x="${100+75*Math.sin(a)}" y="${100-75*Math.cos(a)}" dy=".34em" text-anchor="middle">${Math.round(portion)}%</text>`);
				offset+=portion;
			}
			legend.push(`<div><span class="zw-key"><i style="--c:${color}"></i>${this.#esc(key)}</span><b>${this.#num(v)}</b></div>`);
		}
		return `<section class="zw-box zw-ips"><div class="zw-head"><h3>${ips.actions?'Eventos IPS':'Severidad IPS · SNMP'} · ${ips.resetAt?'Desde '+this.#time(ips.resetAt):'24 h'}</h3></div>
		${values.length?`<div class="zw-ringrow"><div class="zw-ring"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="75" stroke="#243c50" stroke-width="43" fill="none"/>${arcs.join('')}${labels.join('')}</svg>
			<div><strong class="${total>=1000?'zw-long':''}">${ips.actions?(ips.limited?'≥':''):'≈'}${this.#num(total)}</strong><span>${ips.actions?'eventos':'detecciones'}</span></div></div>
			<div class="zw-list">${legend.join('')}</div></div>`:'<div class="zw-empty">Sin datos IPS · revise ítems o registros</div>'}
		${values.length && (ips.partial||!ips.actions)?`<div class="zw-note">${ips.actions?'Registros parciales':'Estimación por tasas'+(ips.partial?' · cobertura parcial':'')}</div>`:''}</section>`;
	}

	#threats() {
		const t=this.#board.threats;
		const ready=t?.rows?.length;
		const status=!t?'Colector sin datos recientes':!t.mapped?'Sin series asociadas':!ready?'Sin eventos asociados':
			t.partial?'Cobertura parcial':'Eventos recibidos';
		const metrics=[['blocked','IPS bloqueados'],['detected','Solo detección'],['anomaly','Anomalías'],
			['waf','WAF'],['critical','Críticos'],['countries','Países'],['sites','Sedes']];
		return `<button type="button" class="zw-threats" data-open="threats">
			<span>Amenazas de seguridad · 24 h<small>FortiAnalyzer · ${status}</small></span>
			${metrics.map(([key,name])=>`<span>${name}<strong class="zw-${!ready?'unknown':key==='critical'&&t[key]?'crit':key==='blocked'?'ok':'unknown'}">${ready?this.#num(t[key]):'—'}</strong></span>`).join('')}
			<b>›</b></button>`;
	}


	#render() {
		const d=this.#board;
		const fresh=d.hosts.filter(h=>h.fresh).length;
		this.#root.innerHTML=`<div class="zw-board">
			<div class="zw-top"><span class="zw-brand">${this.#icon('brand')} ZabbixFGT</span><h2>Centro de operaciones</h2><span class="zw-tag">SOC + NOC</span>
			<span class="zw-count">${d.hosts.length} FortiGate</span><time class="zw-clock"></time></div>
			<div class="zw-kpis">${this.#totals()}</div>
			<div class="zw-panes">${this.#chart()}${this.#problems()}${this.#fleet()}${this.#donut()}</div>
			${this.#threats()}
			<div class="zw-bottom"><span class="zw-key zw-${fresh===d.hosts.length?'ok':'unknown'}"><i></i>SNMP · ${fresh}/${d.hosts.length} con datos</span>
				<span>${d.partial?'Consulta incompleta': 'VPN agrupadas por fase 1'}</span><span class="zw-refresh"></span></div>
		</div>`;
		this.#tick();
		if (this.#selected) this.#detail(false);
	}

	#close() {
		this.#selected=null;
		this.#root.querySelector('.zw-overlay')?.remove();
		if (this.#focus?.isConnected) this.#focus.focus({preventScroll:true});
	}

	#detail(focus) {
		const d=this.#board, [kind,id]=this.#selected.split('-');
		const esc=x=>this.#esc(x);
		let title, content, compact=false, summary='', listLabel='Lista de alertas';
		if (kind==='fleet') {
			compact=true;
			listLabel='Lista de equipos';
			title='Estado de '+d.hosts.length+' FortiGate';
			const labels={ok:'Normal',crit:'Crítico',warn:'Aviso',unknown:'Sin datos'};
			content=d.hosts.map((h,i)=>{
				const number=String(i+1).padStart(2,'0');
				const wan=h.wan.total?h.wan.up+' / '+h.wan.total:'—';
				return `<button type="button" class="zw-event zw-unit zw-${h.level}" data-open="device-${h.id}" title="${esc(h.name)}">
					<b>${number}</b><span>${esc(h.name)}${h.maintenance?' · Mantenimiento':''}</span>
					<small>WAN ${wan}</small><strong>${labels[h.level]} ›</strong></button>`;
			}).join('');
		}
		else if (kind==='device') {
			compact=true;
			listLabel='Alertas y observaciones del equipo';
			const h=d.hosts.find(r=>r.id===id);
			if (!h) return this.#close();
			title=esc(h.name);
			const fields=[['CPU',h.cpu===null?'—':this.#num(h.cpu)+' %'],['RAM',h.ram===null?'—':this.#num(h.ram)+' %'],
				['Alta disponibilidad',h.ha],['WAN',h.wan.total?h.wan.up+' / '+h.wan.total:'—'],
				['VPN',h.vpn.total?h.vpn.up+' / '+h.vpn.total:'—'],['Última lectura',h.clock?this.#time(h.clock,true):'—']];
			summary=`<div class="zw-fields">${fields.map(([k,v])=>`<div>${k}<strong>${esc(v)}</strong></div>`).join('')}</div>`;
			const notes=[...h.notes];
			if (h.maintenance) notes.push('Equipo en mantenimiento');
			if (h.haExcluded) notes.push('Eventos exclusivos de HA fuera del panel por falta de clúster confirmado · '+h.haExcluded);
			if (h.vpn.pending) notes.push('Grupos VPN sin confirmar · '+h.vpn.pending);
			if (h.vpn.unmapped) notes.push('Selectores sin fase 1 · '+h.vpn.unmapped);
			if (h.vpn.partial) notes.push('Grupos parcialmente activos · '+h.vpn.partial);
			if (h.wan.pending) notes.push('WAN sin estado · '+h.wan.pending);
			const issues=d.issues?.filter(p=>p.hosts.includes(id))||[];
			content=issues.map(p=>this.#issue(p)).join('')+
				notes.filter(n=>!issues.some(p=>p.name===n)).map(n=>
					`<div class="zw-device-note" title="${esc(n)}"><span>${esc(n)}</span></div>`).join('');
			if (!d.issues) content+='<div class="zw-device-note">Problemas no disponibles</div>';
		}
		else if (kind==='event') {
			const p=d.issues?.find(p=>p.id===id);
			if (!p) return this.#close();
			title=esc(p.name);
			if (p.children) {
				compact=true;
				content=p.children.map(e=>`<div class="zw-original">
					<a target="_blank" rel="noopener noreferrer" title="${esc(e.name)}" href="tr_events.php?triggerid=${e.trigger}&amp;eventid=${e.id}">${esc(e.name)} ↗</a>
					<small>${['Sin clasificar','Información','Aviso','Media','Alta','Desastre'][e.severity]} · ${e.ack?'Reconocido':'Sin reconocer'} · ${this.#age(d.now-e.time)}</small></div>`).join('');
			}
			else content=`<p>${d.hosts.filter(h=>p.hosts.includes(h.id)).map(h=>esc(h.name)).join(', ')}</p>
				<p>${esc(new Date(p.time*1000).toLocaleString('es-DO'))} · ${p.ack?'Reconocido':'Sin reconocer'}</p>
				<a href="tr_events.php?triggerid=${p.trigger}&amp;eventid=${p.id}" target="_blank" rel="noopener noreferrer">Ver evento en Zabbix ↗</a>`;
		}
		else if (kind==='issues') {
			compact=true;
			title=(d.issues?.some(p=>p.children||p.observed)?'Problemas agrupados':'Problemas activos')
				+(d.issues?.length?' · '+d.issues.length:'');
			content=d.issues?.map(p=>this.#issue(p)).join('')||(d.issues?'Sin eventos abiertos en Zabbix':'Consulta no disponible');
		}
		else if (kind==='threats') {
			compact=true;
			title='Amenazas de seguridad · 24 h';
			const t=d.threats;
			if (!t) content='Sin resumen reciente. Compruebe el temporizador zfg-threats, los permisos de lectura y el reloj del servidor.';
			else {
				const blocks=t.blocks||[], devices=id==='devices'||(!t.blocks && id!=='blocks');
				const owners=new Map(d.hosts.map(h=>[h.id,h.name]));
				const count=blocks.reduce((n,b)=>n+b.n,0);
				listLabel=devices?'Amenazas por equipo':'Ataques IPS bloqueados';
				summary=`<div class="zw-switch"><button type="button" data-open="threats-blocks" aria-pressed="${!devices}">IPS bloqueados · ${this.#num(t.blocked)}</button>
					<button type="button" data-open="threats-devices" aria-pressed="${devices}">Por equipo · ${t.rows.length}</button></div>
					<p class="zw-origin">FortiAnalyzer · ${this.#time(t.time)} · ${t.mapped}/${d.hosts.length} equipos asociados${t.partial?' · Cobertura parcial':''}
					${devices?'':`<br>${this.#num(count)} de ${this.#num(t.blocked)} bloqueos con detalle · Agrupados por equipo, ataque, origen, destino y acción.${count<t.blocked?' Detalle parcial.':''}`}</p>`;
				if (!devices) {
					content=blocks.map(b=>{
						const when=new Date(b.ts*1000).toLocaleString('es-DO',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
						return `<div class="zw-hit"><div><b>${esc(owners.get(b.id))}</b><small>${esc(when)}</small></div>
							<div><strong>${esc(b.attack||'Firma sin nombre')}</strong><small>${this.#num(b.n)} ${b.n===1?'evento':'eventos'}</small></div>
							<div><small>Origen · ${esc(b.country||'País desconocido')}</small>${esc(b.src||'—')}</div>
							<div><small>Destino</small>${esc(b.dst||'—')}</div>
							<b class="zw-action">${esc(b.action)}</b></div>`;
					}).join('') || (t.blocked?'Sin detalle disponible. Compruebe la versión del recolector y los registros conservados.':
						'Sin bloqueos IPS asociados en las últimas 24 h. Revise la cobertura y el reenvío UTM.');
				}
				else content=t.rows.map(r=>{
					const h=d.hosts.find(x=>x.id===r.id);
					if (!h) return '';
					return `<button type="button" class="zw-event" data-open="device-${esc(r.id)}"><span><b>${esc(h.name)}${r.site?' · '+esc(r.site):''}</b><br>IPS ${r.ips} · Anomalías ${r.anomaly} · WAF ${r.waf} · Críticos ${r.critical}</span><small>${this.#time(r.last)} ›</small></button>`;
				}).join('') || 'Sin eventos asociados en las últimas 24 h. Compruebe el reenvío UTM y la coincidencia de devid con system.hw.serialnumber.';
			}
		}
		else if (kind==='ips') {
			title=d.ips.resetAt?'IPS · Desde '+new Date(d.ips.resetAt*1000).toLocaleString('es-DO'):'IPS · Últimas 24 h';
			content=d.ips.actions?`Registros Syslog o FortiAnalyzer. Equipos con fuente configurada · ${d.ips.sources}/${d.hosts.length}. Solo cuentan como bloqueos las acciones explícitas.${d.ips.limited?' Muestra limitada o registros inválidos.':''}`:
				`Tasas SNMP integradas durante los intervalos observados. Cobertura de bloqueos · ${Math.round(100*d.ips.coverage)} %. La distribución por acción requiere eventos Syslog o FortiAnalyzer.`;
		}
		else {
			title=kind==='wan'?'Enlaces WAN':'VPN por fase 1';
			content=kind==='wan'?'Lecturas del panel. Solo los disparadores de Zabbix generan eventos y notificaciones. Una alternativa disponible no confirma el desvío de tráfico.':'Solo se confirma una caída con IKE abajo y todas las fases 2 abajo.';
			const ordered=kind==='wan'?[...d.hosts].sort((a,b)=>b.wan.down.length-a.wan.down.length):d.hosts;
			content+=ordered.map(h=>{
				const v=h[kind];
				return `<button type="button" class="zw-link" data-open="device-${h.id}"><b>${esc(h.name)}</b> · ${v.total?v.up+' / '+v.total:'Sin datos'} ${esc((v.outages?.length?v.outages:v.down).join(', '))}${v.pending?' · '+v.pending+' sin confirmar':''}</button>`;
			}).join('');
		}
		this.#root.querySelector('.zw-overlay')?.remove();
		const overlay=document.createElement('div');
		overlay.className='zw-overlay'+(listLabel==='Ataques IPS bloqueados'?' zw-attacks':'');
		overlay.innerHTML=`<div class="zw-dialog${compact?' zw-alerts':''}" role="dialog" aria-label="Detalle"><div class="zw-head"><h3 title="${title}">${title}</h3><button type="button" data-close>Cerrar ×</button></div>${summary}<div class="zw-scroll"${compact&&content?` tabindex="0" aria-label="${listLabel}"`:''}>${content}</div></div>`;
		this.#root.appendChild(overlay);
		if (focus || !this.#focus?.isConnected) overlay.querySelector('[data-close]').focus({preventScroll:true});
	}
}
