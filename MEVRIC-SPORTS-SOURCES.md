# Expanded verified sports feeds

From the live `feature/publer-mevric` release `9709ea2`, keep MevricNews' sports
mode, exact original headline + URL + #Sports, 15-minute spacing and 90/24h cap.
Add direct CBS Sports (9), Independent Sport (6), Sporting News, Cycling News,
Autosport, Football Espana, Football Italia, and Get French Football News;
plus one BBC broad sports feed and six Guardian sports sections. ESPN/MLB
worked locally but were unavailable from m365; they are not shipped. The
initial 17 feeds remain, giving 45 candidate feeds total.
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

Initial local snapshot succeeded on ESPN and MLB, but m365 direct requests
were blocked: do not use unavailable sources or attempt to circumvent. The
first m365 check yielded 25 verified articles, versus 15 from the original
feeds. The revised set uses alternative direct publisher feeds accessible from
m365. Do not equate a supply snapshot to guaranteed 90 posts daily; continue
refusing duplicates and unverified items. Keep this release staged pending
account-status review; no cadence increase, automated posting or operational
change is authorized by the source check itself.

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
