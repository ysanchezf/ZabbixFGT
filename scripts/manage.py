"""Local management commands for the ZabbixFGT Rocky Linux zipapp."""
import io
from datetime import datetime, timedelta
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
COMMANDS = ["collectors", "install", "uninstall", "repair", "validate", "logs", "config", "health", "status", "diagnose", "backup", "rollback", "check-update", "update", "notify"]


# Only return predefined categories. Zabbix logs may include addresses, URLs and secrets.
PATTERNS = {
    "Base de datos": r"database is down|connection to database .*failed|cannot connect to .*database|database error|query failed|deadlock found|too many connections",
    "Espacio o memoria": r"no space left|out of memory|cannot allocate memory|cannot allocate shared memory|allowed memory size",
    "SNMP": r"snmp.*(?:error|failed|timeout|timed out|unavailable|not available|disabled|unreachable)|(?:failed|cannot).*snmp|temporarily disabling snmp|disabling snmp",
    "HTTP o API": r"(?:http|response code|status code).{0,50}(?:401|403|429|5\d\d|error|fail|timeout)|failed to perform http|cannot perform request|ssl certificate problem",
    "Proxy": r"proxy.*(?:unreachable|unavailable|connection failed|not found|cannot connect)|cannot (?:send|obtain).*proxy",
    "Demoras": r"timed? ?out|timeout while|poller.*busy|max_children|slow query|execution time .* exceeded",
    "Ítems": r"became not supported|is not supported|preprocessing failed"
}


def categories(lines):
    return [name for name, regex in PATTERNS.items() if re.search(regex, lines, re.I)]


def recent_file(path, now):
    """Standard Zabbix file timestamps use local time. Bound I/O even on a busy server."""
    try:
        if not path.is_file() or path.is_symlink():
            return ""
        with path.open("rb") as log:
            log.seek(max(0, os.fstat(log.fileno()).st_size - 512_000))
            lines = log.read(512_000).decode(errors="replace").splitlines()
    except OSError:
        return ""
    lower = (now - timedelta(hours=1)).strftime("%Y%m%d:%H%M%S")
    upper = now.strftime("%Y%m%d:%H%M%S")
    return "\n".join(line for line in lines if (m := re.match(r"^\s*\d+:(\d{8}:\d{6})", line))
                     and lower <= m[1] <= upper)


def read_command(*args):
    try:
        p = subprocess.run(args, capture_output=True, timeout=5, text=True, errors="replace",
                           env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL": "C"})
        return p.stdout if p.returncode == 0 else ""
    except (OSError, subprocess.TimeoutExpired):
        return ""


def collectors():
    now = datetime.now()
    print("Comprobación local de solo lectura ·", now.isoformat(timespec="seconds"))
    print("Señales de la última hora en una muestra limitada de registros. Pueden afectar a otros equipos.")
    found = False
    for service in ("zabbix-server", "zabbix-proxy", "php-fpm", "httpd", "nginx", "mariadb", "mysqld", "postgresql"):
        info = read_command("systemctl", "show", "-p", "LoadState,ActiveState", service + ".service")
        state = re.search(r"^ActiveState=(active|failed|inactive|activating|deactivating|reloading)$", info, re.M)
        if "LoadState=loaded" not in info or not state:
            continue
        found |= service.startswith("zabbix-")
        print(service, "·", state[1])
        if not (service.startswith("zabbix-") or service == "php-fpm"):
            continue
        logs = read_command("journalctl", "-u", service, "--since", "1 hour ago",
                            "-n", "500", "--no-pager", "--quiet", "-o", "cat")
        if service.startswith("zabbix-"):
            logs += "\n" + recent_file(Path("/var/log/zabbix") / (service.replace("-", "_") + ".log"), now)
        print("  " + (" · ".join(categories(logs)) or
                      ("Sin patrones conocidos" if logs.strip() else "Sin registros recientes accesibles")))
    for folder in ("/var", "/var/log", "/var/lib/mysql", "/var/lib/pgsql"):
        if Path(folder).is_dir():
            disk = shutil.disk_usage(folder)
            print(folder, "·", round(100 * disk.free / max(1, disk.total), 1), "% libre")
    if not found:
        print("No se detectó un servidor o proxy local mediante systemd. Ejecute collectors en el nodo de recogida.")
    print("Revise la cola de Zabbix, la última comunicación del proxy y el error de CPU o memoria en Últimos datos.")


def notify(version, folder=Path("/var/lib/zabbixfgt")):
    """Publish only a validated version string to the frontend, never a URL or command."""
    number(version)
    folder.mkdir(mode=0o755, exist_ok=True)
    if folder.is_symlink() or folder.stat().st_uid != os.geteuid() or folder.stat().st_mode & 0o022:
        raise ValueError("Directorio de avisos no seguro")
    fd, tmp = tempfile.mkstemp(dir=folder)
    try:
        with os.fdopen(fd, "w") as out:
            out.write(version + "\n")
            os.fchmod(out.fileno(), 0o644)
        os.replace(tmp, folder / "available")
    finally:
        Path(tmp).unlink(missing_ok=True)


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
    if cmd == "notify":
        if not auto_allowed(url, checksum):
            raise SystemExit("La revisión aún no tiene una validación correcta.")
        notify(version)
        print("Actualización disponible." if local and number(version) > number(local) else "Sin versión posterior.")
        return
    if not local or number(version) <= number(local):
        print("Sin actualización aplicable.")
        return
    if cmd == "check-update":
        print(f"sudo zabbixfgt update --sha256 {checksum}")
        return
    if args.auto and not args.sha256:
        if not auto_allowed(url, checksum):
            raise SystemExit("Actualización automática detenida. Falta CI válida para esta revisión.")
    elif not args.sha256 or args.sha256 != checksum:
        raise SystemExit("Verifique el SHA-256 de la versión y especifíquelo con --sha256.")
    data = fetch(url, 3_000_000)
    if digest(data) != checksum:
        raise ValueError("El SHA-256 del paquete no coincide")
    updates = files(root, module, version, data, checked)
    cache = backups / f"module-{version}.zip"
    cache.write_bytes(data)
    cache.with_suffix(".sha256").write_text(checksum)
    with ZipFile(io.BytesIO(data)) as archive:
        source = embedded(archive, module)
    return apply(root, backups, updates, validate=lambda: verify(root, module, source, checked))


def auto_allowed(url, checksum):
    """Auto mode trusts the project's main branch only after CI succeeds for the pinned revision."""
    match = re.search(r"/([a-f0-9]{40})/dist/", url)
    if not match:
        return False
    sha = match.group(1)
    runs = json.loads(fetch(f"https://api.github.com/repos/{REPO}/actions/workflows/check.yml/runs"
                            f"?branch=main&event=push&head_sha={sha}&per_page=10"))
    return bool(checksum) and any(run["head_sha"] == sha and run["conclusion"] == "success"
                                  for run in runs["workflow_runs"])


def root_path(candidates, module):
    found = [p.resolve() for p in candidates if p.is_dir()]
    existing = [p for p in found if (p / module / "manifest.json").exists()]
    if len(set(existing or found)) != 1:
        raise SystemExit("Indique --modules con la ruta del directorio modules del frontend.")
    return (existing or found)[0]


def embedded(package, module):
    return {name: package.read(name) for name in package.namelist() if name.startswith(module + "/")}


def verify(root, module, source, checked, lint=True):
    problems = []
    for name, data in source.items():
        path = checked(root, name)
        if not path.is_file() or data != path.read_bytes():
            problems.append(f"Archivo ausente o modificado: {name}")
            continue
        if not path.stat().st_mode & 0o004 or path.stat().st_mode & 0o002:
            problems.append(f"Revisar permisos de lectura o escritura: {name}")
        if lint and name.endswith(".js") and shutil.which("node"):
            if subprocess.run(["node", "--check", str(path)], capture_output=True).returncode:
                problems.append(f"JavaScript no válido: {name}")
        if lint and name.endswith(".php") and shutil.which("php"):
            if subprocess.run(["php", "-n", "-l", str(path)], capture_output=True).returncode:
                problems.append(f"PHP no válido: {name}")
    if lint:
        if not shutil.which("php"):
            print("Aviso: PHP CLI no disponible. No se validó el intérprete.")
        elif subprocess.run(["php", "-n", "-r", "exit(PHP_VERSION_ID < 80200 ? 1 : 0);"]).returncode:
            problems.append("Verifique PHP CLI >= 8.2 y la versión del frontend.")
        if shutil.which("rpm"):
            rpm = subprocess.run(["rpm", "-q", "zabbix-web", "--qf", "%{VERSION}"], capture_output=True, text=True)
            if rpm.returncode or not rpm.stdout.startswith("8.0"):
                print("Aviso: no se ha comprobado zabbix-web 8.0 por RPM.")
    if problems:
        raise SystemExit("\n".join(problems))
    print(f"Integridad verificada: {len(source)} archivos de {module}.")


def local_action(args, root, backups, package, module, installed, checked, apply, plan, digest):
    cmd = args.command
    source = embedded(package, module)
    version = json.loads(source[module + "/manifest.json"])["version"]
    if cmd == "logs":
        log = backups / "operations.log"
        print("\n".join(log.read_text().splitlines()[-100:]) if log.exists() else "Sin registros")
        return
    try:
        current = installed(root, module, module)
    except (ValueError, KeyError):
        if cmd != "repair" or not args.yes:
            raise
        current = None
        try:
            manifest = json.loads(checked(root, module + "/manifest.json").read_bytes())
        except ValueError:
            manifest = {}
        if manifest.get("id") not in (None, module):
            raise SystemExit("Identificador incorrecto.")
    if cmd == "config":
        print(json.dumps({"modules": str(root), "backups": str(backups), "id": module,
                          "installed": current, "bundled": version, "repository": REPO}, indent=2))
        return
    if cmd == "install":
        if current:
            raise SystemExit("El módulo ya existe. Utilice el instalador de actualización o repair.")
        path = checked(root, module)
        if path.exists() and any(p.is_file() or p.is_symlink() for p in path.rglob("*")):
            raise SystemExit("La carpeta de destino no está vacía.")
        return apply(root, backups, source, validate=lambda: verify(root, module, source, checked))
    if current != version:
        if not current and cmd == "repair" and args.yes:
            if not any(checked(root, n).is_file() and checked(root, n).read_bytes() == b
                       for n, b in source.items() if n.endswith("actions/WidgetView.php")):
                raise SystemExit("No se pudo verificar la identidad del módulo instalado.")
        elif current and number(current) > number(version):
            cache = backups / f"module-{current}.zip"
            if not cache.is_file() or digest(cache.read_bytes()) != cache.with_suffix(".sha256").read_text():
                raise SystemExit("Use el instalador de la misma versión que el módulo.")
            with ZipFile(cache) as archive:
                source = embedded(archive, module)
        else:
            raise SystemExit("Versión distinta del instalador. Actualice primero.")
    if cmd == "repair":
        changes = plan(root, package, True)
        for name, data in source.items():
            path = checked(root, name)
            if not path.is_file() or path.read_bytes() != data:
                changes[name] = data
        return apply(root, backups, changes, validate=lambda: verify(root, module, source, checked))
    if cmd == "uninstall":
        if not args.yes:
            raise SystemExit("Desactive el widget y confirme con uninstall --yes. Se guardará un respaldo.")
        verify(root, module, source, checked, False)
        return apply(root, backups, dict.fromkeys(source))
    verify(root, module, source, checked)
    if cmd == "health":
        print("Comprobación local correcta. Verifique los ítems y permisos de sesión en Zabbix.")
