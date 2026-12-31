"""Read-only checks for the 7.7.0 direct APK upgrade on one USB device.

Put Android SDK platform-tools and build-tools on PATH. Run before installation:
    python verify_android_upgrade.py before candidate.apk APPROVED_SHA256
After an independently approved in-place upgrade, repeat with 'after'.
Use the same device and the digest from the reviewed signing job both times.
This never installs, clears data, or reads app storage. A pass only verifies APK
identity. Complete the physical tests in native/android/README.md separately.
"""
import argparse
import hashlib
from pathlib import Path
import re
import subprocess
import tempfile

PACKAGE = "app.edusentia.enterprise.neon"
CERT = "7B85FC220ACF4C96532B90DE72B3B05D85266696EDB0E9E3BBBF52CEAF334D8C"


def run(*args):
    return subprocess.check_output(args, text=True, timeout=90).strip()


def inspect_apk(path):
    report = run("apksigner", "verify", "--print-certs", str(path))
    signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: (\w+)$", report, re.M)
    if [s.upper() for s in signers] != [CERT]:
        raise ValueError("Expected only the permanent Edusentia signer")
    info = run("aapt", "dump", "badging", str(path))
    package = re.search(r"^package: (.*)$", info, re.M)
    fields = dict(re.findall(r"(\w+)='([^']*)'", package[1] if package else ""))
    if fields.get("name") != PACKAGE:
        raise ValueError("Wrong application ID")
    return int(fields["versionCode"]), fields["versionName"]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check(phase, candidate, approved):
    if digest(candidate) != approved.lower():
        raise ValueError("Candidate differs from the approved SHA-256")
    if inspect_apk(candidate) != (707000, "7.7.0"):
        raise ValueError("Expected Android 7.7.0 (707000)")
    tree = run("aapt", "dump", "xmltree", str(candidate), "AndroidManifest.xml")
    hosts = [line for line in tree.splitlines() if "android:host(" in line]
    if not hosts or any('="app.edusentia.com"' not in h for h in hosts):
        raise ValueError("Unexpected app link host")
    adb = ("adb", "-d")
    if run(*adb, "shell", "getprop", "ro.kernel.qemu") == "1":
        raise ValueError("Use a physical test device")
    paths = run(*adb, "shell", "pm", "path", PACKAGE).splitlines()
    if len(paths) != 1 or not re.fullmatch(r"package:/data/app/[-\w./~=+]+/base\.apk", paths[0]):
        raise ValueError("Expected a single installed direct-download APK")
    with tempfile.TemporaryDirectory() as folder:
        installed = Path(folder) / "base.apk"
        run(*adb, "pull", paths[0][8:], str(installed))
        code, version = inspect_apk(installed)
        if phase == "before" and not 0 < code < 707000:
            raise ValueError("An older production installation is required")
        if phase == "after" and digest(installed) != approved.lower():
            raise ValueError("Installed bytes differ from the accepted candidate")
        print(f"{phase}: installed {version} ({code}), SHA-256 {digest(installed)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=["before", "after"])
    parser.add_argument("candidate", type=Path)
    parser.add_argument("approved_sha256")
    args = parser.parse_args()
    check(args.phase, args.candidate, args.approved_sha256)
