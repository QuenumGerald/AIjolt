# AIjolt Publer migration — tested staging integration

Status: draft-only, **the production services still use Buffer**. No live posting
is enabled here. The three server checkouts have divergent branches; this
feature branch deliberately does not overwrite their live source or databases.
The provider client independently checks the X account ID and handle. API keys
stay in mode-0600 server files, never in Git. Account/workspace IDs are provided
via configuration.

## Read-only checks

Set PUBLER_CHANNEL (nox, mevric or klieg), PUBLER_ACCOUNT_ID,
PUBLER_EXPECTED_USERNAME, PUBLER_WORKSPACE_ID, and PUBLER_KEY_FILE outside Git.
Run `node integrations/publer/check.mjs`.
This queries accounts, post insights and best-times data; no writes.

## Tests

`node --test integrations/publer/publer.test.mjs integrations/klieg/worldbank.test.mjs`

Verified in the live Business trial from gateway (Nox), m365 (Mevric container)
and server2 (Klieg): account identity, individual draft create/read/delete, exact
text and URL, insights, best-times; an image attachment was also verified on
Klieg in a test draft. No public test was posted. The API can match requests
incorrectly across accounts when a batch contains near-identical text; never
send mixed-channel batches. Use one account per request.

## Cutover requirements

- Nox: preserve the job selection, employer diversity and current freshness
  filters. Schedule only still-active offers and do not replay Buffer history.
- Mevric: preserve verification/selection and emergency cadence. Use a short
  schedule or immediate publication only once live support is validated.
- Klieg: retain the existing handle, retire the former deals workflow (do not
  automatically repost old deals) and use original data rankings/visuals.
- Do not use best times for breaking news or expiring jobs. Use it for evergreen
  Klieg posts, once there is enough representative data.
- Keep provider IDs namespaced. An HTTP success or completed async job is not
  proof of public delivery. Reconcile against a provider record plus post link;
  unknown outcomes must be held for inspection, not automatically duplicated.
- Respect per-account quotas and rate limits; do not artificially inflate
  cadence. Track clicks, impressions and genuine engagement when available.
- Keep the old queue/history, inspect pending Buffer posts before changing a
  scheduler, pause conflicting publishing at cutover and preserve rollback.
- Publer's webhooks are not yet enabled in the current UI; use bounded polling.

## All-account deployment health

Run `node integrations/publer/health.mjs /path/to/private-config.json` with
a config containing `workspace`, `keyFile`, and `accounts` (array of
`{channel,id,username}`). It reports verified account mapping and provider
draft/failed/scheduled/published counts, latest post links, available
24-hour publication count, and Klieg competitor sync flags. It is read-only;
an API null total is not treated as zero. Stats are observations, not the
sole quota mechanism: submissions must retain their own rolling cap.
