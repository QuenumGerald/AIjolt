# Nox employer sourcing

Nox reads direct public employer ATS postings, rather than a job aggregator
or LLM-generated company/job claims. This supplement uses the existing
Greenhouse, Lever and Ashby collectors. It retains configured sources and
deduplicates ATS board identifiers.

`nox-employer-validation-2026-12-27.json` records public HTTP results and
role/country/location counts for the net new employers excluding current
production configuration and prior default registry. Candidates without
eligible results, dead boards, overlapping company names, and the large
defense-oriented employment boards were not activated. Counts are potential
active roles, **not** guaranteed publishable fresh offers: the live selector
additionally requires fresh first/last-seen dates, at most 14-day-old known
posting timestamps, exact job URL/title deduplication, and company rotation.
Greenhouse dates indicate last update, not necessarily publication.

## Repeatable source expansion and health

Maintain a list of public employer career pages with verified company names,
from public company websites or manual editorial discovery:

```json
[
  { "company": "Example employer", "url": "https://example.com/careers" }
]
```

Discover embedded official ATS links (direct board URLs also accepted), then
check the candidates without changing service config, writing to a database,
or calling any publication API:

```sh
npm run boards:discover -- /path/to/careers.json > /tmp/ats-candidates.json
npm run boards:validate -- --candidates /tmp/ats-candidates.json > /tmp/ats-candidate-health.json
npm run boards:validate > /tmp/ats-active-health.json
```

Use the latter command daily in a separate read-only process. Reports flag
missing/unavailable, empty, no-eligible, active-eligible boards; review
multiple failed checks before removing a source (temporary HTTP errors are
not proof that an employer stopped recruiting). It checks public APIs with
a one-second global spacing, no automatic retries, and pauses on HTTP 429.
Do not install discovered candidates until employer identity and URLs have
been checked; add accepted entries to the verified registry and re-run tests.
This prevents lookalike domains, fabricated employer claims, and unsupported
ATS from becoming automatically approved.

Some company careers pages construct listings in client-side JavaScript and
won't expose ATS links in plain HTML. Workday, SmartRecruiters, Workable,
Recruitee and other ATS are not integrated by this change; they require
separate verified collectors, location normalization, monitoring and tests.
No finite registry covers all employers globally. Never increase publication
volume or change the publishing provider solely because collection yields
more jobs.
