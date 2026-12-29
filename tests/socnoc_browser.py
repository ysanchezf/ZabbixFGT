"""Check the TV layout and drill-downs with simulated, local data."""
from pathlib import Path
import shutil
from playwright.sync_api import sync_playwright

assets = Path(__file__).resolve().parents[1]/'wallboard/zabbixfgt_socnoc/assets'
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium'), headless=True, ignore_default_args=['--hide-scrollbars'])
    page = browser.new_page(viewport={'width':1920,'height':1080})
    errors = []
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:errors.append('network'))
    page.set_content('<body style="width:100vw;height:100vh;margin:0"><div class="zwn"></div></body>')
    page.add_style_tag(path=assets/'css/socnoc.css')
    page.add_script_tag(content="""class CWidget {
        setContents() {}
        onActivate() {}
        onDeactivate() {}
        onDestroy() {}
        getUniqueId() {return 'W1'}
        getRfRate() {return 30}
        save() {return {type:'zabbixfgt_socnoc'}}
    }""")
    page.add_script_tag(path=assets/'js/socnoc.js')
    page.evaluate("""() => {
        window.w=new WidgetZabbixFgtSocNoc();
        w._body=document.body;
        if(w.save!==CWidget.prototype.save) throw new Error('Native dashboard save overridden');
        w.onActivate();
        const now=Math.floor(Date.now()/1000);
        const hosts=Array.from({length:50},(_,i)=>({
            id:String(i+1), name:i?'FGT-'+i:'FGT <img src=x>', fresh:true, clock:now,
            ip:'192.0.2.'+(i+1),site:i===40?'Elías_Piña':i===2?'San_José':'',city:i===4?'La Vega':'',cpu:4, ram:32, ha:'Individual · HA no aplica', notes:[],
            level:i===0?'crit':[23,36].includes(i)?'warn':'ok',
            wan:{total:2,up:i?2:1,down:i?[]:['wan1'],pending:0,links:[{label:'wan1',ip:i?'':'203.0.113.25 (29/12/2026 12:00 RD)',note:i?'':'Fibra <img src=x>',status:i?'up':'down'},{label:'wan2',status:'up'}]},
            vpn:{total:13,up:i===23?12:13,down:i===23?['Central']:[],pending:0,unmapped:0,partial:0}
        }));
        window.data={now,hosts, issues:[1,24,37].map((n,i)=>({
            id:String(n),trigger:'234',time:now-360,ack:i===2,severity:i?2:4,hosts:[String(n)],name:'Alarma <img src=x>'
        })),ips:{actions:true,blocked:568,sources:50},
        lines:{in:Array(60).fill(5.21e9),out:Array(60).fill(1.75e9)}};
        w.setContents({socnoc:data});
    }""")
    for width,height in [(1920,1040),(1366,746),(1280,720)]:
        page.set_viewport_size({'width':width,'height':height})
        assert page.locator('.zw-cell').count()==50
        assert page.locator('.zw-cell.zw-ok').count()==47
        assert page.locator('.zw-cell.zw-warn').count()==2
        assert page.locator('.zw-ack').inner_text()=='2 sin reconocer'
        assert page.locator('.zw-kpi strong').all_inner_texts()==['3','99 / 100','649 / 650','568']
        assert not page.locator('.zw-ips,.zw-ring').count()
        assert page.locator('.zw-fleet').evaluate("el=>el.offsetWidth===el.parentElement.clientWidth")
        assert '1 h' in page.locator('.zw-chart h3').inner_text()
        assert page.locator('.zw-area path').count()==4
        overflow=page.evaluate("""() => [...document.querySelectorAll('.zwn,.zw-box,.zw-cell,.zw-board,.zw-kpi strong,.zw-bottom')]
            .filter(e=>e.scrollWidth>e.clientWidth+1 || e.scrollHeight>e.clientHeight+1).map(e=>e.className)""")
        assert not overflow,overflow
    assert 'Colector sin datos' in page.locator('.zw-threats').inner_text()
    page.evaluate("""() => {
        data.threats={mapped:50,ips:84,blocked:62,detected:19,reset:3,other:0,anomaly:14,waf:7,
          critical:4,sites:8,countries:5,partial:true,time:data.now,
          rows:data.hosts.slice(0,8).map(h=>({id:h.id,site:'<img src=x>',last:data.now-123,ips:10,anomaly:1,waf:1,critical:0}))};
        w.setContents({socnoc:data});
    }""")
    assert page.locator('.zw-threats strong').all_inner_texts()==['62','19','14','7','4','5','8']
    assert page.locator('.zw-threats').evaluate('(e)=>e.scrollHeight<=e.clientHeight+1')
    if '--preview' in __import__('sys').argv:
        page.evaluate("""() => {
            const demo=structuredClone(data);
            demo.hosts[0].name="FGT-Centro";
            demo.issues.forEach((p,i)=>p.name=["WAN1 caída","Actividad IPS elevada","VPN central caída"][i]);
            demo.lines.in=demo.lines.in.map((v,i)=>v*(.77+.10*Math.sin(i/3)+.09*Math.cos(i*2.7)));
            demo.lines.out=demo.lines.out.map((v,i)=>v*(.8+.12*Math.cos(i/3)+.12*Math.sin(i*1.2)));
            Object.assign(demo.threats,{ips:685,blocked:568,detected:117,reset:0});
            w.setContents({socnoc:demo});
        }""")
        page.screenshot(path='docs/socnoc-1.6.1.png')
        page.evaluate("w.setContents({socnoc:data})")
    page.evaluate("""() => {
        data.threats.signals=Array.from({length:12},(_,i)=>({id:String(i+2),
            times:Array.from({length:12-i},(_,n)=>data.now-160*i-12+n),kind:'anomaly',severity:i%2?'high':'low',
            attack:['TCP SYN Flood','UDP Flood','IP Sweep','ICMP Flood','TCP Port Scan','UDP Flood'][i%6],
            src:'192.0.2.'+(15+i),country:['Brasil','México','España','Canadá','Chile','Perú'][i%6],dst:'10.0.'+i+'.20',
            action:['dropped','blocked','detected'][i%3],extra:{threshold:'100',rate:'245'}}));
        for(const [kind,action] of [['ips','dropped'],['ips','detected'],['waf','deny']])
            data.threats.signals.push({...data.threats.signals[0],id:'1',kind,action,
                attack:'<img src=x>',times:[data.now-4000,data.now-20],extra:{path:'/demo'}});
        Object.assign(data.threats,{ips:4,blocked:2,detected:2,anomaly:78,waf:2});
        w.setContents({socnoc:data});
    }""")
    page.locator('.zw-threats').click()
    assert page.locator('.zx-tabs button').count()==5 and not page.locator('.zw-overlay,img').count()
    assert 'dropped' in page.locator('.zx-row').first.inner_text()
    page.locator('[data-sec=detected]').click()
    assert 'detected' in page.locator('.zx-row').first.inner_text()
    page.locator('[data-sec=waf]').click()
    page.locator('.zx-row').first.click()
    assert '/demo' in page.locator('.zx-details').inner_text() and not page.locator('img').count()
    page.locator('[data-sec=back]').click()
    page.locator('[data-filter=hours]').select_option('1')
    assert page.locator('.zx-row span').last.inner_text()=='1'
    page.locator('[data-sec=clear]').click()
    page.locator('[data-sec=anomaly]').click()
    for width,height in [(1920,1080),(1366,746),(1280,720)]:
        page.set_viewport_size({'width':width,'height':height})
        assert page.locator('.zx-scroll').evaluate("e=>Math.abs(e.clientHeight-6*e.firstElementChild.getBoundingClientRect().height)<2")
        assert page.locator('.zw-explorer').evaluate("e=>e.clientHeight>=e.scrollHeight-1")
    if '--security-preview' in __import__('sys').argv:
        page.evaluate("""() => {
            const demo=structuredClone(data);
            demo.hosts[0].name='FGT-Centro';
            demo.issues.forEach((p,i)=>p.name=['WAN1 caída','Actividad IPS elevada','VPN central caída'][i]);
            demo.lines.in=demo.lines.in.map((v,i)=>v*(.77+.10*Math.sin(i/3)+.09*Math.cos(i*2.7)));
            demo.lines.out=demo.lines.out.map((v,i)=>v*(.8+.12*Math.cos(i/3)+.12*Math.sin(i*1.2)));
            demo.ips.blocked=2;
            w.setContents({socnoc:demo});
        }""")
        page.screenshot(path='docs/security-1.7.png')
        page.evaluate("w.setContents({socnoc:data})")
    page.locator('[data-filter=q]').fill('192.0.2.15')
    assert page.locator('.zx-row').count()==1
    page.evaluate('w.setContents({socnoc:data})')
    assert page.locator('.zx-row').count()==1
    page.locator('[data-sec=clear]').click()
    for k,v in [('action','blocked'),('severity','high'),('country','México'),('id','3')]:
        page.locator('[data-filter='+k+']').select_option(v)
    assert page.locator('.zx-row').count()==1
    page.locator('[data-sec=clear]').click()
    page.locator('[data-sec=stats]').click()
    assert page.locator('.zx-bars i').count()==24 and page.locator('.zx-ranks>div').count()==6
    page.locator('[data-sec=devices]').click()
    assert page.locator('.zx-row').count()==13
    page.keyboard.press('Escape')
    assert page.locator('.zw-threats').count()==1

    # Both entry points share a six-row list, including grouped originals.
    page.evaluate("""() => {
        window.baseIssues=data.issues;
        const rows=Array.from({length:20},(_,i)=>({...data.issues[0],id:String(100+i),
            name:'SD-WAN · Sonda de conectividad '+(i+1)+' · '+('Enlace principal '.repeat(9))}));
        data.issues=rows.map((e,i)=>i?e:{...e,name:'Disponibilidad WAN (20)',children:rows});
        w.setContents({socnoc:data});
    }""")
    def check_list():
        box=page.locator('.zw-alerts .zw-scroll')
        assert box.evaluate("""el=>Math.abs(el.getBoundingClientRect().height-
            (el.querySelector(".zw-unit")?5:6)*el.firstElementChild.getBoundingClientRect().height)<1 &&
            el.scrollHeight>el.clientHeight && el.clientWidth===el.scrollWidth""")
        box.evaluate('el=>{el.scrollTop=el.scrollHeight}')
        assert box.evaluate('el=>el.lastElementChild.getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom+1')
        page.evaluate('w.setContents({socnoc:data})')
        assert box.evaluate('el=>el.scrollTop>0')
        page.keyboard.press('Escape')
    for width,height in [(1920,1040),(1366,746),(1280,720)]:
        page.set_viewport_size({'width':width,'height':height})
        for selector in ['.zw-ack','.zw-kpi[data-open="issues"]','.zw-more','.zw-problems .zw-event','.zw-fleet-open','.zw-cell']:
            page.locator(selector).first.click()
            check_list()
    page.locator('.zw-fleet-open').click()
    assert page.locator('.zw-unit').count()==50
    assert page.locator('.zw-unit b').first.inner_text()=='01'
    q=page.locator('[data-fleet-q]')
    q.fill('192.0.2.41')
    assert page.locator('.zw-address').all_inner_texts()==['192.0.2.41']
    page.evaluate('w.setContents({socnoc:data})')
    assert q.input_value()=='192.0.2.41' and q.evaluate('e=>e===document.activeElement')
    q.fill('elias pina')
    assert page.locator('.zw-unit b').all_inner_texts()==['41']
    q.fill('29')
    assert page.locator('.zw-unit b').all_inner_texts()==['29']
    page.locator('[data-level="warn"]').click()
    assert 'Sin coincidencias' in page.locator('.zw-result').inner_text()
    q.fill('')
    page.evaluate('w.setContents({socnoc:data})')
    assert page.locator('.zw-unit b').all_inner_texts()==['24','37']
    page.locator('[data-level="all"]').click()
    q.fill('fgt-40')
    page.locator('[data-copy-ip]').click()
    assert 'Ctrl+C' in page.locator('.zw-result').inner_text()
    page.locator('.zw-unit-main').click()
    assert page.locator('.zw-dialog h3').inner_text()=='FGT-40'
    assert page.locator('.zw-fields>div').count()==6
    assert page.locator('.zw-dialog .zw-scroll').evaluate('el=>el.clientHeight===0')
    page.keyboard.press('Escape')
    page.evaluate('data.issues=window.baseIssues; w.setContents({socnoc:data})')
    page.locator('.zw-ack').click()
    assert page.locator('.zw-alerts .zw-scroll').evaluate('el=>el.scrollHeight===el.clientHeight')
    page.keyboard.press('Escape')
    page.evaluate('window.original=data.issues; data.issues=[]; w.setContents({socnoc:data})')
    assert 'wan1' in page.locator('.zw-outage').inner_text()
    page.evaluate("data.issues=[{id:'wan1x0',hosts:['1'],name:'WAN caída',observed:true,ack:null,severity:4,time:0}];w.setContents({socnoc:data})")
    assert page.locator('.zw-kpi strong').first.inner_text()=='1'
    assert '1 crítico' in page.locator('.zw-kpi').first.inner_text()
    assert page.locator('.zw-ack').inner_text()=='Ver todos'
    page.locator('.zw-ack').click()
    assert 'Lectura WAN' in page.locator('.zw-dialog').inner_text()
    page.keyboard.press('Escape')
    assert 'Sin eventos abiertos en Zabbix' in page.locator('.zw-problems').inner_text()
    page.locator('.zw-outage').click()
    assert '1 DOWN' in page.locator('.zw-dialog [data-group]').first.inner_text()
    page.locator('.zw-dialog [data-group]').first.click()
    assert 'wan1' in page.locator('.zw-dialog .zw-children button:visible').first.inner_text()
    page.locator('.zw-dialog [data-group]').first.click()
    page.evaluate("""() => {
        window.savedHosts=data.hosts;
        data.hosts=data.hosts.slice(0,21).map(h=>({...h,wan:{...h.wan,total:3,up:h.wan.up+1,
            links:[...h.wan.links,{label:'ISP '.repeat(70),status:'up'}]}}));
        w.setContents({socnoc:data});
    }""")
    def check_link_search(box):
        field=page.locator('[data-fleet-q]')
        assert field.input_value()==''
        for query,ip in [('FGT-2','192.0.2.3'),('san jose','192.0.2.3'),('vega','192.0.2.5'),('192.0.2.4','192.0.2.4'),('#03','192.0.2.3')]:
            field.fill(query)
            assert ip in box.locator('[data-group]:visible').first.inner_text()
        assert box.locator('[data-group]:visible').count()==1
        box.locator('[data-group]:visible').click()
        field.focus()
        page.evaluate('w.setContents({socnoc:data})')
        assert field.input_value()=='#03' and field.evaluate('e=>e===document.activeElement')
        assert box.locator('[aria-expanded=true]:visible').count()==1
        box.locator('[data-group]:visible').click()
        field.fill('nada-xyz')
        assert 'Sin coincidencias' in page.locator('.zw-result').inner_text()
        assert not box.locator('[data-group]:visible').count()
        field.fill('')
    box=page.locator('.zw-wan-list .zw-scroll')
    check_link_search(box)
    for query in ['203.0.113.25','fibra']:
        page.locator('[data-fleet-q]').fill(query)
        assert box.locator('[data-group]:visible').count()==1
    page.locator('[data-fleet-q]').fill('')
    assert box.locator('[data-group]').count()==21
    assert box.locator('.zw-children button').count()==63
    assert box.evaluate('e=>Math.abs(e.clientHeight-5*e.firstElementChild.offsetHeight)<3 && e.scrollWidth===e.clientWidth')
    box.locator('[data-group]').first.click()
    assert box.locator('.zw-children button:visible').count()==3
    assert '203.0.113.25' in box.inner_text() and 'Fibra <img src=x>' in box.inner_text()
    assert not box.locator('img').count() and 'Proveedor' not in box.inner_text()
    box.locator('[data-group]').nth(1).click()
    assert box.locator('[aria-expanded=true]').count()==1
    assert box.locator('[data-group]').first.get_attribute('aria-expanded')=='false'
    page.evaluate('w.setContents({socnoc:data})')
    assert box.locator('[data-group]').nth(1).get_attribute('aria-expanded')=='true'
    box.evaluate('e=>e.scrollTop=e.scrollHeight')
    page.evaluate('w.setContents({socnoc:data})')
    assert box.evaluate('e=>e.scrollTop>0 && e.lastElementChild.getBoundingClientRect().bottom<=e.getBoundingClientRect().bottom+1')
    page.evaluate('data.hosts=savedHosts;w.setContents({socnoc:data})')
    page.keyboard.press('Escape')
    page.evaluate("""() => {
        data.hosts=savedHosts.slice(0,9).map((h,i)=>({...h,vpn:{...h.vpn,links:
            Array.from({length:i===8?9:13},(_,j)=>({label:'Fase '+i+' / '+j+' <img src=x> '+'VPN'.repeat(80),
            status:i===8&&j===8?'down':j===1?'partial':j===2?'pending':'up'}))}}));
        w.setContents({socnoc:data});
    }""")
    page.locator('[data-open="vpn"]').first.click()
    box=page.locator('.zw-vpn-list .zw-scroll')
    check_link_search(box)
    assert box.locator('[data-group]').count()==9
    assert box.locator('.zw-children button').count()==113 and not box.locator('img').count()
    assert 'FGT-8' in box.locator('[data-group]').first.inner_text()
    assert box.evaluate('e=>Math.abs(e.clientHeight-5*e.firstElementChild.offsetHeight)<3 && e.scrollWidth===e.clientWidth')
    box.locator('[data-group]').first.click()
    assert 'DOWN' in box.locator('.zw-children button:visible').first.inner_text()
    box.evaluate('e=>e.scrollTop=3*e.firstElementChild.firstElementChild.offsetHeight')
    pos=box.evaluate('e=>e.scrollTop')
    page.evaluate('w.setContents({socnoc:data})')
    assert pos>0 and box.evaluate('e=>e.scrollTop')==pos
    assert box.locator('.zw-children button:visible').count()==9
    box.evaluate('e=>e.scrollTop=e.scrollHeight')
    assert box.evaluate('e=>e.lastElementChild.getBoundingClientRect().bottom<=e.getBoundingClientRect().bottom+1')
    page.evaluate('data.hosts=data.hosts.slice(0,1);data.hosts[0].vpn.links.length=3;w.setContents({socnoc:data})')
    assert box.evaluate('e=>e.scrollHeight===e.clientHeight && e.childElementCount===1')
    box.locator('[data-group]').first.click()
    assert box.locator('.zw-children button:visible').count()==3
    box.locator('.zw-children button:visible').first.click()
    assert 'HA no aplica' in page.locator('.zw-dialog').inner_text()
    page.keyboard.press('Escape')
    page.evaluate('data.hosts=savedHosts;w.setContents({socnoc:data})')
    page.evaluate('data.issues=window.original; w.setContents({socnoc:data})')
    page.locator('.zw-cell').first.click()
    assert 'HA no aplica' in page.locator('.zw-dialog').inner_text()
    page.evaluate('w.setContents({socnoc:data})')
    assert 'FGT <img' in page.locator('.zw-dialog').inner_text()
    page.keyboard.press('Escape')
    assert not page.locator('.zw-dialog').count()
    page.locator('.zw-event').first.click()
    assert page.locator('.zw-dialog a').get_attribute('href')=='tr_events.php?triggerid=234&eventid=1'
    page.locator('[data-close]').click()
    page.evaluate("""() => {
        const e=data.issues[0];
        data.issues=[{...e,name:'IPsec · revisar datos de selectores (2)',severity:1,children:[e,{...e,id:'91'}]}];
        w.setContents({socnoc:data});
    }""")
    assert 'Problemas agrupados' in page.locator('.zw-kpi').first.inner_text()
    page.locator('.zw-event').first.click()
    assert page.locator('.zw-dialog a').count()==2
    assert 'Alta' in page.locator('.zw-dialog').inner_text()
    assert not page.locator('img').count()
    page.locator('[data-close]').click()
    page.evaluate("""() => {
        data.hosts.push({...data.hosts[1],id:'51'});
        data.issues=null;
        data.ips={blocked:null,actions:false,coverage:0};
        data.lines={in:Array(60).fill(null),out:Array(60).fill(null)};
        w.setContents({socnoc:data})
    }""")
    assert page.locator('.zw-empty').count()==2
    page.locator('[data-page="1"]').click()
    assert page.locator('.zw-cell').inner_text()=='51'
    page.evaluate("w.setContents({socnoc:{error:'<img src=x> Sin permisos'}})")
    assert not page.locator('img').count()
    assert 'Sin permisos' in page.locator('.zw-blank').inner_text()
    page.evaluate('w.onDeactivate();w.onDestroy()')
    assert not errors,errors
    browser.close()
print('SOC + NOC browser OK')
