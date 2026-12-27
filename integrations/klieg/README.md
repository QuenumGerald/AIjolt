# Klieg Data Brief

Original English rankings, factual comparisons and useful context rather than
reposting another account. The existing Klieg brand/handle remains. First
source: World Bank World Development Indicators, public data with explicit
indicator and year. The generator filters aggregates, refuses inadequate
coverage or duplicate records, uses tied ranks and cites the source.
Check the license and indicator definition; edit and validate before approval.

Generate draft text, evidence JSON and a chart:
```sh
node integrations/klieg/worldbank.mjs SP.POP.TOTL 2024 > /tmp/klieg-ranking.json
node integrations/klieg/card.mjs /tmp/klieg-ranking.json /tmp/klieg-card.svg
ffmpeg -v error -i /tmp/klieg-card.svg -frames:v 1 /tmp/klieg-card.png
```

Other allowlisted indicators: IT.NET.USER.ZS (internet use) and EG.ELC.RNEW.ZS
(renewable electricity share). Choose a year with enough coverage; missing data
does not count as zero. The chart uses actual proportions and preserves the
year, denominator/units and attribution. Do not infer demand from a single
metric or automatically reuse posts. No live publication in this code.

## LLM discovery experiment

`node --env-file=/path/to/private/.env integrations/klieg/llm-research.mjs`

This requests a topic and candidate numbers from the existing GMI Cloud text
model. It does **not** follow AI-proposed URLs automatically or publish the
answer. A source must first be verified and mapped to a reproducible dataset.
The experiment on 27 December 2026: thinking enabled exhausted 850 and then
2200 output tokens with no final text; thinking disabled returned a topic in
205 total tokens. Its numbers and year were not verified (the proposal used
2023; the available World Bank series EN.MAM.THRD.NO ends in 2022). The LLM
identified Indonesia and Madagascar, but its estimated counts and top-five
composition were inaccurate. The validated 2022 dataset and card are built
independently. No LLM-generated numerical values enter the published data.

## Text-first with GPT-6 Luna

Klieg now defaults to GPT-6 Luna via GMI (separate KLIEG_LLM_MODEL override;
no change to other projects' DeepSeek config). Most posts should be text-only
rankings. Image generation remains optional. Luna's 27 Dec trial returned the
hydropower topic in 284 tokens, correctly identifying the five leading
economies for 2023 but misordering them and estimating some values incorrectly.

The verified list uses a second data source, Ember's yearly global electricity
data (CC BY 4.0), not World Bank:
```sh
node integrations/klieg/ember.mjs 2023 > /tmp/klieg-hydro.json
```
Only complete country/economy annual records are used; partial 2025 coverage
is rejected instead of presenting it as a worldwide ranking. Use the actual
verified structured data, not the LLM's estimated list.

## Long lists (default editorial format)

Most Klieg posts should be extended text rankings, normally 15–30 entries.
Use flags from verified ISO2 metadata (fallback globe) and topic emoji, English
title, common year and consecutive ranks; no picture required. Split at row
boundaries with part numbering and "Show more" at the end of
each intermediate post. The final post contains source attribution and link.
Use Publer native follow-up comments (X replies), not disconnected posts.
A top-20 hydropower example was verified in a single draft with three parts.
The full thread is stored in the account's `comments` field, and reread to
verify exact text and order. The publication gate is still closed.

```sh
node integrations/klieg/thread.mjs 2023
```

The continuation label matches X's English UI wording. In an ordinary thread it is plain text, not the native expandable long-post button; the succeeding entries are actual reply posts.

## Publer cutover (Klieg only)

`node queue.mjs STATE_DIR/queue.json` fetches only approved World Bank datasets,
uses each latest common candidate year with >=65% eligible economy coverage,
drops sparse years, excludes aggregates, and builds long English threads from actual
values. Missing data is never imputed. An optional `KLIEG_GMI_KEY_FILE` allows one
bounded GPT-6 Luna editorial ordering request (no reasoning); model output cannot
change a row, source, year, or topic. No API key, production state or private data
belongs in Git. Queue ordering failure falls back to original verified order.
The initial verified queue is deliberately limited: a daily refresh excludes previously scheduled indicators (90 days); publication must pause upon exhaustion rather than recycle the same indicators or fabricate new data. Expanding the editorial catalog requires adding approved, tested sources.

`node schedule.mjs STATE_DIR preview` performs no Publer operation. Live mode
requires both `KLIEG_LIVE=approved-publer-klieg` and `KLIEG_PUBLER_KEY_FILE`.
It reserves state before submitting a single X thread, verifies provider job and
post details and stops on ambiguity. A queued post is not a published post.
No new attempts are allowed until an ambiguous reservation is manually reconciled
against the exact provider post and comments. Never delete or replay the old deals
ledger. Each tweet counts; conservative rolling budgets default to 60 tweets and 9 threads (\`KLIEG_DAILY_MAX\` can override to at most 100 tweets),
including provider recent activity. Shared API throughput is kept low by running
just one native thread per timer invocation. Repeating an indicator within 90 days
is prohibited. Unknown/incomplete provider history blocks scheduling.

Server2 staging (root approval required before write or activation):
```sh
# checkout feature/publer-klieg into a NEW release, not /opt/klieg
cd /opt/klieg-data-release
node --test integrations/klieg/*.test.mjs integrations/publer/*.test.mjs
install -d -o klieg -g klieg -m 0700 /var/lib/klieg-data
sudo -u klieg node integrations/klieg/queue.mjs /var/lib/klieg-data/queue.json
sudo -u klieg node integrations/klieg/schedule.mjs /var/lib/klieg-data preview
# Prepare read-only secret file accessible ONLY to service user.
# Install units from integrations/klieg/systemd; edit release/secret paths as needed.
# Preserve old deals service state and timer configuration before cutover.
systemctl stop klieg-deals.timer
systemctl disable klieg-deals.timer
systemctl stop klieg-deals.service
systemctl daemon-reload
systemctl enable --now klieg-data-refresh.timer klieg-data.timer
```
Rollback: stop and disable `klieg-data.timer`, stop `klieg-data.service`, verify
provider scheduled threads and reconcile the new ledger before any further edits.
Do **not** automatically re-enable old deals publication; this would resume retired
content. Restore its timer only after explicit approval and history reconciliation.
Existing source checkout and deals ledger remain unmodified. Keep new state, including
reservations, across deploys. Never clear a lock until confirming no scheduler runs.

## Expanded verified source catalog (feature/klieg-source-expansion)
The queue supports three further primary sources via allowlisted adapters:
- Eurostat JSON-stat API, EU27 scope: consumer price level indices by category,
  annual net pay in PPS/€ for one specified modeled household, weekly usual
  full-time work, commercial accommodation nights, passenger transport and
  internet practices. Price indices are not retail prices or salaries after rent;
  PPS is a standardized purchasing-power unit, not cash. Each exact query is
  linked, and unavailable or low-quality rows fail coverage checks.
- US Census Bureau vintage 2026 state population estimates, exact machine-readable
  CSV; only 50 states, no regions, territories or DC.
- NASA Exoplanet Archive PSCompPars, exact TAP query with year cutoff. Distances
  convert parsecs to approximate light-years, orbital periods convert days to
  hours. The catalog contains measured/calculated values from research literature;
  names and data are reproduced only as factual ranking values.

Daily scheduling defaults to 96 individual tweets (root + replies) per rolling
24h, up to 32 lists, one per invocation, 45 minutes after the previous run stops.
The hard cap cannot exceed 100. Provider-confirmed ID and count are reconciled
against local reservations so a known thread is counted once; any remaining
unmatched local tweets still count. Schedule stops on missing capacity/evidence,
does not manufacture new subjects, and never resets an ambiguous reservation.
One bounded Luna call per refresh orders verified topics; source rows and
numbers remain deterministic. Topic diversity interleaves subject families.
The catalog is finite; candidate ideas are not publishable until an allowlisted
adapter has actually verified coverage, definitions and fact values. Thousands
of sustainable topics require expanding source adapters and editorial catalog
rather than lowering verification thresholds or repeating old topics.

**Deployment:** use a new versioned release directory; do not overwrite running
files or existing ledger. Run all tests, regenerate queue with ledger excluded
topics, preview with no publishing, then point existing unit WorkingDirectory
to new release during an approved cutover. Save the old unit and code; preserve
state and secrets. Stop both new timers during switch, then restart timers; only
the root-approved live service may schedule. Never replay previously queued
posts. Reverting the release requires keeping the latest ledger and revalidating
the new queue for compatibility with the chosen code version.
