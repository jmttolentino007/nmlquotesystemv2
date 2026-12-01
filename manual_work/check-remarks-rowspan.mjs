import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import puppeteer from 'puppeteer-core';

const source = readFileSync(new URL('../public/js/quote-details.js', import.meta.url), 'utf8');
const match = source.match(/\$\{(equipment\.map\(item => \{[\s\S]*?\}\)\.join\(''\))\}\s*<\/tbody>/);
assert.ok(match, 'quotation equipment rows found');

const equipment = [
    {
        name: 'Thermohygrobarometer', make: 'Lutron', model: 'MHB 382SD',
        staffRemarks: 'Applies to the whole item',
        services: [
            { serviceName: 'Thermo-hygrometer', quantity: 1, price: 1274, range: '20–30 °C' },
            { serviceName: 'Pressure Test Gauge', quantity: 1, price: 3055, isOnsite: true, onsiteFee: 2000 }
        ]
    },
    { name: 'Unavailable item', isNotOffered: true, staffRemarks: 'Not offered', services: [] }
];
const escapeHtml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rows = runInNewContext(match[1], { equipment, escapeHtml, MASS_NOMINAL_TYPES: [] });

const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    args: ['--no-sandbox']
});
try {
    const page = await browser.newPage();
    await page.setContent(`<table style="border-collapse:collapse"><tbody>${rows}</tbody></table>`);
    const result = await page.evaluate(() => {
        const tableRows = [...document.querySelectorAll('tbody tr')];
        const remarks = [...document.querySelectorAll('td[rowspan]')];
        return {
            rowspans: remarks.map(cell => cell.rowSpan),
            serviceColumns: [...tableRows[1].cells].reduce((sum, cell) => sum + cell.colSpan, 0),
            onsiteColumns: [...tableRows[3].cells].reduce((sum, cell) => sum + cell.colSpan, 0),
            firstRemarkBottom: remarks[0].getBoundingClientRect().bottom,
            firstItemBottom: tableRows[3].getBoundingClientRect().bottom,
            secondRemarkBottom: remarks[1].getBoundingClientRect().bottom,
            secondItemBottom: tableRows[5].getBoundingClientRect().bottom
        };
    });
    assert.deepEqual(result.rowspans, [4, 2]);
    assert.equal(result.serviceColumns, 4);
    assert.equal(result.onsiteColumns, 4);
    assert.ok(Math.abs(result.firstRemarkBottom - result.firstItemBottom) < 1);
    assert.ok(Math.abs(result.secondRemarkBottom - result.secondItemBottom) < 1);
    console.log('Quotation item remarks span their full item rows.');
} finally {
    await browser.close();
}
