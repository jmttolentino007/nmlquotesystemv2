import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isItemReady } from '../public/js/quote-readiness.js';

const source = readFileSync(new URL('../public/js/quote-details.js', import.meta.url), 'utf8');
const start = source.indexOf('function getPendingAnalystItemMap(');
const end = source.indexOf('// ============================================================================', start);
assert.ok(start > 0 && end > start);
const code = source.slice(start, end);
const state = { staffList: {
    'thermo@example.test': 'Thermometry and Hygrometry',
    'pressure@example.test': 'Pressure and Force'
} };
const getAssignedStaffArray = item => item.assignedStaff || [];
const getPendingAnalystItemMap = new Function('state', 'isItemReady', 'getAssignedStaffArray', `${code}; return getPendingAnalystItemMap;`)(state, isItemReady, getAssignedStaffArray);

const map = getPendingAnalystItemMap([
    { name: 'Finished meter', assignedStaff: ['thermo@example.test'], services: [{ laboratory: 'Thermometry and Hygrometry', isReady: true }] },
    { name: 'Shared meter', assignedStaff: ['thermo@example.test', 'pressure@example.test'], services: [
        { laboratory: 'Thermometry and Hygrometry', isReady: true },
        { laboratory: 'Pressure and Force', isReady: false }
    ] },
    { name: 'Not offered', isNotOffered: true, assignedStaff: ['pressure@example.test'], services: [] },
    { name: 'Pressure gauge', assignedStaff: ['pressure@example.test'], services: [{ laboratory: 'Pressure and Force', isReady: false }] }
]);

assert.deepEqual(map, { 'pressure@example.test': ['Shared meter', 'Pressure gauge'] });
console.log('Only analysts with unfinished items or laboratory services are notified.');
