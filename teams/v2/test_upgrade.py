from pathlib import Path
from tempfile import TemporaryDirectory
from upgrade import change, Stop, NAME
root=Path(__file__).resolve().parent
old=(root.parent/'advanced/webhook.js').read_text().strip()
new=(root/'webhook.js').read_text()
obj=dict(mediatypeid='107',name=NAME,type='4',status='0',script=old)
writes=[]
def api(method, **kw):
    if method=='mediatype.get':
        assert 'parameters' not in kw['output']
        return [obj.copy()]
    assert method=='mediatype.update' and kw['mediatypeid']=='107' and set(kw)=={'mediatypeid','script'}
    writes.append(kw)
    obj.update(kw)
with TemporaryDirectory() as d:
    path=Path(d)/'backup'
    for mode in ['estado','instalar','instalar','estado','volver','volver']:
        change(api,mode,new,path)
    assert len(writes)==2 and obj['script']==old and path.read_text()==old
    for bad in [dict(script='custom'),dict(name='Other'),dict(mediatypeid='85')]:
        saved=obj.copy()
        obj.update(bad)
        try:change(api,'instalar',new,path)
        except Stop:pass
        else:raise AssertionError()
        obj.update(saved)
    assert len(writes)==2
print('OK')
