"""Offline acceptance for one sealed synthetic archive, 10 protected tables and fail-closed remote gates."""
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest
BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/"scripts"))
import qa_integrated_recovery_rehearsal as integrated
from qa_recovery_archive import RecoveryRejected


class IntegratedRecoveryContract(unittest.TestCase):
    def test_one_archive_offline_bound_to_all_ten_protected_tables(self):
        result=integrated.run("offline")
        self.assertEqual(result["status"],"QA_ONE_ARCHIVE_OFFLINE_CERTIFIED")
        self.assertEqual(result["operational_tables"],54)
        self.assertEqual(result["protected_tables_archived_not_replayed"],10)
        self.assertEqual(result["protected_evidence_rows"],2)
        self.assertEqual(result["private_r2_objects"],4)
        self.assertFalse(result["database_imported"])
        self.assertFalse(result["cutover_authorized"])
        self.assertRegex(result["source_archive_sha256"],r"^[a-f0-9]{64}$")
        self.assertGreater(result["source_archive_bytes"],0)

    def test_integrated_neon_refuses_missing_explicit_qa_approval_without_r2_call(self):
        previous={k:os.environ.get(k) for k in
                  ("BACKUP_RECOVERY_QA_ENABLED","BACKUP_VERIFY_STAGING_PR_ENABLED",
                   "BACKUP_INTEGRATED_RESTORE_QA_APPROVED","GITHUB_EVENT_NAME",
                   "GITHUB_HEAD_REF","RUNNER_TEMP","CLOUDFLARE_API_TOKEN",
                   "CLOUDFLARE_ACCOUNT_ID")}
        try:
            os.environ["BACKUP_RECOVERY_QA_ENABLED"]="true"
            os.environ["BACKUP_VERIFY_STAGING_PR_ENABLED"]="true"
            os.environ["GITHUB_EVENT_NAME"]="pull_request"
            os.environ["GITHUB_HEAD_REF"]=integrated.BRANCH
            os.environ["RUNNER_TEMP"]="/tmp"
            os.environ["CLOUDFLARE_API_TOKEN"]="only-a-synthetic-dummy-token"
            os.environ["CLOUDFLARE_ACCOUNT_ID"]="synthetic-qa-account-id"
            os.environ.pop("BACKUP_INTEGRATED_RESTORE_QA_APPROVED",None)
            # The fixture loader imports the archive module into a fresh
            # module instance, so compare the fail-closed behavior and message,
            # not object identity of its exception class.
            with self.assertRaisesRegex(Exception,"Separate integrated Neon"):
                integrated.run("integrated")
        finally:
            for k,v in previous.items():
                if v is None:os.environ.pop(k,None)
                else:os.environ[k]=v

    def test_protected_audit_ledger_rejects_unsafe_targets_and_falsified_receipts(self):
        from qa_protected_recovery_ledger import test_recovery_receipts, PINNED_LOCAL_URL
        with self.assertRaisesRegex(Exception,"localhost PostgreSQL"):
            test_recovery_receipts("0"*64,{},"postgresql://user:password@production.invalid/data")
        with self.assertRaisesRegex(Exception,"All protected recovery categories"):
            test_recovery_receipts("0"*64,{},PINNED_LOCAL_URL)
        self.assertIn("@127.0.0.1:5432/postgres",PINNED_LOCAL_URL)

    def test_new_recovery_target_uses_only_preapproved_qa_pooler_and_consumed_source_secret(self):
        from qa_recovery_neon_import import TARGET_DB
        self.assertEqual(TARGET_DB,"edusentia_backup_restore_finalqa_20261207")
        self.assertEqual(integrated.RECOVERY_NEON_BRANCH,"br-sweet-glitter-bego4og5")
        code=(BASE/"scripts"/"qa_integrated_recovery_rehearsal.py").read_text()
        self.assertIn("pinned_fresh_neon_url",code)
        self.assertIn('p.path!="/edusentia_backup_restore_zip_qa"',code)
        self.assertIn("preflight_neon(url)",code)
        self.assertNotIn("ALTER ROLE edusentia_owner",code)

    def test_owner_approved_fresh_db_transform_rejects_wrong_qa_source_or_role(self):
        source=("postgresql://edusentia_owner:synthetic_local_password_only"
                "@ep-super-grass-bejvb072-pooler.c-9.us-east-2.aws.neon.tech"
                "/edusentia_backup_restore_zip_qa?sslmode=require")
        target=integrated.pinned_fresh_neon_url(source)
        self.assertIn("/edusentia_backup_restore_finalqa_20261207?",target)
        self.assertNotIn("/edusentia_backup_restore_zip_qa?",target)
        for invalid in (
            source.replace("edusentia_owner:","edusentia_worker_login:"),
            source.replace("edusentia_backup_restore_zip_qa","edusentia_qa_000001"),
            source.replace("-pooler.c-9.",".c-9."),
            source.replace("sslmode=require","sslmode=disable"),
            source+"#unreviewed-option",
            target,
        ):
            with self.subTest(source_form=invalid.partition("@")[-1][:75]):
                with self.assertRaisesRegex(Exception,"consumed isolated QA target"):
                    integrated.pinned_fresh_neon_url(invalid)

    def test_integrated_runner_pins_staging_and_never_contains_production_actions(self):
        code=(BASE/"scripts"/"qa_integrated_recovery_rehearsal.py").read_text()
        self.assertIn("source_archive_sha256",code)
        self.assertIn("sealed_archive_verified",code)
        self.assertIn("r2_cleanup_objects=5",code)
        self.assertIn("preflight_neon(url)",code)
        self.assertNotIn("update platform.tenant_control",code.lower())
        self.assertNotIn("wrangler deploy",code.lower())
        self.assertNotIn("production_r2_bucket",code.lower())


if __name__=="__main__":
    unittest.main()
