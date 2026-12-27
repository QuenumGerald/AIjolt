# Expanded verified sports feeds

From the live `feature/publer-mevric` release `9709ea2`, keep MevricNews' sports
mode, exact original headline + URL + #Sports, 15-minute spacing and 90/24h cap.
Add independent ESPN (14 feeds), CBS Sports (9), Independent Sport (6), and MLB
(1). Existing BBC, Guardian, Sky, and Motorsport feeds remain unchanged (17).
Restrict each source to its own known sports article paths. Keep the existing
12h freshness and original cutover timestamp. No syndicated Yahoo links,
bookmaking/prediction sections, fantasy advice, odds, watching instructions,
commercial picks, or expired content. No rewritten headlines, media, or
additional account. Collection is bounded to six concurrent sports RSS fetches.
The existing semantic/exact-headline deduplication remains in force.

The read-only `MEVRIC_TOPIC=sports node scripts/mevric-source-check.mjs` verifies
actual current RSS + HTML headlines + original URL and character limits, with no
DB writes or publication. Counts are snapshots of potential supply; some may
already be in the production history or predate cutover.

2026-12-27 15:43 UTC local snapshot (before deployment): 47/47 feed requests
successful, 110 distinct URLs within 12h, 101 pass editorial and text length,
76 pass direct article headline verification. Existing publishers contribute 15;
new publishers 61 (ESPN 46, CBS Sports 2, Independent Sport 8, MLB 5), of which 19
published within the previous hour. Do not equate this snapshot to guaranteed
90 posts daily; continue refusing duplicates and unverified items. New RSS
sources permit filling more of the existing 90/day cap if genuinely available.

Deployment: build and test in the same live image with network disabled for
unit tests, then run `scripts/mevric-source-check.mjs` with read-only network
access; do not supply Publer credentials to the check. Install only the built
`dist` into a separate release path, swap the existing Mevric compose overlay
`/app/dist` bind mount using a controlled stop/start, retain original data
bind, key file, account identity, cutover timestamp, sports mode, and pacing.
No database reset or replay. To rollback, stop only Mevric, restore the prior
known-good `9709ea2` dist mount and restart the same compose service. Because
both releases use the same schema and statuses, preserve the current DB and
settle any accepted/ambiguous records before changes to the publishing provider.
