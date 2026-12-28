"""Rocky Linux 10: almacenamiento acotado y alertas locales de FortiAnalyzer."""
import argparse
import datetime
import fcntl
import getpass
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit

LOG = Path('/var/log/fortianalyzer')
BASE = Path('/var/lib/zfg-faz-volume')
IMG = BASE/'logs.img'
LIMIT = 5_000_000_000 // 4096 * 4096
APP = Path('/usr/local/lib/zfg-faz-disk')
SECRET = Path('/etc/zfg-faz-disk/workflow')
STATE = Path('/var/lib/zfg-faz-disk/alerts.json')
DB = Path('/var/lib/zfg-threats/state.sqlite')
UNIT = Path('/etc/systemd/system')
MOUNT = 'var-log-fortianalyzer.mount'
SERVICE = 'zfg-faz-disk.service'
TIMER = 'zfg-faz-disk.timer'
ROTATE = 'zabbixfgt-ips-rotate'
COLLECT = 'zfg-threats'
UNITS = {
    MOUNT: f"""[Unit]
Description=FortiAnalyzer 5 GB
Before=rsyslog.service {COLLECT}.service {ROTATE}.service {SERVICE}

[Mount]
What={IMG}
Where={LOG}
Type=ext4
Options=loop,nodev,nosuid,noexec,noatime
TimeoutSec=45

[Install]
WantedBy=local-fs.target
""",
    SERVICE: f"""[Unit]
Description=Disco de MariaDB y FortiAnalyzer a Teams
After=network.target

[Service]
Type=oneshot
DynamicUser=yes
StateDirectory=zfg-faz-disk
StateDirectoryMode=0700
LoadCredential=workflow:{SECRET}
ExecStart=/usr/bin/python3 -I {APP}/faz-disk.py --monitor
UMask=0077
NoNewPrivileges=yes
ProtectHome=yes
ProtectSystem=strict
PrivateTmp=yes
TimeoutStartSec=50
""",
    TIMER: f"""[Unit]
Description=Revisar espacio cada minuto

[Timer]
OnActiveSec=10s
OnUnitInactiveSec=60s
AccuracySec=3s
Unit={SERVICE}

[Install]
WantedBy=timers.target
"""
}


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def run(*args):
    subprocess.run(args, check=True)


def ctl(*args):
    run('systemctl', *args)


def active(name):
    return subprocess.call(['systemctl','is-active','--quiet',name]) == 0


def usage(path):
    v = os.statvfs(path)
    return 100 * (1 - v.f_bavail / v.f_blocks), v.f_bavail * v.f_frsize


def mounted():
    try:
        dev = LOG.stat().st_dev
        src = Path(f'/sys/dev/block/{os.major(dev)}:{os.minor(dev)}/loop/backing_file')
        return os.path.ismount(LOG) and src.read_text().strip() == str(IMG)
    except OSError:
        return False


def samples():
    root, free = usage('/')
    result = {'Raíz / (MariaDB)': (root, free)}
    result['FortiAnalyzer 5 GB'] = usage(LOG) if mounted() else (None, 0)
    return result


def endpoint(hook):
    u = urlsplit(hook)
    require(u.scheme == 'https' and u.username is None and u.port in (None,443)
            and (u.hostname or '').endswith(('.environment.api.powerplatform.com','.logic.azure.com'))
            and u.path.startswith('/') and len(u.path)>1 and not u.fragment, 'URL de Workflow inválida.')
    return u


def send(hook, title, detail, color):
    u = endpoint(hook)
    card = {'type':'AdaptiveCard','version':'1.4','body':[
        {'type':'TextBlock','weight':'Bolder','color':color,'wrap':True,'text':'ZabbixFGT · '+title},
        {'type':'TextBlock','wrap':True,'text':socket.gethostname()+' · '+detail},
        {'type':'TextBlock','isSubtle':True,'text':datetime.datetime.now().astimezone().isoformat(timespec='seconds')}]}
    body = {'type':'message','attachments':[{'contentType':'application/vnd.microsoft.card.adaptive',
                                           'contentUrl':None,'content':card}]}
    conn = http.client.HTTPSConnection(u.hostname,timeout=12)
    try:
        conn.request('POST', u.path+('?' + u.query if u.query else ''), json.dumps(body),
                     {'Content-Type':'application/json'})
        status = conn.getresponse().status
        require(200 <= status < 300, f'Workflow HTTP {status}')
    finally:
        conn.close()


def level(percent, old):
    if percent is None:
        return 101
    for threshold in (90,80):
        if percent >= threshold or (threshold == old and percent >= threshold-5):
            return threshold
    return 0


def monitor(values, notify, state=STATE):
    data = json.loads(state.read_text()) if state.exists() else {}
    failures = []
    for name,(percent,free) in values.items():
        old = data.get(name,0)
        new = level(percent,old)
        detail = ('Volumen ausente o incorrecto. Verificar montaje y recepción.'
                  if percent is None else f'{percent:.1f}% usado · {free/1e9:.2f} GB disponibles')
        print(name,detail,'Warning preventivo' if percent is not None and 70<=percent<80 else '')
        if new == old:
            continue
        title = {0:'Recuperado',80:'High ≥80%',90:'Disaster ≥90%',
                 101:'Disaster · sin volumen'}[new]
        if new < old and new:
            title = 'Mejora · '+title
        try:
            notify(name+' · '+title, detail, 'Good' if new==0 else 'Attention')
        except Exception as e:
            failures.append(name+' '+(str(e) if isinstance(e,RuntimeError) else type(e).__name__))
            continue
        data[name] = new
        with tempfile.NamedTemporaryFile('w',dir=state.parent,delete=False) as f:
            json.dump(data,f)
        os.replace(f.name,state)
    require(not failures, 'Entrega fallida, se reintentará: '+', '.join(failures))


def workflow():
    if SECRET.exists():
        hook = SECRET.read_text().strip()
    else:
        wan = Path('/etc/zabbixfgt-wan/config')
        hook = json.loads(wan.read_text()).get('webhook','') if wan.exists() else ''
        if not hook:
            hook = getpass.getpass('URL HTTPS de Teams Workflow (oculta): ').strip()
    endpoint(hook)
    return hook


def preflight():
    for cmd in ['systemctl','systemd-analyze','mkfs.ext4','restorecon','chattr','losetup','mount','rsyslogd']:
        require(shutil.which(cmd), 'Falta '+cmd)
    require(LOG.is_dir() and not LOG.is_symlink() and not os.path.ismount(LOG)
            and (LOG/'fortigate.log').is_file(), 'Revise el destino de logs.')
    require(not any(str(LOG) in l.split('#')[0] for l in Path('/etc/fstab').read_text().splitlines()),
            'Ya hay una entrada en fstab.')
    for p in [BASE,APP,*(UNIT/n for n in UNITS)]:
        require(not os.path.lexists(p), 'Ya existe '+str(p))
    require(Path('/var/lib').stat().st_dev == Path('/').stat().st_dev == LOG.stat().st_dev
            == Path('/var/lib/mysql').stat().st_dev, 'Diseñado para /var y MariaDB en la raíz.')
    require(usage('/')[1] > LIMIT+10_000_000_000, 'Se requieren más de 15 GB libres en /.')
    require(active('rsyslog') and active(ROTATE+'.timer'), 'Compruebe rsyslog y el timer de rotación.')
    require('UTM-select v3' in Path('/etc/rsyslog.d/40-fortianalyzer.conf').read_text(),
            'Instale primero el filtro v3 de FortiAnalyzer.')
    run('rsyslogd','-N1')
    run('losetup','--find')
    inventory()


def inventory():
    files = list(LOG.iterdir())
    require(all(not f.is_symlink() and f.is_file() and f.stat().st_nlink==1
                and re.fullmatch(r'fortigate\.log(?:\.\d+(?:\.gz)?)?',f.name) for f in files),
            'Contenido inesperado en el directorio de logs.')
    require(sum(f.stat().st_size for f in files)<3_500_000_000, 'Hay más de 3.5 GB de registros. Archive históricos antes de migrar.')
    return files


def migrate_db(backup):
    # The collector indexes its checkpoints by device and inode.
    if not DB.exists():
        return
    with sqlite3.connect(DB) as db, sqlite3.connect(BASE/'state-before.sqlite') as dest:
        db.backup(dest)
        for name in ['fortigate.log.1','fortigate.log']:
            if (backup/name).exists():
                def key(path):
                    st=path.stat()
                    return f'{st.st_dev}:{st.st_ino}'
                db.execute('UPDATE cursors SET id=? WHERE id=?',(key(LOG/name),key(backup/name)))


def install():
    if mounted():
        require(IMG.stat().st_size==LIMIT and all((UNIT/n).read_text()==body for n,body in UNITS.items()),
                'Instalación diferente. Revisar antes de cambiarla.')
        ctl('enable','--now',MOUNT,TIMER)
        ctl('start',SERVICE)
        print(samples())
        return
    preflight()
    hook=workflow()
    backup=LOG.with_name('fortianalyzer.before-'+datetime.datetime.now().strftime('%Y%m%d%H%M%S'))
    require(not backup.exists(), 'Respaldo existente.')
    timers=[x+'.timer' for x in (ROTATE,COLLECT) if active(x+'.timer')]
    BASE.mkdir(mode=0o700)
    paused=False
    locked=False
    migrated=False
    try:
        with IMG.open('xb') as image:
            os.posix_fallocate(image.fileno(),0,LIMIT)
        run('mkfs.ext4','-q','-F','-E','nodiscard','-m','0','-b','4096',IMG)
        APP.mkdir(mode=0o755)
        APP.chmod(0o755)
        shutil.copyfile(__file__,APP/'faz-disk.py')
        (APP/'faz-disk.py').chmod(0o644)
        SECRET.parent.mkdir(mode=0o700,exist_ok=True)
        if not SECRET.exists():
            with SECRET.open('x') as f:
                f.write(hook)
        for name,body in UNITS.items():
            (UNIT/name).write_text(body)
            (UNIT/name).chmod(0o644)
        run('restorecon','-RF',BASE,APP,SECRET.parent,*(UNIT/n for n in UNITS))
        run('systemd-analyze','verify','--man=no',*(UNIT/n for n in UNITS))
        ctl('daemon-reload')
        ctl('enable',MOUNT)
        paused=True
        ctl('stop',*timers)
        for name in [ROTATE,COLLECT]:
            status=subprocess.check_output(['systemctl','show','-p','ActiveState','--value',name+'.service'],text=True).strip()
            require(status in ('inactive','failed'), 'Ciclo activo. Reintente en unos segundos.')
        ctl('stop','rsyslog')
        require(not active('rsyslog'),'rsyslog sigue activo.')
        files=inventory()
        LOG.rename(backup)
        print('Copia original en',backup,flush=True)
        LOG.mkdir(mode=0o750)
        run('restorecon',LOG)
        run('chattr','+i',LOG)
        locked=True
        ctl('start',MOUNT)
        require(mounted(), 'No se pudo verificar el volumen.')
        LOG.chmod(0o750)
        for f in files:
            run('cp','-a','--',backup/f.name,LOG/f.name)
        run('restorecon','-RF',LOG)
        run('sync','-f',LOG)
        migrate_db(backup)
        migrated=True
    except BaseException:
        if backup.exists():
            if os.path.ismount(LOG):
                ctl('stop',MOUNT)
            require(not os.path.ismount(LOG),'Revisar el montaje antes de recuperar.')
            if locked:
                run('chattr','-i',LOG)
            if LOG.exists():
                LOG.rmdir()
            backup.rename(LOG)
        if (UNIT/MOUNT).exists():
            subprocess.call(['systemctl','disable',MOUNT])
        for name in UNITS:
            (UNIT/name).unlink(missing_ok=True)
        ctl('daemon-reload')
        if APP.exists():
            (APP/'faz-disk.py').unlink(missing_ok=True)
            APP.rmdir()
        IMG.unlink(missing_ok=True)
        if not any(BASE.iterdir()):
            BASE.rmdir()
        raise
    finally:
        if paused:
            ctl('start','rsyslog',*timers)
    if migrated:
        ctl('enable','--now',TIMER)
        ctl('start',SERVICE)
        ctl('is-active','rsyslog',MOUNT,TIMER,*timers)
        print(samples())


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    mode=parser.add_mutually_exclusive_group()
    for flag in ['install','monitor','test-teams','status']:
        mode.add_argument('--'+flag,action='store_true')
    args=parser.parse_args()
    os.umask(0o077)
    if args.monitor:
        hook=(Path(os.environ['CREDENTIALS_DIRECTORY'])/'workflow').read_text().strip()
        monitor(samples(),lambda *a: send(hook,*a))
        return
    require(os.geteuid()==0,'Ejecute como root.')
    if args.test_teams:
        send(SECRET.read_text().strip(),'Prueba de disco','Verificación manual sin incidente','Good')
        print('Workflow aceptó la solicitud. Confirme la tarjeta en Teams.')
    elif args.status:
        print(samples())
        ctl('is-active',MOUNT,TIMER,ROTATE+'.timer','rsyslog')
        ctl('show',SERVICE,'-p','Result','-p','ExecMainStatus')
        require(mounted(),'Volumen ausente.')
    elif args.install:
        with open('/run/zfg-faz-disk.lock','w') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            install()
    else:
        preflight()
        print('Verificación previa correcta. Use --install.')


if __name__=='__main__':
    try:
        main()
    except RuntimeError as e:
        sys.exit(str(e))
    except Exception as e:
        sys.exit('Fallo '+type(e).__name__+'. Revise systemctl y journalctl -u '+SERVICE)
