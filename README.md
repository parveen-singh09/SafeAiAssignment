# Service usage — morning dashboard

An ops lead has 30 days of usage for 8 services and ten minutes each morning.
This is the page they open first: a few numbers that say whether anything needs
attention today, and a table they can filter.

## Run it

Needs Node 18+ (uses the built-in test runner and `node:http`). No dependencies,
no install step.

```bash
node server.js
```

Then open <http://localhost:3000>.

Run the tests:

```bash
node --test
```

## What it shows

- **Four KPIs**: total requests, overall error rate, total cost, and how many
  services are degrading — the last one is the "do I need to do anything?" number.
- **A banner** that names any service getting worse over the month, so it's the
  first thing you see.
- **A per-service table** (sortable, filterable by service) with requests, error
  rate, latest p95 latency, error trend, and cost.
- **Date-range filter** (from/to) and a data-handling note at the bottom.

In this dataset `search` is the story: errors climb from ~2k/day to ~10k/day and
p95 latency from ~225ms to ~1,400ms over the month. The dashboard flags it on its
own.

## API

One endpoint:

```
GET /api/summary?service=<name>&from=<YYYY-MM-DD>&to=<YYYY-MM-DD>
```

Returns totals, per-service rollups with a `degrading` flag, and a `data_quality`
block describing what was cleaned.

## The rough edges in the data

The brief said the data has a few rough edges; handle what you notice and say what
you did. All cleaning lives in [`data.js`](data.js) (`cleanRows`), kept separate
from the server so it's testable. What I found and did:

| Edge | Example | What I did |
|---|---|---|
| Exact duplicate row | payments-api, 2026-10-12 appears twice | Drop on a (date, service, region, volume) key |
| Mis-cased service | `"Payments-API"` vs `payments-api` | Lowercase the name so they merge |
| Negative cost | `cost_usd: -130.28` (search, 10-09) | Treat as missing (null), so it can't poison the cost total |
| Missing p95 | `p95_ms: null` (two rows) | Keep as null — never coerce to 0, which would fake a fast day |
| Rows out of date order | 10-26 before 10-25 | Sort by date on load |

I did **not** try to catch everything — e.g. the `"Payments-API"` row on 10-19
has web-gateway-sized traffic (588k) and is probably a mislabeled web-gateway row,
but correcting a value by guessing its true identity felt riskier than leaving it,
so I only fixed its casing. The dashboard reports counts of what it touched rather
than hiding it.

## Tests

[`data.test.js`](data.test.js) covers the data handling — duplicates, casing,
negative cost, null p95, bad-row drops, sorting, and the degradation flag. That's
where the real logic is, so that's what's tested.

## One thing I'd change with more time

The degradation flag compares the first half of the period against the second
half. That's simple and catches `search`, but it's blind to a service that broke
only in the last three days (too few bad days to move the half-vs-half average). A
short trailing-window check (last 3 days vs the prior baseline) would catch recent
regressions an ops lead cares about most.

## Built with

Plain Node (`node:http`) and a single static HTML page — no framework and no build
step, so "one command to run it" is literally true. An AI coding agent was used to
scaffold and iterate; I reviewed and can explain every part.
