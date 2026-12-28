"""Rocky Linux 10. Inspección sin argumentos, instalación con --apply."""
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

receiver = Path('/etc/rsyslog.d/40-fortianalyzer.conf')
log = Path('/var/log/fortianalyzer/fortigate.log')
policy = Path('/etc/zabbixfgt-ips.logrotate')
unit = Path('/etc/systemd/system/zabbixfgt-ips-rotate.service')
timer = unit.with_suffix('.timer')
guard = r'''
    # ZabbixFGT IPS-only v1. FortiGate native key=value.
    if ($fromhost-ip != '192.168.1.125' or
        not re_match($rawmsg, '(^|[[:space:]]|>)type=("utm"|utm)([[:space:]]|$)') or
        not re_match($rawmsg, '(^|[[:space:]])subtype=("ips"|ips)([[:space:]]|$)')) then {
        stop
    }
'''
files = {
    policy: """ /var/log/fortianalyzer/fortigate.log {
    size 250M
    rotate 8
    missingok
    notifempty
    compress
    delaycompress
    create 0600 root root
    postrotate
        if /usr/bin/systemctl is-active --quiet rsyslog.service; then
            /usr/bin/systemctl kill --kill-whom=main --signal=HUP rsyslog.service
        fi
    endscript
}
""".lstrip(),
    unit: """[Unit]
Description=Rotación exclusiva de FortiAnalyzer IPS

[Service]
Type=oneshot
ExecStart=/usr/sbin/logrotate -s /var/lib/logrotate/zabbixfgt-ips.status /etc/zabbixfgt-ips.logrotate
""",
    timer: """[Unit]
Description=Comprobar cada cinco minutos el tamaño del registro IPS

[Timer]
OnActiveSec=5min
OnUnitActiveSec=5min
AccuracySec=10s

[Install]
WantedBy=timers.target
"""
}


def filtered(source):
    pattern = r'(?m)^[ \t]*ruleset\s*\(\s*name="FortiAnalyzer"\s*\)\s*\{[ \t]*$'
    matches = list(re.finditer(pattern, source))
    if len(matches) != 1 or str(log) not in source or '10514' not in source:
        raise ValueError('Receptor diferente del esperado. Revisar 40-fortianalyzer.conf.')
    i = matches[0].end()
    if source[i:].startswith(guard):
        return source
    if 'ZabbixFGT IPS-only' in source:
        raise ValueError('Filtro previamente modificado. Revisar antes de continuar.')
    return source[:i] + guard + source[i:]


def sample():
    paths = [log] + sorted(Path('/home/respaldo-fortianalyzer').glob('fortigate-*.log'), reverse=True)
    for p in paths:
        if not p.is_file() or p.is_symlink() or not p.stat().st_size:
            continue
        with p.open('rb') as f:
            f.seek(max(0, p.stat().st_size - 8*1024**2))
            lines = f.read(8*1024**2).splitlines()
        kv = [s for s in lines if re.search(rb'(?:^|\s|>)type=(?:"utm"|utm)(?:\s|$)', s)
              and re.search(rb'\ssubtype=', s)]
        ips = sum(bool(re.search(rb'\ssubtype=(?:"ips"|ips)(?:\s|$)', s)) for s in kv)
        print(f'Muestra {p.name}: {len(lines)} líneas, {len(kv)} UTM con subtipo, {ips} IPS')
        if kv:
            return True
    return False


def run(*args):
    subprocess.run(args, check=True)


def main():
    if os.geteuid() or sys.argv[1:] not in ([], ['--apply']):
        sys.exit('Usar como root sin argumentos o con --apply.')
    os.umask(0o077)
    if receiver.is_symlink() or log.is_symlink() or not log.is_file():
        sys.exit('Revisar archivo del receptor y destino del registro.')
    original = receiver.read_text()
    updated = filtered(original)
    if not sample():
        sys.exit('Sin muestra UTM en formato nativo. Verificar formato antes de filtrar. Sin cambios.')
    for p, body in files.items():
        if p.is_symlink() or (p.exists() and p.read_text() != body):
            sys.exit(f'Configuración preexistente distinta en {p}. Sin cambios.')
    for p in Path('/etc/logrotate.d').glob('*'):
        if p.is_file() and '/var/log/fortianalyzer' in p.read_text(errors='ignore'):
            sys.exit(f'Posible rotación duplicada en {p}. Sin cambios.')
    run('rsyslogd', '-N1')
    if not sys.argv[1:]:
        print('Inspección sin cambios. Usar --apply para instalar.')
        return
    if not Path('/var/lib/logrotate').is_dir():
        sys.exit('Falta el directorio de estado de logrotate.')
    backup = Path(tempfile.mkdtemp(prefix='ips-', dir='/root'))
    shutil.copy2(receiver, backup / receiver.name)
    print('Respaldo:', backup, flush=True)
    new = []
    was_active = subprocess.call(['systemctl', 'is-active', '--quiet', 'rsyslog']) == 0
    changed = original != updated
    restarted = False
    try:
        for p, body in files.items():
            if not p.exists():
                with p.open('x') as f:
                    new.append(p)
                    f.write(body)
                p.chmod(0o644)
        if changed:
            receiver.write_text(updated)
        run('restorecon', str(receiver), *map(str, files))
        run('rsyslogd', '-N1')
        run('/usr/sbin/logrotate', '-d', '-s', '/dev/null', str(policy))
        run('systemctl', 'daemon-reload')
        run('systemctl', 'enable', '--now', timer.name)
        run('systemctl', 'is-active', timer.name)
        restarted = True
        run('systemctl', 'restart', 'rsyslog')
        run('systemctl', 'is-active', 'rsyslog')
        for attempt in range(20):
            if ':10514 ' in subprocess.check_output(['ss', '-H', '-lnt'], text=True):
                break
            time.sleep(0.25)
        else:
            raise RuntimeError('No hay escucha TCP 10514.')
    except BaseException:
        if changed:
            shutil.copy2(backup / receiver.name, receiver)
        if timer in new:
            subprocess.call(['systemctl', 'disable', '--now', timer.name])
        for p in new:
            p.unlink(missing_ok=True)
        subprocess.call(['systemctl', 'daemon-reload'])
        if restarted:
            subprocess.call(['systemctl', 'restart' if was_active else 'stop', 'rsyslog'])
        raise
    print('Receptor activo en TCP 10514. Comprobar la llegada de IPS y el primer ciclo del temporizador.')


if __name__ == '__main__':
    main()
