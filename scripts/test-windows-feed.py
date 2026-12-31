"""Exercise the release gate with disposable Tauri keys and inert fixture bytes."""
import hashlib
import json
from pathlib import Path
import runpy
import subprocess
import tempfile

feed = runpy.run_path("scripts/windows-feed.py")
exe, stage = feed["EXE"], feed["stage"]
config = json.loads(Path("native/windows/src-tauri/tauri.release.template.json").read_text())
assert config["plugins"]["updater"]["endpoints"] == [feed["BASE"] + "/latest.json"]
data = b"MZ" + bytes(100000)
pin = {"version": "7.7.0", "sha256": hashlib.sha256(data).hexdigest()}

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    out = root / "feed"
    stage([], "", out)
    assert not out.exists()
    for name in ["trusted", "other"]:
        subprocess.run(["tauri", "signer", "generate", "-p", "fixture", "-w", root / name], check=True,
                       stdout=subprocess.DEVNULL)
    public = (root / "trusted.pub").read_text()
    installer = root / exe
    installer.write_bytes(data)
    subprocess.run(["tauri", "signer", "sign", "-f", root / "trusted", "-p", "fixture", installer],
                   check=True, stdout=subprocess.DEVNULL)
    signature = (root / (exe + ".sig")).read_text()

    def fixture(version, directory):
        (directory / exe).write_bytes(data)
        (directory / (exe + ".sig")).write_text(signature)

    def reject(pins, key=public):
        try:
            stage(pins, key, out, fixture)
        except (ValueError, subprocess.CalledProcessError):
            assert not out.exists()
            return
        raise AssertionError("Invalid release accepted")

    reject([pin], (root / "other.pub").read_text())
    reject([pin, pin])
    reject([dict(pin, version="../latest")])
    reject([dict(pin, version="7.6.0")])
    reject([dict(pin, sha256="0" * 64)])
    data += b"changed"
    reject([dict(pin, sha256=hashlib.sha256(data).hexdigest())])
    data = data[:-7]
    stage([pin, dict(pin, version="7.7.1")], public, out, fixture)
    manifest = json.loads((out / "latest.json").read_text())
    assert manifest["version"] == "7.7.1"
    assert (out / "7.7.0" / exe).read_bytes() == data
    assert (out / "7.7.1" / exe).read_bytes() == data
    for platform in ["windows-x86_64", "windows-x86_64-nsis"]:
        assert manifest["platforms"][platform] == {
            "signature": signature.strip(), "url": feed["BASE"] + "/7.7.1/" + exe}
    print("Verified Tauri signatures, release pins and first-party manifest.")
