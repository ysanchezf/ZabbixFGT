"""Run from repo root. Test the log reader against real file rotation."""
from pathlib import Path
from tempfile import TemporaryDirectory
import runpy

m=runpy.run_path('scripts/threats.py')
now=1800000000
def line(kind='ips',action='dropped',age=30):
    return (f'<189>date=2026-12-28 devid="FGT001" eventtime={now-age}000000000 '
            f'type="utm" subtype="{kind}" action={action} severity=critical srccountry="Costa Rica" srcip=192.0.2.1\n')

with TemporaryDirectory() as d:
    log,db,out=[Path(d)/k for k in ('fortigate.log','state','out')]
    def tick(t=now):
        return m['collect'](log,db,out,t)['devices']
    log.touch()
    assert tick()=={}
    log.write_text(line()+line('ips','detected')+line('waf')+line('anomaly')+line('dns')+line(age=86400))
    row=tick()['FGT001']
    assert row['ips']==2 and row['critical']==4 and row['blocked']==row['detected']==row['waf']==row['anomaly']==1
    assert row['countries']==['Costa Rica'] and any(b['src']=='192.0.2.1' for b in row['signals']) and 'srcip=' not in out.read_text()
    assert tick()['FGT001']==row
    with log.open('a') as f:
        f.write(line(action='reset'))
    log.rename(str(log)+'.1')
    log.write_text(line('waf').rstrip())
    assert tick()['FGT001']==row
    with log.open('a') as f:
        f.write('\n')
    assert tick()['FGT001']['waf']==2
    assert tick(now+86400)=={}

# Recreate the original failed cycle, with nine consumed records and no counts.
import sqlite3
with TemporaryDirectory() as d:
    log,db,out=[Path(d)/k for k in ('fortigate.log','state','out')]
    log.write_text(line('waf').replace('devid=', 'dev_id=').replace('date=', 'port=1 port=2 date=')*9)
    collect=lambda: m['collect'](log,db,out,now)['devices']
    assert collect()['FGT001']['waf']==9
    con=sqlite3.connect(db)
    with con:
        con.execute('DELETE FROM events')
        con.execute('PRAGMA user_version=0')
    assert collect()['FGT001']['waf']==9
    with con:
        con.execute('PRAGMA user_version=0')
    assert collect()['FGT001']['waf']==9
    assert collect()['FGT001']['waf']==9
    con.close()
    with log.open('a') as f:
        f.write(line().replace('devid=', 'devid="FGT002" devid='))
        f.write(line().replace('devid=', 'unknown='))
        f.write(line().replace('eventtime=', 'unknown='))
    import io, contextlib
    report=io.StringIO()
    with contextlib.redirect_stdout(report):
        assert not collect()['FGT001']['ips']
    for reason in ['conflicto_devid','serie_ausente_o_invalida','fecha_ausente_o_invalida']:
        assert reason in report.getvalue()
    assert 'FGT002' not in report.getvalue()

receiver = runpy.run_path('scripts/fortianalyzer-ips.py')
source = 'ruleset(name="FortiAnalyzer") {\n# /var/log/fortianalyzer/fortigate.log 10514\n}'
for old in ('guard','expanded','strict_ips','strict_all'):
    before = source.replace('{','{'+receiver[old])
    after = receiver['filtered'](before,'ips,anomaly,waf')
    assert receiver['strict_all'] in after and receiver['filtered'](after,'ips,anomaly,waf') == after
    assert receiver['filtered'](after) == after
import re
regex = receiver['strict_all'].split("tolower($rawmsg), '")[1].split("'")[0].replace('\\\\','\\')
regex = regex.replace('[[:space:]]',r'\s')
with TemporaryDirectory() as d:
    log,db,out=[Path(d)/k for k in ('fortigate.log','state','out')]
    with log.open('w') as f:
        for kind in ['waf','anomaly','ips']:
            for act in ['Detected','blocked','DROPPED','deny','monitor','passthrough','reset','denied','drop','block','detect','reset_client','unknown']:
                for val in [act, '"'+act+'"']:
                    msg=line(kind,val).replace(' type=', ' msg="test action=blocked text" type=')
                    ok=act.lower() in ('detected','blocked','dropped','deny')
                    assert bool(re.search(regex,msg.lower()))==ok
                    assert bool(m['parse'](msg.encode()))==ok
                    f.write(msg)
    collect=lambda: m['collect'](log,db,out,now)['devices']['FGT001']
    row=collect()
    assert row['ips']==row['anomaly']==row['waf']==8 and row['blocked']==6 and row['detected']==2
    with sqlite3.connect(db) as con:
        con.execute('UPDATE events SET n=99')
        con.execute('PRAGMA user_version=1')
    assert collect()==collect()==row

with TemporaryDirectory() as d:
    log,db,out=[Path(d)/k for k in ('fortigate.log','state','out')]
    def msg(action):
        return line(action=action).replace('srcip=', 'attack="Test signature" dstip=2001:db8::10 srcip=')
    log.write_text(msg('dropped')*2+msg('blocked')+msg('deny')+msg('detected')+line('waf','blocked')+line('anomaly','deny'))
    collect=lambda: m['collect'](log,db,out,now)['devices']['FGT001']
    row=collect()
    assert row['blocked']==4 and row['detected']==1
    blocks=[b for b in row['signals'] if b['kind']=='ips' and b['action']!='detected']
    assert {b['action']:b['n'] for b in blocks}=={'dropped':2,'blocked':1,'deny':1}
    assert all(b['attack']=='Test signature' and b['dst']=='2001:db8::10' for b in blocks)
    with sqlite3.connect(db) as con:
        con.execute('DELETE FROM signals')
        con.execute('PRAGMA user_version=2')
    assert collect()==row==collect()
    assert m['collect'](log,db,out,now+86400)['devices']=={}
    with sqlite3.connect(db) as con:
        assert con.execute('SELECT COUNT(*) FROM signals').fetchone()[0]==0

alerts=runpy.run_path('scripts/threats-teams.py')
with TemporaryDirectory() as d:
    log,db,out,state=[Path(d)/k for k in ('fortigate.log','state','out','state.json')]
    def waf(serial='FGT001'):
        return line('waf','detected').replace('FGT001',serial).replace('srcip=',
            'eventid=201 httpmethod=GET profile="web test" hostname=test.example url="/path?token=secret" srcip=')
    log.write_text(waf()+line('anomaly','dropped').replace('srcip=','attack="UDP Flood" threshold=150 rate=222 srcip='))
    row=m['collect'](log,db,out,now)['devices']['FGT001']
    assert 'secret' not in out.read_text()
    bykind={r['kind']:r for r in row['signals']}
    assert bykind['waf']['extra']['path']=='/path' and bykind['anomaly']['extra']['rate']=='222'
    with sqlite3.connect(db) as con:
        con.execute('PRAGMA user_version=3')
    assert m['collect'](log,db,out,now)['devices']['FGT001']==row
    sent=[]
    config=alerts['DEFAULTS']|{'locations':{'FGT001':'A','FGT002':'B','FGT003':'C'}}
    cycle=lambda t,send=sent.extend: alerts['cycle'](db,state,config,t,send)
    cycle(now-60)
    assert not sent
    log.write_text(log.read_text()+waf('FGT002')+waf('FGT003')+line('ips','blocked')*96+
                   line('anomaly','detected').replace('severity=critical','severity=high'))
    m['collect'](log,db,out,now)
    try:
        cycle(now,lambda batch: (_ for _ in ()).throw(RuntimeError()))
        assert False
    except RuntimeError:
        pass
    cycle(now)
    assert len(sent)==6 and sum(level=='Disaster' for level,_ in sent)==3
    assert any('localidades' in s for _,s in sent) and any('eventos en 5' in s for _,s in sent)
    cycle(now+60)
    assert len(sent)==6
    assert not list(alerts['rules']([(now,'FGT001','test','192.0.2.2','blocked','ips','critical','')],now,config))
    assert not list(alerts['rules']([(now-601,'FGT001','test','','detected','ips','critical','')],now,config))
    assert not list(alerts['rules']([(now,'FGT001','test','','detected','ips','low','')],now,config))
