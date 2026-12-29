"""Actualiza exclusivamente el script de ZabbixFGT Teams Advanced 1.1.0 (medio 107)."""
import getpass
import hashlib
import json
import os
from pathlib import Path
import sys
import urllib.request as http
from urllib.parse import urlsplit
import zipfile

MID = '107'
NAME = 'ZabbixFGT Teams Advanced 1.1.0'
DEFAULT = 'http://127.0.0.1/zabbix/api_jsonrpc.php'
BACKUP = Path('/root/zfg-teams-107-original.js')
ORIGINAL = '959435c927e6efa062381d6e435a6b4c59c503f6c732778100c506b3853a27c3'

class Stop(Exception):
    pass

class Direct(http.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def connect(url):
    u = urlsplit(url)
    if not u.hostname or u.username or u.password or u.query or u.fragment or not u.path.endswith('/api_jsonrpc.php'):
        raise Stop('Indica la URL final de api_jsonrpc.php.')
    if u.scheme != 'https' and not (u.scheme == 'http' and u.hostname == '127.0.0.1'):
        raise Stop('Usa 127.0.0.1 local o HTTPS con certificado válido.')
    opener = http.build_opener(http.ProxyHandler({}), Direct())
    headers = {'Content-Type':'application/json-rpc'}
    def api(method, **params):
        data = json.dumps(dict(jsonrpc='2.0', id=1, method=method, params=params)).encode()
        try:
            with opener.open(http.Request(url, data, headers), timeout=15) as response:
                obj = json.load(response)
        except Exception as e:
            raise Stop(f'{method} · {type(e).__name__} {getattr(e,"code","")}. Revisa la URL local, TLS y API.') from None
        if 'result' not in obj:
            raise Stop(f'{method} · Error API {obj.get("error",{}).get("code")}. Comprueba permisos de Super admin, autenticación y acceso al método.')
        return obj['result']
    version=api('apiinfo.version')
    if not version.startswith('8.0.'):
        raise Stop('Se esperaba Zabbix 8.0.x.')
    print('Zabbix',version)
    user = input('Usuario de Zabbix (Enter para token temporal): ').strip()
    token = api('user.login', username=user, password=getpass.getpass('Contraseña Zabbix: ')) if user else getpass.getpass('Token de API: ').strip()
    if not token:
        raise Stop('Falta autenticación.')
    headers['Authorization']='Bearer '+token
    return api,bool(user)

def norm(script):
    return script.replace('\r\n','\n').strip()+'\n'

def original(script):
    return hashlib.sha256(norm(script).encode()).hexdigest()==ORIGINAL

def change(api,mode,new,path):
    def read():
        rows=api('mediatype.get',mediatypeids=[MID],output=['mediatypeid','name','type','script','status'])
        if len(rows)!=1 or str(rows[0].get('mediatypeid'))!=MID or rows[0].get('name')!=NAME or str(rows[0].get('type'))!='4' or not rows[0].get('script'):
            raise Stop('El medio 107 no coincide o faltan permisos. No se modificó ningún otro medio.')
        return rows[0]
    obj=read()
    old=obj['script']
    legacy=original(old)
    current=norm(old)==norm(new)
    print(MID,NAME,'· Diseño', '1.1.0' if legacy else '2.0.0' if current else 'personalizado',
          '·','habilitado' if str(obj['status'])=='0' else 'deshabilitado')
    if mode=='estado' or (mode=='instalar' and current) or (mode=='volver' and legacy):
        return
    if not current and not legacy:
        raise Stop('El código actual difiere de ambas versiones. Se conserva intacto.')
    if path.is_symlink():
        raise Stop('El respaldo no puede ser un enlace.')
    if mode=='instalar' and not path.exists():
        with path.open('xb') as f:
            f.write(old.encode())
            f.flush()
            os.fsync(f.fileno())
    if not path.is_file() or not original(path.read_bytes().decode()):
        raise Stop('Respaldo ausente o no válido. No se escribió en Zabbix.')
    print('Respaldo verificado:',path)
    target=new if mode=='instalar' else path.read_bytes().decode()
    if read()!=obj:
        raise Stop('El medio cambió durante la comprobación. Vuelve a consultar estado.')
    try:
        api('mediatype.update',mediatypeid=MID,script=target)
    except Stop as e:
        print(e,'Verificando si se guardó el cambio…')
    result=read()
    if norm(result['script'])!=norm(target):
        raise Stop('Cambio no confirmado. Consulta estado antes de repetir.')
    print('Verificado · diseño','2.0.0' if mode=='instalar' else '1.1.0','· medio 107. No se enviaron pruebas.')

def main():
    os.umask(0o077)
    if len(sys.argv)!=2 or sys.argv[1] not in ('instalar','volver','estado'):
        raise Stop('Uso: python3 -I teams2.pyz instalar | estado | volver')
    if os.geteuid()!=0 or not sys.stdin.isatty():
        raise Stop('Usa una terminal SSH interactiva como root para proteger el respaldo en /root.')
    with zipfile.ZipFile(sys.argv[0]) as z:
        new=z.read('webhook.js').decode()
    api,login=connect(input('URL API ['+DEFAULT+']: ').strip() or DEFAULT)
    try:
        change(api,sys.argv[1],new,BACKUP)
    finally:
        if login:
            try:
                api('user.logout')
            except Stop:
                print('No se pudo confirmar el cierre de sesión API.')

if __name__=='__main__':
    try:
        main()
    except (Stop,OSError,ValueError,KeyboardInterrupt,EOFError) as e:
        sys.exit(str(e) or 'Operación interrumpida. Consulta estado.')
