#!/usr/bin/env python3
"""Synthetic-only Edusentia encrypted ZIP verifier and isolated local candidate stage.

NO Neon SQL, NO Cloudflare Worker, NO live R2 object and NO tenant cutover.
This is the bounded-memory archive stage of a still-unreleased recovery engine.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import stat
import tempfile
import urllib.parse
import zipfile
from pathlib import Path

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

CHUNK = 1024 * 1024
MAGIC = b"NISB2"
MAX_ARCHIVE = 525_000_000
MAX_DATABASE = 100 * 1024 * 1024
MAX_MANIFEST = 4 * 1024 * 1024
MAX_OBJECTS = 5000
SOURCE_BUCKETS = (
    "student-photos", "staff-photos", "school-branding", "report-pdfs",
    "headteacher-signatures", "report-card-templates", "certificate-pdfs", "certificate-templates",
)
RESTORE_TABLES = (
    "profiles", "teachers", "headteachers", "academic_years", "terms", "classes", "school_settings",
    "id_card_settings", "id_card_deletion_tombstones", "subjects", "class_subjects", "class_timetable_entries", "school_prospectuses",
    "school_prospectus_sections", "school_prospectus_items", "school_prospectus_revisions", "user_class_access", "students",
    "student_guardians", "guardian_links", "enrollments", "student_id_cards", "id_card_events", "staff_id_cards",
    "staff_id_card_events", "class_attendance_registers", "student_attendance_entries", "grading_scales", "assessment_schemes",
    "assessment_components", "student_reports", "subject_scores", "subject_results", "assessment_score_entries",
    "emergency_academic_delegations", "emergency_academic_delegation_events", "academic_period_controls",
    "report_correction_requests", "report_correction_events", "student_lifecycle_events", "transcript_issuances",
    "certificate_templates", "teacher_award_categories", "certificate_batches", "certificates", "certificate_events",
    "report_workflow_events", "report_revisions", "report_publications", "report_card_templates", "notifications",
    "notification_outbox", "import_batches", "import_errors",
)
AUDIT_AND_PRIVACY_TABLES = (
    "data_retention_policies", "privacy_requests", "security_events", "security_verification_runs",
    "recovery_test_runs", "audit_log", "audit_log_archives", "audit_log_archive_entries",
    "client_error_events", "system_maintenance_log",
)
BACKUP_TABLES = RESTORE_TABLES + AUDIT_AND_PRIVACY_TABLES
assert len(RESTORE_TABLES) == 54 and len(BACKUP_TABLES) == 64

# These ten tables are encrypted in the source archive but must never be
# silently replayed as ordinary school data. Their record counts and SHA-256
# fingerprints travel as privacy-preserving QA-only reconciliation evidence.
PROTECTED_RECOVERY_CATEGORIES = {
    "privacy_retention_review_required": (
        "data_retention_policies", "privacy_requests",
    ),
    "security_audit_immutable_archive": (
        "security_events", "security_verification_runs", "recovery_test_runs",
        "audit_log", "audit_log_archives", "audit_log_archive_entries",
    ),
    "diagnostics_retention_review_required": (
        "client_error_events", "system_maintenance_log",
    ),
}
assert set(sum((list(v) for v in PROTECTED_RECOVERY_CATEGORIES.values()), [])) == set(AUDIT_AND_PRIVACY_TABLES)


def protected_evidence_inventory(tables: dict) -> dict:
    """Record count and content digest only; never publish the sensitive rows."""
    inventory = {}
    for category, names in PROTECTED_RECOVERY_CATEGORIES.items():
        inventory[category] = {}
        for name in names:
            rows = tables.get(name)
            require(isinstance(rows, list), "protected table inventory missing: " + name)
            canonical = json.dumps(rows, sort_keys=True, ensure_ascii=False,
                                   separators=(",", ":")).encode("utf8")
            inventory[category][name] = {
                "rows": len(rows),
                "sha256": hashlib.sha256(canonical).hexdigest(),
                "disposition": "ARCHIVED_NOT_REPLAYED",
            }
    return inventory


class RecoveryRejected(ValueError):
    """Invalid or unsafe recovery candidate. No live state may change."""


def require(condition: bool, message: str) -> None:
    if not condition:
        raise RecoveryRejected(message)


def safe_parts(value: str) -> tuple[str, ...]:
    require(isinstance(value, str) and bool(value) and len(value) <= 1024, "invalid object path")
    require(not value.startswith(("/", "\\")) and "\\" not in value and "\x00" not in value,
            "unsafe object path")
    parts = tuple(value.split("/"))
    require(all(p not in ("", ".", "..") for p in parts), "noncanonical object path")
    return parts


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(CHUNK):
            digest.update(chunk)
    return digest.hexdigest()


def load_key(path: Path) -> bytes:
    require(path.is_file() and not path.is_symlink(), "missing or linked QA-only key file")
    # Avoid command-line key material or use of production secret binding names.
    key = path.read_bytes()
    require(len(key) == 32, "QA key must be exactly 32 derived bytes")
    return key


def decrypt_entry(zf: zipfile.ZipFile, name: str, key: bytes, target: Path,
                  *, max_plain_bytes: int) -> tuple[int, str]:
    """Decrypts authenticated NISB2 AES-GCM entry in CHUNK memory.

    Caller stages output in a temporary directory and must never publish it
    before finalize_with_tag succeeds and the expected digest is checked.
    """
    require(max_plain_bytes > 0, "invalid decrypted size cap")
    sha = hashlib.sha256()
    total = 0
    with zf.open(name) as src, target.open("xb") as dst:
        header = src.read(17)
        require(len(header) == 17 and header[:5] == MAGIC, "invalid NISB2 envelope")
        decryptor = Cipher(algorithms.AES(key), modes.GCM(header[5:17])).decryptor()
        tail = b""
        while True:
            chunk = src.read(CHUNK)
            if not chunk:
                break
            data = tail + chunk
            if len(data) <= 16:
                tail = data
                continue
            body, tail = data[:-16], data[-16:]
            clear = decryptor.update(body)
            total += len(clear)
            require(total <= max_plain_bytes, "decrypted size cap exceeded")
            sha.update(clear)
            dst.write(clear)
        require(len(tail) == 16, "missing AES-GCM authentication tag")
        last = decryptor.finalize_with_tag(tail)
        total += len(last)
        require(total <= max_plain_bytes, "decrypted size cap exceeded")
        sha.update(last)
        dst.write(last)
    return total, sha.hexdigest()


def inspect_zip(zf: zipfile.ZipFile) -> set[str]:
    entries = zf.infolist()
    require(2 <= len(entries) <= MAX_OBJECTS + 4, "unsafe ZIP file count")
    names: set[str] = set()
    total = 0
    for entry in entries:
        safe_parts(entry.filename)
        require(not entry.is_dir(), "unexpected directory entry")
        require(entry.filename not in names, "duplicate ZIP entry")
        require(entry.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED), "unsupported ZIP compression")
        require(not entry.flag_bits & 1, "ZIP-level encryption is not supported")
        kind = (entry.external_attr >> 16) & 0o170000
        require(kind in (0, stat.S_IFREG), "symlink or nonregular ZIP entry")
        total += entry.file_size
        require(total <= MAX_ARCHIVE, "oversized ZIP payload")
        names.add(entry.filename)
    require({"manifest.json.nisb", "database/database.json.gz.nisb"} <= names,
            "manifest or database ZIP entry missing")
    return names


def extract_metadata(zf: zipfile.ZipFile, key: bytes, work: Path,
                     expected_school_code: str) -> tuple[dict, dict]:
    path = work / "manifest.json"
    size, _ = decrypt_entry(zf, "manifest.json.nisb", key, path, max_plain_bytes=MAX_MANIFEST)
    require(size <= MAX_MANIFEST, "manifest too large")
    manifest = json.loads(path.read_text(encoding="utf8"))
    require(isinstance(manifest, dict) and manifest.get("format_version") == 2, "wrong backup version")
    version = str(manifest.get("schema_version", ""))
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version) is not None and
            tuple(map(int, version.split("."))) <= (7, 4, 0), "unsupported schema version")
    enc = manifest.get("encryption") or {}
    require(enc.get("algorithm") == "AES-256-GCM" and
            enc.get("key_hint") == hashlib.sha256(key).hexdigest()[:16], "encryption identity mismatch")
    backup_key = manifest.get("backup_key")
    require(isinstance(backup_key, str) and 4 <= len(backup_key) <= 100 and
            re.fullmatch(r"[a-zA-Z0-9_-]+", backup_key) is not None, "bad backup key")
    db = manifest.get("database") or {}
    require(db.get("path") == f"full/{backup_key}/database/database.json.gz.nisb",
            "database backup path is not canonical")
    require(re.fullmatch(r"[a-f0-9]{64}", str(db.get("checksum", ""))) is not None,
            "invalid database checksum")
    db_path = work / "database.json.gz"
    encrypted_size = zf.getinfo("database/database.json.gz.nisb").file_size
    require(encrypted_size == db.get("encrypted_size"), "database encrypted byte mismatch")
    decrypt_entry(zf, "database/database.json.gz.nisb", key, db_path,
                  max_plain_bytes=MAX_DATABASE)
    import gzip
    database_path = work / "database.json"
    digest = hashlib.sha256()
    unpacked = 0
    with gzip.open(db_path, "rb") as src, database_path.open("xb") as dst:
        while part := src.read(CHUNK):
            unpacked += len(part)
            require(unpacked <= MAX_DATABASE, "database expansion exceeds size limit")
            digest.update(part)
            dst.write(part)
    require(digest.hexdigest() == db["checksum"], "database SHA-256 mismatch")
    payload = json.loads(database_path.read_text(encoding="utf8"))
    require(payload.get("metadata", {}).get("backup_key") == backup_key,
            "database identity does not match manifest")
    tables = payload.get("tables", {})
    require(isinstance(tables, dict) and all(isinstance(tables.get(t), list) for t in BACKUP_TABLES),
            "incomplete 64-table full-backup snapshot")
    require(tables.get("students") == [], "not an empty synthetic QA student dataset")
    users = payload.get("auth_users")
    require(isinstance(users, list) and all(re.fullmatch(r"[^@]+@example\.(test|invalid)",
             str(u.get("email", "")), re.I) for u in users), "non-synthetic user identity")
    settings = tables.get("school_settings") or []
    require(len(settings) == 1 and settings[0].get("tenant_code") == expected_school_code and
            str(settings[0].get("school_name", "")).startswith("QA "),
            "archive school not the approved synthetic QA tenant")
    require(set((db.get("row_counts") or {}).keys()) == set(BACKUP_TABLES) | {"auth_users"},
            "missing required 64-table + auth inventory")
    require(manifest.get("auth_users", {}).get("count") == len(users) and
            manifest.get("auth_users", {}).get("password_hashes_included") is False,
            "invalid auth identity inventory")
    for name, count in (db.get("row_counts") or {}).items():
        rows = users if name == "auth_users" else tables.get(name)
        require(isinstance(rows, list) and len(rows) == count, "database table count mismatch: " + name)
    require((db.get("row_counts") or {}).get("auth_users") == len(users), "missing auth inventory")
    return manifest, payload


def verify_and_stage(archive: Path, derived_key: bytes, candidate_root: Path,
                     *, expected_school_code="SCH-000000", fail_after_objects: int | None = None) -> dict:
    require(archive.is_file() and not archive.is_symlink(), "ZIP archive must be a local regular file")
    require(archive.stat().st_size <= MAX_ARCHIVE and archive.stat().st_size > 0,
            "ZIP archive size out of bounds")
    require(expected_school_code == "SCH-000000",
            "only schema-valid synthetic QA school codes allowed")
    require(not candidate_root.exists(), "candidate namespace must not already exist")
    require(candidate_root.parent.is_dir(), "candidate parent directory is not provisioned")
    require(not candidate_root.parent.is_symlink(), "candidate parent must not be a symlink")
    with tempfile.TemporaryDirectory(prefix="edusentia-qa-restore-") as temporary:
        work = Path(temporary)
        with zipfile.ZipFile(archive) as zf:
            names = inspect_zip(zf)
            manifest, payload = extract_metadata(zf, derived_key, work, expected_school_code)
            objects = (manifest.get("storage") or {}).get("objects")
            counts = (manifest.get("storage") or {}).get("object_counts") or {}
            require(isinstance(objects, list) and 0 <= len(objects) <= MAX_OBJECTS,
                    "invalid manifest object count")
            seen: set[tuple[str, str]] = set()
            expected_entries = {"manifest.json.nisb", "database/database.json.gz.nisb"}
            for item in objects:
                bucket, name = item.get("source_bucket"), item.get("source_path")
                require(bucket in SOURCE_BUCKETS and isinstance(name, str), "unapproved object bucket/path")
                parts = safe_parts(name)
                relative = "storage/" + bucket + "/" + "/".join(
                    urllib.parse.quote(p, safe="-_.!~*'()") for p in parts) + ".nisb"
                require(item.get("backup_path") == f"full/{manifest['backup_key']}/{relative}",
                        "noncanonical archive object reference")
                require(relative in names and (bucket, name) not in seen,
                        "duplicate or missing storage inventory entry")
                seen.add((bucket, name))
                require(isinstance(item.get("original_size"), int) and
                        isinstance(item.get("encrypted_size"), int) and
                        item["original_size"] >= 0 and
                        item["encrypted_size"] == item["original_size"] + 33 and
                        item["encrypted_size"] == zf.getinfo(relative).file_size and
                        re.fullmatch(r"[a-f0-9]{64}", str(item.get("checksum", ""))) is not None,
                        "invalid encrypted storage inventory")
                expected_entries.add(relative)
            require(names - {"index.json", "RESTORE_README.txt"} == expected_entries,
                    "untracked or missing ZIP contents")
            require(sum(item["original_size"] for item in objects) == manifest["storage"].get("total_bytes"),
                    "storage total-byte mismatch")
            require(isinstance(counts, dict) and set(counts) == set(SOURCE_BUCKETS) and
                    all(sum(o["source_bucket"] == bucket for o in objects) == counts[bucket]
                        for bucket in SOURCE_BUCKETS), "storage bucket inventory mismatch")
            # All source and database identities are validated before the candidate
            # namespace is created. Nothing under any active tenant path is touched.
            candidate_root.mkdir(mode=0o700)
            try:
                copied = 0
                total_bytes = 0
                for item in objects:
                    bucket = item["source_bucket"]
                    name = item["source_path"]
                    relative = item["backup_path"].split("/", 2)[2]
                    output = candidate_root / bucket / Path(*safe_parts(name))
                    output.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
                    size, sha = decrypt_entry(zf, relative, derived_key, output,
                                              max_plain_bytes=max(1, item["original_size"]))
                    require(size == item["original_size"] and sha == item["checksum"],
                            "recovered protected object failed integrity validation")
                    copied += 1
                    total_bytes += size
                    if fail_after_objects is not None and copied == fail_after_objects:
                        raise RecoveryRejected("injected mid-recovery object failure")
                shutil.copyfile(work / "database.json", candidate_root / "QA_DATABASE.json")
                protected_inventory = protected_evidence_inventory(payload["tables"])
                # Bind every recovered object to the authenticated archive manifest.
                # The R2 transport must re-check this ledger immediately before upload;
                # matching a modified object against itself on R2 is not restore proof.
                object_integrity_inventory = sorted(({
                    "key": item["source_bucket"] + "/" + item["source_path"],
                    "bytes": item["original_size"], "sha256": item["checksum"]
                } for item in objects), key=lambda item: item["key"])
                evidence = {"status": "ISOLATED_QA_CANDIDATE_VERIFIED", "tables": len(RESTORE_TABLES),
                            "source_archive_sha256": sha256_file(archive),
                            "source_archive_bytes": archive.stat().st_size,
                            "object_integrity_inventory": object_integrity_inventory,
                            "protected_evidence_inventory": protected_inventory,
                            "protected_evidence_rows": sum(len(payload["tables"][name])
                                for name in AUDIT_AND_PRIVACY_TABLES),
                            "backed_up_tables_checked": len(BACKUP_TABLES),
                            "audit_and_privacy_tables_preserved_in_qa_snapshot": len(AUDIT_AND_PRIVACY_TABLES),
                            "objects": copied, "plaintext_bytes": total_bytes,
                            "encrypted_bytes": sum(o["encrypted_size"] for o in objects),
                            "synthetic_school_code": expected_school_code,
                            "candidate_root": str(candidate_root),
                            "qa_database_sha256": sha256_file(work / "database.json"),
                            "qa_manifest_sha256": sha256_file(work / "manifest.json"),
                            "database_imported": False,
                            "real_r2_uploaded": False, "cutover_authorized": False}
                (candidate_root / "QA_RECOVERY_EVIDENCE.json").write_text(json.dumps(evidence), encoding="utf8")
                return evidence
            except BaseException:
                shutil.rmtree(candidate_root, ignore_errors=True)
                raise


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True, type=Path)
    parser.add_argument("--derived-key-file", required=True, type=Path)
    parser.add_argument("--candidate-root", required=True, type=Path)
    parser.add_argument("--synthetic-school-code", default="SCH-000000")
    parser.add_argument("--inject-failure-after-objects", type=int)
    args = parser.parse_args()
    evidence = verify_and_stage(args.archive, load_key(args.derived_key_file), args.candidate_root,
                                expected_school_code=args.synthetic_school_code,
                                fail_after_objects=args.inject_failure_after_objects)
    print(json.dumps(evidence, sort_keys=True))


if __name__ == "__main__":
    main()
