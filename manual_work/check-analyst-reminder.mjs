import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../code.gs', import.meta.url), 'utf8');
const properties = new Map([['SUPABASE_URL', 'https://example.supabase.co'], ['SUPABASE_SERVICE_ROLE_KEY', 'test-key']]);
const sent = [];
const quotes = [{ id: 'NMLQ-1', createdAt: '2020-01-01T00:00:00Z', equipment: [{
    name: 'Shared meter', assignedStaff: ['thermo@example.test', 'pressure@example.test'], services: [
        { laboratory: 'Thermometry and Hygrometry', isReady: true },
        { laboratory: 'Pressure and Force', isReady: false }
    ]
}] }];
const context = {
    PropertiesService: { getScriptProperties: () => ({
        getProperty: key => properties.get(key), setProperty: (key, value) => properties.set(key, value)
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    UrlFetchApp: { fetch: url => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(
        url.includes('staff_config') ? [{ labs: { 'thermo@example.test': 'Thermometry and Hygrometry', 'pressure@example.test': 'Pressure and Force' } }] : quotes
    ) }) },
    Utilities: { formatDate: () => '2026-10-08' },
    GmailApp: { sendEmail: (to, subject, _plain, options) => sent.push({ to, subject, html: options.htmlBody }) },
    Logger: { log: () => {} }
};
vm.createContext(context);
vm.runInContext(source, context);
context.sendPendingAnalystReminders();
context.sendPendingAnalystReminders();
assert.equal(sent.length, 1);
assert.equal(sent[0].to, 'pressure@example.test');
assert.match(sent[0].html, /Shared meter/);
console.log('Daily digest includes only the analyst with unfinished laboratory work, once per day.');
