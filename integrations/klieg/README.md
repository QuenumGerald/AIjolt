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
