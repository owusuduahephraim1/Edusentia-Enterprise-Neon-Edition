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
msi = feed["MSI"]
msi_data = bytes.fromhex("d0cf11e0a1b11ae1") + bytes(100000)
pin = {"version": "7.7.0", "sha256": hashlib.sha256(data).hexdigest(),
       "msi_sha256": hashlib.sha256(msi_data).hexdigest()}

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    out = root / "feed"
    stage([], "", out)
    assert not out.exists()
    for name in ["trusted", "other"]:
        subprocess.run(["tauri", "signer", "generate", "-p", "fixture", "-w", root / name], check=True,
                       stdout=subprocess.DEVNULL)
    public = (root / "trusted.pub").read_text()
    for invalid in ("", public):
        try:
            feed["require_updater_key"](invalid)
        except ValueError:
            continue
        raise AssertionError("Missing or disposable production key accepted")
    installer = root / exe
    installer.write_bytes(data)
    subprocess.run(["tauri", "signer", "sign", "-f", root / "trusted", "-p", "fixture", installer],
                   check=True, stdout=subprocess.DEVNULL)
    signature = (root / (exe + ".sig")).read_text()

    (root / msi).write_bytes(msi_data)
    subprocess.run(["tauri", "signer", "sign", "-f", root / "trusted", "-p", "fixture", root / msi],
                   check=True, stdout=subprocess.DEVNULL)
    msi_signature = (root / (msi + ".sig")).read_text()

    def fixture(version, directory):
        (directory / msi).write_bytes(msi_data)
        (directory / (msi + ".sig")).write_text(msi_signature)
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
    reject([dict(pin, msi_sha256="0" * 64)])
    reject([{k: v for k, v in pin.items() if k != "msi_sha256"}])
    good_signature = msi_signature
    msi_signature = signature
    reject([pin])
    msi_signature = good_signature
    data += b"changed"
    reject([dict(pin, sha256=hashlib.sha256(data).hexdigest())])
    data = data[:-7]
    stage([pin, dict(pin, version="7.7.1")], public, out, fixture)
    manifest = json.loads((out / "latest.json").read_text())
    assert manifest["version"] == "7.7.1"
    assert (out / "7.7.0" / exe).read_bytes() == data
    assert (out / "7.7.1" / exe).read_bytes() == data
    assert set(manifest["platforms"]) == {"windows-x86_64-msi", "windows-x86_64-nsis"}
    for version in ("7.7.0", "7.7.1"):
        assert (out / version / msi).read_bytes() == msi_data
    for platform, filename, sig in [("windows-x86_64-nsis", exe, signature),
                                     ("windows-x86_64-msi", msi, msi_signature)]:
        assert manifest["platforms"][platform] == {
            "signature": sig.strip(), "url": feed["BASE"] + "/7.7.1/" + filename}
    print("Verified format-specific Windows releases, pins and signatures.")
