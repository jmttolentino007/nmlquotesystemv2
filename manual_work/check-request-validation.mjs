import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const source = readFileSync(new URL('../public/js/quote-form.js', import.meta.url), 'utf8');
const start = source.indexOf('export function validateRequestForm(');
const end = source.indexOf('export function initQuoteFormListeners()', start);
assert.ok(start >= 0 && end > start);
const code = source.slice(start, end).replace('export ', '');

const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    args: ['--no-sandbox']
});
try {
    const page = await browser.newPage();
    await page.setContent(`<form id="quote-form" novalidate>
        <div id="quote-form-errors" class="hidden"></div>
        <label for="customerName">Full Name</label><input id="customerName" required value="Customer">
        <div id="equipment-list"><div class="equipment-item">
            <div><svg></svg></div><div class="hidden">
                <input data-field="name" placeholder="Equipment Name *" required>
                <input data-field="make" placeholder="Make *" required>
                <input data-field="model" placeholder="Model *" required>
            </div>
        </div></div>
        <input id="terms-agree" type="checkbox" required checked>
    </form>`);
    const result = await page.evaluate(code => {
        const validate = new Function(`${code}; return validateRequestForm;`)();
        const form = document.getElementById('quote-form');
        const first = validate(form);
        const item = form.querySelector('.equipment-item');
        const opened = !item.lastElementChild.classList.contains('hidden');
        const red = item.querySelectorAll('[aria-invalid="true"]').length;
        const message = document.getElementById('quote-form-errors').textContent;
        item.querySelector('[data-field="name"]').value = 'Meter';
        item.querySelector('[data-field="make"]').value = 'Example';
        item.querySelector('[data-field="model"]').value = 'M1';
        const second = validate(form);
        return { first, opened, red, message, second };
    }, code);
    assert.equal(result.first, false);
    assert.equal(result.opened, true);
    assert.equal(result.red, 3);
    assert.match(result.message, /Item 1: Equipment Name/);
    assert.equal(result.second, true);
    console.log('Required equipment fields open, highlight, and clear after correction.');
} finally {
    await browser.close();
}
