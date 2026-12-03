'use strict';

// All the "turn imperfect data into something decidable" logic lives here,
// separate from the server so it can be tested on its own.

const DEGRADE_ERR_RATE_INCREASE = 0.5; // 2nd half error-rate >50% worse than 1st half => flag
const DEGRADE_P95_INCREASE = 0.25; // or latency 2nd half >25% worse

function sum(nums) {
  return nums.reduce((a, b) => a + b, 0);
}

function avg(nums) {
  return nums.length ? sum(nums) / nums.length : null;
}

function errorRate(rows) {
  const req = sum(rows.map((r) => r.requests));
  return req ? sum(rows.map((r) => r.errors)) / req : 0;
}

/**
 * Clean the raw rows. Returns { rows, notes } where notes explains what we
 * touched, so the dashboard can be honest about the data it's showing.
 */
function cleanRows(raw) {
  const notes = {
    total_in: raw.length,
    duplicates_dropped: 0,
    casing_fixed: 0,
    negative_cost_nulled: 0,
    null_p95: 0,
    bad_rows_dropped: 0,
  };
  const seen = new Set();
  const rows = [];

  for (const r of raw) {
    // A row we can't key on is unusable; drop it rather than guess.
    if (!r || typeof r.service !== 'string' || typeof r.date !== 'string') {
      notes.bad_rows_dropped++;
      continue;
    }

    const rawService = r.service.trim();
    const service = rawService.toLowerCase();
    if (service !== rawService) notes.casing_fixed++;

    // Exact-duplicate guard (same day, service, region, volume).
    const key = `${r.date}|${service}|${r.region}|${r.requests}|${r.errors}`;
    if (seen.has(key)) {
      notes.duplicates_dropped++;
      continue;
    }
    seen.add(key);

    // Negative cost is impossible; treat as missing so it can't poison a sum.
    let cost = r.cost_usd;
    if (typeof cost !== 'number' || cost < 0) {
      notes.negative_cost_nulled++;
      cost = null;
    }

    // Missing latency: keep null, never coerce to 0 (that would fake a fast day).
    let p95 = r.p95_ms;
    if (typeof p95 !== 'number') {
      notes.null_p95++;
      p95 = null;
    }

    rows.push({
      date: r.date,
      service,
      region: r.region,
      requests: typeof r.requests === 'number' ? r.requests : 0,
      errors: typeof r.errors === 'number' ? r.errors : 0,
      p95_ms: p95,
      cost_usd: cost,
    });
  }

  rows.sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.service.localeCompare(b.service)
  );
  notes.total_out = rows.length;
  return { rows, notes };
}

/** Per-service rollup + a degradation flag the ops lead can act on. */
function summarize(rows) {
  const byService = new Map();
  for (const r of rows) {
    if (!byService.has(r.service)) byService.set(r.service, []);
    byService.get(r.service).push(r);
  }

  const services = [];
  for (const [service, rs] of byService) {
    const days = rs.slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    const requests = sum(days.map((d) => d.requests));
    const errors = sum(days.map((d) => d.errors));
    const costVals = days.map((d) => d.cost_usd).filter((c) => c != null);
    const p95Vals = days.map((d) => d.p95_ms).filter((p) => p != null);

    const mid = Math.floor(days.length / 2);
    const erFirst = errorRate(days.slice(0, mid));
    const erLast = errorRate(days.slice(mid));
    const p95First = avg(days.slice(0, mid).map((d) => d.p95_ms).filter((p) => p != null));
    const p95Last = avg(days.slice(mid).map((d) => d.p95_ms).filter((p) => p != null));

    const erChange = erFirst ? (erLast - erFirst) / erFirst : 0;
    const p95Change = p95First ? (p95Last - p95First) / p95First : 0;
    const degrading = erChange > DEGRADE_ERR_RATE_INCREASE || p95Change > DEGRADE_P95_INCREASE;

    services.push({
      service,
      days: days.length,
      requests,
      errors,
      error_rate: requests ? errors / requests : 0,
      cost_usd: sum(costVals),
      p95_ms_avg: avg(p95Vals),
      p95_ms_latest: days.length ? days[days.length - 1].p95_ms : null,
      error_rate_change: erChange,
      p95_change: p95Change,
      degrading,
      daily: days.map((d) => ({
        date: d.date,
        requests: d.requests,
        errors: d.errors,
        error_rate: d.requests ? d.errors / d.requests : 0,
        p95_ms: d.p95_ms,
        cost_usd: d.cost_usd,
      })),
    });
  }

  services.sort((a, b) => b.requests - a.requests);

  const totalRequests = sum(services.map((s) => s.requests));
  const totalErrors = sum(services.map((s) => s.errors));
  const totalCost = sum(services.map((s) => s.cost_usd));

  return {
    totals: {
      requests: totalRequests,
      errors: totalErrors,
      error_rate: totalRequests ? totalErrors / totalRequests : 0,
      cost_usd: totalCost,
      services: services.length,
      degrading: services.filter((s) => s.degrading).map((s) => s.service),
    },
    services,
  };
}

module.exports = { cleanRows, summarize, errorRate, avg, sum };
