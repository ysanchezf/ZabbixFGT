/* ZabbixFGT · Centro de operaciones. All data comes from the current Zabbix session. */
class WidgetZabbixFgtSocNoc extends CWidget {
	#board;
	#root;
	#timer;
	#selected = null;
	#linkGroup = null;
	#fleetQuery = '';
	#fleetStatus = 'all';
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
		const oldList=this.#root?.querySelector('.zx-scroll');
		const offset=oldList?.scrollTop||0;
		const field=this.#root?.querySelector('[data-filter]:focus');
		const control=this.#root?.querySelector('[data-sec]:focus')?.dataset.sec;
		const fleetField=this.#root?.querySelector('[data-fleet-q]:focus');
		const caret=fleetField && [fleetField.selectionStart,fleetField.selectionEnd];
		const selection=field?.selectionStart;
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
		this.#root.oninput=e=>{
			if (e.target.hasAttribute('data-fleet-q')) {
				this.#fleetQuery=e.target.value;
				return this.#filterFleet();
			}
			if (e.target.dataset.filter==='q') {
				this.#filters.q=e.target.value;
				this.#refreshExplorer(true);
			}
		};
		this.#root.onchange=e=>{
			const k=e.target.dataset.filter;
			if (!k||k==='q') return;
			this.#filters[k]=e.target.value;
			this.#refreshExplorer();
		};
		this.#root.onclick = e=>{
			if (e.target.closest('[data-close]') || e.target.matches('.zw-overlay')) return this.#close();
			const b=e.target.closest('button');
			if (!b) return;
			if (b.dataset.level) {
				this.#fleetStatus=b.dataset.level;
				return this.#filterFleet();
			}
			if (b.dataset.copyIp) {
				const msg=this.#root.querySelector('.zw-result');
				navigator.clipboard?.writeText && window.isSecureContext
					? navigator.clipboard.writeText(b.dataset.copyIp).then(()=>msg.textContent='IP copiada',()=>this.#selectIp(b,msg))
					: this.#selectIp(b,msg);
				return;
			}
			if (b.dataset.group) {
				const list=b.closest('.zw-scroll');
				const previous=list.querySelector('[data-group][aria-expanded="true"]');
				const expanding=previous!==b;
				if (previous) previous.setAttribute('aria-expanded','false');
				this.#linkGroup=expanding?b.dataset.group:null;
				if (expanding) {
					b.setAttribute('aria-expanded','true');
					list.scrollTop+=b.parentElement.getBoundingClientRect().top-list.getBoundingClientRect().top;
				}
				else b.scrollIntoView({block:'nearest'});
				return;
			}
			if (b.dataset.open==='threats') {
				this.#expanded=true;
				if (!this.#board.threats?.signals?.some(r=>r.kind==='ips'&&r.action!=='detected') && this.#tab==='blocked') {
					const first=this.#board.threats?.signals?.[0];
					if (first) this.#tab=first.kind==='ips'?'detected':first.kind;
				}
				this.#render();
				this.#root.querySelector('[data-sec="exit"]').focus({preventScroll:true});
				this.#root.querySelector('.zw-explorer').scrollIntoView({block:'nearest'});
				return;
			}
			if (b.dataset.sec) return this.#security(b.dataset.sec);
			if (b.dataset.hit!==undefined) {
				const r=this.#threatRows[Number(b.dataset.hit)];
				this.#hit=JSON.stringify([r.id,r.kind,r.attack,r.src,r.country,r.dst,r.action,r.severity,r.extra]);
				this.#refreshExplorer();
				return;
			}
			if (b.dataset.page) {
				this.#page+=Number(b.dataset.page);
				this.#render();
				return;
			}
			if (b.dataset.open) {
				this.#linkGroup=null;
				if (['fleet','wan','vpn'].includes(b.dataset.open)) {
					this.#fleetQuery='';
					this.#fleetStatus='all';
				}
				this.#selected=b.dataset.open;
				this.#focus=b;
				this.#detail(true);
			}
		};
		this.#root.onkeydown = e=>{
			if (e.key==='Escape' && this.#expanded && !this.#selected) {
				e.stopPropagation();
				return this.#security(this.#hit?'back':'exit');
			}
			if (e.key==='Escape' && this.#selected) {
				e.stopPropagation();
				this.#close();
			}
		};
		this.#render();
		const list=this.#root.querySelector('.zw-alerts .zw-scroll');
		if (list) list.scrollTop=position;
		if (caret) {
			const input=this.#root.querySelector('[data-fleet-q]');
			input?.focus({preventScroll:true});
			input?.setSelectionRange(...caret);
		}
		const updated=this.#root.querySelector('.zx-scroll');
		if (updated) updated.scrollTop=offset;
		if (control) this.#root.querySelector('[data-sec="'+control+'"]')?.focus({preventScroll:true});
		if (field) {
			const next=this.#root.querySelector('[data-filter="'+field.dataset.filter+'"]');
			next?.focus({preventScroll:true});
			if (selection!=null) next?.setSelectionRange(selection,selection);
		}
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


	#expanded=false;
	#tab='blocked';
	#filters={hours:'24'};
	#stats=false;
	#hit=null;
	#threatRows=[];
	#security(action) {
		if (action==='exit') {
			this.#expanded=false;
			this.#hit=null;
			this.#render();
			this.#root.querySelector('.zw-threats')?.focus({preventScroll:true});
			return;
		}
		if (action==='stats') this.#stats=!this.#stats;
		else if (action==='clear') this.#filters={hours:'24'};
		else if (action==='back') this.#hit=null;
		else {
			this.#tab=action;
			this.#stats=false;
		}
		this.#hit=null;
		this.#refreshExplorer();
	}

	#refreshExplorer(keepSearch=false) {
		const panel=this.#root.querySelector('.zw-explorer');
		if (!panel) return;
		const cursor=panel.querySelector('input')?.selectionStart;
		const active=panel.querySelector(':focus')?.dataset;
		panel.innerHTML=this.#explorer();
		if (!keepSearch) {
			const target=active?.filter?'[data-filter="'+active.filter+'"]':active?.sec?'[data-sec="'+active.sec+'"]':'[data-sec="back"]';
			(panel.querySelector(target)||panel.querySelector('[aria-pressed=true]')||panel.querySelector('[data-sec=exit]'))?.focus({preventScroll:true});
		}
		if (keepSearch) {
			const field=panel.querySelector('input');
			field?.focus({preventScroll:true});
			if (field && cursor!=null) field.setSelectionRange(cursor,cursor);
		}
	}

	#explorer() {
		const t=this.#board.threats, f=this.#filters, esc=v=>this.#esc(v), num=v=>this.#num(v);
		const head=`<div class="zx-heading"><h3>Amenazas de seguridad · ${f.hours} h</h3>
			<small>FortiAnalyzer ${t?'· '+this.#time(t.time):''}</small>
			<button type="button" data-sec="stats">${this.#stats?'Ver registros':'Estadísticas'}</button>
			<button type="button" data-sec="exit">Cerrar ×</button></div>`;
		if (!t) return head+'<div class="zw-empty">Sin resumen reciente. Revise el recolector zfg-threats.</div>';
		const hosts=new Map(this.#board.hosts.map(h=>[h.id,h.name]));
		const sev={critical:'Crítica',high:'Alta',medium:'Media',low:'Baja',info:'Información',informational:'Información',unknown:'Sin clasificar'};
		const options=(key,label,items)=>`<select data-filter="${key}" aria-label="${label}">${[['',label],...items].map(([k,v])=>
			`<option value="${esc(k)}"${f[key]===k?' selected':''}>${esc(v)}</option>`).join('')}</select>`;
		const all=t.signals||[];
		const unique=k=>[...new Set(all.map(b=>b[k]).filter(Boolean).concat(f[k]?[f[k]]:[]))].sort().map(v=>[v,sev[v]||v]);
		const filters=`<div class="zx-filters"><input type="search" autocomplete="off" data-filter="q" aria-label="Buscar ataque o IP" placeholder="Buscar ataque, sede o IP" value="${esc(f.q)}">
			${options('id','FortiGate',[...hosts])}${options('country','País',unique('country'))}
			${options('severity','Severidad',unique('severity'))}${options('action','Acción',unique('action'))}
			<select data-filter="hours" aria-label="Periodo">${['1','6','12','24'].map(h=>`<option value="${h}"${f.hours===h?' selected':''}>${h==='1'?'Última hora':'Últimas '+h+' h'}</option>`).join('')}</select>
			<button type="button" data-sec="clear" title="Limpiar filtros">Limpiar</button></div>`;
		const counts={blocked:0,detected:0,anomaly:0,waf:0}, rows=[], devices=new Map();
		const q=(f.q||'').trim().toLowerCase(), cutoff=this.#board.now-Number(f.hours)*3600;
		let available=0;
		for (const b of all) {
			if (!hosts.has(b.id)) continue;
			available+=b.times.length;
			if (['id','country','severity','action'].some(k=>f[k]&&b[k]!==f[k])) continue;
			const host=hosts.get(b.id);
			if (q && ![b.attack,b.src,b.dst,b.site,host,b.extra?.hostname].join(' ').toLowerCase().includes(q)) continue;
			const times=b.times.filter(ts=>ts>cutoff&&ts<=this.#board.now), n=times.length;
			if (!n) continue;
			const tab=b.kind==='ips'?(b.action==='detected'?'detected':'blocked'):b.kind;
			counts[tab]+=n;
			const device=devices.get(b.id)||{id:b.id,host,site:b.site,blocked:0,detected:0,anomaly:0,waf:0,n:0};
			device[tab]+=n;
			device.n+=n;
			devices.set(b.id,device);
			if (this.#tab===tab||this.#tab==='devices') rows.push({...b,host,times,n,ts:times.at(-1)});
		}
		rows.sort((a,b)=>b.ts-a.ts);
		this.#threatRows=rows;
		counts.devices=devices.size;
		const labels={blocked:'IPS bloqueados',detected:'IPS detectados',anomaly:'Anomalías',waf:'WAF',devices:'Por FortiGate'};
		const tabs=`<div class="zx-tabs">${Object.entries(labels).map(([k,v])=>`<button type="button" data-sec="${k}" aria-pressed="${k===this.#tab}">${v} <b>${num(counts[k])}</b></button>`).join('')}</div>`;
		const total=t.ips+t.waf+t.anomaly;
		const partial=t.partial||available<total;
		const stamp=ts=>new Date(ts*1000).toLocaleString('es-DO',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
		const foot=`<div class="zx-foot"><span>${this.#tab==='devices'?devices.size+' equipos':rows.length+' grupos'} · ${partial?'Cobertura parcial':'Detalle disponible'} · ${num(available)} de ${num(total)} eventos en 24 h</span><span>${t.mapped}/${hosts.size} equipos asociados</span></div>`;
		const key=r=>JSON.stringify([r.id,r.kind,r.attack,r.src,r.country,r.dst,r.action,r.severity,r.extra]);
		const hit=this.#hit && rows.find(r=>key(r)===this.#hit);
		if (hit) {
			const fields={'FortiGate':hit.host,'Localidad':hit.site,'Ataque':hit.attack,'Acción':hit.action,
				'Severidad':sev[hit.severity]||hit.severity,'IP origen':hit.src,'País':hit.country,'IP destino':hit.dst,
				'Primera detección':stamp(hit.times[0]),'Última detección':stamp(hit.ts),'Eventos':num(hit.n)};
			for (const [k,label] of Object.entries({signature:'ID de firma',proto:'Protocolo',dstport:'Puerto destino',
				policyid:'Política',profile:'Perfil',threshold:'Umbral',rate:'Tasa',httpmethod:'Método HTTP',hostname:'Dominio',path:'Ruta'})) {
				if (hit.extra?.[k]) fields[label]=hit.extra[k];
			}
			return head+tabs+`<button class="zx-back" type="button" data-sec="back">‹ Volver a registros</button><div class="zx-details">${Object.entries(fields).map(([k,v])=>`<div>${k}<b>${esc(v||'—')}</b></div>`).join('')}</div>`+foot;
		}
		this.#hit=null;
		const prefix=head+tabs+filters;
		if (!rows.length) return prefix+`<div class="zw-empty">${!t.signals?'Actualice el recolector a 1.7.0.':!t.mapped?'Sin equipos asociados por serie.':'Sin registros disponibles para esta selección.'}</div>`+foot;
		if (this.#stats) return prefix+this.#analytics(rows)+foot;
		const fleet=this.#tab==='devices';
		const headings=fleet?['FortiGate','Localidad','Bloqueos IPS','Solo detección','Anomalías','WAF','Eventos']:
			['Hora','FortiGate',this.#tab==='waf'?'Firma WAF':this.#tab==='anomaly'?'Anomalía':'Ataque IPS','IP origen','País','IP destino','Severidad','Acción','Eventos'];
		const cell=v=>`<span title="${esc(v)}">${esc(v||'—')}</span>`;
		const body=fleet?[...devices.values()].sort((a,b)=>b.n-a.n).map(h=>
			`<button type="button" class="zx-row" data-open="device-${esc(h.id)}">${cell(h.host)}${cell(h.site)}${[h.blocked,h.detected,h.anomaly,h.waf,h.n].map(v=>cell(num(v))).join('')}</button>`):
			rows.map((r,i)=>`<button type="button" class="zx-row" data-hit="${i}">
			<span title="${esc(stamp(r.ts))}">${this.#time(r.ts,true)}</span>${[r.host,r.attack,r.src,r.country,r.dst,sev[r.severity]||r.severity].map(cell).join('')}
			<span><b class="${r.action==='detected'?'zx-detect':'zx-block'}">${esc(r.action)}</b></span><span>${num(r.n)}</span></button>`);
		return prefix+`<div class="zx-table${fleet?' zx-devices':''}"><div class="zx-columns">${headings.map(cell).join('')}</div>
			<div class="zx-scroll" tabindex="0" aria-label="${labels[this.#tab]}">${body.join('')}</div></div>`+foot;
	}

	#analytics(rows) {
		const esc=v=>this.#esc(v), num=v=>this.#num(v);
		const sum=fn=>rows.reduce((n,r)=>n+(fn(r)?r.n:0),0);
		const distinct=k=>new Set(rows.map(r=>r[k]).filter(Boolean)).size;
		const values={'Eventos':sum(()=>true),'Bloqueados':sum(r=>r.action!=='detected'),'Detectados':sum(r=>r.action==='detected'),
			'Críticos':sum(r=>r.severity==='critical'),'IP origen':distinct('src'),'Países':distinct('country'),'FortiGate':distinct('id')};
		const metrics=Object.entries(values).map(([k,v])=>`<span>${k} <b>${num(v)}</b></span>`).join('');
		const rank=(k,label)=>{
			const totals=new Map();
			for (const r of rows) {
				const name=r[k]||(k==='site'?r.host:'');
				if (name) totals.set(name,(totals.get(name)||0)+r.n);
			}
			const groups=[...totals].sort((a,b)=>b[1]-a[1]).slice(0,5);
			return `<div><b>${label}</b>${groups.map(([v,n])=>`<div class="zx-bar" style="--w:${100*n/groups[0][1]}%"><span title="${esc(v)}">${esc(v)}</span><b>${num(n)}</b></div>`).join('')||'<p>Sin datos</p>'}</div>`;
		};
		const bins=Array(Number(this.#filters.hours)).fill(0);
		for (const r of rows) for (const ts of r.times) bins[bins.length-1-Math.floor((this.#board.now-ts)/3600)]++;
		const chart=bins.map((n,i)=>`<i title="${this.#time(this.#board.now-3600*(bins.length-i))} · ${n}" style="height:${100*n/Math.max(1,...bins)}%"></i>`).join('');
		return `<div class="zx-metrics">${metrics}</div><div class="zx-ranks">${rank('attack','Ataques')+rank('src','IP de origen')+rank('country','Países')+rank('site','Localidades')+rank('dst','Destinos')}
			<div><b>Eventos por hora</b><div class="zx-bars">${chart}</div><small>${this.#time(this.#board.now-3600*bins.length)} – ${this.#time(this.#board.now)} · Máx. ${num(Math.max(...bins))}</small></div></div>`;
	}


	#render() {
		const d=this.#board;
		const fresh=d.hosts.filter(h=>h.fresh).length;
		this.#root.innerHTML=`<div class="zw-board${this.#expanded?' zw-wide':''}">
			<div class="zw-top"><span class="zw-brand">${this.#icon('brand')} ZabbixFGT</span><h2>Centro de operaciones</h2><span class="zw-tag">SOC + NOC</span>
			<span class="zw-count">${d.hosts.length} FortiGate</span><time class="zw-clock"></time></div>
			<div class="zw-kpis">${this.#totals()}</div>
			<div class="zw-panes">${this.#chart()}${this.#problems()}${this.#fleet()}</div>
			${this.#expanded?`<section class="zw-explorer">${this.#explorer()}</section>`:this.#threats()}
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

	#selectIp(button,message) {
		const range=document.createRange();
		range.selectNodeContents(button.closest('.zw-unit').querySelector('.zw-address'));
		const selection=window.getSelection();
		selection.removeAllRanges();
		selection.addRange(range);
		message.textContent='IP seleccionada · Pulsa Ctrl+C para copiar';
	}

	#lookup(controls='') {
		return `<div class="zw-lookup">
				<input type="search" data-fleet-q aria-label="Buscar FortiGate" placeholder="${this.#selected==='wan'?'Equipo, IP WAN, localidad, interfaz o comentario':'Buscar por nombre, IP, localidad o número'}" value="${this.#esc(this.#fleetQuery)}">
				${controls}
				<div class="zw-result" role="status"></div></div>`;
	}

	#filterFleet() {
		const root=this.#root.querySelector('.zw-lookup');
		const list=root.nextElementSibling;
		const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[_-]+/g,' ');
		const query=norm(this.#fleetQuery.trim());
		const labels={crit:'Crítico',warn:'Aviso',unknown:'Sin datos',ok:'Normal'};
		const rank={crit:0,warn:1,unknown:2,ok:3};
		const hosts=this.#board.hosts;
		const matches=hosts.map((h,i)=>({h,n:String(i+1).padStart(2,'0')})).filter(({h,n})=>{
			if (this.#fleetStatus!=='all' && h.level!==this.#fleetStatus) return false;
			if (/^#?\d+$/.test(query)) return Number(n)===Number(query.replace('#',''));
			if (this.#selected==='wan' && h.wan.links?.some(l=>[l.label,l.ip,l.note].some(v=>norm(v).includes(query)))) return true;
			return [h.name,h.technical,h.site,h.city,h.ip,h.dns].some(v=>norm(v).includes(query));
		}).sort((a,b)=>rank[a.h.level]-rank[b.h.level]);
		if (this.#selected==='wan' || this.#selected==='vpn') {
			const ids=new Set(matches.map(({h})=>String(h.id)));
			const groups=list.querySelectorAll('.zw-group');
			let shown=0;
			for (const group of groups) {
				group.hidden=!ids.has(group.firstElementChild.dataset.group);
				if (!group.hidden) shown++;
			}
			root.querySelector('.zw-result').textContent=shown
				? shown+' de '+groups.length+' equipos · Selecciona un equipo para ver sus '+(this.#selected==='wan'?'enlaces WAN':'VPN')
				: groups.length?'Sin coincidencias · Prueba otro nombre, IP o localidad':'';
			list.scrollTop=0;
			return;
		}
		root.querySelectorAll('[data-level]').forEach(b=>b.setAttribute('aria-pressed',String(this.#fleetStatus===b.dataset.level)));
		root.querySelector('.zw-result').textContent=matches.length
			? matches.length+' de '+hosts.length+' equipos':'Sin coincidencias · Cambia la búsqueda o el estado';
		list.innerHTML=matches.map(({h,n})=>{
			const name=this.#esc(h.name)+(h.maintenance?' · Mantenimiento':'');
			const address=this.#esc(h.ip||(h.dns?'DNS · '+h.dns:'Sin IP SNMP'));
			const wan=h.wan.total?h.wan.up+' / '+h.wan.total:'—';
			return `<div class="zw-unit zw-${h.level}">
				<button type="button" class="zw-unit-main" data-open="device-${this.#esc(h.id)}" title="${name} · ${address}">
					<b>${n}</b><span>${name}<span class="zw-address">${address}</span></span>
					<small>WAN ${wan}</small><strong>${labels[h.level]} ›</strong></button>
				${h.ip?`<button type="button" data-copy-ip="${address}" aria-label="Copiar IP de ${name}" title="Copiar IP">⧉</button>`:''}
			</div>`;
		}).join('');
		list.scrollTop=0;
	}

	#detail(focus) {
		const d=this.#board, [kind,id]=this.#selected.split('-');
		const esc=x=>this.#esc(x);
		let title, content, compact=false, summary='', listLabel='Lista de alertas';
		if (kind==='fleet') {
			compact=true;
			listLabel='Lista de equipos';
			title='Estado de '+d.hosts.length+' FortiGate';
			const levels={all:'Todos',ok:'Normales',warn:'Avisos',crit:'Críticos',unknown:'Sin datos'};
			const buttons=Object.entries(levels).map(([key,label])=>{
				const n=d.hosts.filter(h=>key==='all'||h.level===key).length;
				return `<button type="button" data-level="${key}" class="zw-${key}">${label} · ${n}</button>`;
			}).join('');
			summary=this.#lookup(`<div class="zw-levels">${buttons}</div>`);
			content=' ';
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
		else if (kind==='ips') {
			title=d.ips.resetAt?'IPS · Desde '+new Date(d.ips.resetAt*1000).toLocaleString('es-DO'):'IPS · Últimas 24 h';
			content=d.ips.actions?`Registros Syslog o FortiAnalyzer. Equipos con fuente configurada · ${d.ips.sources}/${d.hosts.length}. Solo cuentan como bloqueos las acciones explícitas.${d.ips.limited?' Muestra limitada o registros inválidos.':''}`:
				`Tasas SNMP integradas durante los intervalos observados. Cobertura de bloqueos · ${Math.round(100*d.ips.coverage)} %. El detalle de ataques se consulta en Amenazas de seguridad con registros de FortiAnalyzer.`;
		}
		else if (kind==='wan' || kind==='vpn') {
			compact=true;
			const vpn=kind==='vpn';
			listLabel=vpn?'VPN por equipo y fase 1':'Enlaces WAN por equipo';
			const states={down:['DOWN','crit',0],pending:['Sin confirmar','warn',1],partial:['Parcial','warn',2],up:['UP','ok',3]};
			const groups=d.hosts.filter(h=>h[kind].links?.length).map(h=>{
				const links=[...h[kind].links].sort((a,b)=>states[a.status][2]-states[b.status][2]);
				return {h,links,rank:states[links[0].status][2]};
			}).sort((a,b)=>a.rank-b.rank);
			if (!groups.some(({h})=>String(h.id)===this.#linkGroup)) this.#linkGroup=null;
			title=(vpn?'VPN por fase 1':'Enlaces WAN')+' · '+groups.length+' FortiGate';
			summary=this.#lookup();
			content=groups.map(({h,links})=>{
				const v=h[kind], open=String(h.id)===this.#linkGroup;
				const note=[v.down.length && v.down.length+' DOWN',v.pending && v.pending+' sin confirmar',
					v.partial && v.partial+(v.partial===1?' parcial':' parciales')].filter(Boolean).join(' · ')||'Operativo';
				const color=states[links[0].status][1];
				const address=h.ip||(h.dns?'DNS · '+h.dns:'Sin IP SNMP');
				const info=[note,address,h.site||h.city].filter(Boolean).join(' · ');
				const rows=links.map(({label,status,ip,note})=>{
					const [text,tone]=states[status];
					if (!vpn) {
						const address=ip?'Última IPv4 WAN · '+ip:'IPv4 WAN sin lectura';
						return `<button type="button" class="zw-link zw-${tone}" data-open="device-${esc(h.id)}" title="${esc([label,address,note].filter(Boolean).join(' · '))}">
							<span><b>${esc(label)}</b><small>${esc(address)}</small>${note?`<small>Comentario · ${esc(note)}</small>`:''}</span><strong>${text} ›</strong></button>`;
					}
					return `<button type="button" class="zw-link zw-${tone}" data-open="device-${esc(h.id)}" title="${esc(label)}">
						<span>${esc(label)}</span><strong>${text} ›</strong></button>`;
				}).join('');
				return `<div class="zw-group"><button type="button" class="zw-link zw-${color}" data-group="${esc(h.id)}"
					aria-expanded="${open}" title="${esc(h.name+' · '+info)}"><span><b>${esc(h.name)}</b><small>${esc(info)}</small></span>
					<strong>${v.up} / ${v.total}</strong></button><div class="zw-children">${rows}</div></div>`;
			}).join('')||`<div class="zw-link-note">${vpn?'Sin VPN asociadas a fase 1.':'Sin enlaces disponibles.'}</div>`;
		}
		else return;
		this.#root.querySelector('.zw-overlay')?.remove();
		const overlay=document.createElement('div');
		overlay.className='zw-overlay';
		overlay.innerHTML=`<div class="zw-dialog${kind==='wan'||kind==='vpn'?' zw-alerts zw-link-list zw-'+kind+'-list':compact?' zw-alerts':''}" role="dialog" aria-label="Detalle"><div class="zw-head"><h3 title="${title}">${title}</h3><button type="button" data-close>Cerrar ×</button></div>${summary}<div class="zw-scroll"${compact&&content?` tabindex="0" aria-label="${listLabel}"`:''}>${content}</div></div>`;
		this.#root.appendChild(overlay);
		if (overlay.querySelector('[data-fleet-q]')) {
			this.#filterFleet();
			if (focus || !this.#focus?.isConnected) overlay.querySelector('[data-fleet-q]').focus({preventScroll:true});
			return;
		}
		if (focus || !this.#focus?.isConnected) overlay.querySelector('[data-close]').focus({preventScroll:true});
	}
}
