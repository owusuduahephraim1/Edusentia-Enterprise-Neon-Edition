#!/usr/bin/env python3
"""QA-only ten-table protected archive receipts and PostgreSQL transactional rollback.

Works ONLY against an ephemeral localhost:5432/postgres PostgreSQL 17 service.
Never inserts protected source rows, touches a Neon tenant, or grants Worker access.
"""
from __future__ import annotations
import json
import re
from urllib.parse import urlsplit
from qa_recovery_archive import (PROTECTED_RECOVERY_CATEGORIES,
                                 AUDIT_AND_PRIVACY_TABLES,RecoveryRejected)

PINNED_LOCAL_URL=("postgresql://postgres:synthetic-only-no-production"
                  "@127.0.0.1:5432/postgres")


def test_recovery_receipts(source_archive_sha256:str,inventory:dict,url:str) -> dict:
    if url!=PINNED_LOCAL_URL:
        raise RecoveryRejected("Only the pinned disposable localhost PostgreSQL is allowed")
    if not re.fullmatch(r"[a-f0-9]{64}",str(source_archive_sha256)):
        raise RecoveryRejected("Invalid encrypted source archive digest")
    if not isinstance(inventory,dict) or set(inventory)!=set(PROTECTED_RECOVERY_CATEGORIES):
        raise RecoveryRejected("All protected recovery categories required")
    rows=[]
    for category,names in PROTECTED_RECOVERY_CATEGORIES.items():
        if set(inventory[category])!=set(names):
            raise RecoveryRejected("Protected recovery table membership changed")
        for name in names:
            item=inventory[category][name]
            if (not isinstance(item,dict) or
                not isinstance(item.get("rows"),int) or item["rows"]<0 or
                not re.fullmatch(r"[a-f0-9]{64}",str(item.get("sha256",""))) or
                item.get("disposition")!="ARCHIVED_NOT_REPLAYED"):
                raise RecoveryRejected("Invalid protected privacy/audit retention evidence")
            rows.append((source_archive_sha256,category,name,item["rows"],
                         item["sha256"],item["disposition"]))
    if len(rows)!=10 or len({x[2] for x in rows})!=10 or sum(x[3] for x in rows)!=2:
        raise RecoveryRejected("Expected 10 table receipts, with 2 synthetic protected source rows")
    import psycopg
    schema_sql="""
      create schema if not exists qa_recovery;
      create table qa_recovery.protected_archive_receipts(
        source_sha256 text not null check(source_sha256 ~ '^[a-f0-9]{64}$'),
        category text not null,
        table_name text not null,
        source_rows integer not null check(source_rows>=0),
        content_sha256 text not null check(content_sha256 ~ '^[a-f0-9]{64}$'),
        disposition text not null check(disposition='ARCHIVED_NOT_REPLAYED'),
        created_at timestamptz not null default now(),
        primary key(source_sha256,table_name)
      );
      alter table qa_recovery.protected_archive_receipts enable row level security;
      alter table qa_recovery.protected_archive_receipts force row level security;
      revoke all on schema qa_recovery from public;
      revoke all on qa_recovery.protected_archive_receipts from public;
      do $qa$
      begin
        if not exists(select 1 from pg_roles where rolname='edusentia_worker_runtime') then
          create role edusentia_worker_runtime nologin;
        end if;
      end $qa$;
      create or replace function qa_recovery.reject_receipt_mutation()
      returns trigger language plpgsql as $qa$
      begin
        raise exception 'Protected recovery archive receipts are append-only'
          using errcode='42501';
      end $qa$;
      create trigger qa_receipt_immutable before update or delete
        on qa_recovery.protected_archive_receipts
        for each row execute function qa_recovery.reject_receipt_mutation();
    """
    with psycopg.connect(url,connect_timeout=10) as conn:
        with conn.transaction():
            cur=conn.cursor()
            cur.execute(schema_sql)
            insert="""insert into qa_recovery.protected_archive_receipts
                (source_sha256,category,table_name,source_rows,content_sha256,disposition)
                values (%s,%s,%s,%s,%s,%s)"""
            class RollbackProbe(Exception):pass
            try:
                with conn.transaction():
                    cur.executemany(insert,rows)
                    cur.execute("select count(*) from qa_recovery.protected_archive_receipts")
                    if cur.fetchone()[0]!=10:raise RecoveryRejected("Rollback probe inventory incomplete")
                    raise RollbackProbe()
            except RollbackProbe:
                pass
            cur.execute("select count(*) from qa_recovery.protected_archive_receipts")
            if cur.fetchone()[0]!=0:
                raise RecoveryRejected("Injected failure left audit receipts despite transaction rollback")
            cur.executemany(insert,rows)
            for mutation in ("update","delete"):
                try:
                    with conn.transaction():
                        if mutation=="update":
                            cur.execute("update qa_recovery.protected_archive_receipts set source_rows=source_rows+1")
                        else:
                            cur.execute("delete from qa_recovery.protected_archive_receipts")
                    raise RecoveryRejected("Append-only audit receipts accepted a forbidden mutation")
                except psycopg.Error as exc:
                    if exc.sqlstate!="42501":
                        raise RecoveryRejected("Expected immutable-table mutation denial") from exc
            cur.execute("""select count(*)::int,sum(source_rows)::int,
               count(distinct table_name)::int,count(distinct source_sha256)::int
               from qa_recovery.protected_archive_receipts""")
            if cur.fetchone()!=(10,2,10,1):
                raise RecoveryRejected("Protected audit archive receipts failed final count/identity")
            cur.execute("""select has_table_privilege('edusentia_worker_runtime',
                'qa_recovery.protected_archive_receipts','SELECT,INSERT,UPDATE,DELETE')""")
            if cur.fetchone()[0] is True:
                raise RecoveryRejected("Worker must never directly access protected audit ledger")
    with psycopg.connect(url,connect_timeout=10) as conn:
        with conn.cursor() as cur:
            cur.execute("""select count(*)::int,sum(source_rows)::int
                from qa_recovery.protected_archive_receipts""")
            persisted=cur.fetchone()
    if persisted!=(10,2):
        raise RecoveryRejected("Protected audit receipt commit not durable")
    return {"status":"QA_LOCAL_POSTGRES_PROTECTED_LEDGER_AND_ROLLBACK_VERIFIED",
            "protected_tables":10,"protected_source_rows":2,"durable_receipts":10,
            "rollback_restored_zero_before_commit":True,"worker_direct_access_denied":True,
            "encrypted_source_archive_sha256":source_archive_sha256,
            "database_scope":"isolated_localhost_postgres17",
            "production_changed":False,"live_tenant_cutover":False}
