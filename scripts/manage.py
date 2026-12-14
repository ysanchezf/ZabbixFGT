"""Local management commands for the ZabbixFGT Rocky Linux zipapp."""
import io
import json
import os
import re
import shutil
import subprocess
import tempfile
import urllib.request
from pathlib import Path
from zipfile import ZipFile

REPO = "ysanchezf/ZabbixFGT"
COMMAND = Path("/usr/local/sbin/zabbixfgt")
HEADER = b"#!/usr/bin/python3 -I\n"
COMMANDS = ["status", "diagnose", "backup", "rollback", "check-update", "update"]


def install(script, replace):
    data = Path(script).read_bytes()
    if COMMAND.is_symlink() or (COMMAND.exists() and not COMMAND.read_bytes().startswith(HEADER + b"PK")):
        raise ValueError(f"Ya existe otro programa en {COMMAND}")
    replace(COMMAND, data if data.startswith(HEADER) else HEADER + data, [0, 0, 0o755])
    if shutil.which("restorecon"):
        subprocess.run(["restorecon", str(COMMAND)], check=True)
    print(f"Comando instalado en {COMMAND}")


def fetch(url, maximum=1_000_000):
    req = urllib.request.Request(url, headers={"User-Agent": "ZabbixFGT-updater"})
    with urllib.request.urlopen(req, timeout=30) as response:
        data = response.read(maximum + 1)
    if len(data) > maximum:
        raise ValueError("Descarga demasiado grande")
    return data


def number(version):
    if not re.fullmatch(r"\d+\.\d+(?:\.\d+)?", version):
        raise ValueError("Versión no admitida")
    return tuple(map(int, version.split(".")))


def latest(module):
    commit = json.loads(fetch(f"https://api.github.com/repos/{REPO}/commits/main", 5_000_000))["sha"]
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("Revisión de GitHub inválida")
    base = f"https://raw.githubusercontent.com/{REPO}/{commit}/"
    manifest = json.loads(fetch(base + "manifest.json"))
    if manifest["id"] != module:
        raise ValueError("Módulo incorrecto")
    version = manifest["version"]
    number(version)
    url = f"{base}dist/ZabbixFGT-{version}.zip"
    checksum = fetch(url + ".sha256", 256).decode("ascii").split()[0]
    if not re.fullmatch("[a-f0-9]{64}", checksum):
        raise ValueError("SHA-256 inválido")
    print(f"Disponible en main: {version} ({commit})\nSHA-256 del ZIP: {checksum}")
    return version, url, checksum


def files(root, module, version, data, checked):
    updates = {}
    with ZipFile(io.BytesIO(data)) as package:
        prefix = module + "/"
        if sum(e.file_size for e in package.infolist()) > 10_000_000:
            raise ValueError("Tamaño de módulo no admitido")
        for name in package.namelist():
            if not name.startswith(prefix) or name in updates or not re.fullmatch(
                    r"LICENSE|Widget\.php|manifest\.json|(?:includes|actions|views)/[\w.-]+\.php"
                    r"|assets/(?:js/[\w.-]+\.js|css/[\w.-]+\.css)", name[len(prefix):]):
                raise ValueError(f"Entrada inesperada: {name}")
            checked(root, name)
            updates[name] = package.read(name)
        manifest = json.loads(updates[prefix + "manifest.json"])
        if manifest["id"] != module or manifest["version"] != version:
            raise ValueError("El paquete no coincide con la versión publicada")
        required = ["LICENSE", "Widget.php", "actions/WidgetView.php", "views/widget.view.php",
                    "views/widget.edit.php", "includes/WidgetForm.php"]
        for kind in ("js", "css"):
            required.extend(f"assets/{kind}/{n}" for n in manifest["assets"][kind])
        if any(prefix + name not in updates for name in required):
            raise ValueError("Paquete incompleto")
    return {n: v for n, v in updates.items() if not (root / n).exists() or (root / n).read_bytes() != v}


def snapshot(root, backups, module, css, checked, digest):
    folder = Path(tempfile.mkdtemp(prefix="snapshot-", dir=backups))
    index = {}
    paths = list((root / module).rglob("*")) + [root / css]
    for path in paths:
        name = str(path.relative_to(root))
        if not checked(root, name).is_file():
            continue
        target = folder / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
        info = path.stat()
        index[name] = dict(old=digest(target.read_bytes()), owner=[info.st_uid, info.st_gid, info.st_mode & 0o777])
    if not index:
        raise ValueError("No hay módulos instalados")
    (folder / "index.json").write_text(json.dumps(index, indent=2))
    print(f"Copia manual: {folder}")
    return folder


def restore_snapshot(root, backups, key, checked, digest, apply):
    folder = backups / key
    if not re.fullmatch(r"snapshot-[\w-]+", key) or folder.is_symlink():
        raise ValueError("Nombre de copia incorrecto")
    updates, owners = {}, {}
    for name, entry in json.loads(checked(folder, "index.json").read_bytes()).items():
        path = checked(root, name)
        data = checked(folder, name).read_bytes()
        if digest(data) != entry["old"]:
            raise ValueError(f"Copia alterada: {name}")
        if not path.exists() or data != path.read_bytes():
            updates[name], owners[name] = data, entry["owner"]
    return apply(root, backups, updates, owners)


def run(args, root, backups, module, laka, css, marker, installed, checked, digest, apply, undo):
    cmd = args.command
    if cmd == "rollback":
        if not args.key:
            raise SystemExit("Indique el nombre del respaldo. Vea zabbixfgt status.")
        if args.key.startswith("snapshot-"):
            return restore_snapshot(root, backups, args.key, checked, digest, apply)
        return undo(root, backups, args.key)
    local = installed(root, module, module)
    print(f"ZabbixFGT: {local or 'ausente'} en {root / module}")
    if cmd in ("status", "diagnose"):
        version = installed(root, laka, "laka_fortigate_overview")
        patch = checked(root, css).is_file() and marker in checked(root, css).read_bytes()
        print(f"LAKA: {version or 'ausente'} · ajuste visual: {'sí' if patch else 'no'}")
        for index in sorted(backups.glob("*/index.json"), key=lambda p: p.stat().st_mtime, reverse=True):
            print(f"Respaldo: {index.parent.name}")
        if cmd == "diagnose":
            for command in (["rpm", "-q", "zabbix-web"], ["getenforce"], ["php", "-v"]):
                if shutil.which(command[0]):
                    subprocess.run(command, check=False)
            if not local:
                raise SystemExit("Falta ZabbixFGT")
            assets = json.loads(checked(root, f"{module}/manifest.json").read_bytes())["assets"]
            paths = ["Widget.php", "actions/WidgetView.php", "views/widget.view.php",
                     "views/widget.edit.php", "includes/WidgetForm.php"]
            paths += [f"assets/{k}/{file}" for k in ("js", "css") for file in assets[k]]
            for name in paths:
                path = checked(root, f"{module}/{name}")
                if not path.is_file() or not path.stat().st_size:
                    raise SystemExit(f"Archivo ausente o vacío: {path}")
            print("Archivos esenciales presentes.")
        return
    if cmd == "backup":
        return snapshot(root, backups, module, css, checked, digest)
    version, url, checksum = latest(module)
    if not local or number(version) <= number(local):
        print("Sin actualización aplicable.")
        return
    if cmd == "check-update":
        print(f"sudo zabbixfgt update --sha256 {checksum}")
        return
    if not args.sha256 or args.sha256 != checksum:
        raise SystemExit("Verifique el SHA-256 de la versión y especifíquelo con --sha256.")
    data = fetch(url, 3_000_000)
    if digest(data) != checksum:
        raise ValueError("El SHA-256 del paquete no coincide")
    return apply(root, backups, files(root, module, version, data, checked))
