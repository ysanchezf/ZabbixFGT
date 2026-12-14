"""Optional smoke test with simulated Zabbix responses. Run from the repository root."""
import json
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

hosts = []
for i, name in enumerate(["Madrid", "Barcelona", "Sevilla", "Valencia", "Lima", "Bogotá"], 1):
    events = []
    if i in (1, 3):
        events.append(dict(name="Interface port10(LAN): Link down", severity=2 if i == 1 else 5,
                           eventid="91", triggerid="14", acknowledged=True, clock=now - 660))
    hosts.append(dict(name=f"FG-{name}", hostid=str(i), enabled=True, maintenance=i == 6,
                      items=[] if i == 4 else items[:4] if i != 1 else items, detail=i == 1,
                      problems=events, problem_count=len(events)))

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
            onInitialize() {} onDeactivate() {} onResize() {} onClearContents() {}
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
    }""", dict(hosts=hosts, settings=settings, generated_at=now))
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
    page.keyboard.press("Escape")
    expect(page.locator(".zfg-modal")).to_have_count(0)
    page.locator('[data-tab="sdwan"]').click()
    expect(page.locator(".zfg-sdwan")).to_have_count(1)
    page.locator(".zfg-fleet-button").click()
    expect(page.locator(".zfg-fleet tbody tr")).to_have_count(6)
    expect(page.locator(".zfg-fleet tbody tr").first).to_contain_text("Sevilla")
    page.locator(".zfg-search input").fill("Barc")
    expect(page.locator(".zfg-fleet tbody tr:visible")).to_have_count(1)
    page.locator('[data-select="2"]').click()
    expect(page.locator(".zfg-title h2")).to_have_text("FG-Barcelona")
    assert any(c["fg_mode"] == "detail" and c["fg_hostid"] == "2" for c in calls)
    page.evaluate("widget.onDeactivate()")
    assert not errors, errors
    print("OK: overview, filters, history, modal, SD-WAN, fleet, search, lazy detail")
    browser.close()
