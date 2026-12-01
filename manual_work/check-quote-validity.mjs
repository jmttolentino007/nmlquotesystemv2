import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const source = readFileSync(new URL('../public/js/quote-details.js', import.meta.url), 'utf8');
const start = source.indexOf('export async function updateStatus(');
const end = source.indexOf('// TOGGLE ARCHIVE STATUS', start);
assert.ok(start > 0 && end > start);
const code = source.slice(start, source.lastIndexOf('// ============================================================================', end)).replace('export ', '');

const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox'] });
try {
    const page = await browser.newPage();
    await page.setContent('<select id="status-dropdown-Q1"><option>Completed</option></select><input id="valid-until-Q1" type="date">');
    const result = await page.evaluate(async code => {
        const saved = [];
        const alerts = [];
        const state = { currentUser: { email: 'admin@example.test' }, isAdmin: true, isArchiver: false, appId: 'test' };
        const showAlert = message => alerts.push(message);
        const showSpinner = () => {};
        const doc = () => ({ id: 'Q1' });
        const db = {};
        const getDoc = async () => ({ exists: () => true, data: () => ({ equipment: [{ isReady: true }] }) });
        const updateDoc = async (_ref, data) => saved.push(data);
        const isQuoteReady = () => true;
        const serverTimestamp = () => new Date();
        const arrayUnion = value => value;
        const updateStatus = new Function('state', 'showAlert', 'showSpinner', 'doc', 'db', 'getDoc', 'updateDoc', 'isQuoteReady', 'serverTimestamp', 'arrayUnion', `${code}; return updateStatus;`)(state, showAlert, showSpinner, doc, db, getDoc, updateDoc, isQuoteReady, serverTimestamp, arrayUnion);
        await updateStatus('Q1');
        const withoutDate = saved.length;
        document.getElementById('valid-until-Q1').value = '2099-12-31';
        await updateStatus('Q1');
        return { withoutDate, alert: alerts[0], saved: saved[0] };
    }, code);
    assert.equal(result.withoutDate, 0);
    assert.match(result.alert, /validity date/i);
    assert.equal(result.saved.status, 'Completed');
    assert.equal(result.saved.validUntil, '2099-12-31');
    console.log('Completion requires a non-expired validity date and saves it.');
} finally {
    await browser.close();
}
