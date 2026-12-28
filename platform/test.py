"""Offline widget and collector smoke checks."""
import json
from pathlib import Path
from unittest.mock import patch
from playwright.sync_api import sync_playwright
import collect

root=Path(__file__).resolve().parent
assets=root/'zfg_health/assets'
with patch.object(collect,'status',return_value=True):
    row=collect.sample()
assert 0<=row['cpu']<=100 and 0<=row['ram']<=100
assert row['mount']==0 or row['faz']>=0
template=json.loads((root/'health.json').read_text())['zabbix_export']['templates'][0]
assert template['items'][0]['allowed_hosts']=='127.0.0.1'
assert len(set(i['key'] for i in template['items']))==len(template['items'])
data=dict(now=row['ts'],local=dict(row,cores=4,cpu=14,ram=37,ramTotal=16*2**30,disk=21,diskTotal=70*2**30,
    diskFree=55*2**30,home=3,homeTotal=120*2**30,homeFree=116*2**30,db=2.3*2**30,growth=80,rootGrowth=100,
    mount=1,faz=0.002,fazFree=4.5*2**30,fazTotal=4.6*2**30,capacityTime=row['ts']-3600,eta=423),
    problems=[],delivery=None,series={k:[i%40+10 for i in range(60)] for k in ['cpu','ram','disk','rate']},
    metrics=dict(rate=126,cache=26,snmp=34,pre=15,queue=0,unsupported=0,count=7648))
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    page=b.new_page()
    page.set_content('<style>body{margin:0}</style><div class="zfg-health"></div>')
    page.add_style_tag(path=str(assets/'css/health.css'))
    page.add_script_tag(content='class CWidget{_body=document.body;setContents(){}}\n'+
                         (assets/'js/health.js').read_text()+'\nwindow.w=new WidgetZfgHealth()')
    def render():
        page.evaluate('d=>w.setContents({health:d})',data)
    for width in (1920,1366,390):
        page.set_viewport_size(dict(width=width,height=int(width*9/16)))
        render()
        assert page.evaluate('document.body.scrollWidth')<=width
        if width>1000:
            assert page.evaluate('document.body.scrollHeight')<=int(width*9/16)
        page.get_by_text('24 h',exact=True).click()
        assert page.evaluate('w.day')
        page.get_by_text('1 h',exact=True).click()
        assert not page.evaluate('w.day')
    data['problems']=[dict(name='<img src=test>',severity=4,clock=data['now'])]
    render()
    assert page.locator('.bad').count()==1 and not page.locator('img').count()
    data.clear()
    render()
    assert page.inner_text('.empty')=='Sin datos'
print('Platform checks OK')
