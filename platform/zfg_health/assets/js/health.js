class WidgetZfgHealth extends CWidget {
 day=false;
 expanded=false;
 onActivate(){
  super.onActivate();
  clearInterval(this.ticker);
  this.ticker=setInterval(()=>{
   if(this.root && Date.now()-this.stamp>Math.max(180000,2000*this.getRfRate()+10000)){
    this.root.innerHTML='<div class="empty">Vista caducada · Compruebe la conexión con Zabbix.</div>';
   }
  },5000);
 }
 onDeactivate(){clearInterval(this.ticker);super.onDeactivate()}
 onDestroy(){clearInterval(this.ticker);super.onDestroy()}
 setContents(response){
  super.setContents(response);
  this.root=this._body.querySelector('.zfg-health');
  this.stamp=Date.now();
  this.data=response.health;
  if(this.root)this.render();
 }
 render(){
  const r=this.root,d=this.data;
  if(!d?.local){
   r.innerHTML='<div class="empty"></div>';
   r.firstChild.textContent=d?.error||'Sin datos';
   return;
  }
  const {local:l,metrics:m,problems:p,series:s,delivery:a,now}=d;
  const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const fmt=(v,u='',n=1)=>Number.isFinite(v)?v.toLocaleString('es-ES',{maximumFractionDigits:n})+u:'—';
  const gib=v=>fmt(v/1073741824,' GiB');
  const ago=v=>!v?'—':now-v<60?'Hace < 1 min':now-v<3600?'Hace '+Math.floor((now-v)/60)+' min':'Hace '+Math.floor((now-v)/3600)+' h';
  const row=(title,v)=>'<p>'+title+'<b>'+v+'</b></p>';
  const clock=v=>new Date(v*1000).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'});
  const ok=v=>v?'<em>Activos</em>':'<span class="off">Revisar</span>';
  const missing=['snmp','pre','cache','queue','count','rate','unsupported'].filter(k=>m[k]==null);
  if(!l.capacityTime)missing.push('capacidad');
  const severity=Number(p[0]?.severity||0);
  const tone=severity>=4||l.disk>=90||!l.mount||!l.services?'bad':p.length||missing.length||!l.timers||l.disk>=80?'warn':'';
  const blue='#63bfff',green='#53eac2';
  function graph(fields,n,large=false){
   const w=large?700:250,h=large?180:68,x=large?43:2,y=large?153:66,end=large?676:248;
   let content='';
   if(large)for(let i=0;i<5;i++){
    const v=y-i*35,t=x+i*(end-x)/4;
    content+='<path stroke="#335064" d="M43 '+v+'H676"/><g fill="#b5cce0" font-size="12"><text x="0" y="'+(v+3)+'">'+i*25+'%</text><text text-anchor="middle" x="'+t+'" y="176">'+clock(now-(4-i)*n*15)+'</text></g>';
   }
   let any=false;
   for(const [key,color] of fields){
    const entries=Object.entries(s[key]||{}).filter(([k,v])=>+k<=n&&Number.isFinite(v)).sort((a,b)=>a[0]-b[0]);
    if(!entries.length)continue;
    any=true;
    const top=large?100:Math.max(1,...entries.map(e=>e[1]))*1.12;
    let last=-10,path='';
    for(const [k,v] of entries){
     const px=end-(end-x)*k/n,py=y-(large?140:63)*v/top;
     path+=(k-last>1?'M':'L')+px.toFixed(1)+','+py.toFixed(1);
     if(!large||k-last>1)content+='<circle cx="'+px+'" cy="'+py+'" r="1.6" fill="'+color+'"/>';
     last=+k;
    }
    content+='<path d="'+path+'" stroke="'+color+'" stroke-width="2" vector-effect="non-scaling-stroke" fill="none"/>';
   }
   if(!any)content+='<text x="50%" y="50%" text-anchor="middle" fill="#aac2d9" font-size="14">Sin histórico</text>';
   return '<svg class="'+(large?'graph':'mini')+'" viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none">'+content+'</svg>';
  }
  const kpi=(name,v,detail,key,c)=>'<article class="kpi '+(key==='disk'?'disk':'')+'">'+name+'<strong>'+v+'</strong><small>'+detail+'</small>'+graph([[key,c]],60)+'</article>';
  function bar(label,key){
   const v=l[key],total=l[key+'Total'],free=l[key+'Free'];
   return '<div class="row">'+label+'<b class="push">'+fmt(v,' %',3)+' · '+gib(total)+'</b></div><div class="track" title="'+gib(free)+' libres"><div style="width:'+Math.max(0,Math.min(100,Number(v)||0))+'%;background:'+(v>=90?'#ff737c':v>=(key==='faz'?70:80)?'#ffc761':green)+'"></div></div>';
  }
  const team=a?(['Pendiente','Aceptado','Fallido','Nuevo'][a.status]||'—')+' · '+ago(a.clock):'Sin registro visible';
  const msg=p.length?'<details '+(this.expanded?'open':'')+'><summary>'+esc(p[0].name)+'</summary>'+p.map(e=>row(esc(e.name),ago(e.clock))).join('')+'</details>':
    (missing.length?'Sin lectura · '+missing.join(', '):tone?'Revisar servicios o capacidad':'Sin problemas activos');
  const html='<main><header><b><em>◆</em> ZabbixFGT</b><h1>Salud de Zabbix</h1><small class="push">ZFG-PLATFORM · '+ago(l.ts)+'</small><b>'+clock(now)+'</b></header>'+
   '<article class="incident"><b class="status">● '+(p.length?p.length+' problema(s)':tone?'Revisar plataforma':'Plataforma operativa')+'</b>'+msg+'</article>'+
   '<div class="grid">'+kpi('Uso de CPU',fmt(l.cpu,' %'),fmt(l.cores)+' vCPU · carga '+fmt(l.load,'',2),'cpu',blue)+
   kpi('Memoria en uso',fmt(l.ram,' %'),gib(l.ramTotal)+' instalados','ram',green)+
   kpi('Disco raíz /',fmt(l.disk,' %'),gib(l.diskFree)+' libres','disk',green)+
   kpi('Valores procesados',fmt(m.rate,' /s'),fmt(m.count)+' ítems','rate',blue)+'</div>'+
   '<div class="grid two"><article><div class="row"><h2>Rendimiento del servidor</h2><span class="push blue">● CPU</span><em>● RAM</em>'+
   '<button type="button" aria-pressed="'+!this.day+'">1 h</button><button type="button" aria-pressed="'+this.day+'">24 h</button></div>'+
   graph([['ram',green],['cpu',blue]],this.day?1440:60,true)+'</article>'+
   '<article class="storage"><h2>Almacenamiento · uso y capacidad</h2>'+bar('Raíz /','disk')+bar('Usuarios /home','home')+
   (l.mount?bar('Logs FortiAnalyzer','faz'):'<p class="off">Volumen FortiAnalyzer sin montar</p>')+'<small>Raíz · aviso al 80 % y crítico al 90 %</small></article></div>'+
   '<div class="grid three"><article><h2>MariaDB · Base de Zabbix</h2><div class="row"><strong>'+gib(l.db)+'</strong><span class="push blue">'+fmt(l.growth,' MiB/día')+'</span></div>'+
   graph([['db',blue]],14)+'<small>Espacio ocupado · 14 días</small>'+row('Housekeeper',ago(l.hk))+row('Raíz al 80 %',l.disk>=80?'Superado':l.eta>0?fmt(l.eta,' días'):esc(l.projection||'Sin cálculo'))+'</article>'+
   '<article><h2>Procesamiento de Zabbix</h2>'+row('Sondeo SNMP ocupado',fmt(m.snmp,' %'))+row('Gestor de preprocesamiento',fmt(m.pre,' %'))+row('Caché de valores usada',fmt(m.cache,' %'))+row('Cola superior a 1 min',fmt(m.queue))+row('Ítems no soportados',fmt(m.unsupported))+'</article>'+
   '<article><h2>Servicios e integraciones</h2>'+row('Servicios principales',ok(l.services))+row('Temporizadores',ok(l.timers))+row('Log filtrado · escritura',ago(l.logTime))+row('Capacidad diaria',ago(l.capacityTime))+row('Teams',team)+'</article></div>'+
   '<footer>'+esc([...(l.servicesOff||[]),...(l.timersOff||[])].join(', ')||'ZabbixFGT · Platform Health 1.0.0')+'<span class="push">Crecimiento de / · '+fmt(l.rootGrowth,' MiB/día')+'</span></footer></main>';
  r.innerHTML='<div class="surface '+tone+'">'+html+'</div>';
  r.querySelectorAll('button').forEach((btn,i)=>btn.onclick=()=>{this.day=!!i;this.render()});
  const details=r.querySelector('details');
  if(details)details.ontoggle=()=>this.expanded=details.open;
 }
}
