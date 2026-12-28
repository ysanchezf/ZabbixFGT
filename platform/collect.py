"""Minimal local sample for ZFG-PLATFORM. Never forward raw logs."""
import datetime
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time


def ticks():
    values = list(map(int, Path('/proc/stat').read_text().splitlines()[0].split()[1:9]))
    return sum(values), values[3]+values[4]


def disk(row, key, path):
    s = os.statvfs(path)
    row[key] = round(100*(1-s.f_bfree/s.f_blocks), 3)
    row[key+'Total'] = s.f_blocks*s.f_frsize
    row[key+'Free'] = s.f_bavail*s.f_frsize


def status(unit):
    return subprocess.run(['systemctl','is-active','--quiet',unit],timeout=4).returncode == 0


def sample():
    start, idle = ticks()
    time.sleep(1)
    end, rest = ticks()
    mem = {s.split(':')[0]:int(s.split()[1])*1024 for s in Path('/proc/meminfo').read_text().splitlines()}
    row = dict(cpu=round(100*(1-(rest-idle)/max(1,end-start)),2), cores=os.cpu_count(),
               ram=round(100*(1-mem['MemAvailable']/mem['MemTotal']),2), ramTotal=mem['MemTotal'],
               load=round(os.getloadavg()[0],2), ts=int(time.time()), eta=-1)
    disk(row,'disk','/')
    disk(row,'home','/home')
    log = Path('/var/log/fortianalyzer')
    row['mount']=int(log.is_mount())
    if row['mount']:
        disk(row,'faz',log)
        try:
            row['logTime']=int((log/'fortigate.log').stat().st_mtime)
        except OSError:
            pass
    for group,units in [('services',['zabbix-server','zabbix-agent2','mariadb','httpd','php-fpm','rsyslog']),
                        ('timers',['zfg-faz-disk.timer','zabbixfgt-ips-rotate.timer','zfg-capacity.timer'])]:
        row[group+'Off']=[unit for unit in units if not status(unit)]
        row[group]=int(not row[group+'Off'])
    try:
        summary=json.loads(Path('/var/lib/zfg-capacity/daily.json').read_text())['summary']
        if 0 <= row['ts']-summary['ts'] < 36*3600:
            row.update(db=summary['db'],growth=summary['db_mib_day'],rootGrowth=summary['root_mib_day'],
                       capacityTime=summary['ts'],projection=summary['status'])
            if summary['days_to_80'] is not None:
                row['eta']=summary['days_to_80']
    except (OSError,ValueError,KeyError):
        pass
    try:
        with open('/var/log/zabbix/zabbix_server.log','rb') as f:
            f.seek(max(0,os.fstat(f.fileno()).st_size-1048576))
            matches=re.findall(rb':(\d{8}:\d{6})\.\d+\s+housekeeper \[deleted',f.read())
            if matches:
                row['hk']=int(datetime.datetime.strptime(matches[-1].decode(),'%Y%m%d:%H%M%S').timestamp())
    except (OSError,ValueError):
        pass
    return row


if __name__ == '__main__':
    payload=json.dumps(sample(),separators=(',',':'))
    if sys.argv[1:]==['--show']:
        print(payload)
    elif len(sys.argv)==1:
        subprocess.run(['/usr/bin/zabbix_sender','-z','127.0.0.1','-s','ZFG-PLATFORM',
                        '-k','zfg.health.snapshot','-o',payload],timeout=12,check=True)
    else:
        raise SystemExit('Uso: collect.py [--show]')
