# Torrent data engineering
## Scope
No HTML, CSS, images, page routes or existing feature controls are changed. The live storage adapter remains compatible with existing JSON records; the new PostgreSQL data layer is deliberately **not enabled automatically**. It is a staging-ready migration/ETL layer, not a claim that the live site is already using PostgreSQL as its source of truth.

## Implemented
- Lifecycle and SLA metrics use history timestamps, not last edits. Missing history stays unknown; median and sample sizes are available in the data layer.
- Proportional category/status sampling covers older records rather than just recent appeals; aggregate AI input masks common contact patterns. This is not complete anonymization of free text.
- Atomic Storage object creation avoids code collision overwrite; malformed records are reported as failed rather than silently accepted.
- Admin cache stores appeal records only in memory. CSV prevents whitespace-prefixed formulas and removes structured anonymous IDs.
- Private normalized relational schema, foreign keys, constraints, indexes, lifecycle/department-month views, keyset pagination, optimistic atomic status/history transition and audit log.
- Transactional ETL for an authorized local JSON export; dry run by default. No source objects are modified or deleted. Older/equal timestamp snapshots cannot overwrite newer records.
- Duplicate index uses keyed HMAC token fingerprints, SQLite transactions, bounded retention, monotonic IDs. Default is in-memory; optional persistent disk is configured explicitly.
- Knowledge validation and drift detection. Baseline: both source files have 1,648 records, 484 active unique IDs; 10 active records have differing content; all 484 lack source URLs. Provenance may exist as source file/title/locator. Verify against original documents before assigning URLs or selecting the canonical answer.

## Local validation
```sh
npm run test:unit
npm run audit:data
python -m unittest discover -s tests/data -v
```
The audit exits 1 when active content differs, 2 for invalid/duplicate records. Review differences, correct verified facts in public/kb.json, then explicitly authorize syncing the backend:
```sh
node scripts/kb-quality.mjs --sync-backend
node scripts/build-kb.mjs
npm run audit:data
```
Review the resulting JSONL/lite changes before commit; do not fabricate missing source URLs.

## Staging import
1. Use a separate Supabase/PostgreSQL staging project (not the existing live project). Take an encrypted database backup and a private Storage export; record object counts, restore and reconciliation checks. Never commit real student records or environment secrets.
2. Run migration SQL files 001, 002, 003 in order as database owner. Keep torrent_data off the exposed PostgREST schemas. Run supabase/security_audit.sql.
3. Export authorized appeals JSON to a protected local directory. Install Python dependency with `python -m pip install -r data_pipeline/requirements.txt`.
4. Dry run: `python data_pipeline/import_appeals.py /private/export/appeals`. Correct invalid records offline before applying.
5. Configure staging DATABASE_URL securely; apply: `python data_pipeline/import_appeals.py /private/export/appeals --apply`. Compare count, status distributions, child event counts and attachment paths with original export. Re-running should skip unchanged rows.
6. Exercise pagination and transition_status with a synthetic record: stale expected timestamp must conflict, event insertion failure must roll back status, and deleting a synthetic parent must cascade relational children. Verify audit rows and query plans with EXPLAIN ANALYZE on synthetic/staging data.

## Duplicate index configuration
Default memory mode preserves zero-configuration operation. To persist across a process restart, set BDU_DUPLICATE_DB to a file on an actual persistent server disk and BDU_DUPLICATE_SECRET to a unique server-only secret (at least 32 characters). Keep a single shared disk for workers; ephemeral Render filesystem is not persistent across deploys. Default retention 30 days, max 500 rows. Protect the disk and secret; rotate by discarding the old index with an authorized retention policy. Never expose the fingerprint table.

## Remaining production cutover (do not run automatically)
The legacy application directly accesses a Storage bucket with broad anonymous/authenticated policies and its admin login is client-side. Simply restricting these policies now would break submissions, tracking, admin operations and AI settings. The new schema has no browser grants, but the existing production bucket policies remain unchanged until an authenticated server adapter is ready.

Before activating the relational layer:
- Implement server-side Supabase Auth for admin and per-record authorization. Establish ownership mappings from trusted user_appeals records and a secure verified tracking mechanism for anonymous/named users; never treat a supplied email alone as proof of ownership.
- Move Gemini keys to server secrets and rotate any previously exposed credentials. Keep attachments private; issue signed links only after authorization.
- Implement equivalent server endpoints for create/read/status/edit/history/delete/filter/page/CSV/attachment and tracking. Switch the existing store.js interface under a controlled feature flag with no visual redesign. Do not add permissive fallback after activation.
- Perform end-to-end tests on staging, including unauthorized reads, writes, anonymous tracking, email, AI, multiple simultaneous updates, data reconciliation, migration performance and restore drills.
- During a controlled maintenance window freeze legacy writes, run final ETL, reconcile, switch adapter and remove permissive Storage policies; verify rollback before reopening writes. Database rollback after new writes must reconcile changes first; never blindly restore a stale snapshot.
- Legacy blob deletion and relational deletion must be coordinated by a retryable outbox; attachment cleanup is not transactional across Storage and PostgreSQL. Final deletion and retention policy require the data owner's authorization.
- The old live app is intentionally not switched over solely by merging these code changes. No production database or live deployment was accessed during development.
