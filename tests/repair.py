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
    assert len(changes) == 4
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
    manifest.write_text('{"id":"some_other_module","version":"2.0"}')
    try:
        repair["plan"](root, package, False)
    except ValueError:
        pass
    else:
        raise AssertionError("Wrong module ID accepted")
    print("OK: upgrade, LAKA-only, repeat, restore, error rollback, module identity")


version = json.loads(Path("manifest.json").read_text())["version"]
with tempfile.TemporaryDirectory() as directory, ZipFile(f"dist/repair-rocky-{version}.pyz") as archive:
    with patch("shutil.which", return_value=None):
        test(archive, Path(directory).resolve())
