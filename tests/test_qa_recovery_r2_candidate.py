"""Offline QA: authenticate candidate objects before any Cloudflare R2 transport.

No network, production access, Cloudflare credentials, or Neon connection.
"""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE / "scripts"))
sys.path.insert(0, str(BASE / "tests"))
from test_qa_recovery_archive import KEY, fixture
import qa_recovery_archive as recovery

SCRIPT = BASE / "scripts" / "qa_recovery_candidate_r2.mjs"


class AuthenticatedR2CandidateGuard(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.archive = self.root / "synthetic.zip"
        self.candidate = self.root / "isolated-candidate"
        fixture(self.archive, objects=4)
        recovery.verify_and_stage(self.archive, KEY, self.candidate)
        self.evidence_path = self.candidate / "QA_RECOVERY_EVIDENCE.json"
        self.evidence = json.loads(self.evidence_path.read_text(encoding="utf8"))

    def inspect(self, source=None):
        args=["node",str(SCRIPT),"--inspect-candidate",str(self.candidate)]
        if source is not None:args.append(str(source))
        return subprocess.run(args,capture_output=True,text=True,timeout=30,check=False)

    def test_unmodified_authenticated_candidate_passes_offline(self):
        result = self.inspect()
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout.strip())
        self.assertEqual(report["status"], "QA_CANDIDATE_MANIFEST_BOUND")
        self.assertEqual(report["objects"], 4)
        self.assertEqual(report["source_archive_sha256"], recovery.sha256_file(self.archive))
        self.assertFalse(report["remote"])

    def test_sealed_archive_sha_and_protected_contents_checked_before_r2(self):
        result=self.inspect(self.archive)
        self.assertEqual(result.returncode,0,result.stderr)
        receipt=json.loads(result.stdout.strip())
        self.assertTrue(receipt["sealed_source_verified"])
        assert receipt["source_archive_sha256"]==recovery.sha256_file(self.archive)
        self.assertEqual(self.evidence["source_archive_bytes"],self.archive.stat().st_size)
        corrupted=self.root/"same-size-corrupted.zip"
        raw=bytearray(self.archive.read_bytes())
        raw[len(raw)//2]^=1
        corrupted.write_bytes(raw)
        result=self.inspect(corrupted)
        self.assertNotEqual(result.returncode,0)
        self.assertIn("Encrypted source ZIP does not match",result.stderr)

    def test_sealed_zip_size_ledger_mutation_rejected_before_r2(self):
        evidence=json.loads(self.evidence_path.read_text())
        evidence["source_archive_bytes"]+=1
        self.evidence_path.write_text(json.dumps(evidence))
        result=self.inspect(self.archive)
        self.assertNotEqual(result.returncode,0)
        self.assertIn("Encrypted source ZIP length differs",result.stderr)

    def test_same_length_content_change_rejected_before_r2(self):
        path = sorted((self.candidate / "student-photos").glob("*.bin"))[0]
        original = path.read_bytes()
        changed = bytearray(original)
        changed[len(changed) // 2] ^= 0x01
        path.write_bytes(changed)
        self.assertEqual(path.stat().st_size, len(original))
        result = self.inspect()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("digest differs from authenticated ZIP", result.stderr)

    def test_ledger_missing_or_duplicate_rejected(self):
        path = self.candidate / "QA_RECOVERY_EVIDENCE.json"
        original = json.loads(path.read_text(encoding="utf8"))
        for corruption in ("missing", "duplicate", "wrong_digest", "wrong_size", "missing_archive_sha"):
            evidence = json.loads(json.dumps(original))
            if corruption == "missing":
                del evidence["object_integrity_inventory"]
            elif corruption == "duplicate":
                evidence["object_integrity_inventory"][1] = dict(evidence["object_integrity_inventory"][0])
            elif corruption == "wrong_digest":
                evidence["object_integrity_inventory"][0]["sha256"] = "0" * 64
            elif corruption == "wrong_size":
                evidence["object_integrity_inventory"][0]["bytes"] += 1
            else:
                del evidence["source_archive_sha256"]
            path.write_text(json.dumps(evidence), encoding="utf8")
            with self.subTest(corruption=corruption):
                result = self.inspect()
                self.assertNotEqual(result.returncode, 0, result.stdout)
        path.write_text(json.dumps(original), encoding="utf8")
        self.assertEqual(self.inspect().returncode, 0)


if __name__ == "__main__":
    unittest.main()
