# Academic transcript rollout

The school and teacher history views share one A4 renderer. The PDF uses embedded, renamed Liberation subsets with Unicode text maps. Rebuild with Python, fontTools and the Liberation fonts using scripts/build-transcript-fonts.py. Review font licensing and keep OFL.txt in the distribution. Unsupported characters stop rendering to avoid silently changing names.

The approved PDF determines the crest position beside a centred school heading, gold rules, and term table layout. Unofficial samples replace certification with explicit warnings. The preview year selector limits previews and downloads. Issuance retains the established all-years scope and supersedes the current official version only through the certified RPC. A historical download uses frozen facts and stored asset paths. Preserve referenced school storage objects across signature changes. A QR validates the issuance and database snapshot digest. It is not a digital signature on the PDF bytes.

## Data and deployment

1. Keep production gated until owner approval and independent review. Record the last deployed client and Worker revisions, access grants, tenant migration ledger and function definitions. Confirm backup recovery and retain tenant separation.
2. Test the operational parity installer on an isolated existing school and a newly provisioned school. Migration 0108 requires the certified helper and issuance definitions. It aborts on unknown function markers and does not rewrite prior snapshots. Confirm each tenant received 0108 before enabling issuance. Verify the authoritative year and grading information with each school's academic policy.
3. NULL transcript_term_weights means no approved policy was supplied. A school-authorized administrator of the database can supply positive relative weights in term sequence order per academic year. Use an array of three ones only where equal weighting has been approved. Never seed weights globally. For multiple terms without an approved calculation the PDF displays a pending result. Missing marks are excluded, real zeros remain. For existing snapshots, missing values already recorded as zero cannot be reconstructed.
4. Deploy the reviewed Worker with TRANSCRIPT_VERIFY_LIMIT configured at 30 requests per minute per connecting IP. Without this binding transcript verification returns 503. Confirm the HTTPS verification origin, active school routing and public field allowlist. Verify the signed-in RPC and signature storage policies using separate school, teacher, Principal and administrator sessions.
5. Deploy the matched client bundle, fonts and service worker. Check asset hashes, current production revision, health, authenticated previews and actual Windows, Android and iOS downloads. Print at actual size and scan a real issued code in the approved pilot. Confirm revoked and superseded states. Check fresh and returning installations before expanding to remaining tenants.

## Verification

- Local Node tests cover official issuance, missing signatures, real zeros, corrections, chronology, eight subjects per term with long names, 83-subject overflow, approved weighting and public response privacy. Run node --test tests/official-transcript* tests/public-report* tests/academic-history* on Node 22.13 or newer.
- Synthetic preview PDFs were rendered and inspected for one, two and three terms and two full years. The seven-subject example produces 69.5%, 72.7%, 76.9% and 73.0% annual with equal weighting.
- GitHub Actions school workspace run 51475396455 passed Chromium checks at 390 and 1440 pixels and the disposable PostgreSQL test. The latter installs the certified SQL over synthetic tables with stub identity and permission helpers, runs 0108 twice and tests unauthorized access, corrections, revocation, checksum validation and supersession. The Worker routing test uses simulated tenants. These checks do not establish live school permissions.
- Require current PR checks on the final revision. Frozen commercial jobs compare the main billing source against 32620809. Investigate that separate difference without changing billing or weakening release protections.

## Rollback

Pause issuance on any integrity or routing failure. Restore the prior matched application, service worker and Worker revisions, then clear stale shell caches. If database rollback is necessary restore the recorded tenant function definitions and grants transactionally, reconcile the migration ledger and retain the nullable policy column and all issued snapshots. Never reset sequences, reactivate superseded records or delete issuance history. Recheck school isolation and verification before resuming.

## Grading key

Use the published grading rows first. For reports without a frozen guide, use the existing school resolver for that academic year and class when constructing a new snapshot. Newly issued transcripts retain those rows. Older issuances remain immutable. Never fill in an absent historic guide from live settings on an official download. Numeric grades 1 to 9 use the nine colours extracted from the approved PDF. Letter scales use the same palette ordered by score. The key keeps decimal bounds, uses compact notation for fractional cutoffs and wraps longer schemes between bands.
