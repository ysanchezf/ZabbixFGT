"""Prueba local de acciones de Zabbix 8. Solo crea y modifica un host de laboratorio nuevo."""
import getpass
import json
import secrets
import shutil
import subprocess
import sys
import time
import urllib.request as http
from urllib.parse import urlsplit

KEY = "zfg.lab.loss"
MEDIA = "107"
HOST = "LAB-WAN-PRUEBA-" + secrets.token_hex(4)
DEFAULT = "http://127.0.0.1/zabbix/api_jsonrpc.php"

class Stop(Exception):
    pass

class Direct(http.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def connect(url):
    u = urlsplit(url)
    if not u.hostname or u.username or u.password or u.query or u.fragment or not u.path.endswith('/api_jsonrpc.php'):
        raise Stop('Indica la ruta final de api_jsonrpc.php.')
    if u.scheme != 'https' and not (u.scheme == 'http' and u.hostname == '127.0.0.1'):
        raise Stop('HTTP solo se admite por 127.0.0.1. Para otro destino usa HTTPS válido.')
    opener = http.build_opener(http.ProxyHandler({}), Direct())
    headers = {'Content-Type':'application/json-rpc'}
    def api(method, **params):
        data = json.dumps(dict(jsonrpc='2.0', id=1, method=method, params=params)).encode()
        try:
            with opener.open(http.Request(url, data, headers), timeout=10) as response:
                obj = json.load(response)
        except Exception as e:
            raise Stop(f'{method} · {type(e).__name__} {getattr(e,"code","")}. Revisa URL final, TLS y API.') from None
        if 'error' in obj:
            err = obj['error']
            info = '' if method=='user.login' else str(err.get('data',''))[:220]
            raise Stop(f"{method} · {err.get('message')} {info}")
        return obj['result']
    print('API Zabbix', api('apiinfo.version'))
    user = input('Usuario API de Zabbix (Enter para usar token temporal): ').strip()
    if user:
        token = api('user.login', username=user, password=getpass.getpass('Contraseña Zabbix: '))
    else:
        token = getpass.getpass('Token temporal de Zabbix: ').strip()
    if not token:
        raise Stop('Falta autenticación.')
    headers['Authorization'] = 'Bearer ' + token
    return api, bool(user)

def send(value, retries=1):
    for attempt in range(retries):
        try:
            result = subprocess.run(['zabbix_sender','-z','127.0.0.1','-p','10051','-s',HOST,
                                     '-k',KEY,'-o',str(value)],capture_output=True,timeout=10)
            if result.returncode == 0:
                print(f'{HOST} · Zabbix aceptó {value} %')
                return True
        except subprocess.TimeoutExpired:
            pass
        if attempt+1 < retries:
            time.sleep(5)
    return False

def event(api, tid, recovery=False):
    for _ in range(20):
        rows = api('event.get', source=0, object=0, objectids=[tid], value=1,
                   output=['eventid','r_eventid'], sortfield='eventid',sortorder='DESC',limit=1)
        if rows and (not recovery or int(rows[0].get('r_eventid') or 0)>0):
            return rows[0]
        time.sleep(2)
    return None

def reports(api, eid, rid=None):
    ids = [eid,rid] if rid else [eid]
    for _ in range(10):
        rows = api('alert.get', eventids=ids,
                   output=['alertid','actionid','eventid','mediatypeid','status','alerttype'])
        rows = [a for a in rows if str(a['alerttype'])=='0']
        wanted = str(rid or eid)
        if any(str(a['eventid'])==wanted and str(a['mediatypeid'])==MEDIA and str(a['status']) in ('1','2') for a in rows):
            break
        time.sleep(2)
    if not rows:
        print('Sin envíos visibles hasta ahora. Revisa condiciones, permisos y Registro de acciones.')
    for a in rows:
        status = {'0':'pendiente','1':'enviado por Zabbix','2':'fallido','3':'nuevo'}.get(str(a['status']),'otro')
        print('Evento',a['eventid'],'· acción',a['actionid'],'· medio',a['mediatypeid'],'·',status)
    if not any(str(a['eventid'])==wanted and str(a['mediatypeid'])==MEDIA and str(a['status'])=='1' for a in rows):
        print('Sin envío confirmado por el medio 107 para el evento',wanted)

def run(api):
    group = input('Grupo exacto cubierto por la acción de Teams [Network devices]: ').strip() or 'Network devices'
    groups = api('hostgroup.get',filter={'name':group},output=['groupid'])
    if len(groups)!=1:
        raise Stop('Grupo no encontrado o sin permisos.')
    actions = api('action.get',filter={'eventsource':0,'status':0},output=['name'],
                  selectOperations='extend',selectRecoveryOperations='extend',selectUpdateOperations='extend')
    routes = set()
    print('Acciones de disparadores habilitadas visibles (aún sin evaluar sus condiciones)')
    for a in actions:
        parts=[]
        for field,label in [('operations','apertura'),('recovery_operations','cierre'),('update_operations','actualización')]:
            for op in a.get(field,[]):
                kind = str(op['operationtype'])
                if kind=='0':
                    medium=str((op.get('opmessage') or {}).get('mediatypeid',0))
                    parts.append(label+' '+('TODOS' if medium=='0' else medium))
                    if field=='operations':
                        routes.add(medium)
                else:
                    parts.append(label+' '+{'1':'COMANDO REMOTO','11':'notificar implicados'}.get(kind,'otra operación'))
        print(a['name'],'·',', '.join(parts))
    if not routes.intersection({MEDIA,'0'}):
        raise Stop('No se ve una acción de apertura con medio 107 o todos los medios. No se creó nada.')
    print('Se generará una alerta High real de laboratorio en',group,'para',HOST)
    print('Si hay comandos automáticos o destinatarios no deseados aplicables al laboratorio, cancela.')
    if input('Escribe PRUEBA para iniciar: ').strip()!='PRUEBA':
        return
    hid = api('host.create',host=HOST,groups=[{'groupid':groups[0]['groupid']}],
              description='Prueba WAN por SSH. Sin interfaces ni plantillas.')['hostids'][0]
    print('Creado',HOST,'ID',hid)
    safe=True
    try:
        api('item.create',hostid=hid,name='PRUEBA · pérdida WAN simulada',key_=KEY,type=2,
            value_type=3,units='%',trapper_hosts='127.0.0.1',history='1d',trends='0')
        ref='/'+HOST+'/'+KEY
        title='ISP DOWN · PRUEBA SIN IMPACTO · '+HOST+' · wan-lab · SD-WAN pérdida > 30 %'
        stamp=time.strftime('%d/%m/%Y %H:%M RD',time.gmtime(time.time()-14400))
        tid=api('trigger.create',description=title,priority=4,
                event_name=title+' · WAN IPv4 · 203.0.113.25 ('+stamp+') · Nota · SIMULACIÓN SSH',
                expression=f'last({ref})>30 and nodata({ref},5m)=0',
                opdata='Pérdida simulada: {ITEM.LASTVALUE1}',
                tags=[{'tag':k,'value':v} for k,v in [('component','sdwan'),('interface','wan-lab'),
                      ('scope','availability'),('test','ssh')]])['triggerids'][0]
        print('Esperando que el servidor cargue la configuración...')
        if not send(0,25):
            raise Stop('No se aceptó la muestra inicial. Revisa puerto 10051 y caché.')
        time.sleep(3)
        safe=False
        print('Recuperación manual si se corta SSH: zabbix_sender -z 127.0.0.1 -s',HOST,'-k',KEY,'-o 0')
        try:
            if not send(53):
                raise Stop('No se confirmó la muestra de caída.')
            opened=event(api,tid)
            if not opened:
                raise Stop('No se encontró la apertura. Revisa el disparador y los permisos de eventos.')
            print('ABIERTO #'+str(opened['eventid']))
            reports(api,opened['eventid'])
            print('Recuperación automática en 45 segundos...')
            time.sleep(45)
        finally:
            if not send(0,4):
                raise Stop('No se confirmó el 0 %. Usa el comando de recuperación impreso.')
        closed=event(api,tid,True)
        if not closed:
            raise Stop('Revisa la recuperación en Zabbix. No se deshabilitó el laboratorio.')
        print('RESUELTO #'+str(closed['eventid']),'· evento de cierre',closed['r_eventid'])
        reports(api,closed['eventid'],closed['r_eventid'])
        safe=True
    finally:
        if safe:
            api('host.update',hostid=hid,status=1)
            print('Host de laboratorio deshabilitado. Se conserva para auditoría.')
        else:
            print('Revisa el host',HOST,'y deshabilítalo tras confirmar el cierre. Sin muestras, la condición expira en 5 min.')

if __name__=='__main__':
    try:
        if not sys.stdin.isatty() or not shutil.which('zabbix_sender'):
            raise Stop('Ejecuta desde una terminal SSH interactiva con zabbix_sender instalado.')
        api,login=connect(input('URL API ['+DEFAULT+']: ').strip() or DEFAULT)
        try:
            run(api)
        finally:
            if login:
                try:
                    api('user.logout')
                except Stop:
                    print('No se pudo verificar el cierre de la sesión API.')
    except (Stop,EOFError,KeyboardInterrupt) as e:
        sys.exit(str(e) or 'Prueba interrumpida.')
