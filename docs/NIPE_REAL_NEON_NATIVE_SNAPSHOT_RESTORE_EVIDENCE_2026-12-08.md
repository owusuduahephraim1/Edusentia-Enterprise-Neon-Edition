# Nipe real Neon-native snapshot restoration: limited verification

**Date:** 2026-12-08
**Status:** NEON_NATIVE_SNAPSHOT_SCHEMA_CHECK_PASSED, FULL_SCHOOL_RECOVERY_NOT_CERTIFIED.

This is **not a NIPG01 archive restore**, **not a NISB2 ZIP restore**, and **not** proof of any Cloudflare R2 file recovery. The real encrypted archive restore acceptance gate remains blocked.

## Actual provider operations

- Source project: `calm-grass-25059501`.
- Actual Nipe production source branch: `br-billowing-sun-b5jctvmk`.
- Neon-native production snapshot created: `snap-ancient-wind-b52sbnko`, timestamp approximately 2026-12-08T21:28Z.
- New isolated branch physically restored **from this provider snapshot**: `br-crimson-union-b529rzcw`, name `nipe-native-snapshot-restore-validation-20261208`.
- `restore_snapshot` was invoked with `finalize:false`; production branch was never replaced.
- Temporary branch expires 2026-12-11T00:00:00Z. Its compute was capped at 0.25 CU with idle suspension after 60 seconds to limit cost. After the read-only verification, the temporary branch compute endpoint was explicitly **disabled**, preventing further database connections unless separately reenabled.
- Source and restored branch were independently queried read-only on the Nipe database for PostgreSQL catalog counts. Both returned the same **274** physical tables across **nine** schemas.

| Schema | Production | Restored provider snapshot |
| --- | ---: | ---: |
| academics | 40 | 40 |
| app | 17 | 17 |
| audit | 2 | 2 |
| authn | 6 | 6 |
| documents | 16 | 16 |
| finance | 21 | 21 |
| public | 142 | 142 |
| services | 29 | 29 |
| storage | 1 | 1 |
| **Total** | **274** | **274** |

**Limitations:** Application row-count checks were refused by database table permissions and were not bypassed. R2 objects were not copied, opened or checksum-tested in the recovery-only Cloudflare bucket. Application role, sessions/challenges, and user-workflow tests were not completed. Native provider snapshot restoration does not test the downloadable `NISB2` file or streaming `NIPG01` encryption/decryption/pg_restore pathway.

**Certification:** `real_restore_e2e_passed=false`, `full_school_recovery_certified=false`. Continue to prevent the administrator's Test Restore Safely control from running a falsely certified action; do not merge/deploy the incomplete executor or invoke the existing destructive live Restore backup button.
