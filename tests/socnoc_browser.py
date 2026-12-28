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
            cpu:4, ram:32, ha:'Individual · HA no aplica', notes:[],
            level:i===0?'crit':[23,36].includes(i)?'warn':'ok',
            wan:{total:2,up:i?2:1,down:i?[]:['wan1'],pending:0},
            vpn:{total:13,up:i===23?12:13,down:i===23?['Central']:[],pending:0,unmapped:0,partial:0}
        }));
        window.data={now,hosts, issues:[1,24,37].map((n,i)=>({
            id:String(n),trigger:'234',time:now-360,ack:i===2,severity:i?2:4,hosts:[String(n)],name:'Alarma <img src=x>'
        })),ips:{parts:{'Bloqueos':568,'Solo detección':117,'Reset':43},actions:true,blocked:568,sources:50},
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
        assert page.locator('.zw-ring strong').inner_text()=='728'
        assert '24 h' in page.locator('.zw-ips h3').inner_text()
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
            Object.assign(demo.threats,{ips:728,blocked:568,detected:117,reset:43});
            w.setContents({socnoc:demo});
        }""")
        page.screenshot(path='docs/threats-1.5.png')
        page.evaluate("w.setContents({socnoc:data})")
    page.locator('.zw-threats').click()
    assert page.locator('.zw-alerts .zw-event').count()==8 and not page.locator('img').count()
    assert 'Cobertura parcial' in page.locator('.zw-origin').inner_text()
    page.keyboard.press('Escape')
    page.evaluate("""() => {
        data.threats.blocks=Array.from({length:9},(_,i)=>({id:String(i+1),ts:data.now-60*i,
            attack:i?'Test signature':'<img src=x>',src:'192.0.2.10',country:'Costa Rica',dst:'198.51.100.3',
            action:['dropped','blocked','deny'][i%3],n:1}));
        w.setContents({socnoc:data});
    }""")
    page.locator('.zw-threats').click()
    assert page.locator('.zw-hit').count()==9 and not page.locator('img').count()
    assert '192.0.2.10' in page.locator('.zw-hit').first.inner_text()
    assert 'dropped' in page.locator('.zw-hit').first.inner_text()
    assert page.locator('.zw-attacks .zw-scroll').evaluate('e=>e.scrollHeight>e.clientHeight && e.scrollWidth===e.clientWidth')
    if '--blocks-preview' in __import__('sys').argv:
        page.evaluate('''() => {
            const demo=structuredClone(data);
            demo.threats.partial=false;
            demo.threats.blocked=45; demo.threats.rows.push({...demo.threats.rows[0],id:'9'});
            demo.threats.blocks.forEach((b,i)=>{
                demo.hosts[i].name='FGT-'+['Centro','Norte','Este','Sur','Oeste','Sede 01','Sede 02','Sede 03','Sede 04'][i];
                Object.assign(b,{n:9-i,attack:['HTTP.Invalid.Header','DNS.Malformed.Query','TLS.Invalid.Record','HTTP.Invalid.Method','TCP.Invalid.Flags','DNS.Invalid.Name'][i%6],
                    country:['Costa Rica','Brasil','Francia','España','México','Canadá'][i%6],src:'192.0.2.'+(10+i),dst:'198.51.100.'+(3+i)});
            });
            w.setContents({socnoc:demo});
        }''')
        page.locator('.zw-attacks .zw-dialog').screenshot(path='docs/blocks-1.6.png')
        page.evaluate('w.setContents({socnoc:data})')
    page.locator('[data-open="threats-devices"]').click()
    assert page.locator('.zw-alerts .zw-event').count()==8
    page.keyboard.press('Escape')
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
            6*el.firstElementChild.getBoundingClientRect().height)<1 &&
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
    page.locator('.zw-unit').nth(40).click()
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
    assert 'wan1' in page.locator('.zw-dialog .zw-link').first.inner_text()
    page.keyboard.press('Escape')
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
        data.ips={blocked:null,parts:{},actions:false,coverage:0};
        data.lines={in:Array(60).fill(null),out:Array(60).fill(null)};
        w.setContents({socnoc:data})
    }""")
    assert page.locator('.zw-empty').count()==3
    page.locator('[data-page="1"]').click()
    assert page.locator('.zw-cell').inner_text()=='51'
    page.evaluate("w.setContents({socnoc:{error:'<img src=x> Sin permisos'}})")
    assert not page.locator('img').count()
    assert 'Sin permisos' in page.locator('.zw-blank').inner_text()
    page.evaluate('w.onDeactivate();w.onDestroy()')
    assert not errors,errors
    browser.close()
print('SOC + NOC browser OK')
