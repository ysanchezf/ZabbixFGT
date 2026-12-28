"""Local daily capacity measurements for Rocky Linux. No SQL or network calls."""
import datetime as dt
import fcntl
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile

STATE = Path('/var/lib/zfg-capacity')
DB = Path('/var/lib/mysql/zabbix')
DAY = 86400


def report(rows):
    now = rows[-1]
    window = [r for r in rows if now['ts'] - r['ts'] <= 30 * DAY and
              r['total'] == now['total'] and r['device'] == now['device']]
    elapsed = (now['ts'] - window[0]['ts']) / DAY
    reached = now['used'] >= .8 * now['total']
    out = dict(now, samples=len(window), days_to_80=0 if reached else None,
               root_mib_day=None, db_mib_day=None, status='umbral alcanzado' if reached else 'recopilando')
    if len(window) >= 7 and elapsed >= 7:
        for key, field in [('db', 'db_mib_day'), ('used', 'root_mib_day')]:
            rate = (now[key] - window[0][key]) / elapsed
            out[field] = round(rate / 1048576, 2)
        if not reached:
            out['status'] = 'sin crecimiento neto'
            if rate > 0:
                out['days_to_80'] = math.ceil((.8 * now['total'] - now['used']) / rate)
                out['status'] = 'estimación lineal'
    return out


def collect():
    usage = os.statvfs('/')
    if not DB.is_dir():
        raise SystemExit('Verifique el directorio de la base de datos')
    size = int(subprocess.check_output(['du', '-sx', '-B1', str(DB)]).split()[0])
    now = dt.datetime.now().astimezone()
    return dict(date=now.date().isoformat(), ts=int(now.timestamp()), db=size,
                total=usage.f_blocks * usage.f_frsize, device=os.stat('/').st_dev,
                used=(usage.f_blocks - usage.f_bfree) * usage.f_frsize,
                available=usage.f_bavail * usage.f_frsize)


def save(row, directory=STATE):
    target = directory / 'daily.json'
    with (directory / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        rows = json.loads(target.read_text())['history'] if target.exists() else []
        if rows and row['ts'] < rows[-1]['ts']:
            raise ValueError('Revise la hora del servidor')
        rows = [r for r in rows if r['date'] != row['date']][-365:] + [row]
        summary = report(rows)
        with tempfile.NamedTemporaryFile(mode='w', dir=directory, delete=False) as tmp:
            json.dump(dict(history=rows, summary=summary), tmp)
            tmp.flush()
            os.fsync(tmp.fileno())
        os.replace(tmp.name, target)
        print(json.dumps(summary, ensure_ascii=False, indent=2))


def install():
    if os.geteuid() != 0:
        raise SystemExit('Ejecute con sudo')
    collect()
    path = '/usr/local/sbin/zfg-capacity.py'
    if Path(__file__).resolve() != Path(path):
        subprocess.run(['install','-m','0755',__file__,path], check=True)
    for kind, body in [('service', """[Service]
Type=oneshot
StateDirectory=zfg-capacity
StateDirectoryMode=0700
UMask=0077
ExecStart=/usr/bin/python3 -I /usr/local/sbin/zfg-capacity.py
ProtectSystem=strict
ProtectHome=true
PrivateNetwork=true
NoNewPrivileges=true
Nice=15
"""), ('timer', """[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true
[Install]
WantedBy=timers.target
""")]:
        unit = Path('/etc/systemd/system/zfg-capacity.' + kind)
        unit.write_text('[Unit]\nDescription=ZabbixFGT capacidad diaria\n' + body)
        subprocess.run(['restorecon', str(unit), path], check=True)
    for args in [['daemon-reload'], ['start','zfg-capacity.service'], ['enable','--now','zfg-capacity.timer']]:
        subprocess.run(['systemctl', *args], check=True)


if __name__ == '__main__':
    if sys.argv[1:] == ['--install']:
        install()
    elif sys.argv[1:] == ['--show']:
        print(json.dumps(json.loads((STATE / 'daily.json').read_text())['summary'], indent=2, ensure_ascii=False))
    elif len(sys.argv) == 1:
        save(collect())
    else:
        raise SystemExit('Uso: capacity.py [--install|--show]')
