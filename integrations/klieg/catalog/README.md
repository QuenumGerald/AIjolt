# Editorial research reserve

This snapshot is a research backlog, NOT an automated publication queue.
Generated 2026-12-27 using the official metadata endpoints:

- [World Bank indicators](https://api.worldbank.org/v2/indicator?source=2&format=json&per_page=3000)
- [Eurostat English catalogue](https://ec.europa.eu/eurostat/api/dissemination/catalogue/toc/txt?lang=en)

1765 distinct source/semantic candidates across 11 categories. The metadata
proves that a table/indicator exists, not that a title is an answerable
country ranking; Eurostat tables may be regional, multi-dimensional, or
sparse and must be mapped to an independently tested adapter. The snapshot
has 14 WDI candidates with real common-year coverage checked by the existing
ranking adapter. Two WDI candidates failed the coverage threshold. Zero
snapshot candidates are independently approved for publication. The existing
live queue and provider limits are unaffected.

At 25–30 lists/day this is 58–70 days' worth of *ideas*, not 58–70 days'
worth of verified content. Do not equate catalogue count with ready threads.
The strongest evergreen subjects should be selected first and actual
engagement assessed before raising publication frequency.

## Offline / refresh

```sh
node integrations/klieg/catalog.mjs /tmp/klieg-catalog.json
node integrations/klieg/catalog-validate.mjs /tmp/klieg-catalog.json /tmp/klieg-checked.json
node --test integrations/klieg/catalog.test.mjs
```

Source metadata retrieval is fixed-host and bounded. The validator uses only
existing WDI adapters and at most 20 indicators, up to 4 common-year attempts
each; it never dereferences arbitrary candidate URLs. The snapshot's source
query URL is informational (not permission to issue unbounded data queries).
The query needs exact slice/year filters from an approved adapter. Eurostat
catalogue cells are NOT country observations. WDI definition text is retained
to aid review.

## Integration contract

- `topicKey`: stable source namespace + dataset ID.
- `semanticKey` and `cooldownKey`: stable normalized headline groups, not
  date or top-N permutations. Suppress related ideas for 90 days.
- `pickForValidation(catalog, {history,limit})`: category rotation, excludes
  active cooldowns, creates bounded batches of pending candidates.
- `markCoverageVerified(topic,evidence)`: validates evidence contract
  (fixed source/dataset, common year, units, resolved dimensions, unique
  countries, aggregates excluded, at least 20 observations and 65% eligible
  geography coverage). This still does not make a topic publishable.
- `pickPublishable`: only returns publication-reviewed entries with
  data-hash matching explicit approval, exact source and evidence. Feed
  these through the existing queue registry's independently verified adapter
  and renderer. Never treat this helper alone as permission to publish.
- For WDI, map the candidate's `source.id` to the existing registry
  indicator. For Eurostat, the dataset ID alone is insufficient: explicitly
  choose combined category, age/sex, unit, year, geography and every other
  non-geographic dimension. Multiple tested adapter topics may refer to a
  catalogue dataset; retain a stable adapter topic ID and semantic cooldown.
- Never ask an LLM to supply data or approve a source. The existing bounded
  GPT-6 Luna editorial ordering can rank verified titles only. No model calls
  are needed to create this reserve.

The source catalogue is disproportionately European demographics/jobs; sports,
film/music rankings, consumer prices and passports need additional licensed,
machine-readable providers and verified adapters. Do not fill that gap with
made-up lists from model memory.
