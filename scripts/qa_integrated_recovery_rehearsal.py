#!/usr/bin/env python3
"""One-authenticated-archive synthetic QA rehearsal; no production or live tenant cutover.

--offline: sealed ZIP, 64-table privacy ledger and candidate provenance without network.
--sealed-r2: same ZIP plus four private R2 objects via isolated temporary namespace.
--integrated: --sealed-r2 and atomic import into a separately provisioned pristine
             Neon QA recovery database, only with protected owner secret and opt-in.
The full 167 MB / 93-object capacity acceptance remains a separate QA workflow.
"""
from __future__ import annotations
import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit, parse_qs

from qa_recovery_archive import (verify_and_stage, sha256_file, RecoveryRejected,
                                  AUDIT_AND_PRIVACY_TABLES, RESTORE_TABLES)
from qa_recovery_neon_import import (validated_connection_url, validated_payload,
                                     execute, TARGET_DB, TARGET_ROLE, QA_BRANCH_HOST)
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tests"))
from test_qa_recovery_archive import KEY, fixture

BRANCH="fix/backup-verify-cpu-resumable-20261206"
RECOVERY_NEON_BRANCH="br-sweet-glitter-bego4og5"  # fresh disposable QA, never the live tenant
PINNED_BUCKET="edusentia-teacher-library-staging"
BOOTSTRAP=Path(__file__).resolve().parents[1]/"tests/fixtures/qa_recovery_platform_bootstrap.json"


def require_safe_runner(mode):
    if mode=="offline":return
    if os.getenv("BACKUP_RECOVERY_QA_ENABLED")!="true" or os.getenv("BACKUP_VERIFY_STAGING_PR_ENABLED")!="true":
        raise RecoveryRejected("Both repository QA approval flags are required")
    if os.getenv("GITHUB_EVENT_NAME")!="pull_request" or os.getenv("GITHUB_HEAD_REF")!=BRANCH:
        raise RecoveryRejected("Only the reviewed same-repository synthetic recovery PR is allowed")
    if not os.getenv("RUNNER_TEMP") or not Path(os.environ["RUNNER_TEMP"]).is_dir():
        raise RecoveryRejected("Protected runner temporary root required")
    if len(os.getenv("CLOUDFLARE_API_TOKEN",""))<20 or len(os.getenv("CLOUDFLARE_ACCOUNT_ID",""))<16:
        raise RecoveryRejected("Dedicated staging R2 credentials required")
    if mode=="integrated" and os.getenv("BACKUP_INTEGRATED_RESTORE_QA_APPROVED")!="true":
        raise RecoveryRejected("Separate integrated Neon restore QA approval required")


def pinned_fresh_neon_url(existing_secret):
    """Reuse only the existing QA cluster login with a NEW pristine QA DB.

    No production host/role, other source DB, or arbitrary destination can be
    substituted. Never print or persist the password. The old DB is CONSUMED.
    """
    if not existing_secret:
        raise RecoveryRejected("Protected QA recovery owner secret not configured")
    try:
        p=urlsplit(existing_secret)
        if (p.scheme!="postgresql" or p.hostname!=QA_BRANCH_HOST or
            p.username!=TARGET_ROLE or p.path!="/edusentia_backup_restore_zip_qa" or
            not p.password or len(p.password)<=10 or p.fragment or
            parse_qs(p.query).get("sslmode")!=["require"]):
            raise RecoveryRejected("Protected source secret must belong to the consumed isolated QA target")
        target=urlunsplit((p.scheme,p.netloc,"/"+TARGET_DB,p.query,""))
        validated_connection_url(target)
        return target
    except RecoveryRejected:
        raise
    except Exception as exc:
        raise RecoveryRejected("Invalid protected QA database secret") from exc


def preflight_neon(url):
    validated_connection_url(url)
    import psycopg
    # Before any R2 write, reject a used database, an unsafe owner or a Worker
    # with EXECUTE on the privileged QA helper. The read is strictly read-only.
    try:
        with psycopg.connect(url,connect_timeout=15,options="-c default_transaction_read_only=on") as conn:
            with conn.cursor() as cur:
                cur.execute("""select current_database(),current_user,
                    (select pg_get_userbyid(datdba) from pg_database where datname=current_database()),
                    to_regprocedure('public.qa_restore_atomic_replay(uuid,jsonb,jsonb,integer,integer,text,text,text,text)') is not null,
                    exists(select 1 from pg_proc p
                      where p.oid=to_regprocedure('public.qa_restore_atomic_replay(uuid,jsonb,jsonb,integer,integer,text,text,text,text)')
                        and has_function_privilege('edusentia_worker_runtime',p.oid,'EXECUTE')),
                    (select count(*) from authn.users),(select count(*) from public.profiles),
                    (select count(*) from app.tenants),(select count(*) from public.school_restore_jobs),
                    (select count(*) from app.schema_migrations where version='0093_qa_isolated_atomic_restore_replay')""")
                actual=cur.fetchone()
        if actual!=(TARGET_DB,TARGET_ROLE,"edusentia_provisioner",True,False,0,0,0,0,1):
            raise RecoveryRejected("Fresh isolated QA recovery database and privileges not certified")
    except RecoveryRejected:
        raise
    except Exception as exc:
        raise RecoveryRejected("Protected isolated Neon preflight failed, no R2 object uploaded") from exc


def run(mode):
    require_safe_runner(mode)
    url=pinned_fresh_neon_url(os.getenv("QA_RECOVERY_DATABASE_URL","")) if mode=="integrated" else ""
    if mode=="integrated":
        preflight_neon(url)
    directory=Path(os.getenv("RUNNER_TEMP") or tempfile.gettempdir())
    with tempfile.TemporaryDirectory(prefix="edusentia-isolated-disaster-qa-",dir=directory) as temp:
        root=Path(temp)
        source=root/"synthetic-source-encrypted.zip"
        candidate=root/"candidate"
        fixture(source,objects=4,protected_audit_rows=True)
        evidence=verify_and_stage(source,KEY,candidate)
        certified,payload,_=validated_payload(candidate,BOOTSTRAP)
        assert certified["source_archive_sha256"]==sha256_file(source)
        assert certified["source_archive_bytes"]==source.stat().st_size
        assert certified["protected_evidence_rows"]==2
        assert certified["backed_up_tables_checked"]==64
        assert set(payload["tables"])==set(RESTORE_TABLES)|set(AUDIT_AND_PRIVACY_TABLES)
        assert certified["cutover_authorized"] is False
        receipt={"status":"QA_ONE_ARCHIVE_OFFLINE_CERTIFIED",
                 "source_archive_sha256":certified["source_archive_sha256"],
                 "source_archive_bytes":certified["source_archive_bytes"],
                 "operational_tables":54,"protected_tables_archived_not_replayed":10,
                 "protected_evidence_rows":2,"private_r2_objects":4,
                 "database_imported":False,"r2_verified":False,
                 "cutover_authorized":False}
        if mode=="offline":return receipt
        cmd=["node",str(Path(__file__).resolve().parent/"qa_recovery_candidate_r2.mjs"),
             str(candidate),"--source-archive",str(source)]
        result=subprocess.run(cmd,capture_output=True,text=True,timeout=600,check=False)
        receipts=[]
        for line in result.stdout.splitlines():
            try:
                parsed=json.loads(line)
                if isinstance(parsed,dict) and "status" in parsed:receipts.append(parsed)
            except json.JSONDecodeError:
                pass
        r2=next((x for x in receipts if x.get("status")=="ISOLATED_QA_R2_CANDIDATES_VERIFIED"),None)
        cleanup=next((x for x in receipts if x.get("status")=="QA_CANDIDATE_CLEANUP_OK"),None)
        if (result.returncode!=0 or r2 is None or cleanup is None
            or r2.get("source_archive_sha256")!=receipt["source_archive_sha256"]
            or cleanup.get("source_archive_sha256")!=receipt["source_archive_sha256"]
            or r2.get("objects")!=4 or r2.get("sealed_archive_verified") is not True
            or cleanup.get("objects_deleted")!=5 or cleanup.get("cleanup_failed")!=0):
            raise RecoveryRejected("Staging sealed archive/object R2 readback or full cleanup failed")
        receipt.update(status="QA_ONE_ARCHIVE_SEALED_R2_VERIFIED",
                       r2_verified=True,r2_cleanup_objects=5,r2_cleanup_failed=0)
        local_pg=os.getenv("QA_LOCAL_PG_ACCEPTANCE_URL","")
        if local_pg:
            from qa_protected_recovery_ledger import test_recovery_receipts
            audit=test_recovery_receipts(receipt["source_archive_sha256"],
                                         certified["protected_evidence_inventory"],local_pg)
            assert audit["encrypted_source_archive_sha256"]==receipt["source_archive_sha256"]
            receipt.update(protected_audit_ledger_verified=True,
                           protected_audit_rollback_verified=True,
                           protected_receipts=audit["durable_receipts"])
        if mode=="integrated":
            neon=execute(candidate,BOOTSTRAP,url)
            if (neon["source_archive_sha256"]!=receipt["source_archive_sha256"]
                or neon["operational_tables"]!=54
                or neon["archived_privacy_and_security_tables"]!=10
                or neon["durable_job_archive_sha256"]!=receipt["source_archive_sha256"]
                or neon["durable_job_archive_bytes"]!=receipt["source_archive_bytes"]
                or neon["durable_archive_provenance_verified"] is not True
                or neon["cutover_authorized"] is not False):
                raise RecoveryRejected("Same encrypted archive Neon/R2 evidence mismatch")
            receipt.update(status="QA_ONE_ARCHIVE_NEON_AND_R2_VERIFIED",
                           database_imported=True,neon_verified_rows=neon["verified_rows"],
                           durable_archive_provenance_verified=True,
                           neon_job_archive_sha256=neon["durable_job_archive_sha256"],
                           neon_job_archive_bytes=neon["durable_job_archive_bytes"])
        return receipt


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode",required=True,choices=("offline","sealed-r2","integrated"))
    args=parser.parse_args()
    print(json.dumps(run(args.mode),sort_keys=True))


if __name__=="__main__":
    main()
