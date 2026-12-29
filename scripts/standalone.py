"""Build the self-contained ZabbixFGT Enterprise SNMP Standalone template for Zabbix 8.0."""
import argparse
import hashlib
import json
import retention
from copy import deepcopy
from pathlib import Path
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1] / "templates"
TARGET = ROOT / "ZabbixFGT-Enterprise-SNMP-Standalone.json"
NAME = "ZabbixFGT Enterprise SNMP Standalone"
GROUP = "Templates/Network devices"
FG = "1.3.6.1.4.1.12356.101."
MIB = "1.3.6.1.2.1."
IDX = "{#SNMPINDEX}"
ADDON = json.loads((ROOT / "ZabbixFGT-Advanced.json").read_text())["zabbix_export"]["templates"][0]
EXTRA = {p["key"]: p for rule in ADDON["discovery_rules"] for p in rule["item_prototypes"]}


def uid(kind, key):
    # Keep object identities stable across builds, languages and version bumps.
    data = ("zabbixfgt:enterprise:snmp:" + kind + ":" + key).encode()
    return UUID(bytes=hashlib.sha256(data).digest()[:16], version=4).hex


def step(kind, *args):
    return {"type": kind, **({"parameters": list(args)} if args else {})}


def scale(n):
    return step("MULTIPLIER", str(n))


RATE = step("CHANGE_PER_SECOND")
STATIC = step("DISCARD_UNCHANGED_HEARTBEAT", "1h")
BITS = [RATE, scale(8)]
ITEMS, RULES, MAPS, MACROS, GRAPHS = [], [], [], [], []


def value_map(name, labels):
    MAPS.append(dict(uuid=uid("map", name), name=name, mappings=[
        dict(value=str(k), newvalue=v) for k, v in labels.items()
    ]))
    return name


def macro(key, value, description):
    token = "{$ZFG." + key + "}"
    MACROS.append(dict(macro=token, value=value, description=description))
    return token


def tags(component):
    return [dict(tag="component", value=component)]


def item(key, name, component, kind="SNMP_AGENT", value_type="UNSIGNED", units="", steps=(),
         mapping=None, delay="1m", history="30d", **options):
    obj = dict(uuid=uid("item", key), name=name, type=kind, key=key, value_type=value_type,
               history=history, trends="0" if value_type in ("TEXT", "CHAR") else "365d",
               tags=tags(component), **options)
    if kind not in ("DEPENDENT", "TRAP"):
        obj["delay"] = delay
    if mapping:
        obj["valuemap"] = {"name": mapping}
    if units:
        obj["units"] = units
    if steps:
        obj["preprocessing"] = list(steps)
    if kind != "DEPENDENT":
        ITEMS.append(obj)
    return obj


def scalar(key, name, component, suffix, base=FG, **opts):
    return item(key, name, component, snmp_oid="get[" + base + suffix + "]", **opts)


def trigger(obj, name, expr, priority="WARNING", prototype=False, description=""):
    field = "trigger_prototypes" if prototype else "triggers"
    entry = dict(uuid=uid("trigger", obj["key"] + expr), name=name, priority=priority,
                 expression=expr.replace("@", "/" + NAME + "/" + obj["key"]),
                 tags=deepcopy(obj["tags"][:1]))
    if description:
        entry["description"] = description
    obj.setdefault(field, []).append(entry)


def graph(name, keys, owner=None):
    target = GRAPHS if owner is None else owner.setdefault("graph_prototypes", [])
    target.append(dict(uuid=uid("graph", keys[0]), name=name, graph_items=[
        dict(sortorder=str(n), color=("17997C", "326BD1", "D38324")[n],
             item=dict(host=NAME, key=key)) for n, key in enumerate(keys)
    ]))


def inherited_trap(key, component):
    obj = deepcopy(next(x for x in ADDON["items"] if x["key"] == key))
    obj.update(uuid=uid("item", key), tags=tags(component))
    ITEMS.append(obj)


updown = value_map("IPsec selector", {1: "Inactivo", 2: "Activo"})
ike = value_map("IKE", {0: "DOWN", 1: "UP"})
oper = value_map("IF-MIB operativo", {1: "UP", 2: "DOWN", 3: "Prueba", 4: "Desconocido",
                                     5: "En espera", 6: "Ausente", 7: "Capa inferior caída"})
admin = value_map("IF-MIB administrativo", {1: "Habilitado", 2: "Deshabilitado", 3: "Prueba"})
probe = value_map("SD-WAN", {0: "Disponible", 1: "Caída", 2: "Error"})
sync = value_map("HA sincronización", {0: "Sin sincronizar", 1: "Sincronizado"})
mode = value_map("HA modo", {1: "Individual", 2: "Activo-Activo", 3: "Activo-Pasivo"})
alarm = value_map("Sensor", {0: "Normal", 1: "Alarma"})
available = value_map("Disponibilidad", {0: "No disponible", 1: "Disponible", 2: "Desconocida"})

cpu_limit = macro("CPU.HIGH", "90", "CPU mínima durante cinco minutos para generar aviso, en %.")
ram_limit = macro("RAM.HIGH", "90", "Uso mínimo de memoria durante cinco minutos, en %.")
loss_limit = macro("LOSS.HIGH", "20", "Pérdida sostenida de la sonda SD-WAN, en %.")
macro("VPN.MONITOR", "1", "Compatibilidad con disparadores de selectores IPsec existentes. 1 habilita la condición y 0 la inhibe. Admite contexto por nombre de VPN.")
macro("UTC.MINUTES", "0", "Desfase UTC en minutos para la fecha HA sin zona horaria.")

snmp = item("zabbix[host,snmp,available]", "Disponibilidad SNMP", "health", "INTERNAL", mapping=available)
trigger(snmp, "FortiGate · SNMP sin respuesta durante 5 min", "max(@,5m)=0", "HIGH")
item("icmpping", "Respuesta ICMP", "health", "SIMPLE", mapping=available, status="DISABLED")
item("icmppingloss", "Pérdida ICMP", "health", "SIMPLE", "FLOAT", "%", status="DISABLED")
item("icmppingsec", "Latencia ICMP", "health", "SIMPLE", "FLOAT", "s", status="DISABLED")
for key, label, oid, root in [
    ("system.name", "Nombre del sistema", "1.5.0", MIB),
    ("system.hw.model", "Modelo", "47.1.2.1.1.2.1", MIB),
    ("system.hw.serialnumber", "Número de serie", "47.1.1.1.1.11.1", MIB),
    ("system.hw.firmware", "Versión de FortiOS", "4.1.1.0", FG),
    ("ips.database.version[fgSysVersionIps.0]", "Versión de firmas IPS", "4.2.2.0", FG)
]:
    scalar(key, label, "inventory", oid, root, value_type="CHAR", steps=[STATIC], delay="15m")
scalar("system.uptime[fgSysUpTime.0]", "Tiempo activo", "system", "4.1.20.0",
       units="uptime", steps=[scale("0.01")])
cpu = scalar("system.cpu.util[fgSysCpuUsage.0]", "CPU", "system", "4.1.3.0", value_type="FLOAT", units="%")
ram = scalar("vm.memory.util[memoryUsedPercentage.0]", "Memoria utilizada", "system", "4.1.4.0",
             value_type="FLOAT", units="%")
for metric, label, threshold in [(cpu, "CPU", cpu_limit), (ram, "Memoria", ram_limit)]:
    trigger(metric, "FortiGate · " + label + " elevada", "min(@,5m)>" + threshold)
trigger(cpu, "FortiGate · Sin lecturas de CPU durante 15 min", "nodata(@,15m)=1", "AVERAGE")
graph("FortiGate · CPU y memoria", [cpu["key"], ram["key"]])
scalar("net.ipv4.sessions[fgSysSesCount.0]", "Sesiones IPv4", "sessions", "4.1.8.0")
scalar("vm.memory.total[fgSysMemCapacity.0]", "Memoria total", "system", "4.1.5.0", units="B", steps=[scale(1000)])
item("vm.memory.used[fgSysMemUsage.0]", "Memoria en uso", "system", "CALCULATED", units="B",
     params="last(//vm.memory.total[fgSysMemCapacity.0])*last(//vm.memory.util[memoryUsedPercentage.0])/100")
for metric, label, field, oid in [("total", "Capacidad", "Capacity", 7), ("used", "Uso", "Usage", 6)]:
    scalar("vfs.fs." + metric + "[fgSysDisk" + field + ".0]", "Disco · " + label, "storage",
           "4.1.%d.0" % oid, units="B", steps=[scale(1048576)], delay="5m")
disk = "last(//vfs.fs.total[fgSysDiskCapacity.0])"
used = "last(//vfs.fs.used[fgSysDiskUsage.0])"
item("vfs.fs.free", "Disco libre", "storage", "CALCULATED", units="B", params=disk + "-" + used, delay="5m")
# A zero capacity does not mean a full disk. A missing value is preferable to a false percentage.
item("vfs.fs.pfree", "Porcentaje libre en disco", "storage", "CALCULATED", "FLOAT", "%",
     params="100-100*" + used + "/" + disk, delay="5m",
     description="En modelos sin disco o con capacidad cero el porcentaje no está disponible.")
scalar("vpn.tunnel.active[fgVpnTunnelUpCount.0]", "IPsec activos según FortiGate", "vpn", "12.1.1.0",
       description="Contador agregado del equipo. No representa grupos de fase 1 ni confirma caídas.")
scalar("vpn.users.count[fgVpnSslStatsLoginUsers.0]", "Usuarios SSL-VPN", "vpn", "12.2.3.1.2.1")
for key, label, oid, opts in [
    ("ha.mode[fgHaSystemMode.0]", "Modo", 1, dict(mapping=mode)),
    ("ha.cluster.group_id[fgHaGroupId.0]", "ID de grupo", 2, {}),
    ("ha.auto.sync[fgHaAutoSync.0]", "Sincronización automática", 5, {}),
    ("ha.cluster.group_name[fgHaGroupName.0]", "Grupo", 7, dict(value_type="CHAR"))
]:
    scalar(key, "HA · " + label, "ha", "13.1.%d.0" % oid, **opts)
for key, field, oid in [("detected.total", "IntrusionsDetected", 1), ("blocked", "IntrusionsBlocked", 2),
                        ("detected.crit", "CritSevDetections", 3), ("detected.high", "HighSevDetections", 4),
                        ("detected.med", "MedSevDetections", 5), ("detected.low", "LowSevDetections", 6),
                        ("detected.info", "InfoSevDetections", 7), ("detected.sign", "SignatureDetections", 8),
                        ("detected.anomaly", "AnomalyDetections", 9)]:
    scalar("ips." + key + "[fgIps" + field + ".0]", "IPS · " + key, "ips", "9.2.1.1.%d.1" % oid,
           value_type="FLOAT", steps=[RATE], units="eps")


# Missing rows in a valid, smaller inventory get a grace period. An unusable
# inventory must never reach LLD as a successful discovery of zero resources.
RETENTION = dict(lifetime_type="DELETE_NEVER", enabled_lifetime_type="DISABLE_AFTER",
                 enabled_lifetime="7d")
GUARD = r"""var rows = JSON.parse(value), seen = {};
function clean(v) { return typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''; }
if (!Array.isArray(rows) || !rows.length) throw 'Inventario vacío. Revise el walk SNMP.';
for (var i = 0; i < rows.length; i++) {
    var row = rows[i], id = row && clean(row['{#SNMPINDEX}']);
    if (!id || !/^\d+(\.\d+)*$/.test(id) || seen[id]) throw 'Índice SNMP inválido o duplicado';
    seen[id] = true;
    // NORMALIZE
    var required = REQUIRED_FIELDS;
    for (var j = 0; j < required.length; j++) {
        if (!clean(row[required[j]])) throw 'Fila incompleta en ' + required[j];
    }
}
return JSON.stringify(rows);"""
IF_NORMALIZE = """row['{#IFNAME}'] = clean(row['{#IFNAME}']) || clean(row['{#IFDESCR}']) || 'ifIndex-' + id;
    row['{#IFALIAS}'] = clean(row['{#IFALIAS}']);
    row['{#ZFG.ROLE}'] = /wan|internet|isp|outside|uplink|broadband/i.test(
        row['{#IFNAME}'] + ' ' + row['{#IFALIAS}']) ? 'wan' : 'other';
    row['{#ZFG.RETENTION}'] = row['{#ZFG.ROLE}'] === 'wan' ? 'WAN' :
        (/^(24|53|131|135|136|161)$/.test(clean(row['{#ZFG.IFTYPE}'])) ? 'VIRTUAL' : 'LAN');"""


def discovery(component, label, master, key, oids, columns, required=None, normalize="", source=None):
    if source:
        # Reuse one SNMP snapshot for both VPN rules, indexed exactly alike.
        ITEMS.append(item(master, label + " · copia de la tabla IPsec", component, "DEPENDENT",
                          "TEXT", history="0", master_item=dict(key=source)))
    else:
        item(master, label + " · tabla SNMP", "raw", value_type="TEXT", history="0",
             snmp_oid="walk[" + ",".join(oids) + "]")
    args = [v for field, oid in columns.items() for v in (field, oid, "0")]
    convert = step("SNMP_WALK_TO_JSON", *args)
    validate = GUARD.replace("// NORMALIZE", normalize).replace(
        "REQUIRED_FIELDS", json.dumps(required if required is not None else list(columns)))
    rule = dict(uuid=uid("rule", key), name=label + " · descubrimiento", key=key,
                type="DEPENDENT", master_item=dict(key=master), **RETENTION,
                preprocessing=[convert, step("JAVASCRIPT", validate),
                               step("DISCARD_UNCHANGED_HEARTBEAT", "15m")], item_prototypes=[])
    RULES.append(rule)
    count = item("zfg.lld.count[" + component + "]", label + " · filas recibidas", "discovery",
                 "DEPENDENT", master_item=dict(key=master),
                 steps=[convert, step("JAVASCRIPT", "var r=JSON.parse(value); "
                                      "if (!Array.isArray(r)) throw 'Formato no válido'; return r.length;")],
                 description="Filas del walk antes de validar sus campos. Compruebe también el estado de la regla.")
    ITEMS.append(count)
    if component == "interfaces":
        trigger(count, "FortiGate · Sin inventario de interfaces", "nodata(@,15m)=1 or max(@,5m)=0",
                "AVERAGE")
    if component in ("interfaces", "sdwan", "vpn", "ha"):
        trigger(count, label + " · Se recibió menos de la mitad del inventario reciente",
                "max(@,10m)*2<max(@,1h) and nodata(@,10m)=0",
                description="Compare el walk con la regla de descubrimiento antes de modificar recursos.")
    return rule


def proto(rule, component, key, label, oid, steps=(), **opts):
    obj = item(key, label, component, "DEPENDENT", master_item=rule["master_item"],
               steps=[step("SNMP_WALK_VALUE", oid + "." + IDX, "0"), *steps], **opts)
    rule["item_prototypes"].append(obj)
    return obj


def indexed(key, field):
    return key + "[" + field + "." + IDX + "]"


ifm = MIB + "2.2.1."
ifx = MIB + "31.1.1.1."
interfaces = discovery("interfaces", "Interfaces", "net.if.walk", "net.if.discovery",
                       [ifm + str(n) for n in (2, 3, 7, 8, 13, 14, 19, 20)] +
                       [ifx + str(n) for n in (1, 6, 10, 15, 18)],
                       {"{#IFNAME}": ifx + "1", "{#IFALIAS}": ifx + "18",
                        "{#IFDESCR}": ifm + "2", "{#ZFG.IFTYPE}": ifm + "3", "{#IFOPERSTATUS}": ifm + "8"},
                       ["{#IFOPERSTATUS}"], IF_NORMALIZE)
traffic = []
for key, field, label, oid, opts in [
    ("status", "ifOperStatus", "Estado operativo", ifm + "8", dict(mapping=oper)),
    ("adminstatus", "ifAdminStatus", "Estado administrativo", ifm + "7", dict(mapping=admin)),
    ("type", "ifType", "Tipo", ifm + "3", {}),
    ("speed", "ifHighSpeed", "Velocidad", ifx + "15", dict(units="bps", steps=[scale(1000000)])),
    ("in", "ifHCInOctets", "Entrada", ifx + "6", dict(units="bps", steps=BITS, value_type="FLOAT")),
    ("out", "ifHCOutOctets", "Salida", ifx + "10", dict(units="bps", steps=BITS, value_type="FLOAT")),
    ("in.errors", "ifInErrors", "Errores de entrada", ifm + "14", dict(steps=[RATE], value_type="FLOAT")),
    ("out.errors", "ifOutErrors", "Errores de salida", ifm + "20", dict(steps=[RATE], value_type="FLOAT")),
    ("in.discards", "ifInDiscards", "Descartes de entrada", ifm + "13", dict(steps=[RATE], value_type="FLOAT")),
    ("out.discards", "ifOutDiscards", "Descartes de salida", ifm + "19", dict(steps=[RATE], value_type="FLOAT"))
]:
    p = proto(interfaces, "interfaces", indexed("net.if." + key, field),
              "Interface {#IFNAME}({#IFALIAS}): " + label, oid, **opts)
    p["tags"].extend([dict(tag="interface", value="{#IFNAME}"), dict(tag="role", value="{#ZFG.ROLE}")])
    if key in ("in", "out"):
        traffic.append(p["key"])
macro("WAN.MONITOR", "2", "Por interfaz: 2 automático por nombre o alias WAN, 1 incluir, 0 excluir.")
wan_control = '{$ZFG.WAN.MONITOR:"{#IFNAME}"}'
wan_auto = f'({wan_control}=1 or ({wan_control}=2 and "{{#ZFG.ROLE}}"="wan"))'
port_ref = "/" + NAME + "/" + indexed("net.if.status", "ifOperStatus")
admin_ref = "/" + NAME + "/" + indexed("net.if.adminstatus", "ifAdminStatus")
interfaces["trigger_prototypes"] = [dict(
    uuid=uid("trigger", "wan.oper.down"), name="WAN DOWN · {HOST.NAME} · {#IFNAME} ({#IFALIAS})",
    expression=(f"in(last({port_ref}),2,6,7)=1 and last({admin_ref})=1 and "
                f"nodata({port_ref},3m)=0 and nodata({admin_ref},3m)=0 and {wan_auto}"),
    priority="HIGH", recovery_mode="RECOVERY_EXPRESSION",
    recovery_expression=(f"(last({port_ref})=1 and nodata({port_ref},3m)=0) or "
                         f"(last({admin_ref})=2 and nodata({admin_ref},3m)=0) or not {wan_auto}"),
    opdata="Estado operativo: {ITEM.LASTVALUE1}",
    tags=tags("wan")+[dict(tag="interface", value="{#IFNAME}"), dict(tag="scope", value="availability")])]
graph("Tráfico · {#IFNAME} [{#SNMPINDEX}]", traffic, interfaces)

sd = FG + "4.9.2.1."
sdwan = discovery("sdwan", "SD-WAN", "sdwan_health.walk", "sdwan_health.discovery",
                  [sd + str(n) for n in (2, 4, 5, 6, 7, 8, 9, 14)],
                  {"{#HNAME}": sd + "2", "{#IFNAME}": sd + "14"})
quality = []
for key, field, label, n, opts in [
    ("state", "State", "Estado", 4, dict(mapping=probe)),
    ("latency", "Latency", "Latencia", 5, dict(value_type="FLOAT", units="ms")),
    ("jitter", "Jitter", "Variación", 6, dict(value_type="FLOAT", units="ms")),
    ("loss", "PacketLoss", "Pérdida", 9, dict(value_type="FLOAT", units="%")),
    ("sent", "PacketSend", "Paquetes enviados por segundo", 7, dict(value_type="FLOAT", steps=[RATE])),
    ("received", "PacketRecv", "Paquetes recibidos por segundo", 8, dict(value_type="FLOAT", steps=[RATE]))
]:
    p = proto(sdwan, "sdwan", indexed("sdwan_health." + key, "fgVWLHealthCheckLink" + field),
              "SD-WAN [{#HNAME}]:[{#IFNAME}]: " + label, sd + str(n), **opts)
    if key in ("latency", "jitter"):
        quality.append(p["key"])
    if key == "state":
        trigger(p, "SD-WAN · {#HNAME} en {#IFNAME} no disponible", "min(@,5m)>0", "AVERAGE", True)
        # Preserve the 3.2 Standalone UUID when upgrading the probe trigger.
        dead = p["trigger_prototypes"][-1]
        ref = "/" + NAME + "/" + p["key"]
        dead.update(name="Sonda SD-WAN DOWN · {HOST.NAME} · {#IFNAME} · {#HNAME}", priority="HIGH",
                    expression=f"last({ref})=1 and nodata({ref},3m)=0",
                    recovery_mode="RECOVERY_EXPRESSION",
                    recovery_expression=f"last({ref})=0 and nodata({ref},3m)=0",
                    description="La sonda no alcanza su destino. Otras sondas del mismo enlace pueden responder.")
        dead["tags"].extend([dict(tag="interface", value="{#IFNAME}"),
                             dict(tag="health-check", value="{#HNAME}"), dict(tag="scope", value="availability")])
    if key == "loss":
        trigger(p, "SD-WAN · Pérdida elevada en {#HNAME} por {#IFNAME}", "min(@,5m)>" + loss_limit,
                prototype=True)
        # Keep the original warning UUID on upgrade. High takes over above 30%.
        p["trigger_prototypes"][0]["expression"] += " and last(/" + NAME + "/" + p["key"] + ")<=30"
        trigger(p, "ISP DOWN · {HOST.NAME} · {#IFNAME} · SD-WAN {#HNAME} · pérdida > 30 %",
                "last(@)>30 and last(@)<=100 and nodata(@,3m)=0", "HIGH", True,
                "Caída operativa por pérdida SD-WAN. Requiere una lectura válida de 0 a 30 % para recuperar.")
        failure = p["trigger_prototypes"][-1]
        ref = "/" + NAME + "/" + p["key"]
        failure.update(opdata="Pérdida: {ITEM.LASTVALUE1}", recovery_mode="RECOVERY_EXPRESSION",
                       recovery_expression=f"last({ref})>=0 and last({ref})<=30 and nodata({ref},3m)=0")
        failure["tags"].extend([dict(tag="interface", value="{#IFNAME}"),
                                dict(tag="health-check", value="{#HNAME}"), dict(tag="scope", value="availability")])
graph("SD-WAN · {#HNAME} / {#IFNAME} [{#SNMPINDEX}]", quality, sdwan)
# Independent walk: optional IPv4 data must never gate availability or interface discovery.
wan_fields = [('name',ifx+'1'), ('alias',ifx+'18'), ('descr',ifm+'2'), ('owner',MIB+'4.20.1.2')]
wan_js = r"""
var rows=JSON.parse(value), ports={}, names={}, aliases={}, out={};
function clean(x){return String(x||'').replace(/[\x00-\x1f]+/g,' ').trim();}
function add(table,key,id){
    if(key==='n:')return;
    table[key]=table[key]===undefined?id:null;
}
for(var i=0;i<rows.length;i++){
    var r=rows[i], id=r['{#SNMPINDEX}'], name=clean(r.name), alias=clean(r.alias), descr=clean(r.descr);
    if(!/^[0-9]+$/.test(id)) continue;
    name=name||descr||'ifIndex-'+id;
    ports[id]={ips:[],note:descr && descr!==name && descr!==alias ? descr.slice(0,160) : '-'};
    add(names,'n:'+name,id);
    add(aliases,'n:'+alias,id);
}
for(var j=0;j<rows.length;j++){
    var row=rows[j],ip=row['{#SNMPINDEX}'],p=ports[clean(row.owner)];
    if(!p||!p.ips||!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)||ip==='0.0.0.0'||ip.split('.').some(function(v){return +v>255;}))continue;
    if(p.ips.indexOf(ip)<0)p.ips.push(ip);
}
function pad(n){return ('0'+n).slice(-2);}
var d=new Date(Date.now()-14400000);
var stamp=pad(d.getUTCDate())+'/'+pad(d.getUTCMonth()+1)+'/'+d.getUTCFullYear()+' '+pad(d.getUTCHours())+':'+pad(d.getUTCMinutes())+' RD';
for(var index in ports){
    var port=ports[index];
    if(port.ips.length)port.ip=port.ips.sort().join(', ')+' ('+stamp+')';
    delete port.ips;
}
for(var a in aliases)if(names[a]===undefined && aliases[a])out[a]=ports[aliases[a]];
for(var n in names)if(names[n])out[n]=ports[names[n]];
return JSON.stringify(out);
"""
item('zfg.wan.address.walk','WAN · inventario IPv4 por interfaz','raw',value_type='TEXT',history='0',
     delay='5m',snmp_oid='walk['+','.join(o for _,o in wan_fields)+']',
     steps=[step('SNMP_WALK_TO_JSON',*[x for field,oid in wan_fields for x in (field,oid,'0')]),
            step('JAVASCRIPT',wan_js)])
macro('WAN.COMMENT','-', 'Comentario adicional por interfaz. Ejemplo {$ZFG.WAN.COMMENT:"wan1"}. No incluir secretos.')
for owner,scope in [(interfaces,'if'),(sdwan,'sd')]:
    keys=[]
    for attr,caption in [('ip','última IPv4 observada'),('note','comentario')]:
        k='zfg.wan.'+attr+'['+scope+'.'+IDX+',"{#IFNAME}"]'
        keys.append(k)
        extract=step('JSONPATH','$["n:{#IFNAME}"].'+attr)
        extract.update(error_handler='DISCARD_VALUE' if attr=='ip' else 'CUSTOM_VALUE')
        extra=[]
        if attr=='note':
            extract.update(error_handler_params='-')
            extra=[step('JAVASCRIPT',"return 'ZFG_LOCAL_NOTE' + ' | ' + value;"),
                   step('STR_REPLACE','ZFG_LOCAL_NOTE','{$ZFG.WAN.COMMENT:"{#IFNAME}"}'),
                   step('JAVASCRIPT',"""var a=value.split(' | '), local=a.shift().trim();
return local && local!=='-' ? local : a.join(' | ');"""), STATIC]
        owner['item_prototypes'].append(item(k,'WAN · {#IFNAME} · '+caption+' ('+scope+' '+IDX+')',
            'inventory','DEPENDENT','TEXT',master_item=dict(key='zfg.wan.address.walk'),steps=[extract,*extra]))
    # Snapshot in the event name. No new dependencies in the trigger or recovery expressions.
    for tr in ([interfaces['trigger_prototypes'][0]] if scope=='if' else [dead,failure]):
        tr['event_name']=tr['name']+' · WAN IPv4 · {?last(//'+keys[0]+')} · Nota · {?last(//'+keys[1]+')}'


tun = FG + "12.2.2.1."
vpn = discovery("vpn", "IPsec · selectores", "vpn.tunnel.walk", "vpn.tunnel.discovery",
                [tun + str(n) for n in (2, 3, 4, 18, 19, 20)],
                {"{#VPN.NAME}": tun + "3", "{#VPN.STATUS}": tun + "20"},
                normalize="row['{#VPN.NAME}'] = clean(row['{#VPN.NAME}']) || 'selector-' + id;")
proto(vpn, "vpn", indexed("vpn.tunnel.status", "fgVpnTunEntStatus"),
      "VPN {#VPN.NAME}: Tunnel Status", tun + "20", mapping=updown)
vpn_rates = []
for key, label, col in [("in", "Entrada", "18"), ("out", "Salida", "19")]:
    p = proto(vpn, "vpn", indexed("vpn.tunnel." + key, "fgVpnTunEntStatus"),
              "VPN {#VPN.NAME}: " + label, tun + col, value_type="FLOAT", units="bps", steps=BITS)
    vpn_rates.append(p["key"])
graph("IPsec · {#VPN.NAME} [{#SNMPINDEX}]", vpn_rates, vpn)
phase = discovery("phase1", "IPsec · asociación a fase 1", "zfg.vpn.walk", "zfg.vpn.discovery",
                  [], {"{#PHASE1}": tun + "2"}, source="vpn.tunnel.walk")
for key, label, col in [("phase", "Fase 1", "2"), ("peer", "Extremo remoto", "4")]:
    proto(phase, "phase1", "zfg.vpn." + key + "[" + IDX + "]", "IPsec {#PHASE1} [{#SNMPINDEX}] · " + label,
          tun + col, value_type="CHAR", steps=[STATIC])

# Keep LLD ownership and history. Missing indices are never converted to down.
for rule in (vpn, phase):
    rule["enabled_lifetime"] = "1h"
    params = rule["preprocessing"][0]["parameters"]
    for field, column in [("{#PHASE1}", "2"), ("{#VPN.STATUS}", "20")]:
        if field not in params:
            params.extend([field, tun + column, "0"])
    js = rule["preprocessing"][1]["parameters"]
    js[0] = js[0].replace("var required =", """if (!clean(row['{#PHASE1}']) || !/^[12]$/.test(clean(row['{#VPN.STATUS}'])))
        throw 'Fila IPsec sin fase o estado válido';
    var required =""")

# One validated snapshot per walk. Stable, key-safe identity independent of SNMP index.
always = macro("VPN.ALWAYS.UP", "0", "1 solo para fases 1 permanentes. Use contexto con el nombre exacto. 0 para túneles bajo demanda.")
expected = macro("VPN.EXPECTED", "0", "1 si el equipo debe entregar una tabla IPsec no vacía. 0 omite la alerta de inventario ausente.")
window = macro("VPN.NODATA", "15m", "Ventana para detectar ausencia de inventario IPsec.")
snapshot_js = r"""var rows=JSON.parse(value), seen={}, groups={};
if (!Array.isArray(rows)) throw 'Tabla IPsec inválida';
for (var i=0; i<rows.length; i++) {
    var r=rows[i], idx=String(r['{#SNMPINDEX}']||''), phase=String(r['{#PHASE1}']||'').trim();
    var state=String(r['{#VPN.STATUS}']||'').trim();
    if (!/^\d+(\.\d+)*$/.test(idx) || seen[idx] || !phase || !/^[12]$/.test(state))
        throw 'Tabla IPsec incompleta o duplicada';
    seen[idx]=1;
    var id='p';
    for (var j=0;j<phase.length;j++) id+=('0000'+phase.charCodeAt(j).toString(16)).slice(-4);
    if (!groups[id]) groups[id]={name:phase,up:0};
    if (state==='2') groups[id].up=1;
}
return JSON.stringify(groups);"""
snap = item("zfg.ipsec.snapshot", "IPsec · tabla validada por fase 1", "vpn", "DEPENDENT", "TEXT",
            history="0", master_item=dict(key="vpn.tunnel.walk"),
            steps=[step("SNMP_WALK_TO_JSON", "{#PHASE1}", tun+"2", "0", "{#VPN.STATUS}", tun+"20", "0"),
                   step("JAVASCRIPT", snapshot_js)])
ITEMS.append(snap)
quality = item("zfg.ipsec.groups", "IPsec · fases observadas", "discovery", "DEPENDENT",
               master_item=dict(key=snap["key"]), steps=[step("JAVASCRIPT", "return Object.keys(JSON.parse(value)).length;")])
ITEMS.append(quality)
trigger(quality, "IPsec · sin inventario válido", "(nodata(@,"+window+")=1 or max(@,"+window+")=0) and "+expected+"=1",
        description="Fallo de recopilación o tabla vacía. Verifique vpn.tunnel.walk antes de diagnosticar una caída.")
groupkey = "zfg.ipsec.discovery"
group_js = """var groups=JSON.parse(value), ids=Object.keys(groups).sort();
if (!ids.length) throw 'No retirar grupos por tabla vacía';
return JSON.stringify(ids.map(function(id){return {'{#GROUPID}':id,'{#PHASE1}':groups[id].name};}));"""
group = item("zfg.ipsec.active[{#GROUPID}]", "IPsec [{#PHASE1}] · actividad de selectores", "vpn", "DEPENDENT",
             master_item=dict(key=snap["key"]), mapping=value_map("Actividad IPsec",{0:"Sin selectores activos",1:"Con actividad",2:"Ausente"}),
             steps=[step("JAVASCRIPT", "var g=JSON.parse(value)['{#GROUPID}']; return g ? g.up : 2;")])
trigger(group, "IPsec [{#PHASE1}] · sin selectores activos",
        'count(@,5m)>=3 and max(@,5m)=0 and nodata(@,2m)=0 and {$ZFG.VPN.ALWAYS.UP:"{#PHASE1}"}=1',
        "WARNING", True, "Sin actividad de fase 2. No confirma caída de IKE. Verifique la fase 1.")
RULES.append(dict(uuid=uid("rule", groupkey), key=groupkey, name="IPsec · grupos por fase 1",
                  type="DEPENDENT", master_item=dict(key=snap["key"]), lifetime_type="DELETE_NEVER",
                  enabled_lifetime_type="DISABLE_AFTER", enabled_lifetime="1h",
                  preprocessing=[step("JAVASCRIPT",group_js),step("DISCARD_UNCHANGED_HEARTBEAT","5m")],
                  item_prototypes=[group]))


ha = FG + "13.2.1.1."
members = discovery("ha", "Alta disponibilidad", "ha.members.walk", "ha.discovery",
                    [ha.rstrip(".")], {"{#HA.SN}": ha + "2"})
for key, field, label, n, opts in [
    ("serialnumber", "Serial", "Número de serie", 2, dict(value_type="CHAR", steps=[STATIC])),
    ("hostname", "Hostname", "Nombre", 11, dict(value_type="CHAR", steps=[STATIC])),
    ("primary.serialnumber", "MasterSerial", "Serie del primario", 16, dict(value_type="CHAR")),
    ("checksum.global", "GlobalChecksum", "Checksum global", 15, dict(value_type="CHAR")),
    ("sync.status", "SyncStatus", "Sincronización", 12, dict(mapping=sync)),
    ("cpu.usage", "CpuUsage", "CPU", 3, dict(units="%")),
    ("mem.usage", "MemUsage", "Memoria", 4, dict(units="%")),
    ("net.usage", "NetUsage", "Tráfico", 5, dict(units="bps", steps=[scale(1024)])),
    ("session.count", "SesCount", "Sesiones", 6, {}),
    ("packets.rate", "PktCount", "Paquetes por segundo", 7, dict(value_type="FLOAT", steps=[RATE])),
    ("ips.events", "IdsCount", "Eventos IPS por segundo", 9, dict(value_type="FLOAT", steps=[RATE])),
    ("av.events", "AvCount", "Eventos antivirus por segundo", 10, dict(value_type="FLOAT", steps=[RATE]))
]:
    p = proto(members, "ha", indexed("ha." + key, "fgHaStats" + field), "HA {#HA.SN}: " + label,
              ha + str(n), **opts)
    if key == "sync.status":
        trigger(p, "HA · Miembro {#HA.SN} sin sincronización", "max(@,5m)=0", "HIGH", True)

for key in ("zfg.ha.synced[{#SNMPINDEX}]", "ha.firmware[fgHaStatsFirmware.{#SNMPINDEX}]"):
    p = deepcopy(EXTRA[key])
    p.update(uuid=uid("item", key), name=p["name"].replace("{#ZFG.NAME}", "{#HA.SN}"), tags=tags("ha"))
    if p["type"] == "DEPENDENT":
        p["master_item"] = members["master_item"]
    members["item_prototypes"].append(p)

hw = FG + "4.3.2.1."
sensors = discovery("sensors", "Sensores", "hw.sensor.walk", "hw.sensor.discovery",
                    [hw.rstrip(".")], {"{#SENSOR.NAME}": hw + "2"})
proto(sensors, "sensors", indexed("hw.sensor.value", "fgHwSensorEntValue"),
      "Sensor {#SENSOR.NAME}: Lectura", hw + "3", value_type="CHAR")
sensor_alarm = proto(sensors, "sensors", indexed("hw.sensor.status", "fgHwSensorEntAlarmStatus"),
                     "Sensor {#SENSOR.NAME}: Estado", hw + "4", mapping=alarm)
trigger(sensor_alarm, "FortiGate · Alarma del sensor {#SENSOR.NAME}", "min(@,#2)=1", "AVERAGE", True)

vd = FG + "3.2.1.1."
vdom = discovery("vdom", "Dominios virtuales", "vdom.walk", "vdom.discovery",
                 [vd.rstrip(".")], {"{#VDOM.NAME}": vd + "2"})
for key, field, label, n, opts in [
    ("op_mode", "OpMode", "Modo", 3, {}),
    ("ha.state", "HaState", "Estado HA", 4, {}),
    ("cpu.usage", "CpuUsage", "CPU", 5, dict(units="%")),
    ("mem.usage", "MemUsage", "Memoria", 6, dict(units="%")),
    ("sessions", "SesCount", "Sesiones", 7, {}),
    ("sessions.rate", "SesRate", "Sesiones por segundo", 8, dict(value_type="FLOAT"))
]:
    proto(vdom, "vdom", indexed("vdom." + key, "fgVdEnt" + field),
          "VDOM {#VDOM.NAME}: " + label, vd + str(n), **opts)

# Validate the whole observation before distributing it to any dependent item.
inherited_trap("zfg.sdwan.active", "sdwan")
inherited_trap("zfg.ike.raw", "ike")
ITEMS[-1]["preprocessing"] = [step("JAVASCRIPT", r"""var rows = JSON.parse(value), seen = {};
if (!Array.isArray(rows) || !rows.length) throw 'Sin observaciones IKE';
for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (!row || typeof row.phase !== 'string' || !/^[A-Za-z0-9_ .:/@+-]{1,80}$/.test(row.phase)
        || !row.phase.trim() || row.phase !== row.phase.trim() || seen['#' + row.phase]
        || (row.up !== 0 && row.up !== 1)) throw 'Fase duplicada o lectura IKE inválida';
    seen['#' + row.phase] = true;
}
return JSON.stringify(rows);""")]
ike_rule = deepcopy(next(r for r in ADDON["discovery_rules"] if r["key"] == "zfg.ike.discovery"))
ike_rule.update(uuid=uid("rule", ike_rule["key"]), **RETENTION)
ike_rule.pop("filter", None)
p = ike_rule["item_prototypes"][0]
p.update(uuid=uid("item", p["key"]), valuemap=dict(name=ike), tags=tags("ike"))
RULES.append(ike_rule)


def dashboard():
    widgets = []
    for i, (key, title) in enumerate([
        ("zabbix[host,snmp,available]", "SNMP"),
        (cpu["key"], "CPU"), (ram["key"], "RAM"), ("net.ipv4.sessions[fgSysSesCount.0]", "Sesiones"),
        ("zfg.lld.count[interfaces]", "Interfaces"), ("zfg.lld.count[sdwan]", "Sondas SD-WAN"),
        ("zfg.lld.count[vpn]", "Selectores IPsec"), ("zfg.lld.count[ha]", "Miembros HA")
    ]):
        widgets.append(dict(type="item", name=title, width="18", height="4", x=str(18*(i % 4)),
                            y=str(4*(i // 4)), fields=[
                                dict(type="ITEM", name="itemid.0", value=dict(host=NAME, key=key)),
                                dict(type="INTEGER", name="show.0", value="2")
                            ]))
    return dict(uuid=uid("dashboard", NAME), name="ZabbixFGT · SNMP",
                pages=[dict(name="Estado y descubrimiento", widgets=widgets)])


def build(policy=True):
    template = dict(uuid=uid("template", NAME), template=NAME, name=NAME, groups=[dict(name=GROUP)],
                    description="Plantilla autónoma para FortiGate con interfaz SNMP. Vincular por separado "
                                "de FortiGate by SNMP y del complemento ZabbixFGT Advanced. "
                                "Las entradas locales IKE, ruta y firmware HA son opcionales.",
                    vendor=dict(name="ZabbixFGT", version="3.5.0"), items=ITEMS, discovery_rules=RULES,
                    valuemaps=MAPS, macros=MACROS, dashboards=[dashboard()])
    if policy:
        template = deepcopy(template)
        retention.apply(template)
    group = dict(uuid="36bff6c29af64692839d077febfc7079", name=GROUP)
    export = dict(version="8.0", template_groups=[group], templates=[template], graphs=GRAPHS)
    return (json.dumps(dict(zabbix_export=export), ensure_ascii=False, indent=2) + "\n").encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verificar sin modificar archivos")
    data = build()
    digest = hashlib.sha256(data).hexdigest()
    files = {TARGET: data, TARGET.with_suffix(".json.sha256"): f"{digest}  {TARGET.name}\n".encode()}
    if parser.parse_args().check:
        for path, content in files.items():
            if not path.exists() or path.read_bytes() != content:
                raise SystemExit(f"Regenerate {path.name} with python3 scripts/standalone.py")
    else:
        for path, content in files.items():
            path.write_bytes(content)
    print(f"{NAME} · {len(ITEMS)} items · {len(RULES)} LLD · "
          f"{sum(len(r['item_prototypes']) for r in RULES)} prototypes · {digest}")
