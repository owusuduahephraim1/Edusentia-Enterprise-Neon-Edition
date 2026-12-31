"""Build a first-party Tauri feed only from reviewed Windows release pins."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

REPO = "owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"
BASE = "https://edusentia.com/downloads/windows"
EXE = "Edusentia-Enterprise-Neon-Setup-x64.exe"
MSI = "Edusentia-Enterprise-Neon-Windows-x64.msi"
FORMATS = {
    "windows-x86_64-nsis": (EXE, "sha256", b"MZ"),
    "windows-x86_64-msi": (MSI, "msi_sha256", bytes.fromhex("d0cf11e0a1b11ae1")),
}
DEST = Path("public-site/downloads/windows")


# SHA-256 of the trimmed Tauri public-key string for Neon, identity 4D825416C997E9BE.
UPDATER_KEY_SHA256 = "5bc1fea0b46215501c1dfc918cdf7ad8b6880af1c33bd78d231be8bfdf9432df"


def require_updater_key(value):
    key = value.strip()
    if hashlib.sha256(key.encode("ascii")).hexdigest() != UPDATER_KEY_SHA256:
        raise ValueError("Missing or unexpected Neon updater public key")
    return key


def fetch(version, folder):
    subprocess.run(["gh", "release", "download", "native-v" + version, "--repo", REPO,
                    "--dir", folder, "--pattern", EXE, "--pattern", EXE + ".sig",
                    "--pattern", MSI, "--pattern", MSI + ".sig"], check=True)


def stage(pins, key, target=DEST, download=fetch):
    if not isinstance(pins, list) or target.exists():
        raise ValueError("Expected a release list and a clean destination")
    if not pins:
        print("No approved Windows updates. Feed disabled.")
        return
    previous = (7, 6, 0)
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        public = root / "trusted.pub"
        public.write_bytes(base64.b64decode(key.strip(), validate=True))
        for pin in pins:
            version = pin["version"]
            if not re.fullmatch(r"(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){2}", version):
                raise ValueError("Invalid stable version")
            number = tuple(map(int, version.split(".")))
            if number <= previous or not all(re.fullmatch("[0-9a-f]{64}", pin.get(field, ""))
                                             for _, field, _ in FORMATS.values()):
                raise ValueError("Require increasing versions and approved SHA-256")
            previous = number
            folder = root / version
            folder.mkdir()
            download(version, folder)
            platforms = {}
            for platform, (filename, field, magic) in FORMATS.items():
                installer = folder / filename
                if not 100000 <= installer.stat().st_size <= 25 * 1024 * 1024:
                    raise ValueError("Invalid Pages asset size")
                contents = installer.read_bytes()
                if not contents.startswith(magic) or hashlib.sha256(contents).hexdigest() != pin[field]:
                    raise ValueError("Installer differs from owner-approved binary")
                signature = (folder / (filename + ".sig")).read_text(encoding="ascii").strip()
                detached = folder / "detached"
                detached.write_bytes(base64.b64decode(signature, validate=True))
                # Tauri supports the original Minisign Ed signature format.
                subprocess.run(["minisign", "-V", "-q", "-l", "-p", public, "-m", installer,
                                "-x", detached], check=True, env={"PATH": os.environ["PATH"]})
                platforms[platform] = {"url": f"{BASE}/{version}/{filename}", "signature": signature}
        # Clients must select their exact installer type. Never migrate MSI to NSIS implicitly.
        manifest = {"version": version, "platforms": platforms}
        for pin in pins:
            directory = target / pin["version"]
            directory.mkdir(parents=True)
            for filename in (EXE, MSI):
                (directory / filename).write_bytes((root / pin["version"] / filename).read_bytes())
        (target / "latest.json").write_text(json.dumps(manifest) + "\n")


def verify_live(target=DEST):
    pins = json.loads(Path(__file__).with_name("windows-releases.json").read_text())
    assets = [target / pin["version"] / name for pin in pins for name in (EXE, MSI)]
    for path in [target / "latest.json", *assets]:
        url = BASE + "/" + path.relative_to(target).as_posix()
        remote = subprocess.check_output(["curl", "-fsS", "--max-time", "90",
                                          "--max-filesize", str(path.stat().st_size), url])
        if remote != path.read_bytes():
            raise ValueError("Live asset differs from staged bytes: " + url)


if __name__ == "__main__":
    pins = json.loads(Path(__file__).with_name("windows-releases.json").read_text())
    if sys.argv[1:] == ["--live"]:
        if pins:
            verify_live()
    else:
        key = os.environ.get("UPDATER_PUBLIC_KEY", "")
        if pins or key:
            key = require_updater_key(key)
        stage(pins, key)
