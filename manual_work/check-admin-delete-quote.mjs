import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const source = readFileSync(new URL('../public/js/admin-dashboard.js', import.meta.url), 'utf8');
const start = source.indexOf("    const deleteDialog = document.getElementById('delete-quote-dialog');");
const end = source.indexOf('    // Wire dashboard event listeners', start);
assert.ok(start > 0 && end > start);
const listeners = source.slice(start, end);

const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    args: ['--no-sandbox']
});
try {
    const page = await browser.newPage();
    await page.setContent(`<table><tbody id="quote-table-body"><tr><td><button data-delete-quote-id="NMLQ-123">Delete</button></td></tr></tbody></table>
        <dialog id="delete-quote-dialog"><form id="delete-quote-form"><strong id="delete-quote-number"></strong>
        <input id="delete-quote-confirmation"><p id="delete-quote-error" class="hidden"></p>
        <button id="delete-quote-cancel" type="button">Cancel</button>
        <button id="delete-quote-submit" type="submit" disabled>Delete</button></form></dialog>`);
    const result = await page.evaluate(async listeners => {
        const calls = [];
        const state = { isAdmin: true, currentUser: { email: 'admin@example.test' }, dashboardQuotes: [{ id: 'NMLQ-123' }] };
        const supabase = { from: table => table === 'quotations'
            ? { delete: () => ({ eq: (_key, id) => ({ select: async () => { calls.push(id); return { data: [{ id }] }; } }) }) }
            : { insert: async () => ({ error: null }) } };
        const showSpinner = () => {};
        const showAlert = () => {};
        const filterAndRenderQuotes = () => {};
        new Function('state', 'supabase', 'showSpinner', 'showAlert', 'filterAndRenderQuotes', listeners)(state, supabase, showSpinner, showAlert, filterAndRenderQuotes);
        const button = document.querySelector('[data-delete-quote-id]');
        button.click();
        const input = document.getElementById('delete-quote-confirmation');
        const submit = document.getElementById('delete-quote-submit');
        input.value = 'NMLQ-124';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const wrongDisabled = submit.disabled;
        document.getElementById('delete-quote-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await new Promise(resolve => setTimeout(resolve, 0));
        const wrongCalls = calls.length;
        input.value = 'NMLQ-123';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const matchedEnabled = !submit.disabled;
        document.getElementById('delete-quote-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await new Promise(resolve => setTimeout(resolve, 0));
        return { wrongDisabled, wrongCalls, matchedEnabled, calls, remaining: state.dashboardQuotes.length };
    }, listeners);
    assert.equal(result.wrongDisabled, true);
    assert.equal(result.wrongCalls, 0);
    assert.equal(result.matchedEnabled, true);
    assert.deepEqual(result.calls, ['NMLQ-123']);
    assert.equal(result.remaining, 0);
    console.log('Wrong quotation number cannot delete; exact match deletes once.');
} finally {
    await browser.close();
}
