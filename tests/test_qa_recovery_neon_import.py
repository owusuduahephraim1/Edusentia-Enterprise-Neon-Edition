"""Offline fail-closed contracts. Do not connect to actual Neon in this test."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE / "scripts"))
sys.path.insert(0, str(BASE / "tests"))

from test_qa_recovery_archive import fixture, KEY
import qa_recovery_archive as archive
import qa_recovery_neon_import as importer

FAKE_SAFE_URL = ("postgresql://edusentia_owner:synthetic-test-only-not-a-real-password"
                 "@ep-noisy-dew-bedzb6ni-pooler.c-9.us-east-2.aws.neon.tech/"
                 "edusentia_backup_restore_zip_qa?sslmode=require")


class NeonArchiveImportGuards(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.archive = self.root / "qa-synthetic-only.zip"
        self.candidate = self.root / "candidate"
        self.bootstrap = self.root / "QA_BOOTSTRAP.json"
        fixture(self.archive,objects=4)
        archive.verify_and_stage(self.archive,KEY,self.candidate)
        self.bootstrap.write_text(json.dumps([{
            "id":"11111111-1111-4111-8111-111111111111",
            "code":"QA_EDUSENTIA_BILLING"
        }]),encoding="utf8")

    def test_verified_64_table_candidate_and_checksum(self):
        e,p,t = importer.validated_payload(self.candidate,self.bootstrap)
        self.assertEqual(e["tables"],54)
        self.assertEqual(e["backed_up_tables_checked"],64)
        self.assertEqual(len(p["tables"]),64)
        self.assertEqual(len(p["auth_users"]),1)
        self.assertEqual(t["code"],"QA_EDUSENTIA_BILLING")
        self.assertEqual(importer.digest_file(self.candidate / "QA_DATABASE.json"),e["qa_database_sha256"])

    def test_tampered_candidate_prevents_import(self):
        data = self.candidate / "QA_DATABASE.json"
        data.write_bytes(data.read_bytes()+b" ")
        with self.assertRaisesRegex(archive.RecoveryRejected,"changed since authenticated ZIP"):
            importer.validated_payload(self.candidate,self.bootstrap)

    def test_mismatched_bootstrap_rejected(self):
        self.bootstrap.write_text(json.dumps([{"id":"11111111-1111-4111-8111-111111111111",
                                               "code":"NIS_000001"}]),encoding="utf8")
        with self.assertRaisesRegex(archive.RecoveryRejected,"bootstrap tenant identity invalid"):
            importer.validated_payload(self.candidate,self.bootstrap)

    def test_url_is_pinned_to_synthetic_db_role_branch_and_tls(self):
        accepted=importer.validated_connection_url(FAKE_SAFE_URL)
        self.assertEqual(accepted["role"],"edusentia_owner")
        self.assertEqual(accepted["database"],"edusentia_backup_restore_zip_qa")
        self.assertNotIn("password",accepted)
        for bad in [
            FAKE_SAFE_URL.replace("ep-noisy-dew-bedzb6ni-pooler","ep-production-database"),
            FAKE_SAFE_URL.replace("edusentia_owner:","edusentia_worker_login:"),
            FAKE_SAFE_URL.replace("edusentia_backup_restore_zip_qa","edusentia_nis_000001"),
            FAKE_SAFE_URL.replace("sslmode=require","sslmode=disable"),
            FAKE_SAFE_URL.replace("synthetic-test-only-not-a-real-password","short"),
            "postgresql://edusentia_owner:password@localhost/edusentia_backup_restore_zip_qa"
        ]:
            with self.subTest(value=bad.split("@")[-1]):
                with self.assertRaises(archive.RecoveryRejected):
                    importer.validated_connection_url(bad)

    def test_archive_candidate_never_authorizes_cutover(self):
        evidence,payload,_=importer.validated_payload(self.candidate,self.bootstrap)
        self.assertFalse(evidence["cutover_authorized"])
        self.assertFalse(evidence["real_r2_uploaded"])
        self.assertEqual(payload["tables"]["students"],[])

    def test_importer_has_no_live_tenant_registry_mutation(self):
        code=(BASE/"scripts"/"qa_recovery_neon_import.py").read_text(encoding="utf8").lower()
        self.assertNotIn("update platform.tenant_control",code)
        self.assertNotIn("delete from platform.tenant_control",code)
        self.assertNotIn("wrangler",code)
        self.assertIn("qa_restore_atomic_replay",code)
        self.assertIn("set local statement_timeout='240s'",code)


if __name__=="__main__":
    unittest.main()
