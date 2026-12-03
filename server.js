'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { cleanRows, summarize } = require('./data');

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'service-usage.json');

// Load + clean once at startup. 30 days x 8 services is tiny; no need to re-read per request.
// ponytail: in-memory snapshot, re-read on restart. Add a watcher only if the file changes live.
const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
const { rows, notes } = cleanRows(raw);

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function handleSummary(res, url) {
  const service = url.searchParams.get('service');
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');

  let filtered = rows;
  if (service) filtered = filtered.filter((r) => r.service === service.toLowerCase());
  if (from) filtered = filtered.filter((r) => r.date >= from);
  if (to) filtered = filtered.filter((r) => r.date <= to);

  sendJson(res, 200, {
    success: true,
    data: summarize(filtered),
    meta: { data_quality: notes, available_services: [...new Set(rows.map((r) => r.service))].sort() },
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/api/summary') return handleSummary(res, url);

  if (url.pathname === '/' || url.pathname === '/index.html') {
    const html = fs.readFileSync(path.join(__dirname, 'index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }

  sendJson(res, 404, { success: false, error: 'Not found' });
});

// Export for tests; only listen when run directly.
if (require.main === module) {
  server.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`Dashboard running at http://localhost:${PORT}`);
  });
}

module.exports = { server };
