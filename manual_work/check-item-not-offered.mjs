import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { statusAfterEquipmentChange } from '../public/js/quote-readiness.js';

const source = readFileSync(new URL('../public/js/quote-details.js', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../public/js/admin-dashboard.js', import.meta.url), 'utf8');

assert.match(source, /window\.toggleItemNotOffered = toggleItemNotOffered/);
assert.match(source, /if \(item\.isNotOffered\) return;/);
assert.match(source, /const itemTotal = item\.isNotOffered \? 0/);
assert.equal(statusAfterEquipmentChange('Quote Ready', [{ isNotOffered: false, services: [{ isReady: false }] }]), 'Pending Pricing');
assert.match(source, /Requested item or service is not offered by NML\./);
assert.match(source, /const isNotOffered = item\.isNotOffered \|\| svc\.serviceOffered === false/);
assert.match(source, /Range \/ Calibration point:/);
assert.match(source, /const serviceDetails = detailParts\.length > 0/);
assert.match(dashboard, /const itemFee = item\.isNotOffered \? 0/);

console.log('Item-level Not Offered wiring verified.');
