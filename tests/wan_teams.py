"""Exercise the deployed CLI with a local Zabbix and workflow stub. No external traffic."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from time import time
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
key = 'sdwan_health.loss[fgVWLHealthCheckLinkPacketLoss.1.2]'
loss = 55
sent = []
events = []
alerts = []


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.path.startswith('/bad/'):
            status = int(self.path.split('/')[2])
            self.send_response(status)
            self.send_header('Location', '/teams')
            self.end_headers()
            self.wfile.write(b'private-response')
            return
        if self.path == '/teams':
            sent.append(request['attachments'][0]['content']['body'][0]['text'])
            result = {}
        else:
            data = {
                'host.get': [dict(hostid='1', name='Pilot', maintenance_status='0')],
                'usermacro.get': [],
                'item.get': [dict(hostid='1', name='SD-WAN [DNS]:[wan1]: Loss', key_=key,
                                  lastclock=int(time()), lastvalue=str(loss), state=0),
                             dict(hostid='1', name='SD-WAN [DNS]:[wan1]: Status', key_='sdwan_health.state[check.1]',
                                  lastclock=int(time()), lastvalue='0', state=0)],
                'problem.get': events,
                'trigger.get': {'7': dict(hosts=[dict(hostid='1')], items=[dict(key_=key)])},
                'alert.get': alerts
            }
            result = {'result': data[request['method']]}
            if self.path == '/expired':
                result = {'error': {'code': -32602, 'data': 'Session terminated private-response'}}
            if self.path == '/forbidden':
                result = {'error': {'data': 'No permissions to call private-response'}}
            if self.path == '/empty':
                result = {'result': []}
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())


with tempfile.TemporaryDirectory() as tmp, HTTPServer(('127.0.0.1', 0), Handler) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = 'http://127.0.0.1:' + str(server.server_port)
    root = Path(tmp)
    with ZipFile(ROOT/'dist/ZabbixFGT-SOC-NOC-1.4.0.zip') as package:
        package.extractall(root)
    app = root/'zabbixfgt_socnoc'
    shutil.copy(ROOT/'scripts/wan-teams.php', app)
    (root/'config').write_text(json.dumps(dict(api=base, group='2', token='dummy', webhook=base+'/teams', media=85)))

    def poll(*args, expected=0):
        assert subprocess.run(['php', str(app/'wan-teams.php'), *args],
                       env=dict(os.environ, STATE_DIRECTORY=tmp, CREDENTIALS_DIRECTORY=tmp)).returncode == expected

    config = json.loads((root/'config').read_text())
    for suffix, message in [('/bad/302', 'Redirección'), ('/bad/404', 'HTTP 404'),
                            ('/bad/200', 'JSON-RPC'), ('/expired', 'Token rechazado'),
                            ('/forbidden', 'API denegada'), ('/empty', 'grupo sin equipos')]:
        (root/'config').write_text(json.dumps(dict(config, api=base+suffix)))
        proc = subprocess.run(['php', str(app/'wan-teams.php'), '--check'], capture_output=True,
                              text=True, env=dict(os.environ, STATE_DIRECTORY=tmp, CREDENTIALS_DIRECTORY=tmp))
        assert proc.returncode == 1 and message in proc.stderr, proc.stderr
        for secret in ['private-response', 'dummy', base]:
            assert secret not in proc.stdout+proc.stderr
    (root/'config').write_text(json.dumps(config))
    poll('--check')
    assert not sent
    poll()
    poll()
    assert len(sent) == 1 and 'DOWN' in sent[0]
    loss = ''
    poll()
    assert len(sent) == 1
    loss = 30
    poll()
    assert len(sent) == 2 and 'recuperada' in sent[1]
    loss = 47
    events.append(dict(objectid='7', eventid='123', name='ISP DOWN · Pilot · wan1', suppressed=1))
    poll()
    assert len(sent) == 2
    events[0]['suppressed'] = 0
    poll()
    state = root/'links.json'
    parsed = json.loads(state.read_text())
    parsed['1/wan1']['since'] -= 70
    state.write_text(json.dumps(parsed))
    alerts.append(dict(alerttype=0, status=1, mediatypeid=85))
    poll()
    assert len(sent) == 2
    alerts[0]['status'] = 2
    poll()
    assert len(sent) == 3
    server.shutdown()
print('WAN Teams delivery OK')
