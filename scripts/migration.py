"""Generate the in-place variant for hosts unlinked WITHOUT clearing the two old templates."""
import argparse
import hashlib
import json
from copy import deepcopy

import standalone as base

TARGET = base.ROOT / "ZabbixFGT-Enterprise-SNMP-Migration.json"
NAME = "ZabbixFGT Enterprise SNMP Migration"


def identify(obj):
    """Allow import alongside Standalone. Only the template group is shared."""
    if isinstance(obj, list):
        return [identify(v) for v in obj]
    if isinstance(obj, dict):
        return {k: base.uid("migration", v) if k == "uuid" else identify(v) for k, v in obj.items()}
    if isinstance(obj, str):
        return obj.replace(base.NAME, NAME)
    return obj


def legacy_column(rule, macro, column):
    params = rule["preprocessing"][0]["parameters"]
    params.extend([macro, column, "0"])
    # Some agents return the index but omit the index column.
    js = rule["preprocessing"][1]["parameters"]
    marker = "var required ="
    if js[0].count(marker) != 1:
        raise ValueError("Unknown SNMP discovery guard")
    js[0] = js[0].replace(marker, f"row['{macro}'] = clean(row['{macro}']) || id;\n    {marker}")


# Plain unlinking keeps local triggers and the CPU / radio rules, while their
# template macros disappear. Host-level overrides still take precedence.
LEGACY_DEFAULTS = {
    "CPU.UTIL.CRIT": "90", "MEMORY.UTIL.MAX": "90", "DISK.FREE.CRIT": "10", "DISK.FREE.WARN": "20",
    "SNMP.TIMEOUT": "5m", "SNMP.UPTIME.WARN": "10m", "ICMP_LOSS_WARN": "20",
    "ICMP_RESPONSE_TIME_WARN": "0.15", "IFCONTROL": "1", "IF.ERRORS.WARN": "2", "IF.UTIL.MAX": "95",
    "SDWAN.HEALTH.IF.CONTROL": "1", "SDWAN.HEALTH.IF.LOSS.WARN": "20", "VPN.STATE.CONTROL": "1",
    "WC.CPU.UTIL.CRIT": "90", "WC.MEMORY.UTIL.MAX": "90", "WC.NAME.MATCHES": ".*",
    "WC.NAME.NOT_MATCHES": "CHANGE_IF_NEEDED", "WC.STATE.CONTROL": "1", "WC.UPDATE.CONTROL": "1"
}


def build():
    export = json.loads(base.build())["zabbix_export"]
    template = export["templates"][0]
    template["description"] = (
        "Migración desde FortiGate by SNMP 8.0 y ZabbixFGT Advanced. Sustituya ambas en el mismo "
        "guardado mediante Desvincular sin limpiar. No combinar con Standalone. Revise las macros "
        "y los disparadores locales antes de retirar el mantenimiento."
    )
    template["vendor"]["version"] = "3.3.0"
    items = {i["key"]: i for i in template["items"]}
    rules = {r["key"]: r for r in template["discovery_rules"]}

    # Preserve the original parent LLD keys. Zabbix will not move a local
    # prototype to another rule even if the generated item key is identical.
    ha = rules["ha.discovery"]
    legacy_column(ha, "{#HA.ID}", base.ha + "1")
    master = deepcopy(items["zfg.vpn.walk"])
    master.update(uuid=base.uid("item", "zfg.ha.walk"), key="zfg.ha.walk",
                  name="HA · copia de la tabla de miembros", tags=base.tags("ha"),
                  master_item={"key": "ha.members.walk"})
    template["items"].append(master)
    extra = deepcopy(ha)
    extra.update(uuid=base.uid("rule", "zfg.ha.discovery"), key="zfg.ha.discovery",
                 name="HA · datos avanzados", master_item={"key": master["key"]},
                 item_prototypes=[])
    template["discovery_rules"].append(extra)
    vpn, phase = rules["vpn.tunnel.discovery"], rules["zfg.vpn.discovery"]
    phase["preprocessing"][0]["parameters"].extend(["{#VPN.NAME}", base.tun + "3", "0"])
    phase["graph_prototypes"] = vpn.pop("graph_prototypes")
    for src, dst in [(ha, extra), (vpn, phase)]:
        for p in list(src["item_prototypes"]):
            if p["key"] in base.EXTRA:
                src["item_prototypes"].remove(p)
                if "master_item" in p:
                    p["master_item"] = dst["master_item"]
                dst["item_prototypes"].append(p)

    # Keep the official spelling (including the CPU suffix on the memory key).
    # The memory value still comes from column 6.
    legacy_column(rules["hw.sensor.discovery"], "{#SENSOR.ID}", base.hw + "1")
    for p in rules["hw.sensor.discovery"]["item_prototypes"]:
        old = p["key"]
        p["key"] = old.replace(base.IDX, "{#SENSOR.ID}")
        for tr in p.get("trigger_prototypes", []):
            tr["expression"] = tr["expression"].replace(old, p["key"])
    for p in rules["vdom.discovery"]["item_prototypes"]:
        p["key"] = p["key"].replace("fgVdEntMemUsage.", "fgVdEntCpuUsage.")

    # Type changes would send new values to a different history table.
    items["vm.memory.used[fgSysMemUsage.0]"]["value_type"] = "FLOAT"
    for rule in template["discovery_rules"]:
        for p in rule["item_prototypes"]:
            if p["key"] in base.EXTRA:
                prior = base.EXTRA[p["key"]]
                p.update(value_type=prior["value_type"], history=prior["history"])
            elif p["key"].startswith(("net.if.in", "net.if.out")):
                p["value_type"] = "UNSIGNED"
            elif p["key"].startswith(("ha.cpu.", "ha.mem.", "vdom.cpu.", "vdom.mem.")):
                p["value_type"] = "FLOAT"
            if p["history"] == "30d":
                p["history"] = "31d"
    for i in template["items"]:
        if i["history"] == "30d":
            i["history"] = "31d"
        if i["key"].startswith("icmpping"):
            i.pop("status", None)

    # Avoid competing triggers for CPU, memory, SNMP and SD-WAN. Those
    # definitions remain local when the official template is unlinked.
    items["zabbix[host,snmp,available]"].pop("triggers")
    items["vm.memory.util[memoryUsedPercentage.0]"].pop("triggers")
    cpu = items["system.cpu.util[fgSysCpuUsage.0]"]
    cpu["triggers"] = [tr for tr in cpu["triggers"] if "nodata(" in tr["expression"]]
    for p in rules["sdwan_health.discovery"]["item_prototypes"]:
        # Keep High alarms for probe failure and loss. Legacy warnings may remain local.
        outage = [tr for tr in p.pop("trigger_prototypes", []) if tr["priority"] == "HIGH"]
        if outage:
            p["trigger_prototypes"] = outage
    template["macros"] = [x for x in template["macros"] if x["macro"] in ("{$ZFG.UTC.MINUTES}", "{$ZFG.WAN.MONITOR}") or x["macro"].startswith("{$ZFG.VPN.")]
    template["macros"].extend(dict(macro="{$" + k + "}", value=v,
                                   description="Compatibilidad con objetos locales de FortiGate by SNMP 8.0.")
                              for k, v in LEGACY_DEFAULTS.items())
    export["templates"] = [identify(template)]
    export["graphs"] = identify(export["graphs"])
    return (json.dumps({"zabbix_export": export}, ensure_ascii=False, indent=2) + "\n").encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    check = parser.parse_args().check
    data = build()
    digest = hashlib.sha256(data).hexdigest()
    for path, content in [(TARGET, data), (TARGET.with_suffix(".json.sha256"),
                                          f"{digest}  {TARGET.name}\n".encode())]:
        if not check:
            path.write_bytes(content)
        elif not path.exists() or path.read_bytes() != content:
            raise SystemExit(f"Regenerate {path.name} with python3 -B scripts/migration.py")
    print(f"{NAME} · {digest}")
