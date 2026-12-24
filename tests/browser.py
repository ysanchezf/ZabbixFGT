"""Optional smoke test with simulated Zabbix responses. Run from the repository root."""
import json
from zipfile import ZipFile
from xml.etree import ElementTree
import re
import shutil
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

manifest = json.loads(Path("manifest.json").read_text())
source = Path("actions/WidgetView.php").read_text().split("private const SUMMARY_KEYS")[0]
settings = {k: int(v) for k, v in re.findall(r"'(\w+)' => (\d+)", source)}
settings.update(wan_regex="wan|isp", expected_down_regex="^ssl")
now = int(time.time())
items = []


def add(key, value, name=None, units=""):
    items.append(dict(itemid=str(len(items) + 1), key_=key, lastvalue=str(value),
                      name=name or key, lastclock=now - 40, state=0, units=units))


add("system.cpu.util[fgSysCpuUsage.0]", 26, "CPU", "%")
add("vm.memory.util[memoryUsedPercentage.0]", 63, "RAM", "%")
add("system.hw.model", "FortiGate 100F")
add("system.hw.firmware", "v7.4.9")
add("system.hw.serialnumber", "FG-DEMO-001")
add("zabbix[host,snmp,available]", 1)
add("icmpping", 1)
add("vfs.fs.free", 34359738368)
add("vfs.fs.pfree", 59, "Disco libre", "%")
add("net.ipv4.sessions[fgSysSesCount.0]", 8743)
add("vpn.tunnel.active[fgVpnTunnelUpCount.0]", 9)
add("vpn.users.count[fgVpnSslStatsLoginUsers.0]", 34)
add("vm.memory.total[fgSysMemCapacity.0]", 8589934592)
add("system.uptime[fgSysUpTime.0]", 1341060)
add("ha.mode[fgHaSystemMode.0]", 3)
for i in range(1, 11):
    label = ["wan1(Fibra)", "wan2(Respaldo)"][i - 1] if i <= 2 else f"port{i}(LAN)"
    for metric, oid, value in [
        ("in", "ifHCInOctets", 360000000 // i), ("out", "ifHCOutOctets", 60400000 // i),
        ("speed", "ifHighSpeed", 1000000000), ("status", "ifOperStatus", 1 if i < 10 else 2)
    ]:
        add(f"net.if.{metric}[{oid}.{i}]", value, f"Interface {label}: {metric}")

for metric, value in [("latency", 18), ("jitter", 3), ("loss", 0), ("state", 0)]:
    add(f"sdwan_health.{metric}[fgVWLHealthCheckLink{metric.title()}.8.1]", value,
        f"SD-WAN [Internet]:[wan1]: {metric}")

add('fgate.service.expire["fc"]', now + 86400 * 6, "Service [FortiCare]: Expiry")
add('fgate.service.license["fc"]', 1, "Service [FortiCare]: License")
add('vpn.tunnel.status[fgVpnTunEntStatus.1]', 2, 'VPN Office: Status')

hosts = []
for i, name in enumerate(["Madrid", "Barcelona", "Sevilla", "Valencia", "Lima", "Bogotá"], 1):
    events = []
    if i in (1, 3):
        events.append(dict(name="Interface port10(LAN): Link down", severity=2 if i == 1 else 5,
                           eventid="91", triggerid="14", acknowledged=True, clock=now - 660))
    hosts.append(dict(name=f"FG-{name}", hostid=str(i), enabled=True, maintenance=i == 6,
                      items=[] if i == 4 else items[:4] if i != 1 else items, detail=i == 1,
                      problems=events, problem_count=len(events)))

hosts[0].update(groups=["Norte"], inventory=dict(location_lat="40.4", location_lon="-3.7"),
                config=dict(site="Madrid", links=dict(wan1=dict(download=500000000, upload=100000000,
                                                                isp="Fibra Norte", latency=15))))
calls = []


def respond(route):
    body = route.request.post_data_json
    calls.append(body)
    if body["fg_mode"] == "history":
        hours = body["fg_hours"]
        history = {}
        for index, itemid in enumerate(body["fg_items"]):
            value = float(items[int(itemid) - 1]["lastvalue"])
            history[itemid] = [
                [now - hours * 60 * (60 - n), value * (0.6 + (n * n * (index + 5) % 37) / 65)]
                for n in range(61)
            ]
        result = dict(history=history, until=now, partial=False)
    elif body["fg_mode"] == "discovery":
        counts = dict(enabled=0, unsupported=0, disabled=7, lost=5, lld_disabled=5)
        result = dict(hostid=body["fg_hostid"], sources=[
            dict(name="Interfaces SNMP", master="net.if.walk", master_status="Habilitado",
                 rule="net.if.discovery", rule_status="Habilitado", prefix="net.if.status[", counts=counts),
            dict(name="VPN SNMP", master="vpn.tunnel.walk", master_status="Tiempo agotado",
                 rule="vpn.tunnel.discovery", rule_status="Habilitado", prefix="vpn.tunnel.status[", counts=counts)
        ])
    elif body["fg_mode"] == "events":
        result = dict(events=hosts[0]['problems'], total=21, page=body['fg_page'])
    elif body["fg_mode"] == "report":
        assert body['fg_batch'] == 1 and len(body['fg_items']) <= 12
        seconds=body['fg_until']-body['fg_from']
        assert 0 < seconds <= 32*86400
        series={}
        for itemid in body['fg_items']:
            value=float(items[int(itemid)-1]['lastvalue'])
            series[itemid]=[x for t in range(0, seconds, 900) for x in (t,value)]
        result=dict(series=series,next=body['fg_until'])
    else:
        result = dict(hostid=body["fg_hostid"], items=items)
    route.fulfill(json={"fortigate": result})


def check_layout(page):
    page.add_style_tag(path="scripts/laka-zabbix8.css")
    page.evaluate("""() => {
        const other = document.createElement('div');
        other.className = 'dashboard-widget-laka_fortigate_overview';
        other.style.cssText = 'height:460px;position:fixed;top:0;left:0';
        other.innerHTML = '<div class="laka-fortigate-root"><div class="fg-shell">' +
            '<aside class="fg-sidebar">LAKA</aside><main class="fg-main is-fleet">' +
            '<header class="fg-header">Lista</header><section class="fg-content">Datos</section>' +
            '<footer class="fg-footer">Pie</footer></main></div></div>';
        document.body.appendChild(other);
    }""")
    for width in (1800, 810, 460, 320, 1280):
        page.evaluate("""width => {
            document.documentElement.setAttribute('theme', width === 1280 ? 'blue-theme' : 'dark-theme');
            document.querySelectorAll('[class^="dashboard-widget-"]').forEach(el => {
                el.style.width = width + 'px';
            });
        }""", width)
        # Allow the sidebar transition and ResizeObserver to finish without a window resize.
        page.wait_for_function("""() => {
            const canvas = document.querySelector('.zfg-chart');
            return canvas.width === Math.floor(canvas.getBoundingClientRect().width * devicePixelRatio)
                && !document.querySelector('.zfg-shell').getAnimations().length;
        }""")
        for prefix in ('zfg', 'fg'):
            bounds = page.evaluate("""prefix => {
                const get = name => document.querySelector('.' + prefix + '-' + name);
                const box = name => get(name).getBoundingClientRect();
                return [box('shell').width, box('sidebar').x, box('sidebar').y,
                    box('main').width, box('header').top, box('content').height,
                    box('footer').bottom - box('shell').bottom,
                    get('main').scrollWidth - get('main').clientWidth];
            }""", prefix)
            w, x, y, main, top, height, bottom, overflow = bounds
            assert w == width and x == y == 0 and main > width / 2, (prefix, bounds)
            assert height > 50 and top < 150 and abs(bottom) < 1 and overflow <= 1, (prefix, bounds)
    page.evaluate("document.querySelector('.dashboard-widget-laka_fortigate_overview').remove()")
    page.locator('.zfg-sidebar-toggle').click()
    page.wait_for_function("""() => {
        const canvas = document.querySelector('.zfg-chart');
        return canvas.width === Math.floor(canvas.getBoundingClientRect().width * devicePixelRatio)
            && document.querySelector('.zfg-sidebar').clientWidth <= 58;
    }""")
    page.locator('.zfg-sidebar-toggle').click()
    print("OK: Zabbix 8 grid rules, LAKA coexistence, resize and canvas redraw")


with sync_playwright() as tool:
    browser = tool.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    page.set_default_timeout(3500)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/zabbix.php?*", respond)
    page.route("https://demo.invalid/", lambda r: r.fulfill(content_type="text/html", body="""
        <style>
            body { margin:0; font:14px Arial }
            button { font:inherit; height:24px; line-height:22px }
            h2,h3,p { margin:0 }
            /* Zabbix 8 assigns dashboard page regions to all semantic elements. */
            aside { grid-area:sidebar }
            header { grid-area:header; height:45px }
            main { min-inline-size:1200px; padding:10px }
            footer { min-width:1200px; margin-top:auto }
            .dashboard-grid-widget-body { display:contents }
            /* Unrelated widget styles must not affect ZabbixFGT. */
            .fg-shell { display:grid; grid-template-columns:230px minmax(0,1fr); height:100% }
            .fg-main { display:grid; grid-template-rows:auto minmax(0,1fr) auto; min-width:0 }
            .fg-content { overflow:auto }
            .fg-footer { line-height:20px }
            .laka-fortigate-root * { box-sizing:border-box }
        </style>
        <div class="dashboard-widget-obsernia_fortigate_overview" style="height:100vh">
        <div class="dashboard-grid-widget-body"></div></div>
        <script>class CWidget {
            promiseReady(){return Promise.resolve()} onInitialize() {} onDeactivate() {} onResize() {} onClearContents() {}
            getUpdateRequestData() {return {fields:{hostids:['1','2','3','4','5','6']}}}
            setContents(response) { this._body.innerHTML = response.body; }
        }</script>"""))
    page.goto("https://demo.invalid/")
    for name in manifest["assets"]["css"]:
        page.add_style_tag(path="assets/css/" + name)
    for name in manifest["assets"]["js"]:
        page.add_script_tag(path="assets/js/" + name)
    page.evaluate("""payload => {
        window.widget = new WidgetObserniaFortiGateOverview();
        widget._type = 'obsernia_fortigate_overview';
        widget._body = document.querySelector('.dashboard-grid-widget-body');
        widget.onInitialize();
        widget.setContents({body:'<div class="obsernia-fortigate-root"></div>',fortigate:payload});
    }""", dict(hosts=hosts, settings=settings, generated_at=now, dashboard=[now-7200,now]))
    page.wait_for_function("widget._compactHistory?.until > 0")
    assert len(calls) == 1 and len(calls[0]["fg_items"]) == 4
    expect(page.locator('[data-tab="ha"]')).to_have_count(0)
    expect(page.locator(".zfg-port:visible")).to_have_count(9)
    expect(page.locator(".zfg-problems a")).to_have_attribute("href", "tr_events.php?triggerid=14&eventid=91")
    Path("docs").mkdir(exist_ok=True)
    if "--screenshot" in sys.argv:
        page.screenshot(path="docs/overview.png")
    check_layout(page)
    page.locator('[data-if-filter="down"]').click()
    expect(page.locator(".zfg-port:visible")).to_have_count(1)
    page.locator(".zfg-port:visible").click()
    page.locator('[data-hours="12"]').click()
    expect(page.locator("[data-history-status]")).to_contain_text("12 h")
    assert calls[-1]["fg_hours"] == 12
    page.locator('[data-hours="2160"]').click()
    expect(page.locator("[data-history-status]")).to_contain_text("2160 h")
    page.locator('[data-hours="0"]').click()
    expect(page.locator("[data-history-status]")).to_contain_text("Dashboard")
    assert calls[-1]["fg_dashboard"] == 1
    page.keyboard.press("Escape")
    expect(page.locator(".zfg-modal")).to_have_count(0)
    page.locator('[data-wan-editor-toggle]').click()
    page.locator('[data-wan-editor-input]').fill('port9, port7')
    page.evaluate("""() => {
        window.refresh = () => widget.setContents({
          body:'<div class="obsernia-fortigate-root"></div>',fortigate:widget._payload});
        widget._payload.settings.enable_auto_rotation=1;
        widget._payload.settings.page_display_period=60;
        refresh();
        window.rotation=widget._rotationTimer;
        refresh();
    }""")
    assert page.evaluate("rotation===widget._rotationTimer && !!rotation")
    expect(page.locator('[data-wan-editor-input]')).to_have_value('port9, port7')
    expect(page.locator('[data-wan-editor-input]')).to_be_focused()
    expect(page.locator(".zfg-port:visible")).to_have_count(1)
    page.locator('[data-wan-editor-cancel]').click()
    page.evaluate('''() => {
        const h=widget._payload.hosts[0];
        window.beforeWan=h.items.slice();
        for(const [index,port] of ['port7','PORT7','LTE'].entries()){
            h.items.push({itemid:String(900+index),name:'SD-WAN [Probe'+index+']:['+port+']: Health check state',
                key_:'sdwan_health.state[fgVWLHealthCheckLinkState.9.'+index+']',
                lastvalue:0,state:0,lastclock:widget._now()});
        }
        refresh();
    }''')
    expect(page.locator('.zfg-wan-head strong')).to_have_text(['wan1', 'wan2', 'port7', 'LTE'])
    expect(page.locator('.zfg-wan').filter(has_text="port7").locator('canvas')).to_have_count(1)
    expect(page.locator('.zfg-wan-missing')).to_contain_text('Sondas activas 1/1')
    expect(page.locator('.zfg-wan-missing')).to_contain_text('Sin datos de interfaz')
    expect(page.locator('.zfg-wan-missing canvas')).to_have_count(0)
    page.locator('[data-if-filter="wan"]').click()
    expect(page.locator(".zfg-port:visible")).to_have_count(3)
    page.evaluate('widget._payload.hosts[0].config.exclude="port7"; refresh()')
    expect(page.locator('.zfg-wan-head strong')).to_have_text(['wan1','wan2','LTE'])
    expect(page.locator('.zfg-wan-note')).to_contain_text('port7')
    page.evaluate('''() => {
        const h=widget._payload.hosts[0];
        delete h.config.exclude;
        h.items=beforeWan;
        refresh();
    }''')
    expect(page.locator('.zfg-wan-head strong')).to_have_text(['wan1','wan2'])
    page.locator('[data-if-filter="down"]').click()
    page.locator('[data-tab="audit"]').click()
    expect(page.locator('.zfg-audit')).to_contain_text('Compatibilidad por claves')
    page.locator('[data-port]').select_option('port7')
    page.locator('[data-isp]').fill('Proveedor Norte')
    page.locator('[data-download]').fill('250')
    page.locator('[data-role]').select_option('Respaldo')
    page.evaluate('refresh()')
    expect(page.locator('[data-isp]')).to_have_value('Proveedor Norte')
    assert '{$FGT.WAN.DOWNLOAD:"port7"} = 250M' in page.locator('.zfg-assist textarea').input_value()
    page.locator('[data-local]').click()
    expect(page.locator('.zfg-assist [role=status]')).to_contain_text('Guardado')
    page.locator('[data-tab="overview"]').click()
    expect(page.locator('.zfg-wan-head strong')).to_have_text(['wan1','wan2','port7'])
    page.evaluate('widget._clearHostWanSet("1");refresh()')
    page.locator('[data-tab="inventory"]').click()
    expect(page.locator('.zfg-content')).to_contain_text("FortiCare")
    page.locator('[data-tab="events"]').click()
    page.locator('[data-next]').click()
    expect(page.locator('[data-events]')).to_contain_text("2 / 2")
    page.evaluate("refresh()")
    expect(page.locator('[data-events]')).to_contain_text("2 / 2")
    page.locator('[data-tab="vpn"]').click()
    expect(page.locator('.zfg-content')).to_contain_text("Activos 1")
    expect(page.locator('.zfg-vpn-loose')).to_contain_text('Office')
    page.evaluate('''() => {
        const h=widget._payload.hosts[0], rows=h.items;
        window.beforeVPN=rows.slice();
        const extra = (key_,lastvalue,name=key_)=>rows.push({itemid:String(rows.length+1),
            key_,lastvalue,name,state:0,lastclock:widget._now()});
        extra('zfg.ike.status["Central"]',1);
        extra('zfg.vpn.phase[1]','Central');
        extra('zfg.vpn.phase[2]','Central');
        extra('vpn.tunnel.status[fgVpnTunEntStatus.2]',1,'VPN Backup: Tunnel Status');
        refresh();
    }''')
    group = page.locator('.zfg-vpn-group')
    expect(group).to_have_count(1)
    expect(group.locator('summary')).to_contain_text('Parcial')
    expect(group.locator('summary')).to_contain_text('IKE · UP')
    expect(page.locator('.zfg-vpn')).to_contain_text('Caídas confirmadas · 0')
    page.evaluate('widget._payload.settings.source_mode=1; refresh()')
    expect(group.locator('summary')).to_contain_text('SNMP · F2')
    expect(page.locator('.zfg-vpn')).to_contain_text('Pendientes 0')
    with page.expect_download() as snapshot:
        page.locator('.zfg-downloads [data-export="JSON"]').click()
    rows = json.loads(snapshot.value.path().read_text())['rows']
    assert len(rows) == 2 and all(row[6] == 'unknown' for row in rows)
    page.evaluate('widget._payload.settings.source_mode=0; refresh()')
    page.locator('[aria-label="Estado VPN"]').select_option('down')
    expect(group).to_be_hidden()
    page.locator('[aria-label="Estado VPN"]').select_option('partial')
    expect(group).to_be_visible()
    page.locator('[aria-label="Estado VPN"]').select_option('')
    page.locator('[data-analysis="VPN"]').click()
    expect(page.locator('[data-scope]')).to_have_value("VPN")
    page.keyboard.press("Escape")
    expect(group.locator('tbody tr')).to_have_count(0)
    expect(page.locator('[data-tab="vpn"] b')).to_have_text('1')
    group.locator('summary').click()
    expect(group.locator('tbody tr:visible')).to_have_count(2)
    search = page.locator('.zfg-vpn-tools input')
    search.fill('none')
    expect(group).to_be_hidden()
    search.fill('BACKUP')
    expect(group).to_be_visible()
    page.evaluate('refresh()')
    expect(group.locator('tbody tr:visible')).to_have_count(2)
    expect(search).to_have_value('BACKUP')
    expect(search).to_be_focused()
    search.fill('')
    page.evaluate('widget._payload.hosts[0].items=beforeVPN; refresh()')
    page.locator('[data-report]').click()
    page.locator('[data-window]').select_option('0')
    page.locator('[data-scope]').select_option('WAN')
    page.locator('[data-run]').click()
    expect(page.locator('[data-result] tbody tr')).to_have_count(6)
    expect(page.locator('[data-progress]')).to_contain_text('6 / 6')
    expect(page.locator('[data-insights]')).to_contain_text('Disponibilidad por proveedor')
    page.locator('[data-rank]').select_option('bytes')
    expect(page.locator('[data-result] tbody tr')).to_have_count(4)
    with page.expect_download() as downloaded:
        page.locator('.zfg-report [data-export="Excel"]').click()
    with ZipFile(downloaded.value.path()) as book:
        assert not book.testzip()
        rows = ElementTree.fromstring(book.read("xl/worksheets/sheet1.xml"))
        assert len(rows.findall(".//{*}row")) == 5
    with page.expect_download() as csv:
        page.locator('.zfg-report [data-export="CSV"]').click()
    assert 'Fibra Norte' in csv.value.path().read_text()
    page.keyboard.press("Escape")
    page.locator('[data-lang]').select_option('en')
    expect(page.locator('[data-tab="overview"]')).to_contain_text("Overview")
    page.locator('[data-lang]').select_option('pt')
    expect(page.locator('[data-tab="overview"]')).to_contain_text("Visão geral")
    page.locator('[data-lang]').select_option('es')
    print("OK: refresh, editor, rotation, events, inventory, VPN, reports, exports and locales")
    page.locator('[data-tab="sdwan"]').click()
    expect(page.locator(".zfg-sdwan")).to_have_count(1)
    expect(page.locator(".zfg-sdwan")).to_contain_text("Incumple")
    page.locator(".zfg-fleet-button").click()
    expect(page.locator(".zfg-fleet tbody tr")).to_have_count(6)
    if '--fleet-preview' in sys.argv:
        page.set_viewport_size({"width": 1570, "height": 948})
        page.evaluate("""() => {
            document.documentElement.setAttribute('theme','dark-theme');
            document.querySelector('.dashboard-widget-obsernia_fortigate_overview').style.width='100%';
            const hosts=widget._payload.hosts;
            hosts.forEach((h,i)=>{
                h.config={site:['Centro','Norte','Sur','Este','Oeste','Central'][i],
                    links:{wan1:{isp:'Fibra Norte',download:500000000,upload:100000000},wan2:{isp:'Metro Sur'}}};
                h.items=structuredClone(hosts[0].items).filter(it=> !it.key_.includes('expire') && !it.key_.startsWith('vpn.') && !it.key_.startsWith('ha.'));
                for(const it of h.items) {
                    if(it.key_.startsWith('net.if.in[')||it.key_.startsWith('net.if.out['))
                        it.lastvalue=String(Math.round(Number(it.lastvalue)*(1-i*0.15)));
                    if(it.key_.includes('cpu.util')) it.lastvalue=String(24+i*6);
                    if(it.key_.includes('memory.util')) it.lastvalue=String(60-i*4);
                    if(it.key_.includes('sdwan_health.state')) it.lastvalue=i===1?'1':'0';
                }
            });
            refresh();
        }""")
        page.locator('[data-pulse="traffic"]').click()
        page.screenshot(path="docs/enterprise-3.1.png")
        sys.exit(0)
    page.locator('[data-pulse="alerts"]').click()
    expect(page.locator('[data-jump]').first).to_contain_text('Sevilla')
    page.locator('[data-pulse="health"]').click()
    expect(page.locator('[data-jump]').first).to_contain_text('Sevilla')
    page.locator('[data-pulse="load"]').click()
    expect(page.locator('.zfg-pulse-list')).to_contain_text('RAM')
    page.locator('[data-pulse="traffic"]').click()
    expect(page.locator('.zfg-pulse-list')).to_contain_text('Fibra Norte')
    page.locator('[data-breakdown="isp"]').select_option('Fibra Norte')
    expect(page.locator('[data-jump]')).to_have_count(1)
    page.evaluate("""() => {
        const test = {name:'wanX',in:{state:0,lastclock:widget._now(),lastvalue:'0'},
            out:{state:0,lastclock:1,lastvalue:'1000'}};
        const links=ZabbixFgtFleet.rates(widget,{enabled:true},[test,{...test,adminDown:true},{...test,expected_down:true}]);
        if(links.length !== 1 || links[0].rx !== 0 || links[0].tx !== null || links[0].complete)
            throw Error('Stale WAN must not become zero');
        refresh();
    }""")
    expect(page.locator('[data-breakdown="isp"]')).to_have_value('Fibra Norte')
    page.locator('[data-pulse="traffic"]').click()
    expect(page.locator(".zfg-fleet tbody tr").first).to_contain_text("Sevilla")
    page.locator('[data-map]').click()
    expect(page.locator('.zfg-geo circle')).to_have_count(1)
    page.evaluate('''() => {
        widget._payload.hosts[0].config.vpn={office:"FG-Barcelona"};
        widget._payload.hosts[1].inventory={location_lat:41.39,location_lon:2.17};
        refresh();
    }''')
    expect(page.locator('.zfg-geo line.unknown')).to_have_count(1)
    page.locator('[data-map]').click()
    page.locator('[data-sort="0"]').click()
    expect(page.locator(".zfg-fleet tbody tr").first).to_contain_text("Barcelona")
    page.locator('[data-choice="group"]').select_option("Norte")
    expect(page.locator(".zfg-fleet tbody tr")).to_have_count(1)
    page.evaluate("refresh()")
    expect(page.locator(".zfg-fleet tbody tr")).to_have_count(1)
    page.locator('[data-reset]').click()
    page.evaluate('''() => {
        const host=widget._payload.hosts[0];
        window.originalExecutive=host.items.slice();
        for (const [key_,lastvalue] of [['zfg.vpn.phase[1]','Central'],['zfg.ike.status["Central"]',1],['fgate.device.firmwares_avail',2]]){
          host.items.push({itemid:String(host.items.length+1),key_,lastvalue,name:key_,state:0,lastclock:widget._now()});
        }
        host.config.links.wan2={isp:"Metro Sur"};
        refresh();
    }''')
    page.locator('[data-executive]').click()
    expect(page.locator('.zfg-exec-grid strong')).to_have_count(7)
    expect(page.locator('[data-window]')).to_have_value('0')
    page.locator('[data-run]').click()
    expect(page.locator('[data-insights]')).to_contain_text('Disponibilidad ICMP ponderada')
    if '--screenshot22' in sys.argv:
        page.locator('.zfg-modal-card').screenshot(path='docs/ejecutivo-2.2.png')
    page.keyboard.press("Escape")
    expect(page.locator('.zfg-modal')).to_have_count(0)
    page.evaluate('widget._payload.hosts[0].items=originalExecutive;refresh()')
    page.locator('[data-noc]').click()
    expect(page.locator('.zfg-noc')).to_have_count(1)
    expect(page.locator('.zfg-noc tbody tr').first).to_be_visible()
    expect(page.locator('.zfg-noc .zfg-filters')).to_be_hidden()
    expect(page.locator('.zfg-sidebar')).to_be_hidden()
    page.locator('[data-noc]').click()
    expect(page.locator('.zfg-sidebar')).to_be_visible()
    for size in (320, 460, 810, 1800, 1280):
        page.evaluate("size => widget._body.parentElement.style.width=size+'px'", size)
        page.wait_for_function("!document.querySelector('.zfg-shell').getAnimations().length")
        bounds = page.evaluate("""() => {
            const g=document.querySelector('.zfg-main');
            return [g.scrollWidth-g.clientWidth, g.querySelector('.zfg-content').clientHeight];
        }""")
        assert bounds[0] <= 1 and bounds[1] > 80, (size, bounds)
    print("OK: responsive overview table, site map, NOC, group filtering and sorting")
    page.locator(".zfg-search input").fill("Barc")
    expect(page.locator(".zfg-fleet tbody tr:visible")).to_have_count(1)
    page.locator('[data-select="2"]').click()
    expect(page.locator(".zfg-title h2")).to_have_text("FG-Barcelona")
    assert any(c["fg_mode"] == "detail" and c["fg_hostid"] == "2" for c in calls)
    page.evaluate("""() => {
        const host=widget._payload.hosts[1];
        const ha = (key_,lastvalue)=>({key_,lastvalue,name:key_,lastclock:widget._now(),state:0});
        host.items.push(ha('ha.serialnumber[fgHaStatsSerial.1]','A'),
          ha('ha.primary.serialnumber[fgHaStatsMasterSerial.1]','A'),
          ha('ha.firmware[fgHaStatsFirmware.1]','v7.4.9'),
          ha('ha.serialnumber[fgHaStatsSerial.2]','B'),
          ha('ha.firmware[fgHaStatsFirmware.2]','v7.4.8'),
          ha('ha.sync.status[fgHaStatsSyncStatus.2]','0'));
        refresh();
    }""")
    page.locator('[data-tab="ha"]').click()
    expect(page.locator('.zfg-content')).to_contain_text("Primario")
    expect(page.locator('.zfg-content')).to_contain_text("Secundario")
    expect(page.locator('.zfg-content')).to_contain_text("Versiones de firmware distintas")
    page.locator(".zfg-search input").fill("")
    page.locator(".zfg-fleet-button").click()
    page.locator('[data-layout]').click()
    page.locator('[data-card-size]').fill('185')
    expect(page.locator('.zfg-summary button').first).to_have_css('flex-basis','185px')
    page.locator('[data-hide][value="4"]').uncheck()
    expect(page.locator('[data-sort="4"]')).to_have_count(0)
    page.locator('[data-defaults]').click()
    page.locator('[data-info="1"]').click()
    expect(page.locator('.zfg-drawer')).to_contain_text('FG-Madrid')
    page.locator('[data-dismiss]').click()
    page.locator('[data-renewals]').click()
    expect(page.locator('.zfg-drawer')).to_contain_text('FortiCare')
    page.locator('[data-dismiss]').click()
    page.locator('[data-global-report]').click()
    page.locator('[data-scope]').select_option('ICMP')
    page.locator('[data-compare]').check()
    page.locator('[data-run]').click()
    expect(page.locator('.zfg-consolidated')).to_contain_text('Δ')
    page.keyboard.press('Escape')
    page.evaluate("""async () => {
        widget._payload.hosts=widget._payload.hosts.slice(0,1);
        widget._payload.settings.executive=3;
        widget._payload.settings.brand='Red Norte';
        refresh();
        await widget.promiseReady();
    }""")
    expect(page.locator('.zfg-executive')).to_contain_text('Red Norte')
    expect(page.locator('.zfg-executive')).to_contain_text('Fibra Norte')
    expect(page.locator('.zfg-executive')).to_contain_text('100.000%')
    page.evaluate("widget._payload.settings.executive=0;refresh()")
    print("OK: saved columns, drawer, calendar, previous period and scheduled report readiness")
    for size in (5, 10, 25, 50, 100, 250):
        page.evaluate("""n=>{
            const host=widget._payload.hosts[0];
            widget._payload.hosts=Array.from({length:n},(_,i)=>({...host,hostid:String(i+1),name:'Sede '+i}));
            refresh();
        }""", size)
        expect(page.locator(".zfg-fleet tbody tr")).to_have_count(min(size, 50))
        if size == 50:
            page.locator('[data-pulse="traffic"]').click()
            assert page.locator('.zfg-pulse-list').evaluate('(el)=>el.clientHeight===336 && el.scrollHeight>336')
            page.locator('[data-pulse="traffic"]').click()
        if size > 50:
            page.locator('[data-forward]').click()
            expect(page.locator('[data-pagination]')).to_contain_text("2 /")
            page.locator('[data-back]').click()
    print("OK: HA roles, differing versions, 5/10/25/50/100/250 hosts in Chromium")
    page.evaluate("""() => {
        widget._fleet=false;
        widget._selected_tab='overview';
        widget._selected_hostid='1';
        const h=widget._payload.hosts[0];
        widget._payload.hosts=[h];
        h.interfaces_meta={42:{type:2,main:1,ip:'192.0.2.8'}};
        h.items.forEach(it=>it.lastclock=widget._now()-1000);
        refresh();
    }""")
    expect(page.locator('.zfg-content [role=status]')).to_contain_text("Métricas sin actualizar")
    expect(page.locator('.zfg-content [role=status]')).to_contain_text('SNMP · sin lectura reciente')
    expect(page.locator('[data-vpn-open] strong')).to_have_text('—')
    page.locator('[data-vpn-open]').click()
    expect(page.locator('.zfg-vpn')).to_contain_text('Caídas confirmadas · —')
    page.evaluate("""async () => {
        const host=widget._payload.hosts[0];
        widget._client.cache.clear();
        widget._client.detail=async()=>({hostid:host.hostid,items:[]});
        await widget._loadDetail(document.querySelector('.zfg-main'),host);
    }""")
    expect(page.locator('[role=alert]')).to_contain_text('Detalle incompleto')
    assert page.evaluate('widget._payload.hosts[0].items.length') > 0
    page.evaluate("""async () => {
        widget._update_abort_controller=new AbortController();
        window.saved=widget._payload;
        window.realFetch=window.fetch;
        window.fetch=async()=>new Response("private body",{status:503});
        await widget.promiseUpdate();
    }""")
    expect(page.locator('[role=alert]')).to_contain_text('HTTP 503')
    expect(page.locator('[role=alert]')).not_to_contain_text('private body')
    page.evaluate("""() => {
        widget._startUpdating=()=>widget.promiseUpdate();
        widget.processUpdateResponse=r=>widget.setContents(r);
        window.fetch=async()=>new Response(JSON.stringify({body:'<div class="obsernia-fortigate-root"></div>',fortigate:window.saved}));
    }""")
    page.locator('[data-retry]').click()
    expect(page.locator('.zfg-header')).to_contain_text('192.0.2.8')
    page.evaluate(r"""() => {
        window.fetch=window.realFetch;
        const h=widget._payload.hosts[0];
        h.items=h.items.filter(it=>!/^(net\.if\.|sdwan_health\.|vpn\.tunnel\.status|zfg\.ike\.|zfg\.vpn\.)/.test(it.key_));
        for(const it of h.items)it.lastclock=widget._now()-30;
        h.items.find(it=>it.key_.startsWith('vpn.tunnel.active')).lastvalue='142';
        widget._selected_tab='overview';
        refresh();
    }""")
    expect(page.locator('[data-vpn-open] strong')).to_have_text('—')
    page.locator('[data-vpn-open]').click()
    expect(page.locator('.zfg-content')).to_contain_text("142")
    expect(page.locator('[data-discovery]')).to_contain_text("Tiempo agotado")
    expect(page.locator('[data-discovery]')).not_to_contain_text("net.if.walk")
    page.locator('[data-tab="interfaces"]').click()
    expect(page.locator('[data-discovery]')).to_contain_text("Deshabilitados por descubrimiento 5")
    expect(page.locator('[data-discovery]')).not_to_contain_text("vpn.tunnel.walk")
    page.locator('.zfg-fleet-button').click()
    expect(page.locator('.zfg-fleet')).to_contain_text('Sin selectores')
    page.locator('[data-inspect]').first.click()
    expect(page.locator('.zfg-audit')).to_contain_text('net.if.walk')
    expect(page.locator('.zfg-audit')).to_contain_text('vpn.tunnel.discovery')
    print("OK: active IPsec counter, missing objects, LLD diagnostics and drill-down")
    page.evaluate("widget.onDeactivate()")
    print("OK: stale data, incomplete detail, HTTP failure and retry")
    assert not errors, errors
    print("OK: overview, filters, history, modal, SD-WAN, fleet, search, lazy detail")
    browser.close()
