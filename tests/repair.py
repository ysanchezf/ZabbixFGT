"""Exercise the embedded installer without root privileges or a live Zabbix."""
import json
import tempfile
from pathlib import Path
from unittest.mock import Mock, patch
from zipfile import ZipFile


def snapshot(folder):
    return {str(p.relative_to(folder)): p.read_bytes() for p in folder.rglob("*") if p.is_file()}


def test(package, base):
    repair = {"__name__": "test_repair"}
    exec(package.read("__main__.py"), repair)
    root = base / "modules"
    backups = base / "backups"
    backups.mkdir()
    with ZipFile("dist/ZabbixFGT-1.5.0.zip") as old:
        old.extractall(root)
    css = root / repair["CSS"]
    css.parent.mkdir(parents=True)
    css.write_bytes(b".laka-fortigate-root .fg-shell {display:grid;}\n")
    manifest = root / repair["LAKA"] / "manifest.json"
    manifest.write_text(json.dumps({"id": "laka_fortigate_overview", "version": "2.0"}))
    (root / "unrelated.txt").write_text("unchanged")
    previous = snapshot(root)
    changes = repair["plan"](root, package, False)
    assert list(repair["plan"](root, package, True)) == [repair["CSS"]]
    assert repair["CSS"] in changes and repair["ZFG"] + "/includes/ReportService.php" in changes
    backup = repair["apply"](root, backups, changes)
    assert not repair["plan"](root, package, False)
    assert css.read_bytes().startswith(previous[repair["CSS"]])
    assert css.read_bytes().count(repair["MARKER"]) == 1
    assert all((root / name).read_bytes() == package.read(name) for name in package.namelist()
               if name.startswith(repair["ZFG"] + "/"))
    repair["undo"](root, backups, backup.name)
    assert snapshot(root) == previous
    with patch.dict(repair, relabel=Mock(
            side_effect=[RuntimeError("restorecon test"), None])):
        try:
            repair["apply"](root, backups, changes)
        except RuntimeError as exc:
            assert str(exc) == "restorecon test"
        else:
            raise AssertionError("Missing rollback")
    assert snapshot(root) == previous
    manager = {"__name__": "test_manage"}
    exec(package.read("manage.py"), manager)
    manual = manager["snapshot"](root, backups, repair["ZFG"], repair["CSS"], repair["checked"], repair["digest"])
    css.write_text("changed")
    manager["restore_snapshot"](root, backups, manual.name, repair["checked"], repair["digest"], repair["apply"])
    assert snapshot(root) == previous
    payload = Path(f"dist/ZabbixFGT-{version}.zip").read_bytes()
    update = manager["files"](root, repair["ZFG"], version, payload, repair["checked"])
    assert update == {k: v for k, v in changes.items() if k != repair["CSS"]}
    with patch.dict(manager, COMMAND=base / "zabbixfgt"):
        import subprocess
        def install_local(path, data, owner):
            path.write_bytes(data)
            path.chmod(owner[-1])
        manager["install"](package.filename, install_local)
        cli = subprocess.run(["python3", "-I", str(base / "zabbixfgt"), "--help"],
                             capture_output=True, check=True)
        assert b"check-update" in cli.stdout
    simulated_remote = [
        json.dumps({"sha": "a" * 40}).encode(),
        json.dumps({"id": repair["ZFG"], "version": version}).encode(),
        (repair["digest"](payload) + "  package.zip").encode()
    ]
    with patch.dict(manager, fetch=Mock(side_effect=simulated_remote)):
        release, url, checksum = manager["latest"](repair["ZFG"])
        assert release == version and checksum == repair["digest"](payload) and "a" * 40 in url
    with ZipFile("dist/ZabbixFGT-1.5.1.zip") as last:
        last.extractall(root)
    assert repair["ZFG"] + "/manifest.json" in repair["plan"](root, package, False)
    original = root / repair["ZFG"] / "manifest.json"
    old = original.read_bytes()
    original.write_text('{"id":"obsernia_fortigate_overview","version":"1.4"}')
    assert repair["ZFG"] + "/manifest.json" in repair["plan"](root, package, False)
    enterprise = repair["plan"](root, package, False, True)
    assert enterprise and all(k.startswith(repair["ZFG"] + "/") for k in enterprise)
    original.write_bytes(old)
    link = root / "testlink"
    link.symlink_to(css)
    try:
        repair["checked"](root, "testlink")
    except ValueError:
        pass
    else:
        raise AssertionError("Unexpected symlink")
    print("OK: manual backup, restore, package validation, 1.4, 1.5.1, symlinks")
    manifest.write_text('{"id":"some_other_module","version":"2.0"}')
    try:
        repair["plan"](root, package, False)
    except ValueError:
        pass
    else:
        raise AssertionError("Wrong module ID accepted")
    print("OK: upgrade, LAKA-only, repeat, restore, error rollback, module identity")



def maintenance(package, base):
    from types import SimpleNamespace
    manager = {"__name__": "test_manage"}
    repair = {"__name__": "test_repair"}
    exec(package.read("manage.py"), manager)
    exec(package.read("__main__.py"), repair)
    root = base / "new" / "modules"
    root.mkdir(parents=True)
    backups = base / "backup-cli"
    backups.mkdir()

    def run(command, yes=False):
        return manager["local_action"](SimpleNamespace(command=command, yes=yes), root, backups, package,
                                       repair["ZFG"], repair["installed"], repair["checked"], repair["apply"],
                                       repair["plan"], repair["digest"])

    assert manager["root_path"]([root], repair["ZFG"]) == root
    run("install")
    run("validate")
    original = snapshot(root)
    manager["notify"]("2.2.1", base / "notices")
    assert (base / "notices/available").read_text().strip() == "2.2.1"
    try:
        manager["notify"]("bad", base / "notices")
    except ValueError:
        pass
    else:
        raise AssertionError("invalid version published")
    def reject_install():
        raise SystemExit("Invalid module")
    try:
        repair["apply"](root, backups, {repair["ZFG"]+"/Widget.php": b"bad"}, validate=reject_install)
    except SystemExit as exc:
        assert str(exc) == "Invalid module"
    else:
        raise AssertionError("post-install check missing")
    assert snapshot(root) == original
    asset = root / repair["ZFG"] / 'assets/js/fortigate-enterprise.js'
    asset.write_text("bad")
    try:
        run("validate")
    except SystemExit as exc:
        assert "modificado" in str(exc)
    else:
        raise AssertionError("validation missed corruption")
    run("repair")
    run("health")
    assert snapshot(root) == original
    try:
        run("uninstall")
    except SystemExit:
        pass
    else:
        raise AssertionError("unconfirmed uninstall")
    result = run("uninstall", True)
    assert not snapshot(root)
    repair["undo"](root, backups, result.name)
    assert snapshot(root) == original
    for outcome, allowed in [("failure", False), ("success", True)]:
        commit = "c" * 40
        response = {"workflow_runs": [{"head_sha": commit, "conclusion": outcome}]}
        with patch.dict(manager, fetch=Mock(return_value=json.dumps(response).encode())):
            assert manager["auto_allowed"](f"https://raw.githubusercontent.com/repo/{commit}/dist/a", "a"*64) == allowed
    for previous in ("1.6.0", "2.1.0", "2.1.1", "2.1.2", "2.2.0", "2.2.1", "2.2.2", "3.0.0"):
        prior = base / previous / "modules"
        with ZipFile(f"dist/ZabbixFGT-{previous}.zip") as old:
            old.extractall(prior)
        updates = repair["plan"](prior, package, False)
        repair["apply"](prior, backups, updates)
        assert snapshot(prior) == original
    print("OK: CLI install, validation, repair, safe uninstall, rollback, auto gate, 1.6.0, 2.1.0, 2.1.1, 2.1.2, 2.2.0, 2.2.1, 2.2.2 and 3.0.0 upgrades")


version = json.loads(Path("manifest.json").read_text())["version"]
with tempfile.TemporaryDirectory() as directory, ZipFile(f"dist/repair-rocky-{version}.pyz") as archive:
    with patch("shutil.which", return_value=None):
        test(archive, Path(directory).resolve())
        maintenance(archive, Path(directory).resolve())

# Diagnostics can run on a proxy without Zabbix web, module files or root privileges.
with ZipFile(f"dist/repair-rocky-{version}.pyz") as archive, tempfile.TemporaryDirectory() as tmp:
    scope = {"__name__": "test_collectors"}
    exec(archive.read("manage.py"), scope)
    stamp = scope["datetime"](2026, 1, 2, 12, 15)
    log = Path(tmp) / "zabbix_server.log"
    log.write_text(" 123:20260102:111459 database is down\n 123:20260102:111501 SNMP timeout SECRET\n")
    sample = scope["recent_file"](log, stamp)
    assert scope["categories"](sample) == ["SNMP", "Demoras"]
    def fake(*args):
        return "LoadState=loaded\nActiveState=failed\n" if args[0] == "systemctl" else sample
    import io
    output = io.StringIO()
    with patch.dict(scope, read_command=fake, recent_file=Mock(return_value="")), patch("sys.stdout", output):
        scope["collectors"]()
    assert "zabbix-server · failed" in output.getvalue() and "SNMP" in output.getvalue()
    assert "SECRET" not in output.getvalue() and "Base de datos" not in output.getvalue()
    print("OK: bounded and redacted collection diagnostics")
