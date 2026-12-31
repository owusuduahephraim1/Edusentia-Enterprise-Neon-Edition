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
DEST = Path("public-site/downloads/windows")


def fetch(version, folder):
    subprocess.run(["gh", "release", "download", "native-v" + version, "--repo", REPO,
                    "--dir", folder, "--pattern", EXE, "--pattern", EXE + ".sig"], check=True)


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
            if number <= previous or not re.fullmatch("[0-9a-f]{64}", pin["sha256"]):
                raise ValueError("Require increasing versions and approved SHA-256")
            previous = number
            folder = root / version
            folder.mkdir()
            download(version, folder)
            installer = folder / EXE
            if not 100000 <= installer.stat().st_size <= 25 * 1024 * 1024:
                raise ValueError("Invalid Pages asset size")
            contents = installer.read_bytes()
            if not contents.startswith(b"MZ") or hashlib.sha256(contents).hexdigest() != pin["sha256"]:
                raise ValueError("Installer differs from owner-approved binary")
            signature = (folder / (EXE + ".sig")).read_text(encoding="ascii").strip()
            detached = folder / "detached"
            detached.write_bytes(base64.b64decode(signature, validate=True))
            # Tauri supports the original Minisign Ed signature format.
            subprocess.run(["minisign", "-V", "-q", "-l", "-p", public, "-m", installer,
                            "-x", detached], check=True, env={"PATH": os.environ["PATH"]})
            item = {"url": f"{BASE}/{version}/{EXE}", "signature": signature}
        manifest = {"version": version, "platforms": {
            "windows-x86_64": item, "windows-x86_64-nsis": item}}
        for pin in pins:
            directory = target / pin["version"]
            directory.mkdir(parents=True)
            (directory / EXE).write_bytes((root / pin["version"] / EXE).read_bytes())
        (target / "latest.json").write_text(json.dumps(manifest) + "\n")


def verify_live(target=DEST):
    for path in [target / "latest.json", *target.glob("*/" + EXE)]:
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
        stage(pins, os.environ.get("UPDATER_PUBLIC_KEY", ""))
