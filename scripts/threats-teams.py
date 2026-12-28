"""Send an optional, bounded FortiAnalyzer digest via Teams Workflow."""
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlsplit
import datetime
import http.client
import json
import os
import re
import sqlite3
import tempfile
import time

DB=Path('/var/lib/zfg-threats/state.sqlite')
STATE=Path('/var/lib/zfg-threat-alerts/state.json')
CONFIG=Path('/etc/zfg-threat-alerts/settings.json')
DEFAULTS={'volume':100,'sites':3,'cooldown_minutes':15,'locations':{}}


def safe(value):
    return re.sub(r'[^a-zA-Z0-9À-ÿ_ .:/-]', ' ', value)[:80]


def rules(rows, now, settings):
    # Each rule counts messages. No notification per repeated signature or selector.
    heavy=defaultdict(list)
    sites=defaultdict(set)
    groups=defaultdict(list)
    latest={}
    for ts,serial,name,src,action,kind,sev,device in rows:
        if not now-600<ts<=now:
            continue
        if src:
            location=settings['locations'].get(serial)
            if location:
                sites[src].add(location)
                latest[src]=max(ts,latest.get(src,0))
            if ts>now-300:
                heavy[src].append(ts)
        if action=='detected' and sev in ('critical','high'):
            groups[serial,kind,sev].append((ts,device or serial,name or 'Sin firma',src or 'Sin IP'))
    for (serial,kind,sev),items in groups.items():
        ts,device,name,src=max(items)
        yield ('|'.join((serial,kind,sev)),ts,'Disaster' if sev=='critical' else 'High',
               f'{safe(device)} · {kind.upper()} · {len(items)} detecciones sin bloqueo en 10 min · {safe(name)} · {src}')
    for src,times in heavy.items():
        if len(times)>=settings['volume']:
            yield 'volume|'+src,max(times),'High',f'{src} · {len(times)} eventos en 5 min'
    for src,places in sites.items():
        if len(places)>=settings['sites']:
            last=latest[src]
            yield 'sites|'+src,last,'High',f'{src} · {len(places)} localidades en 10 min'


def deliver(hook, messages):
    u=urlsplit(hook)
    if not (u.scheme=='https' and u.port in (None,443) and not u.username and not u.fragment
            and (u.hostname or '').endswith(('.environment.api.powerplatform.com','.logic.azure.com'))):
        raise ValueError('Workflow')
    level='Disaster' if any(level=='Disaster' for level,_ in messages) else 'High'
    body=[dict(type='TextBlock',wrap=True,color='Attention',weight='Bolder',
               text=f'ZabbixFGT · Amenazas · {level} · {len(messages)} grupos'),
          dict(type='TextBlock',text=datetime.datetime.now().astimezone().isoformat(timespec='seconds'))]
    for severity,text in sorted(messages)[:12]:
        body.append(dict(type='TextBlock',wrap=True,text=severity+' · '+text))
    if len(messages)>12:
        body.append(dict(type='TextBlock',wrap=True,text=f'{len(messages)-12} grupos adicionales. Consulte FortiAnalyzer.'))
    payload={'type':'message','attachments':[{'contentType':'application/vnd.microsoft.card.adaptive',
        'contentUrl':None,'content':{'type':'AdaptiveCard','version':'1.4','body':body}}]}
    conn=http.client.HTTPSConnection(u.hostname,timeout=15)
    try:
        conn.request('POST',u.path+('?' + u.query if u.query else ''),json.dumps(payload),{'Content-Type':'application/json'})
        if not 200<=conn.getresponse().status<300:
            raise RuntimeError('HTTP')
    finally:
        conn.close()


def cycle(db, state, settings, now, send):
    for k in ('volume','sites','cooldown_minutes'):
        if type(settings[k]) is not int or settings[k]<1:
            raise ValueError(k)
    old=json.loads(state.read_text()) if state.exists() else {'start':now,'sent':{}}
    cooldown=settings['cooldown_minutes']*60
    sent={k:v for k,v in old['sent'].items() if now-v<max(600,cooldown)}
    with sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True,timeout=10) as con:
        rows=con.execute('SELECT ts,serial,attack,src,action,kind,severity,device FROM signals WHERE ts>? AND ts<=?',
                         (max(old['start'],now-600),now)).fetchall()
    due=[]
    for key,ts,level,detail in rules(rows,now,settings):
        if key not in sent or (now-sent[key]>=cooldown and ts>sent[key]):
            due.append((level,detail))
            sent[key]=now
    if due:
        send(due)
    with tempfile.NamedTemporaryFile('w',dir=state.parent,delete=False) as f:
        json.dump({'start':old['start'],'sent':sent},f)
    os.replace(f.name,state)
    print('Grupos enviados:',len(due))


if __name__=='__main__':
    try:
        hook=(Path(os.environ['CREDENTIALS_DIRECTORY'])/'workflow').read_text().strip()
        cycle(DB,STATE,json.loads(CONFIG.read_text()),int(time.time()),lambda batch:deliver(hook,batch))
    except Exception as e:
        raise SystemExit('Fallo en alertas FortiAnalyzer: '+type(e).__name__) from None
