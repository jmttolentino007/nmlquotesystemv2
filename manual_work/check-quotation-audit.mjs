import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../public/js/admin-dashboard.js', import.meta.url), 'utf8');
const start = source.indexOf('export function describeQuotationAudit(');
const end = source.indexOf('export function filterAndRenderQuotes(', start);
assert.ok(start > 0 && end > start);
const describe = new Function(`${source.slice(start, end).replace('export ', '')}; return describeQuotationAudit;`)();
const old = { status: 'Pending Pricing', validUntil: null, equipment: [{ id: 'i1', name: 'Meter', services: [{ id: 's1', serviceName: 'Calibration', price: 800, quantity: 1 }] }] };
const next = { status: 'Completed', validUntil: '2026-11-01', equipment: [{ id: 'i1', name: 'Meter', services: [{ id: 's1', serviceName: 'Calibration', price: 900, quantity: 1 }] }] };
const summary = describe({ action: 'update', before_data: old, after_data: next });
assert.match(summary, /status: Pending Pricing → Completed/);
assert.match(summary, /validUntil: — → 2026-11-01/);
assert.match(summary, /price: 800 → 900/);
assert.match(describe({ action: 'delete', before_data: old }), /Deleted request/);
console.log('Audit summaries show before/after price, status, validity, and deletion.');
