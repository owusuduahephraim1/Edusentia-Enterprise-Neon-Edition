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
                 "@ep-super-grass-bejvb072-pooler.c-9.us-east-2.aws.neon.tech/"
                 "edusentia_backup_restore_finalqa_20261207?sslmode=require")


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
        self.bootstrap.write_bytes((BASE / "tests" / "fixtures" /
                                     "qa_recovery_platform_bootstrap.json").read_bytes())

    def test_verified_64_table_candidate_and_checksum(self):
        e,p,t = importer.validated_payload(self.candidate,self.bootstrap)
        self.assertEqual(e["tables"],54)
        self.assertEqual(e["backed_up_tables_checked"],64)
        self.assertEqual(e["source_archive_sha256"],archive.sha256_file(self.archive))
        self.assertEqual(e["source_archive_bytes"],self.archive.stat().st_size)
        self.assertEqual(len(p["tables"]),64)
        self.assertEqual(len(p["auth_users"]),1)
        self.assertEqual(t["code"],"QA_EDUSENTIA_BILLING")
        self.assertEqual(importer.digest_file(self.candidate / "QA_DATABASE.json"),e["qa_database_sha256"])

    def test_tampered_candidate_prevents_import(self):
        data = self.candidate / "QA_DATABASE.json"
        data.write_bytes(data.read_bytes()+b" ")
        with self.assertRaisesRegex(archive.RecoveryRejected,"changed since authenticated ZIP"):
            importer.validated_payload(self.candidate,self.bootstrap)

    def test_protected_evidence_ledger_cannot_be_omitted_or_falsified(self):
        evidence_file=self.candidate/"QA_RECOVERY_EVIDENCE.json"
        original=json.loads(evidence_file.read_text(encoding="utf8"))
        for corrupt in ("missing_category", "wrong_digest", "wrong_row_total", "missing_archive_sha",
                        "missing_archive_bytes", "oversize_archive_bytes", "bool_archive_bytes"):
            changed=json.loads(json.dumps(original))
            if corrupt=="missing_category":
                del changed["protected_evidence_inventory"]["security_audit_immutable_archive"]
            elif corrupt=="wrong_digest":
                changed["protected_evidence_inventory"]["privacy_retention_review_required"]["privacy_requests"]["sha256"]="0"*64
            elif corrupt=="wrong_row_total":
                changed["protected_evidence_rows"]=999
            elif corrupt=="missing_archive_sha":
                del changed["source_archive_sha256"]
            elif corrupt=="missing_archive_bytes":
                del changed["source_archive_bytes"]
            elif corrupt=="oversize_archive_bytes":
                changed["source_archive_bytes"]=525000001
            else:
                changed["source_archive_bytes"]=True
            evidence_file.write_text(json.dumps(changed),encoding="utf8")
            with self.subTest(corrupt=corrupt):
                with self.assertRaisesRegex(archive.RecoveryRejected,
                                            "source encrypted archive|protected|source ZIP byte length"):
                    importer.validated_payload(self.candidate,self.bootstrap)
        evidence_file.write_text(json.dumps(original),encoding="utf8")
        e,_,_=importer.validated_payload(self.candidate,self.bootstrap)
        self.assertEqual(e["protected_evidence_rows"],0)

    def test_nonempty_protected_records_remain_archived_not_replayed(self):
        archive_file=self.root/"protected-rows.zip"
        candidate=self.root/"protected-candidate"
        fixture(archive_file,objects=4,protected_audit_rows=True)
        archive.verify_and_stage(archive_file,KEY,candidate)
        evidence,payload,_=importer.validated_payload(candidate,self.bootstrap)
        self.assertEqual(evidence["protected_evidence_rows"],2)
        self.assertEqual(payload["tables"]["privacy_requests"][0]["status"],"QA_ARCHIVE_EVIDENCE_ONLY")
        self.assertEqual(payload["tables"]["audit_log"][0]["event_type"],"QA_ARCHIVE_EVIDENCE_ONLY")
        self.assertNotIn("privacy_requests",archive.RESTORE_TABLES)
        self.assertNotIn("audit_log",archive.RESTORE_TABLES)

    def test_mismatched_bootstrap_rejected(self):
        self.bootstrap.write_text(json.dumps([{"id":"11111111-1111-4111-8111-111111111111",
                                               "code":"NIS_000001", "name":"QA Unsafe"}]),encoding="utf8")
        with self.assertRaisesRegex(archive.RecoveryRejected,"bootstrap tenant identity invalid"):
            importer.validated_payload(self.candidate,self.bootstrap)

    def test_url_is_pinned_to_synthetic_db_role_branch_and_tls(self):
        accepted=importer.validated_connection_url(FAKE_SAFE_URL)
        self.assertEqual(accepted["role"],"edusentia_owner")
        self.assertEqual(accepted["database"],"edusentia_backup_restore_finalqa_20261207")
        self.assertNotIn("password",accepted)
        for bad in [
            FAKE_SAFE_URL.replace("ep-super-grass-bejvb072-pooler","ep-production-database"),
            FAKE_SAFE_URL.replace("edusentia_owner:","edusentia_worker_login:"),
            FAKE_SAFE_URL.replace("edusentia_backup_restore_finalqa_20261207","edusentia_nis_000001"),
            FAKE_SAFE_URL.replace("sslmode=require","sslmode=disable"),
            FAKE_SAFE_URL.replace("synthetic-test-only-not-a-real-password","short"),
            "postgresql://edusentia_owner:password@localhost/edusentia_backup_restore_finalqa_20261207"
        ]:
            with self.subTest(value=bad.split("@")[-1]):
                with self.assertRaises(archive.RecoveryRejected):
                    importer.validated_connection_url(bad)

    def test_archive_candidate_never_authorizes_cutover(self):
        evidence,payload,_=importer.validated_payload(self.candidate,self.bootstrap)
        self.assertFalse(evidence["cutover_authorized"])
        self.assertFalse(evidence["real_r2_uploaded"])
        self.assertEqual(payload["tables"]["students"],[])

    def test_source_recovery_secret_cannot_authorize_an_occupied_database_import(self):
        import qa_integrated_recovery_rehearsal as rehearsal
        from urllib.parse import urlsplit
        old=("postgresql://edusentia_owner:synthetic_password_not_real"
             "@ep-super-grass-bejvb072-pooler.c-9.us-east-2.aws.neon.tech"
             "/edusentia_backup_restore_zip_qa?sslmode=require")
        transformed=rehearsal.pinned_fresh_neon_url(old)
        self.assertEqual(urlsplit(transformed).path,"/"+importer.TARGET_DB)
        importer.validated_connection_url(transformed)
        with self.assertRaisesRegex(Exception,"consumed isolated QA target"):
            rehearsal.pinned_fresh_neon_url(transformed)
        with self.assertRaisesRegex(Exception,"consumed isolated QA target"):
            rehearsal.pinned_fresh_neon_url(old.replace("ep-super-grass","ep-production"))
        with self.assertRaisesRegex(Exception,"consumed isolated QA target"):
            rehearsal.pinned_fresh_neon_url(old.replace("sslmode=require","sslmode=disable"))

    def test_single_certified_restoration_branch_host_is_pinned(self):
        self.assertEqual(importer.QA_BRANCH_HOST,
          "ep-super-grass-bejvb072-pooler.c-9.us-east-2.aws.neon.tech")
        self.assertEqual(importer.TARGET_DB,"edusentia_backup_restore_finalqa_20261207")
        self.assertEqual(importer.TARGET_ROLE,"edusentia_owner")

    def test_archive_identity_without_display_name_gets_verified_mfa_profile_name(self):
        # Reproduces the real cloud Neon NOT NULL failure from run #47803142263.
        evidence,payload,_=importer.validated_payload(self.candidate,self.bootstrap)
        source_user=payload["auth_users"][0]
        profile=payload["tables"]["profiles"][0]
        self.assertNotIn("display_name",source_user)
        self.assertEqual(profile["id"],source_user["id"])
        self.assertTrue(profile["mfa_required"])
        self.assertTrue(profile["full_name"].startswith("QA "))
        code=(BASE/"scripts"/"qa_recovery_neon_import.py").read_text(encoding="utf8")
        self.assertIn("select r.id,r.email,%s::text",code)
        self.assertIn('(admin["full_name"],json.dumps(payload["auth_users"]))',code)
        self.assertNotIn("select r.id,r.email,r.display_name",code)

    def test_importer_resolves_verified_synthetic_admin_before_replay(self):
        import ast
        tree = ast.parse((BASE/"scripts"/"qa_recovery_neon_import.py").read_text(encoding="utf8"))
        execute = next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="execute")
        assignments = [n for n in ast.walk(execute) if isinstance(n,ast.Assign) and
                       any(isinstance(x,ast.Name) and x.id=="admin" for x in n.targets)]
        self.assertEqual(len(assignments),1)
        self.assertEqual(ast.unparse(assignments[0].value).replace("'",'"'),
                         'tables["profiles"][0]')
        self.assertLess(assignments[0].lineno,
                        next(n.lineno for n in ast.walk(execute)
                             if isinstance(n,ast.Subscript) and
                             isinstance(n.value,ast.Name) and n.value.id=="admin"))

    def test_atomic_import_persists_authenticated_zip_checksum_and_length(self):
        source=(BASE/"scripts"/"qa_recovery_neon_import.py").read_text(encoding="utf8")
        self.assertIn('(evidence["source_archive_sha256"],evidence["source_archive_bytes"],actor)',source)
        self.assertIn("select status,package_checksum,package_size",source)
        self.assertIn("Durable restore-job archive checksum/byte count mismatch",source)
        self.assertNotIn("repeat('c',64),1024",source)
        self.assertIn('durable_archive_provenance_verified":True',source)

    def test_importer_has_no_live_tenant_registry_mutation(self):
        code=(BASE/"scripts"/"qa_recovery_neon_import.py").read_text(encoding="utf8").lower()
        self.assertNotIn("update platform.tenant_control",code)
        self.assertNotIn("delete from platform.tenant_control",code)
        self.assertNotIn("wrangler",code)
        self.assertIn("qa_restore_atomic_replay",code)
        self.assertIn("set local statement_timeout='240s'",code)


if __name__=="__main__":
    unittest.main()
