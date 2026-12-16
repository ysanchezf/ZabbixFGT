"""Exercise the independent widget with synthetic test data and no remote requests."""
from pathlib import Path
import shutil
from playwright.sync_api import sync_playwright

assets = Path(__file__).resolve().parents[1]/'security/zabbixfgt_security/assets'
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium'), headless=True)
    page = browser.new_page(viewport={'width':1350,'height':880})
    errors = []
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:errors.append('network'))
    page.set_content('<div class="zfs-root"></div>')
    page.add_style_tag(path=assets/'css/security.css')
    page.add_script_tag(content="""class CWidget {
        setContents() {}
        getUpdateRequestData() {return {}}
        _startUpdating() {}
        save() {
            return {type: this._type, fields: this._fields, pos: this._pos};
        }
    }""")
    page.add_script_tag(path=assets/'js/security.js')
    elapsed = page.evaluate("""() => {
        const start = performance.now();
        window.w = new WidgetZabbixFgtSecurity();
        w._body=document.body;
        w._type='zabbixfgt_security';
        w._fields={hostids:['1','2'],days:7};
        w._pos={x:0,y:0,width:36,height:12};
        // The dashboard calls save() even before the widget receives data.
        if (w.save !== CWidget.prototype.save || w.save().type !== w._type) {
            throw new Error('Security overrides dashboard serialization');
        }
        const host={id:'1',name:'=unsafe',site:'Lab',version:'1',sources:['Syslog'],
            coverage:{detected:86400,blocked:86400},paired:true,totals:{detected:400,blocked:100,critical:2},
            bins:[{detected:400,blocked:100}]};
        const event={host:'1',sig:'19',src:'192.0.2.1',name:'<img src=x onerror=alert(1)>',country:'Test',severity:'high',
            time:1780001234,cves:['CVE-2099-0001','CVE-2099-0002'],evidence:{Syslog:'dropped'},outcome:'blocked'};
        const data={now:1780002234,days:1,es:true,comparable:true,hosts:[host,{...host,id:'2',site:'B',name:'Second'}],
            events:Array.from({length:2000},(_,i)=>({...event,outcome:i?'detected':'blocked'})),
            intel:{weekly:['CVE-2099-0010'],status:{CISA:1780001234},records:{'CVE-2099-0001':{cvss:9,kev:true,epss:0.01}}}};
        w.setContents({security:data});
        return performance.now()-start;
    }""")
    assert '25%' in page.inner_text('body')
    assert page.evaluate('WidgetZabbixFgtSecurity.csv(w.rows).includes("\\x27=unsafe")')
    page.select_option('[data-filter=site]','Lab')
    page.click('[data-tab=events]')
    assert page.locator('details').count()==30 and not page.locator('img').count()
    page.select_option('[data-filter=action]','blocked')
    assert page.locator('details').count()==1
    page.locator('summary').first.click()
    assert '192.0.2.1' in page.inner_text('body')
    page.click('[data-tab=intel]')
    assert page.evaluate("w.rows.length===5 && w.report.events.length===1 && w.rows[0].detections===undefined")
    page.select_option('[data-filter=cve]','CVE-2099-0001')
    assert page.evaluate('w.rows.length')==3
    page.select_option('[data-filter=days]','90')
    assert page.evaluate('w.getUpdateRequestData().security_days')==90
    page.evaluate("document.body.setAttribute('theme','dark-theme'); w.data.es=false; w.render()")
    assert 'Top CVEs this week' in page.inner_text('body')
    page.set_viewport_size({'width':360,'height':800})
    for tab in ['ips','events','intel']:
        page.click('[data-tab='+tab+']')
        assert page.evaluate('w.root.scrollWidth<=w.root.clientWidth+1')
    saved = page.evaluate('w.save()')
    assert saved == dict(type='zabbixfgt_security', fields=dict(hostids=['1','2'], days=7),
                         pos=dict(x=0,y=0,width=36,height=12))
    for fmt in ('csv','json'):
        with page.expect_download() as info:
            page.click(f'[data-download={fmt}]')
        assert info.value.suggested_filename.endswith('.'+fmt)
        assert page.evaluate('w.save()') == saved
    page.evaluate('w.setContents({security:{scope:0}})')
    assert '=unsafe' not in page.inner_text('body') and not errors,errors
    print(f'Security UI 2000 events, initial render {elapsed:.1f} ms')
    browser.close()
