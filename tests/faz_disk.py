"""No root access, no real mounts or external calls."""
import importlib.util
from pathlib import Path
import sqlite3
import tempfile
import json
import shutil
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('disk','scripts/faz-disk.py')
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)
assert d.LIMIT <= 5_000_000_000 < d.LIMIT+4096
assert d.level(90,0)==90 and d.level(89,90)==90 and d.level(84,90)==80
assert d.level(75,80)==80 and d.level(74,80)==0
assert d.level(70,0)==0 and d.level(None,0)==101
with tempfile.TemporaryDirectory() as tmp:
    state=Path(tmp)/'alerts'
    messages=[]
    def notify(*args):
        messages.append(args)
    def tick(n):
        d.monitor({'root':(n,0)},notify,state)
    for n in [69,70,80,80,81,90,95,86,83,75,74,74,None,None,10]:
        tick(n)
    assert [i[0].split(' · ')[1].split(' ')[0] for i in messages]==[
        'High','Disaster','Mejora','Recuperado','Disaster','Recuperado']
    def fail(*a):
        if 'root' in a[0]:
            raise OSError('secret')
        notify(*a)
    try:
        d.monitor({'root':(95,0),'log':(81,0)},fail,state)
    except RuntimeError as e:
        assert 'secret' not in str(e)
    else:
        raise AssertionError
    assert json.loads(state.read_text())=={'root':0,'log':80}
    tick(95)
    assert len(messages)==8
with patch.object(d.http.client,'HTTPSConnection') as conn:
    client=conn.return_value
    client.getresponse.return_value.status=202
    d.send('https://example.environment.api.powerplatform.com/test?sig=x','Test','detail','Good')
    assert json.loads(client.request.call_args.args[2])['attachments'][0]['content']['type']=='AdaptiveCard'
    client.getresponse.return_value.status=302
    try:
        d.send('https://example.logic.azure.com/test','Test','detail','Good')
    except RuntimeError:
        pass
    else:
        raise AssertionError

for failed in [True,False]:
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        d.LOG=root/'logs'
        d.BASE=root/'base'
        d.IMG=d.BASE/'logs.img'
        d.SECRET=root/'etc/workflow'
        d.APP=root/'app'
        d.UNIT=root/'unit'
        d.DB=root/'db'
        d.LOG.mkdir()
        d.UNIT.mkdir()
        log=d.LOG/'fortigate.log'
        log.write_text('example\n')
        def inode():
            return f'{log.stat().st_dev}:{log.stat().st_ino}'
        before=inode()
        with sqlite3.connect(d.DB) as db:
            db.execute('CREATE TABLE cursors(id TEXT PRIMARY KEY,pos INTEGER)')
            db.execute('INSERT INTO cursors VALUES (?,8)',(before,))
        def run(cmd,*args):
            if cmd=='cp':
                shutil.copy2(*args[-2:])
        commands=[]
        def ctl(*args):
            commands.append(args)
            if failed and args==('start',d.MOUNT):
                raise RuntimeError('mount failed')
        old=d.os.umask(0o077)
        try:
            with patch.object(d,'ctl',ctl),patch.object(d,'run',run),patch.object(d,'mounted',side_effect=[False,True]), \
                 patch.object(d,'preflight'),patch.object(d,'workflow',return_value='fake'), \
                 patch.object(d,'active',side_effect=lambda n:n.endswith('.timer')),patch.object(d.os,'posix_fallocate'), \
                 patch.object(d.subprocess,'call'),patch.object(d.subprocess,'check_output',return_value='inactive'), \
                 patch.object(d,'samples',return_value={}):
                try:
                    d.install()
                    assert not failed
                except RuntimeError as e:
                    assert failed and str(e)=='mount failed'
        finally:
            d.os.umask(old)
        assert log.read_text()=='example\n'
        assert (before==inode())==failed
        assert any(c[:2]==('start','rsyslog') for c in commands)
        assert d.IMG.exists()!=failed
        with sqlite3.connect(d.DB) as db:
            assert db.execute('SELECT * FROM cursors').fetchall()==[(inode(),8)]
print('FortiAnalyzer disk tests OK')
