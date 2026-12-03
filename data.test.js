'use strict';

// Run: node --test   (no framework, Node's built-in test runner)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cleanRows, summarize } = require('./data');

test('drops exact duplicate rows', () => {
  const dup = { date: '2026-10-01', service: 'a', region: 'r', requests: 10, errors: 1, p95_ms: 50, cost_usd: 5 };
  const { rows, notes } = cleanRows([dup, { ...dup }]);
  assert.equal(rows.length, 1);
  assert.equal(notes.duplicates_dropped, 1);
});

test('normalizes service-name casing so Payments-API and payments-api merge', () => {
  const { rows, notes } = cleanRows([
    { date: '2026-10-01', service: 'Payments-API', region: 'r', requests: 10, errors: 1, p95_ms: 50, cost_usd: 5 },
    { date: '2026-10-02', service: 'payments-api', region: 'r', requests: 20, errors: 2, p95_ms: 60, cost_usd: 6 },
  ]);
  assert.equal(notes.casing_fixed, 1);
  assert.deepEqual([...new Set(rows.map((r) => r.service))], ['payments-api']);
});

test('nulls negative cost instead of summing it', () => {
  const { rows, notes } = cleanRows([
    { date: '2026-10-01', service: 'a', region: 'r', requests: 10, errors: 1, p95_ms: 50, cost_usd: -130 },
  ]);
  assert.equal(notes.negative_cost_nulled, 1);
  assert.equal(rows[0].cost_usd, null);
});

test('keeps null p95 as null, never coerces to 0', () => {
  const { rows, notes } = cleanRows([
    { date: '2026-10-01', service: 'a', region: 'r', requests: 10, errors: 1, p95_ms: null, cost_usd: 5 },
  ]);
  assert.equal(notes.null_p95, 1);
  assert.equal(rows[0].p95_ms, null);
});

test('drops rows with no usable service or date', () => {
  const { rows, notes } = cleanRows([
    { date: '2026-10-01', region: 'r', requests: 10 },
    { service: 'a', region: 'r', requests: 10 },
    null,
  ]);
  assert.equal(rows.length, 0);
  assert.equal(notes.bad_rows_dropped, 3);
});

test('sorts rows by date ascending even when input is out of order', () => {
  const { rows } = cleanRows([
    { date: '2026-10-26', service: 'a', region: 'r', requests: 1, errors: 0, p95_ms: 1, cost_usd: 1 },
    { date: '2026-10-25', service: 'a', region: 'r', requests: 1, errors: 0, p95_ms: 1, cost_usd: 1 },
  ]);
  assert.deepEqual(rows.map((r) => r.date), ['2026-10-25', '2026-10-26']);
});

test('flags a service whose error rate climbs sharply over the period', () => {
  const rows = [];
  for (let i = 1; i <= 10; i++) {
    const worsening = i > 5;
    rows.push({
      date: `2026-10-${String(i).padStart(2, '0')}`,
      service: 'search', region: 'r',
      requests: 1000, errors: worsening ? 300 : 10, p95_ms: worsening ? 900 : 200, cost_usd: 5,
    });
  }
  const { rows: clean } = cleanRows(rows);
  const summary = summarize(clean);
  assert.ok(summary.totals.degrading.includes('search'));
});

test('cost total ignores nulled negatives (no poisoned sum)', () => {
  const { rows } = cleanRows([
    { date: '2026-10-01', service: 'a', region: 'r', requests: 10, errors: 1, p95_ms: 50, cost_usd: 10 },
    { date: '2026-10-02', service: 'a', region: 'r', requests: 10, errors: 1, p95_ms: 50, cost_usd: -999 },
  ]);
  const summary = summarize(rows);
  assert.equal(summary.totals.cost_usd, 10);
});
