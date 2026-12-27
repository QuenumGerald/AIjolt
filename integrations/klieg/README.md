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
