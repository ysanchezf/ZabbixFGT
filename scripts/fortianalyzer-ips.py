"""Rocky Linux 10. Inspección sin argumentos, instalación con --apply."""
import argparse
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
expanded = guard.replace('IPS-only v1', 'UTM-select v2').replace(
    'subtype=("ips"|ips)', 'subtype=("(ips|anomaly|waf)"|ips|anomaly|waf)')
def restrict_actions(rule):
    # Match a top-level field, skipping quoted values (including escaped quotes).
    pattern = r'^([^"]|"([^"\\]|\\.)*")*[[:space:]]action=("(detected|blocked|dropped|deny)"|detected|blocked|dropped|deny)([[:space:]]|$)'
    check = "not re_match(tolower($rawmsg), '" + pattern.replace('\\', '\\\\') + "')"
    return rule.replace('IPS-only v1', 'IPS-only v3').replace('UTM-select v2', 'UTM-select v3').replace(
        ')) then {', ') or\n        ' + check + ') then {')


strict_ips = restrict_actions(guard)
strict_all = restrict_actions(expanded)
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


def filtered(source, events=None):
    pattern = r'(?m)^[ \t]*ruleset\s*\(\s*name="FortiAnalyzer"\s*\)\s*\{[ \t]*$'
    matches = list(re.finditer(pattern, source))
    if len(matches) != 1 or str(log) not in source or '10514' not in source:
        raise ValueError('Receptor diferente del esperado. Revisar 40-fortianalyzer.conf.')
    i = matches[0].end()
    current = next((g for g in (guard, expanded, strict_ips, strict_all) if source[i:].startswith(g)), '')
    rest = source[i + len(current):]
    if any(token in source[:i] + rest for token in ('ZabbixFGT IPS-only', 'ZabbixFGT UTM-select', 'subtype=')):
        raise ValueError('Filtro personalizado o duplicado. Revisar antes de continuar.')
    target = strict_all if events == 'ips,anomaly,waf' else strict_ips if events == 'ips' else current or strict_ips
    return source[:i] + target + rest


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
        if kv:
            counts = {}
            for kind in ('ips', 'anomaly', 'waf'):
                key = kind.encode()
                pattern = re.compile(rb'\ssubtype=(?:"' + key + rb'"|' + key + rb')(?:\s|$)')
                counts[kind] = sum(bool(pattern.search(line)) for line in kv)
            print(f'Muestra {p.name}: {len(lines)} líneas, {len(kv)} UTM con subtipo, {counts}')
            return True
    return False


def run(*args):
    subprocess.run(args, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--events', choices=['ips', 'ips,anomaly,waf'],
                        help='Seleccionar subtipos UTM. Por defecto conserva el filtro instalado.')
    parser.add_argument('--apply', action='store_true', help='Aplicar y comprobar la configuración')
    args = parser.parse_args()
    if os.geteuid():
        sys.exit('Ejecutar como root.')
    os.umask(0o077)
    if receiver.is_symlink() or log.is_symlink() or not log.is_file():
        sys.exit('Revisar archivo del receptor y destino del registro.')
    original = receiver.read_text()
    updated = filtered(original, args.events)
    print('Filtro previsto:', 'IPS, anomaly y WAF' if expanded in updated or strict_all in updated else 'solo IPS')
    if strict_all in updated or strict_ips in updated:
        print("Acciones: detected, blocked, dropped, deny")
    if not sample() and not any(g in original for g in (strict_all, strict_ips, expanded, guard)):
        sys.exit('Sin muestra UTM en formato nativo. Verificar formato antes de filtrar. Sin cambios.')
    for p, body in files.items():
        if p.is_symlink() or (p.exists() and p.read_text() != body):
            sys.exit(f'Configuración preexistente distinta en {p}. Sin cambios.')
    for p in Path('/etc/logrotate.d').glob('*'):
        if p.is_file() and '/var/log/fortianalyzer' in p.read_text(errors='ignore'):
            sys.exit(f'Posible rotación duplicada en {p}. Sin cambios.')
    run('rsyslogd', '-N1')
    if not args.apply:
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
        if changed or not was_active:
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
    print('Receptor activo en TCP 10514. Comprobar los subtipos recibidos y el primer ciclo del temporizador.')


if __name__ == '__main__':
    main()
