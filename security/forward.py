"""Read trusted FortiGate KV Syslog lines or FortiAnalyzer NDJSON from stdin."""
import argparse
import json
import re
import subprocess
import sys

FIELDS = set('type subtype devid eventtime date time tz srcip dstip srcport dstport srccountry attackid attack severity action policyid vd incidentserialno'.split())
PAIR = re.compile(r'(?:^|\s)([a-z0-9_]+)=("(?:[^"\\]|\\.)*"|[^\s"]+)')


def parse(line, device):
    if len(line)>65536:
        raise ValueError('line too large')
    if line.lstrip().startswith('{'):
        obj = json.loads(line)
    else:
        obj = {}
        for k, value in PAIR.findall(re.sub(r'^<\d{1,3}>', '', line)):
            if k in obj:
                raise ValueError('ambiguous keys')
            obj[k] = json.loads(value) if value.startswith('"') else value
    if not isinstance(obj, dict) or obj.get('type') != 'utm' or obj.get('subtype') != 'ips':
        return None
    if obj.get('devid') != device:
        raise ValueError('unexpected device')
    clean = {k:v for k,v in obj.items() if k in FIELDS and isinstance(v,(str,int)) and len(str(v))<=512}
    return json.dumps(clean, ensure_ascii=False, separators=(',', ':'))


def quote(value):
    return '"' + value.replace('\\','\\\\').replace('"','\\"') + '"'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', choices=['syslog','faz'], required=True)
    parser.add_argument('--host', required=True)
    parser.add_argument('--device', required=True)
    args = parser.parse_args()
    if not re.fullmatch(r'[\w .-]{1,128}', args.host):
        parser.error('invalid host')
    failed = 0
    batch = []

    def send():
        if batch:
            subprocess.run(['zabbix_sender','-z','127.0.0.1','-i','-'], input=''.join(batch),
                           check=True, text=True, timeout=30)
            batch.clear()

    for i, line in enumerate(sys.stdin, 1):
        try:
            value = parse(line, args.device)
        except (ValueError, RecursionError):
            failed += 1
            print('Rejected line', i, file=sys.stderr)
            continue
        if value:
            batch.append(f'{quote(args.host)} zfg.security.{args.source} {quote(value)}\n')
        if len(batch) >= 100:
            send()
    send()
    return int(failed>0)


if __name__ == '__main__':
    sys.exit(main())
