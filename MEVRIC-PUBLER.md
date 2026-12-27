# MevricNews: controlled Publer cutover

Deployed source recovered from m365 `/opt/mevric`, live commit 6c42058 (two
commits ahead of origin/mevric 74c1a0d); those original patches precede this
feature. The active service currently uses sports mode, 15-minute ordinary
spacing and a maximum 90 attempts per rolling 24h (provider limit 100).
Ordinary news mode remains 30-minute spacing, 50 attempts max. Historical
delivery averaged ~49/day; quality and freshness, not exhausting quotas,
remain the limiting factor. No new source or editorial language introduced.

## Before activating

1. Inspect Buffer pending posts in the **MevricNews** account; do not cancel
   unrelated accounts or replay prior posts. Confirm old pending posts do
   not overlap new submissions. Stop only the Mevric scheduler during cutover.
2. Preserve the current source checkout and SQLite DB/WAL/SHM. Use SQLite's
   consistent backup API with the scheduler stopped; do not overwrite or reset
   the existing DB. Record current branch/commit, Docker image ID, and compose
   config securely. Never commit credentials or runtime files.
3. Fetch this feature branch in a distinct staged checkout on m365. Verify
   the production image, build and run the test suites using Node 22. Use an
   isolated data directory with fake provider responses, no production key.
   Existing scheduler mounts the checkout read-only at /app and data directory
   read-write at /app/data. Build outside the live checkout first.
4. Configure the **same existing** DB/data path and sports mode in deployment.
   Add these environment values through the compose environment:
   - `MEVRIC_PUBLISH_PROVIDER=publer`
   - `PUBLER_ACCOUNT_ID=6b3119f635998a42fe2e60fc`
   - `PUBLER_WORKSPACE_ID=6b31168e35998a42fe2e581d`
   - `PUBLER_EXPECTED_USERNAME=@MevricNews`
   - `PUBLER_KEY_FILE=/run/secrets/publer` (mount existing key securely,
     read-only; ensure process UID can read it, no key in env or code)
   - `MEVRIC_PUBLER_CUTOVER_AT=<actual cutover UTC ISO timestamp>` (not
     older than cutover: prevents posting earlier backlog)
   - `MEVRIC_TOPIC=sports` and `MEVRIC_MEDIA_APPROVED=false`
   - Start with `DRY_RUN=true`. No provider writes during dry-run.
5. Verify the exact account identity, then set `DRY_RUN=false` only with
   explicit activation permission. Keep the existing collection/headline
   verification filters. Publish fresh verified sports titles only to MevricNews.
   One account per request, one post scheduled ~3 minutes ahead so provider
   processing can be verified; original title + source URL + #Sports.
   No automatic replay of old queued/attempted items, or pre-cutover new items.

## Runtime semantics

- A durable claim precedes every create request, including failure or crash.
- Verified new posts have provider ID prefixed `publer:`; the async job ID,
  exact content and actual public link are retained separately. Completed job
  without exact record is **not** success; exact scheduled record is queued.
- Published means provider state + actual @MevricNews status URL. Queue or
  ambiguous claims are reconciled via bounded read-only requests every 2 min.
  Failed, ambiguous, or pre-cutover records are not automatically regenerated.
- Rate-limit 429 holds all Publer calls for at least 2 min, or longer per
  Retry-After. Shared provider quota is 100 requests/2 min. No retry of a
  possibly accepted write. Daily gate counts claimed, queued, published and
  failed records conservatively. All historical statuses and IDs stay intact.
- Text-only approved current mode; original verified link is always preserved.
  Separate media permission must not silently change this mode.
- Check the first **naturally eligible** scheduled article end-to-end before
  claiming live delivery is verified. Don't create artificial public tests.

## Rollback

Stop the new scheduler, keep the same DB and retain its new statuses. Check
Publer scheduled/ambiguous posts and wait for or resolve them before resuming
another publishing provider. Never roll back the database to its pre-cutover
snapshot after possible delivery. If necessary use this feature version with
`MEVRIC_PUBLISH_PROVIDER=buffer` and original credentials (preserves the
updated rolling gate, which understands all new statuses). Do not restart old
unpatched code against new statuses. Ensure only one publisher is active.
