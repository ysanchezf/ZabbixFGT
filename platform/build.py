"""Generate the independent template and install bundle."""
from pathlib import Path
import hashlib, json, zipfile
from uuid import uuid5, NAMESPACE_URL, UUID

root = Path(__file__).resolve().parent
name = "ZabbixFGT Platform Health"
master = "zfg.health.snapshot"
items = []


def uid(key):
    return UUID(bytes=uuid5(NAMESPACE_URL, name + key).bytes, version=4).hex


def add(key, label, kind="DEPENDENT", **opts):
    obj = dict(uuid=uid(key), key=key, name=label, type=kind, delay="1m" if kind=="INTERNAL" else "0",
               value_type="FLOAT", history="30d", trends="365d", tags=[dict(tag="component", value="platform")])
    obj.update(opts)
    items.append(obj)
    return obj


def alarm(item, title, expression, level="HIGH"):
    item.setdefault("triggers", []).append(dict(uuid=uid(item["key"]+title), name="Plataforma · "+title,
        priority=level, expression=expression.replace("@", "/"+name+"/"+item["key"]),
        tags=[dict(tag="component", value="platform")]))


raw = add(master,"Resumen local", "TRAP", allowed_hosts="127.0.0.1", value_type="TEXT", history="1d", trends="0")
alarm(raw,"Sin muestras locales durante 5 minutos","nodata(@,5m)=1")
internal = dict(snmp="process,snmp poller,avg,busy", pre="process,preprocessing manager,avg,busy",
                cache="vcache,buffer,pused", queue="queue,1m", unsupported="items_unsupported",
                count="items", rate="wcache,values")
labels = dict(cpu="CPU",ram="Memoria",disk="Disco raíz",faz="Volumen FortiAnalyzer",
              eta="Días hasta el 80 %",snmp="Sondeo SNMP",pre="Gestor de preprocesamiento",
              cache="Caché de valores",queue="Cola de más de 1 min",unsupported="Ítems no soportados",
              count="Ítems",rate="Valores por segundo",db="Espacio de la base de Zabbix",
              mount="Montaje FortiAnalyzer",services="Servicios principales",timers="Temporizadores")
for field,label in labels.items():
    if field in internal:
        item = add("zabbix["+internal[field]+"]",label,"INTERNAL")
        if field=="rate":
            item["preprocessing"]=[dict(type="CHANGE_PER_SECOND",parameters=[""])]
    else:
        item = add("zfg.health."+field,label,master_item=dict(key=master),
                   preprocessing=[dict(type="JSONPATH",parameters=["$."+field],error_handler="DISCARD_VALUE")])
    if field in ("cpu","ram","disk","faz","cache","snmp","pre"):
        item["units"]="%"
        warn=70 if field=="faz" else 75 if field in ("snmp","pre") else 80
        value="last(@)" if field in ("disk","faz") else "avg(@,5m)"
        alarm(item,label+" · uso desde "+str(warn)+" %",f"{value}>={warn} and {value}<90","WARNING")
        alarm(item,label+" · uso desde 90 %",value+">=90")
    if field=="db":
        item["units"]="B"
        item["preprocessing"].append(dict(type="DISCARD_UNCHANGED_HEARTBEAT",parameters=["12h"]))
    if field=="eta":
        alarm(item,"Raíz al 80 % en 16 a 30 días","last(@)>15 and last(@)<=30","WARNING")
        alarm(item,"Raíz al 80 % en 15 días o menos","last(@)>0 and last(@)<=15")
    if field in ("mount","services","timers"):
        alarm(item,label+" · fallo","last(@)=0" if field=="mount" else "max(@,#2)=0")

group=dict(name="Templates/Zabbix servers",uuid=uid("group"))
t=dict(uuid=uid("template"), template=name,name=name,groups=[dict(name=group["name"])],
       vendor=dict(name="ZabbixFGT",version="1.0.0"),items=items)
t["dashboards"]=[dict(uuid=uid("dashboard"), name="Salud de Zabbix",
    pages=[dict(name="Plataforma", widgets=[dict(type="zfg_health",name="Salud de Zabbix",
                x="0",y="0",width="72",height="15")])])]
data=dict(zabbix_export=dict(version="8.0",template_groups=[group],templates=[t]))
(root/"health.json").write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n")
if (root/"install.sh").exists():
    out=root/"health.zip"
    with zipfile.ZipFile(out,"w") as z:
        for f in sorted([root/"health.json",root/"install.sh",root/"collect.py",root.parent/"scripts/capacity.py",
                         *[x for x in (root/"zfg_health").rglob("*") if x.is_file()]]):
            z.writestr(zipfile.ZipInfo(f.relative_to(root).as_posix() if root in f.parents else f.name),
                       f.read_bytes(),compress_type=zipfile.ZIP_DEFLATED)
    print(hashlib.sha256(out.read_bytes()).hexdigest())
