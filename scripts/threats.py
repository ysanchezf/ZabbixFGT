"""FortiAnalyzer native KV -> local 24 h aggregate. Never publish raw records."""
from collections import Counter
import datetime as dt
import json
import ipaddress
import os
import re
import sqlite3
import tempfile
import time
from pathlib import Path

LOG = Path('/var/log/fortianalyzer/fortigate.log')
DB = Path('/var/lib/zfg-threats/state.sqlite')
OUT = Path('/var/lib/zfg-threats-public/summary.json')
PAIR = re.compile(r'(?:^|\s)(\w+)=("(?:[^"\\]|\\.)*"|[^\s"]+)')
KINDS = {'ips', 'anomaly', 'waf'}
ACTIONS = {'blocked', 'dropped', 'deny', 'detected'}


WANTED = set('type subtype devid dev_id eventtime date time tz dtime action srccountry severity attack attackid srcip dstip devname eventid eventtype anomaly signature httpmethod hostname url proto dstport profile policyid threshold rate'.split())


def ip(value):
    try:
        return str(ipaddress.ip_address(value)) if '%' not in value else ''
    except ValueError:
        return ''


def parse(raw, details=None):
    fields = {}
    for key, value in PAIR.findall(re.sub(r'^<\d+>', '', raw.decode('utf-8', 'replace'))):
        if key not in WANTED:
            continue
        value = value.strip('"')
        if key in fields and fields[key] != value:
            raise ValueError('conflicto_' + key)
        fields[key] = value
    kind = fields.get('subtype')
    if fields.get('type') != 'utm' or kind not in KINDS:
        return
    action = fields.get('action','').lower()
    if action not in ACTIONS:
        return
    serial = (fields.get('devid') or fields.get('dev_id','')).upper()
    if fields.get('dev_id') and fields['dev_id'].upper() != serial:
        raise ValueError('conflicto_serie')
    if not re.fullmatch('[A-Z0-9_-]{6,64}', serial):
        raise ValueError('serie_ausente_o_invalida')
    ts = fields.get('eventtime') or fields.get('dtime','')
    if ts.isascii() and ts.isdigit() and len(ts) in (10,13,16,19):
        clock = int(ts[:10])
    else:
        try:
            stamp = fields['date']+' '+fields['time']+fields['tz']
            clock = int(dt.datetime.strptime(stamp,'%Y-%m-%d %H:%M:%S%z').timestamp())
        except (KeyError, ValueError, OverflowError, OSError):
            raise ValueError('fecha_ausente_o_invalida') from None
    outcome = 'detected' if action == 'detected' else 'blocked'
    country = fields.get('srccountry','').strip()[:64]
    if country.lower() in ('reserved','unknown','n/a','-', 'private'):
        country = ''
    if details is not None:
        def clean(key, limit=64):
            return ' '.join(fields.get(key,'').split())[:limit]
        name = clean('attack',160) or clean('signature',160) or clean('anomaly',160)
        aid = clean('attackid',20) or clean('eventid',20)
        if not name:
            name = (clean('eventtype')+' '+('ID '+aid if aid else '')).strip()
        severity = clean('severity',16).lower() or 'unknown'
        extra = {k:clean(k) for k in ('proto','dstport','policyid','profile','threshold','rate') if clean(k)}
        if aid:
            extra['signature']=aid
        if kind=='waf':
            for k in ('hostname','httpmethod'):
                if clean(k):
                    extra[k]=clean(k)
            # Do not expose query strings, fragments, credentials or absolute URLs.
            path = re.split(r'[?#;]',clean('url',160),1)[0]
            if path.startswith('/') and not path.startswith('//'):
                extra['path']=path
        details.append((clock,serial,name,ip(clean('srcip')),country,ip(clean('dstip')),action,
                        kind,severity,json.dumps(extra,ensure_ascii=False,sort_keys=True),clean('devname')))
    return clock, serial, kind, outcome, int(fields.get('severity','').lower()=='critical'), country


INSERT_DETAIL = 'INSERT INTO signals VALUES (?,?,?,?,?,?,?,?,?,?,?)'


def backfill(con, f, pos, cutoff, now):
    # Only previously consumed complete records. Never increment aggregate counters.
    start = max(0, pos-32*1024**2)
    f.seek(start)
    if start:
        f.readline(65537)
    while f.tell()<pos:
        line = f.readline(65537)
        if not line or f.tell()>pos:
            break
        if not line.endswith(b'\n'):
            while line and f.tell()<pos and not line.endswith(b'\n'):
                line = f.readline(65537)
            continue
        detail = []
        try:
            parse(line,detail)
        except ValueError:
            continue
        if detail and cutoff<detail[0][0]<=now+60:
            con.execute(INSERT_DETAIL,detail[0])


def collect(log=LOG, db=DB, out=OUT, now=None):
    now = now or int(time.time())
    con = sqlite3.connect(db)
    con.executescript("""
        PRAGMA max_page_count=65536;
        CREATE TABLE IF NOT EXISTS cursors(id TEXT PRIMARY KEY, pos INTEGER, anchor BLOB);
        CREATE TABLE IF NOT EXISTS events(ts INTEGER, serial TEXT, kind TEXT, outcome TEXT,
            critical INTEGER, country TEXT, n INTEGER,
            PRIMARY KEY(ts,serial,kind,outcome,critical,country)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS signals(ts INTEGER, serial TEXT, attack TEXT,
            src TEXT, country TEXT, dst TEXT, action TEXT, kind TEXT, severity TEXT, extra TEXT, device TEXT);
        CREATE INDEX IF NOT EXISTS signals_time ON signals(ts);
        CREATE TABLE IF NOT EXISTS meta(start INTEGER, gap INTEGER);
    """)
    with con:
        con.execute('BEGIN IMMEDIATE')
        if not con.execute('SELECT 1 FROM meta').fetchone():
            con.execute('INSERT INTO meta VALUES (?,0)', (now,))
        cutoff = now-86400
        con.execute('DELETE FROM events WHERE ts<=?', (cutoff,))
        con.execute('DELETE FROM signals WHERE ts<=?', (cutoff,))
        version = con.execute('PRAGMA user_version').fetchone()[0]
        # Old aggregates merged monitor with detected. Rebuild once from
        # retained plain logs so excluded actions cannot survive the upgrade.
        if version < 2:
            con.execute('DELETE FROM events')
            con.execute('DELETE FROM cursors')
            con.execute('UPDATE meta SET start=?, gap=0', (now,))
        if version < 4:
            con.execute('DELETE FROM signals')
            con.execute('DROP TABLE IF EXISTS blocks')
        con.execute('PRAGMA user_version=4')
        previous = dict((i,(pos,a)) for i,pos,a in con.execute('SELECT * FROM cursors'))
        seen = set()
        gap = False
        rejected = Counter()
        budget = 64*1024*1024
        pending = False
        # The rotation policy delays compression of .1. Resume by inode after rename.
        for path in (Path(str(log)+'.1'),log):
            try:
                f = path.open('rb')
            except FileNotFoundError:
                if path == log:
                    raise
                continue
            with f:
                st = os.fstat(f.fileno())
                key = f'{st.st_dev}:{st.st_ino}'
                if key in seen:
                    continue
                seen.add(key)
                pos,anchor = previous.get(key,(0,b''))
                f.seek(max(0,pos-len(anchor)))
                if st.st_size < pos or f.read(len(anchor)) != anchor:
                    gap = True
                    pos = 0
                if 2 <= version < 4 and pos:
                    backfill(con,f,pos,cutoff,now)
                f.seek(pos)
                while budget>0 and f.tell()<st.st_size:
                    line = f.readline(65537)
                    if not line.endswith(b'\n'):
                        if len(line)<=65536:
                            f.seek(-len(line),1)
                            break
                        # Never let one oversized message block subsequent rotations.
                        while line and not line.endswith(b'\n'):
                            line=f.readline(65537)
                            budget-=len(line)
                        rejected['linea_larga'] += 1
                        continue
                    budget -= len(line)
                    try:
                        detail = []
                        event = parse(line,detail)
                        if event is None or event[0]<=cutoff:
                            continue
                        if event[0]>now+60:
                            raise ValueError('fecha_futura')
                    except ValueError as error:
                        rejected[str(error)] += 1
                        continue
                    con.execute('INSERT INTO events VALUES (?,?,?,?,?,?,1) ON CONFLICT DO UPDATE SET n=n+1',event)
                    if detail:
                        con.execute(INSERT_DETAIL,detail[0])
                pos = f.tell()
                pending |= pos<st.st_size
                f.seek(max(0,pos-64))
                con.execute('INSERT OR REPLACE INTO cursors VALUES (?,?,?)',(key,pos,f.read(min(64,pos))))
        if previous and not seen.intersection(previous):
            gap = True
        for key in previous.keys()-seen:
            con.execute('DELETE FROM cursors WHERE id=?',(key,))
        if gap or rejected:
            con.execute('UPDATE meta SET gap=?',(now,))
        start,last_gap = con.execute('SELECT * FROM meta').fetchone()
        devices = {}
        query = """SELECT serial,kind,outcome,country,SUM(n),SUM(n*critical),MAX(ts)
                   FROM events WHERE ts<=? GROUP BY serial,kind,outcome,country"""
        for serial,kind,action,country,n,crit,last in con.execute(query,(now,)):
            row = devices.setdefault(serial,dict(ips=0,waf=0,anomaly=0,critical=0,blocked=0,
                                                 detected=0,reset=0,other=0,last=0,countries={}))
            row[kind] += n
            if kind=='ips':
                row[action] += n
            row['critical'] += crit
            row['last'] = max(last,row['last'])
            if country and len(row['countries'])<256:
                row['countries'][country] = True
        for row in devices.values():
            row['countries'] = sorted(row['countries'])
        # Bound the detail index separately from the full counters.
        con.execute('DELETE FROM signals WHERE rowid IN (SELECT rowid FROM signals ORDER BY ts DESC,rowid DESC LIMIT -1 OFFSET 20000)')
        # Keep per-event timestamps for rolling windows. No full log messages.
        grouped = """SELECT serial,attack,src,country,dst,action,kind,severity,extra,group_concat(ts)
            FROM signals WHERE ts<=? GROUP BY serial,attack,src,country,dst,action,kind,severity,extra
            ORDER BY MAX(ts) DESC,MAX(rowid) DESC LIMIT 1000"""
        remaining = 3100000
        for serial,name,src,country,dst,action,kind,sev,extra,times in con.execute(grouped,(now,)):
            if serial not in devices:
                continue
            stamps = sorted(map(int,times.split(',')))
            hit = dict(ts=stamps[-1],attack=name,src=src,country=country,dst=dst,action=action,
                       kind=kind,severity=sev,extra=json.loads(extra),times=stamps,n=len(stamps))
            remaining -= len(json.dumps(hit,ensure_ascii=False).encode())+1
            if remaining<0:
                break
            devices[serial].setdefault('signals',[]).append(hit)
    con.close()
    report = dict(now=now,partial=bool(start>cutoff or last_gap>cutoff or pending),devices=devices)
    with tempfile.NamedTemporaryFile('w', dir=out.parent, delete=False) as tmp:
        try:
            json.dump(report,tmp,ensure_ascii=False,separators=(",",":"))
            tmp.flush()
            os.fchmod(tmp.fileno(),0o640)
            os.replace(tmp.name,out)
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    print(f'Equipos con eventos: {len(devices)}. Filas inválidas del ciclo: {sum(rejected.values())} {dict(rejected)}. Pendiente: {pending}')
    return report


if __name__=='__main__':
    collect()
