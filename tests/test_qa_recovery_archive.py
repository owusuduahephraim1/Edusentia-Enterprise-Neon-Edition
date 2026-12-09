import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
import zipfile
import gzip
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

BASE = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("qa_recovery_archive", BASE / "scripts" / "qa_recovery_archive.py")
qa = importlib.util.module_from_spec(spec)
sys.modules["qa_recovery_archive"] = qa
spec.loader.exec_module(qa)

KEY = hashlib.sha256(b"edusentia-qa-fixture-synthetic-and-disposable-2026").digest()
BACKUP_KEY = "qa-only-zip-test"
TENANT = "SCH-000000"


def seal(plain):
    iv = os.urandom(12)
    return b"NISB2" + iv + AESGCM(KEY).encrypt(iv, plain, None)


def fixture(path, *, objects=93, encrypted_bytes=None, tamper=False, bad_path=False,
            protected_audit_rows=False):
    payload = {"metadata": {"backup_key": BACKUP_KEY},
               "tables": {table: [] for table in qa.BACKUP_TABLES},
               "auth_users": [{"id": "10000000-0000-4000-8000-000000000011", "email": "qa@example.test"}]}
    # Complete synthetic QA rows are required by the real PostgreSQL restore SQL.
    # Never include real school, pupil, staff or password-hash records here.
    full_rows = json.loads((BASE / "tests" / "fixtures" / "qa_restore_full_schema.json").read_text(encoding="utf8"))
    assert set(full_rows) == {"school_settings", "profiles"}
    assert full_rows["school_settings"][0]["tenant_code"] == TENANT
    assert full_rows["profiles"][0]["id"] == payload["auth_users"][0]["id"]
    for name, rows in full_rows.items():
        payload["tables"][name] = rows
    if protected_audit_rows:
        # These are isolated archive-only JSON examples, NOT schema-valid live
        # privacy/audit records and must NEVER be applied to a school database.
        payload["tables"]["privacy_requests"] = [{
            "id":"30000000-0000-4000-8000-000000000031",
            "requester_email":"qa@example.test","status":"QA_ARCHIVE_EVIDENCE_ONLY"
        }]
        payload["tables"]["audit_log"] = [{
            "id":"30000000-0000-4000-8000-000000000032",
            "event_type":"QA_ARCHIVE_EVIDENCE_ONLY"
        }]
    db = json.dumps(payload, separators=(",", ":")).encode()
    encdb = seal(gzip.compress(db))
    manifest = {"format_version":2,"schema_version":"7.4.0","backup_id":"11111111-1111-4111-8111-111111111111",
                "backup_key":BACKUP_KEY,"encryption":{"algorithm":"AES-256-GCM","key_hint":hashlib.sha256(KEY).hexdigest()[:16]},
                "database":{"path":f"full/{BACKUP_KEY}/database/database.json.gz.nisb",
                            "checksum":hashlib.sha256(db).hexdigest(),"row_counts":{**{t:len(payload["tables"][t]) for t in qa.BACKUP_TABLES},"auth_users":1},
                            "encrypted_size":len(encdb)},
                "storage":{"buckets":list(qa.SOURCE_BUCKETS),"object_counts":{b:0 for b in qa.SOURCE_BUCKETS},
                           "total_bytes":0,"objects":[]},
                "auth_users":{"count":1,"password_hashes_included":False}}
    if encrypted_bytes:
        assert encrypted_bytes >= objects * 33
        clear_total = encrypted_bytes - objects * 33
        base, rem = divmod(clear_total, objects)
    else:
        base, rem = 2048, 0
    with zipfile.ZipFile(path,"w",compression=zipfile.ZIP_STORED,allowZip64=True) as z:
        z.writestr("database/database.json.gz.nisb",encdb)
        for i in range(objects):
            original = os.urandom(base + (i<rem))
            name = f"object-{i:03}.bin"
            if bad_path and i == 0: name = "../escaped.bin"
            relative = f"storage/student-photos/{name}.nisb"
            encrypted = seal(original)
            if tamper and i == 0:
                x = bytearray(encrypted);x[-23] ^= 1;encrypted = bytes(x)
            z.writestr(relative, encrypted)
            manifest["storage"]["objects"].append({"source_bucket":"student-photos", "source_path":name,
                "backup_path":f"full/{BACKUP_KEY}/{relative}","content_type":"application/octet-stream",
                "original_size":len(original),"encrypted_size":len(encrypted),"checksum":hashlib.sha256(original).hexdigest()})
            manifest["storage"]["total_bytes"] += len(original)
            manifest["storage"]["object_counts"]["student-photos"] += 1
        z.writestr("manifest.json.nisb",seal(json.dumps(manifest,separators=(",", ":")).encode()))
        z.writestr("RESTORE_README.txt","QA-only fixture, no production data")
    return manifest


class IsolatedQARecovery(unittest.TestCase):
    def setUp(self):
        self.work=tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.base=Path(self.work.name)
        self.archive=self.base/"synthetic.zip"
        self.candidate=self.base/"candidate-new"

    def test_93_object_replay_and_idempotency_guard(self):
        manifest=fixture(self.archive)
        evidence=qa.verify_and_stage(self.archive,KEY,self.candidate)
        self.assertEqual(evidence["objects"],93)
        self.assertEqual(evidence["source_archive_sha256"],qa.sha256_file(self.archive))
        self.assertEqual(evidence["tables"],54)
        self.assertEqual(evidence["backed_up_tables_checked"],64)
        self.assertEqual(evidence["audit_and_privacy_tables_preserved_in_qa_snapshot"],10)
        self.assertEqual(evidence["plaintext_bytes"],manifest["storage"]["total_bytes"])
        self.assertFalse(evidence["cutover_authorized"])
        self.assertFalse(evidence["real_r2_uploaded"])
        self.assertEqual(sum(1 for _ in self.candidate.rglob("*.bin")),93)
        with self.assertRaisesRegex(qa.RecoveryRejected,"namespace must not already exist"):
            qa.verify_and_stage(self.archive,KEY,self.candidate)

    def test_tamper_is_rejected_and_candidate_removed(self):
        fixture(self.archive,tamper=True)
        with self.assertRaises(Exception):
            qa.verify_and_stage(self.archive,KEY,self.candidate)
        self.assertFalse(self.candidate.exists())

    def test_nonempty_privacy_and_audit_records_are_archived_not_operationally_replayed(self):
        fixture(self.archive,objects=4,protected_audit_rows=True)
        evidence=qa.verify_and_stage(self.archive,KEY,self.candidate)
        payload=json.loads((self.candidate/"QA_DATABASE.json").read_text(encoding="utf8"))
        self.assertEqual(evidence["backed_up_tables_checked"],64)
        self.assertEqual(len(payload["tables"]["privacy_requests"]),1)
        self.assertEqual(len(payload["tables"]["audit_log"]),1)
        self.assertNotIn("privacy_requests",qa.RESTORE_TABLES)
        self.assertNotIn("audit_log",qa.RESTORE_TABLES)
        self.assertIn("privacy_requests",qa.AUDIT_AND_PRIVACY_TABLES)
        self.assertIn("audit_log",qa.AUDIT_AND_PRIVACY_TABLES)
        self.assertEqual(payload["tables"]["students"],[])
        inventory=evidence["protected_evidence_inventory"]
        self.assertEqual(set(inventory),set(qa.PROTECTED_RECOVERY_CATEGORIES))
        self.assertEqual(evidence["protected_evidence_rows"],2)
        self.assertEqual(inventory["privacy_retention_review_required"]["privacy_requests"]["rows"],1)
        self.assertEqual(inventory["security_audit_immutable_archive"]["audit_log"]["rows"],1)
        self.assertEqual(inventory["diagnostics_retention_review_required"]["client_error_events"]["rows"],0)
        for category, tables in inventory.items():
            self.assertEqual(set(tables),set(qa.PROTECTED_RECOVERY_CATEGORIES[category]))
            for name, item in tables.items():
                self.assertEqual(item["disposition"],"ARCHIVED_NOT_REPLAYED")
                self.assertEqual(len(item["sha256"]),64)
        # The sidecar is a checksum/count ledger, never a duplicate source
        # of private record content or synthetic email addresses.
        self.assertNotIn("qa@example.test",json.dumps(inventory))
        self.assertNotIn("requester_email",json.dumps(inventory))

    def test_wrong_key_denied_before_candidate_creation(self):
        fixture(self.archive)
        with self.assertRaises(Exception):
            qa.verify_and_stage(self.archive,b"\x00"*32,self.candidate)
        self.assertFalse(self.candidate.exists())

    def test_archive_path_traversal_rejected(self):
        fixture(self.archive,bad_path=True)
        with self.assertRaisesRegex(qa.RecoveryRejected,"noncanonical object path"):
            qa.verify_and_stage(self.archive,KEY,self.candidate)
        self.assertFalse(self.candidate.exists())

    def test_injected_interruption_purges_all_candidate_objects(self):
        fixture(self.archive)
        with self.assertRaisesRegex(qa.RecoveryRejected,"injected mid-recovery"):
            qa.verify_and_stage(self.archive,KEY,self.candidate,fail_after_objects=17)
        self.assertFalse(self.candidate.exists())

    def test_rejects_non_qa_school_code(self):
        fixture(self.archive)
        with self.assertRaisesRegex(qa.RecoveryRejected,"synthetic QA school"):
            qa.verify_and_stage(self.archive,KEY,self.candidate,expected_school_code="NIS-000001")
        self.assertFalse(self.candidate.exists())

    @unittest.skipUnless(os.environ.get("QA_RECOVERY_167MB") == "1", "enable only in dedicated synthetic large-archive acceptance")
    def test_full_167369898_encrypted_bytes(self):
        manifest=fixture(self.archive,encrypted_bytes=167_369_898)
        evidence=qa.verify_and_stage(self.archive,KEY,self.candidate)
        self.assertEqual(evidence["encrypted_bytes"],167_369_898)
        self.assertEqual(evidence["objects"],93)
        self.assertEqual(evidence["plaintext_bytes"],manifest["storage"]["total_bytes"])
        self.assertEqual(evidence["qa_database_sha256"],manifest["database"]["checksum"])
        print(json.dumps({"qa_167mb_archive":"PASSED","encrypted_bytes":evidence["encrypted_bytes"],
                          "objects":evidence["objects"],"qa_database_sha256":evidence["qa_database_sha256"],
                          "cutover_authorized":False}))


if __name__ == "__main__": unittest.main()
