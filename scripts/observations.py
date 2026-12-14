"""Translate local monitoring observations into optional Zabbix trapper values."""
import argparse
import json
import re
import subprocess
import sys


def ike_counts(text):
    """Accept only name and IKE SA summary lines. Do not pass full gateway dumps."""
    result = {}
    current = None
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        match = re.fullmatch(r"name:\s*(.+)", line)
        if match:
            current = match[1].strip()
            continue
        match = re.fullmatch(r"IKE SA:\s*(?:created\s+\d+/\d+\s+)?established\s+(\d+)/\d+(?:\s+time\s+.*)?", line)
        if current is None or not match:
            raise ValueError("Se admiten únicamente líneas name e IKE SA filtradas.")
        # A dial-up configuration can have several established peers.
        result[current] = max(result.get(current, 0), int(int(match[1]) > 0))
        current = None
    if not result:
        raise ValueError("Sin observaciones explícitas de sesiones IKE.")
    return {"ike": result}


def observations(data):
    if not isinstance(data, dict) or not data or set(data) - {"ike", "active"}:
        raise ValueError("Se esperaba ike o active.")
    values = {}
    def checked(value):
        if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_ .:/@+-]{1,80}", value) or not value.strip():
            raise ValueError("Nombre de fase o interfaz no admitido.")
        return value.strip()
    if "ike" in data:
        if not isinstance(data["ike"], dict) or not data["ike"]:
            raise ValueError("Sin estados IKE verificables.")
        phases = {}
        for name, up in data["ike"].items():
            key = checked(name)
            if key in phases or type(up) is not int or up not in (0, 1):
                raise ValueError("Fase repetida o estado IKE distinto de 0 o 1.")
            phases[key] = up
        values["zfg.ike.raw"] = json.dumps(
            [{"phase": k, "up": v} for k, v in sorted(phases.items())], separators=(",", ":"))
    if "active" in data:
        values["zfg.sdwan.active"] = checked(data["active"])
    return values


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ike-counts", action="store_true", help="Leer únicamente líneas name e IKE SA")
    parser.add_argument("--send-local", metavar="HOST", help="Enviar al Zabbix local en vez de imprimir")
    args = parser.parse_args()
    text = sys.stdin.read(1000001)
    if len(text) > 1000000:
        raise SystemExit("Entrada demasiado grande")
    try:
        data = ike_counts(text) if args.ike_counts else json.loads(text)
        values = observations(data)
    except ValueError as error:
        raise SystemExit(str(error)) from None
    for key, value in values.items():
        if args.send_local:
            # Use an argument vector, never shell syntax or a remote command.
            subprocess.run(["zabbix_sender", "-z", "127.0.0.1", "-s", args.send_local, "-k", key, "-o", value],
                           check=True, timeout=30)
        else:
            print(key, value)


if __name__ == "__main__":
    main()
