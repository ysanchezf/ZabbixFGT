"""Offline Zabbix 8 layout repair for Rocky Linux. Package with scripts/package.py."""
import argparse
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

LAKA = "FortiGateOverview"
ZFG = "obsernia_fortigate_overview"
CSS = f"{LAKA}/assets/css/widget.css"
MARKER = b"/* ZabbixFGT: LAKA 2.0 / Zabbix 8 layout fix v1 */"
BACKUPS = Path("/var/backups/zabbixfgt")
TARGET = Path("/usr/share/zabbix/ui/modules")


def checked(root, name):
    path = root / name
    if not path.is_relative_to(root) or path.resolve() != path:
        raise ValueError(f"Ruta inesperada o enlace simbólico: {path}")
    return path


def installed(root, directory, module_id):
    manifest = checked(root, f"{directory}/manifest.json")
    if not manifest.is_file():
        return None
    data = json.loads(manifest.read_bytes())
    if data.get("id") != module_id:
        raise ValueError(f"El ID de {manifest} no coincide. No se aplicarán cambios.")
    return str(data["version"])


def plan(root, package, laka_only, enterprise_only=False):
    updates = {}
    laka = None if enterprise_only else installed(root, LAKA, "laka_fortigate_overview")
    if laka == "2.0":
        current = checked(root, CSS).read_bytes()
        if MARKER not in current:
            if b".laka-fortigate-root" not in current or b".fg-shell" not in current:
                raise ValueError("La estructura CSS de LAKA no coincide con la versión prevista.")
            updates[CSS] = current + b"\n\n" + package.read("laka-zabbix8.css")
        else:
            print("LAKA ya tiene la corrección.")
    elif not enterprise_only:
        print("LAKA 2.0 no detectado. Se omite.")
    if not laka_only:
        version = installed(root, ZFG, ZFG)
        if version in ("1.4", "1.5.0", "1.5.1", "1.6.0", "2.1.0", "2.1.1", "2.1.2", "2.2.0", "2.2.1", "2.2.2", "3.0.0"):
            for name in package.namelist():
                if name.startswith(ZFG + "/"):
                    path = checked(root, name)
                    data = package.read(name)
                    if not path.exists() or path.read_bytes() != data:
                        updates[name] = data
        else:
            print(f"ZabbixFGT: {version or 'ausente'}. Sin actualización pendiente compatible.")
    return updates


def digest(data):
    return None if data is None else hashlib.sha256(data).hexdigest()


def replace(path, data, owner):
    if data is None:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".zfg-")
    try:
        with os.fdopen(fd, "wb") as out:
            out.write(data)
            if owner:
                os.fchown(fd, owner[0], owner[1])
            os.fchmod(fd, owner[2] if owner else 0o644)
        os.replace(tmp, path)
    finally:
        Path(tmp).unlink(missing_ok=True)


def relabel(root, names):
    paths = [str(root / name) for name in names if (root / name).exists()]
    if paths and shutil.which("restorecon"):
        subprocess.run(["restorecon", *paths], check=True)


def apply(root, backups, updates, owners=None, validate=None):
    if not updates:
        print("No se necesitan cambios.")
        return None
    backup = Path(tempfile.mkdtemp(prefix="layout-", dir=backups))
    print(f"Respaldo: {backup}", flush=True)
    previous, metadata = {}, {}
    for name, data in updates.items():
        path = checked(root, name)
        previous[name] = path.read_bytes() if path.exists() else None
        owner = None
        if path.exists():
            info = path.stat()
            owner = [info.st_uid, info.st_gid, info.st_mode & 0o777]
            saved = backup / name
            saved.parent.mkdir(parents=True, exist_ok=True)
            saved.write_bytes(previous[name])
        metadata[name] = dict(old=digest(previous[name]), new=digest(data), owner=owner)
    (backup / "index.json").write_text(json.dumps(metadata, indent=2))

    changed = []
    try:
        for name, data in updates.items():
            if digest((root / name).read_bytes() if (root / name).exists() else None) != metadata[name]["old"]:
                raise RuntimeError(f"El archivo ha cambiado durante la instalación: {name}")
            changed.append(name)
            replace(root / name, data, owners[name] if owners else metadata[name]["owner"])
            if data is not None and (root / name).read_bytes() != data:
                raise RuntimeError(f"Error de verificación: {name}")
        relabel(root, changed)
        if validate:
            validate()
    except BaseException:
        print("Error de instalación. Restaurando archivos anteriores.", file=sys.stderr)
        for name in reversed(changed):
            replace(root / name, previous[name], metadata[name]["owner"])
        relabel(root, changed)
        raise
    print(f"Archivos actualizados: {len(changed)}. Recargue el dashboard con Ctrl + F5.")
    return backup


def undo(root, backups, key):
    folder = backups / key
    if not key.startswith("layout-") or Path(key).name != key or folder.is_symlink():
        raise ValueError("Nombre de respaldo no válido.")
    metadata = json.loads((folder / "index.json").read_bytes())
    updates, owners = {}, {}
    for name, entry in metadata.items():
        path = checked(root, name)
        data = None if entry["old"] is None else checked(folder, name).read_bytes()
        if digest(data) != entry["old"] or digest(path.read_bytes() if path.exists() else None) != entry["new"]:
            raise ValueError(f"El respaldo o el archivo ha cambiado: {name}. Se cancela la restauración.")
        updates[name], owners[name] = data, entry["owner"]
    apply(root, backups, updates, owners)


def main():
    import manage
    parser = argparse.ArgumentParser(description="Corrige el diseño de FortiGate en Zabbix 8.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--enterprise-only", action="store_true", help="Actualizar únicamente el módulo Enterprise")
    mode.add_argument("--laka-only", action="store_true", help="Limitar la reparación a LAKA 2.0")
    mode.add_argument("--restore", metavar="layout-XXXXXXXX", help="Restaurar un respaldo por nombre")
    mode.add_argument("--install-cli", action="store_true", help="Instalar también /usr/local/sbin/zabbixfgt")
    parser.add_argument("command", nargs="?", choices=manage.COMMANDS)
    parser.add_argument("key", nargs="?")
    parser.add_argument("--sha256")
    parser.add_argument("--modules", type=Path)
    parser.add_argument("--auto", action="store_true")
    parser.add_argument("--yes", action="store_true")
    args = parser.parse_args()
    if args.auto and args.command != "update":
        parser.error("--auto requiere update")
    if Path(sys.argv[0]) == manage.COMMAND and not args.command:
        args.command = "status"
    if args.command and (args.install_cli or args.restore or args.laka_only or args.enterprise_only):
        parser.error("Use el comando de gestión por separado.")
    if args.key and args.command != "rollback":
        parser.error("Solo rollback admite el nombre de respaldo.")
    if args.command == "collectors":
        return manage.collectors()
    if os.geteuid() != 0:
        raise SystemExit("Ejecute el instalador con sudo.")
    os.umask(0o022)
    candidates = [args.modules] if args.modules else [TARGET, Path("/usr/share/zabbix/modules"), Path("/var/www/html/zabbix/modules")]
    root = manage.root_path(candidates, ZFG)
    if root.name != "modules":
        raise SystemExit("El directorio debe llamarse modules.")
    BACKUPS.mkdir(mode=0o700, parents=True, exist_ok=True)
    if BACKUPS.is_symlink() or BACKUPS.stat().st_uid != 0 or BACKUPS.stat().st_mode & 0o077:
        raise SystemExit(f"{BACKUPS} debe pertenecer a root y tener permisos 700.")
    with (BACKUPS / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        cmd = args.command or ("rollback" if args.restore else "upgrade")
        def record(result):
            if cmd != "logs":
                with (BACKUPS / "operations.log").open("a") as log:
                    print(datetime.now(timezone.utc).isoformat(), cmd, root, result, file=log)

        try:
            with ZipFile(sys.argv[0]) as package:
                if args.restore:
                    undo(root, BACKUPS, args.restore)
                elif args.command in ("install", "uninstall", "repair", "validate", "logs", "health", "config"):
                    manage.local_action(args, root, BACKUPS, package, ZFG, installed, checked, apply, plan, digest)
                elif args.command:
                    manage.run(args, root, BACKUPS, ZFG, LAKA, CSS, MARKER, installed, checked, digest, apply, undo)
                else:
                    updates = plan(root, package, args.laka_only, args.enterprise_only)
                    if CSS in updates:
                        print("Se aplicará el ajuste de diseño de LAKA 2.0.")
                    if any(name.startswith(ZFG + "/") for name in updates):
                        print("Se actualizará ZabbixFGT a la versión 3.1.0.")
                    verify = None
                    if any(name.startswith(ZFG + "/") for name in updates):
                        source = manage.embedded(package, ZFG)
                        verify = lambda: manage.verify(root, ZFG, source, checked)
                    backup = apply(root, BACKUPS, updates, validate=verify)
                    if backup:
                        print(f"Para revertir, ejecute el mismo instalador con --restore {backup.name}")
                    if args.install_cli:
                        manage.install(sys.argv[0], replace)
        except BaseException as e:
            record("ERROR " + type(e).__name__)
            raise
        record("OK")


if __name__ == "__main__":
    main()
