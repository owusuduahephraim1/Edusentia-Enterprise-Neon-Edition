# Scoped academic release, 30 December 2026

The approved targets are Nipe International School and the empty tenant template. The two other existing databases remain on their previous versions. Do not run the global installer to extend this rollout. Each additional existing school needs its own verified recovery point and authorisation.

The migration source and isolated lifecycle suite are pinned to c4c1a2542ccac77c2484010795641079b17313ba (Actions run 52617012341). In database/reference-compat the scoped order is 0053a, 0094, 0129 and 0130. Existing operational functions are retained. The template must be closed to connections immediately after migration. The pre-release recovery snapshot and encrypted school backup are time limited. Check expiry before recovery.

Both transactions verified the four version records, the profile trigger and unchanged student, report, result and SBA wrapper fingerprints. The template contained zero tenants. The shared application checks the database capability at bootstrap and again in academic routes. No CASS activation or payment setting change is included.

Worker deployment uses the separate protected release in PR 476. Preserve the serving payment revision, bindings and authenticated routes. Failed promotion probes trigger restoration of the previous Worker. For a later rollback, restore the previous portal first, then the verified preceding Worker version. Keep academic history intact. Rehearse any database recovery on an isolated branch and reconcile subsequent writes before any cutover. Never replace the shared production branch with a school backup.
