import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { statusAfterEquipmentChange } from '../public/js/quote-readiness.js';

const source = readFileSync(new URL('../public/js/quote-details.js', import.meta.url), 'utf8');
assert.match(source, /data-lab="\$\{escapeHtml\(lab\)\}" onclick="window\.markLabReady\([^\n]*this\.dataset\.lab/);
assert.match(source, /window\.toggleItemReady\([^\n]*\$\{!itemReady\}/);

const start = source.indexOf('export async function markLabReady(');
const end = source.indexOf('export async function updateServiceField(', start);
assert.ok(start >= 0 && end > start);

const quote = {
    status: 'Pending Pricing',
    equipment: [{
        id: 'item-1', laboratory: 'Thermometry and Hygrometry',
        services: [
            { id: 'service-1', laboratory: 'Thermometry and Hygrometry', isReady: false },
            { id: 'service-2', laboratory: 'Pressure and Force', isReady: false }
        ]
    }]
};
const context = {
    state: { isStaffUser: true, appId: 'test', currentUser: { email: 'staff@example.test' } },
    db: {},
    statusAfterEquipmentChange,
    doc: () => ({}),
    showSpinner: () => {},
    showAlert: message => { throw new Error(message); },
    serverTimestamp: () => new Date(),
    addLogEntry: async () => {},
    runTransaction: async (_db, action) => action({
        get: async () => ({ exists: () => true, data: () => quote }),
        update: async (_ref, updates) => Object.assign(quote, updates)
    })
};
const markLabReady = runInNewContext(source.slice(start, end).replace('export ', '') + '\nmarkLabReady', context);
const itemStart = source.indexOf('export async function toggleItemReady(');
const itemEnd = source.indexOf('export async function assignStaff(', itemStart);
assert.ok(itemStart >= 0 && itemEnd > itemStart);
const toggleItemReady = runInNewContext(source.slice(itemStart, itemEnd).replace('export ', '') + '\ntoggleItemReady', context);

await markLabReady('quote-1', 'item-1', 'Thermometry and Hygrometry', true);
assert.deepEqual(quote.equipment[0].services.map(s => s.isReady), [true, false]);
assert.equal(quote.status, 'Pending Pricing');

await markLabReady('quote-1', 'item-1', 'Pressure and Force', true);
assert.deepEqual(quote.equipment[0].services.map(s => s.isReady), [true, true]);
assert.equal(quote.status, 'Quote Ready');

await markLabReady('quote-1', 'item-1', 'Thermometry and Hygrometry', false);
assert.deepEqual(quote.equipment[0].services.map(s => s.isReady), [false, true]);
assert.equal(quote.status, 'Pending Pricing');

quote.equipment[0].services = quote.equipment[0].services.filter(s => s.id !== 'service-2');
await markLabReady('quote-1', 'item-1', 'Thermometry and Hygrometry', true);
assert.equal(quote.status, 'Quote Ready');
await toggleItemReady('quote-1', 'item-1', false);
assert.equal(quote.equipment[0].services[0].isReady, false);
assert.equal(quote.status, 'Pending Pricing');
await toggleItemReady('quote-1', 'item-1', true);
assert.equal(quote.equipment[0].services[0].isReady, true);
assert.equal(quote.status, 'Quote Ready');

console.log('Multi-laboratory and single-laboratory readiness checks passed.');
