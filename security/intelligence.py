"""Download public bulk data on a timer. No access to Zabbix or event records."""
import argparse
import csv
from datetime import datetime, timezone
import gzip
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time
import urllib.request

URLS = {
    'NVD': 'https://nvd.nist.gov/feeds/json/cve/2.0/nvdcve-2.0-modified.json.gz',
    'CISA': 'https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json',
    'FIRST': 'https://epss.empiricalsecurity.com/epss_scores-current.csv.gz',
    'PSIRT': 'https://www.fortiguard.com/psirt.json'
}
CVE = re.compile(r'CVE-\d{4}-\d{4,10}')
LIMIT = 80 * 1024 * 1024


class FeedRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if req.full_url == URLS['FIRST'] and re.fullmatch(
                r'https://epss\.empiricalsecurity\.com/epss_scores-\d{4}-\d{2}-\d{2}\.csv\.gz', newurl):
            return super().redirect_request(req, fp, code, msg, headers, newurl)
        return None


def download(name):
    request = urllib.request.Request(URLS[name], headers={'User-Agent': 'ZabbixFGT-Security/1.0'})
    for retry in range(3):
        try:
            with urllib.request.build_opener(FeedRedirect).open(request, timeout=25) as r:
                data = r.read(24*1024*1024+1)
            if len(data) > 24*1024*1024:
                raise ValueError('oversized feed')
            if URLS[name].endswith('.gz'):
                with gzip.GzipFile(fileobj=io.BytesIO(data)) as f:
                    data = f.read(LIMIT+1)
            if len(data) > LIMIT:
                raise ValueError('oversized feed')
            return data.decode('utf-8-sig')
        except OSError as exc:
            if retry == 2 or getattr(exc, 'code', 500) in (400, 401, 403, 404, 429):
                raise
            time.sleep(3 * 2**retry)


def reviewed(entries):
    mapping = {}
    for row in entries:
        sig = str(row['signature'])
        if not re.fullmatch(r'[1-9][0-9]{0,9}', sig) or row['reference'] != 'https://www.fortiguard.com/encyclopedia/ips/'+sig:
            raise ValueError('invalid FortiGuard reference')
        if not row.get('reviewer') or not row.get('reviewed') or not row['cves']:
            raise ValueError('missing review')
        datetime.strptime(row['reviewed'], '%Y-%m-%d')
        for key in row['cves']:
            if not CVE.fullmatch(key):
                raise ValueError('invalid CVE')
            mapping.setdefault(sig, set()).add(key)
    if any(len(ids)>32 for ids in mapping.values()):
        raise ValueError('maximum 32 CVE per signature')
    if sum(map(len, mapping.values())) > 2000:
        raise ValueError('mapping exceeds 2000 pairs')
    return {k: sorted(v) for k, v in mapping.items()}


def nvd(data):
    records = {}
    for obj in data['vulnerabilities']:
        c = obj['cve']
        if not CVE.fullmatch(c['id']) or c.get('vulnStatus') == 'Rejected':
            continue
        product = set()
        for config in c.get('configurations', []):
            for node in config.get('nodes', []):
                for match in node.get('cpeMatch', []):
                    if match.get('vulnerable'):
                        product.add(' '.join(match['criteria'].split(':')[3:5]))
        record = dict(published=c['published'], updated=c['lastModified'],
                      description=next((x['value'][:620] for x in c['descriptions'] if x['lang']=='en'), ''))
        if product:
            record['product'] = ', '.join(sorted(product))[:200]
        for version in ['cvssMetricV40', 'cvssMetricV31', 'cvssMetricV30', 'cvssMetricV2']:
            scores = c.get('metrics', {}).get(version, [])
            if not scores:
                continue
            metric = next((s for s in scores if s.get('type') == 'Primary'), scores[0])
            cv = metric['cvssData']
            if 0 <= cv['baseScore'] <= 10:
                record.update(cvss=cv['baseScore'], version=cv['version'],
                              severity=cv.get('baseSeverity', metric.get('baseSeverity', '')))
            break
        records[c['id']] = record
    return records


def psirt(data):
    out = {}
    for advisory in data:
        aid = advisory.get('id', '')
        if not re.fullmatch(r'FG-IR-\d{2,4}-\d+', aid):
            continue
        for entry in advisory.get('vulnerabilities', []):
            key = entry.get('cve') or ''
            if CVE.fullmatch(key):
                dest = out.setdefault(key, {'psirt': [], 'advisory': ''})
                dest['psirt'].append(aid)
                dest['advisory'] = max(dest['advisory'], advisory.get('updated') or advisory.get('published') or '')
    return out


def parse(name, text):
    if name == 'FIRST':
        reader = csv.DictReader(line for line in io.StringIO(text) if not line.startswith('#'))
        return {r['cve']: float(r['epss']) for r in reader if CVE.fullmatch(r['cve']) and 0 <= float(r['epss']) <= 1}
    data = json.loads(text)
    if name == 'NVD':
        return nvd(data)
    if name == 'PSIRT':
        return psirt(data)
    if not data['vulnerabilities'] or data['count'] != len(data['vulnerabilities']):
        raise ValueError('incomplete KEV')
    return {r['cveID']: dict(added=r['dateAdded'], mitigation=r['requiredAction'][:500],
                            product=r['product'][:200], description=r['shortDescription'][:620])
            for r in data['vulnerabilities'] if CVE.fullmatch(r['cveID'])}


def build(cache, mapping, now):
    sources = {k: v['data'] for k, v in cache.items()}
    kev = sources.get('CISA', {})
    epss = sources.get('FIRST', {})
    records = {}
    keys = set(kev) | set(sources.get('NVD', {})) | set(sources.get('PSIRT', {}))
    mapped = {v for ids in mapping.values() for v in ids}
    for key in keys | mapped:
        r = {**kev.get(key, {}), **sources.get('NVD', {}).get(key, {}), **sources.get('PSIRT', {}).get(key, {})}
        if key not in mapped and not any(recent(r.get(k), now) for k in ['published','updated','added','advisory']):
            continue
        r.update(epss=epss.get(key), kev=key in kev if kev else None)
        records[key] = r
    return dict(schema=1, mapping=mapping, records=records, status={
        k: cache.get(k, {}).get('time') for k in URLS
    })


def recent(value, now):
    if not value:
        return False
    date = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if not date.tzinfo:
        date = date.replace(tzinfo=timezone.utc)
    return 0 <= now - date.timestamp() <= 604800


def atomic(path, data, public=False):
    raw = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()
    if len(raw) > (8388608 if public else LIMIT):
        raise ValueError('cache too large')
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(raw)
    if public:
        os.chmod(f.name, 0o644)
    os.replace(f.name, path)


def refresh(root, config, interval, fetch=download):
    root.mkdir(parents=True, exist_ok=True)
    local = config/'signatures.json'
    entries = json.loads(local.read_text()) if local.exists() else []
    mapping = reviewed(entries)
    now = int(time.time())
    cache = {}
    for name in URLS:
        path = root/(name+'.json')
        if path.exists():
            cache[name] = json.loads(path.read_text())
        if now-cache.get(name, {}).get('attempt', 0) < interval:
            continue
        current = cache.get(name, {'data': {}, 'time': None})
        try:
            override = config/(name+'.json')
            local_snapshot = name == 'PSIRT' and override.exists()
            text = override.read_text() if local_snapshot else fetch(name)
            data = parse(name, text)
            if name == 'NVD' and override.exists():
                # Locally selected archival NVD records cannot replace newer feed entries.
                data = {**parse(name, override.read_text()), **data}
            if not data:
                raise ValueError('empty data')
            if name == 'NVD':
                # Keep older mapped entries between rotations of the modified feed.
                ids = {c for values in mapping.values() for c in values}
                data = {**{k:v for k,v in current['data'].items() if k in ids}, **data}
            for row in data.values():
                if isinstance(row, dict):
                    for field in ('published','updated','added','advisory'):
                        recent(row.get(field), now)
            current = dict(time=int(override.stat().st_mtime) if local_snapshot else now, data=data)
        except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError, csv.Error, EOFError) as err:
            print(name, type(err).__name__, 'using last good snapshot if available', file=sys.stderr)
        current['attempt'] = now
        atomic(path, current)
        cache[name] = current
    catalog = build(cache, mapping, now)
    catalog['reviewed'] = {str(row['signature']):row['reviewed'] for row in entries}
    atomic(root/'catalog.json', catalog, True)
    print('CVE', len(catalog['records']), 'IPS', len(mapping), 'last success', catalog['status'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--directory', type=Path, default=Path('/var/lib/zabbixfgt-security'))
    parser.add_argument('--config', type=Path, default=Path('/etc/zabbixfgt-security'))
    parser.add_argument('--hours', type=int, choices=range(2, 169), default=6, metavar='2..168')
    args = parser.parse_args()
    refresh(args.directory, args.config, args.hours * 3600)
