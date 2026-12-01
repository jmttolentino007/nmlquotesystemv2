import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import puppeteer from 'puppeteer-core';

const code = readFileSync(new URL('../public/js/quote-draft.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end('<!doctype html><title>Draft test</title>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox'] });
try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const result = await page.evaluate(async code => {
        document.body.innerHTML = `<form id="quote-form"><input id="salutation"><input id="customerName"><input id="customerPosition"><input id="customerEmail"><input id="companyName"><textarea id="customerAddress"></textarea><div id="equipment-list"></div></form><div id="draft-banner"></div><div id="revision-banner"></div><div id="draft-status"></div>`;
        const state = { currentUser: { uid: 'draft-test-user' } };
        const escapeHtml = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        const showAlert = message => { throw new Error(message); };
        const draft = new Function('state', 'escapeHtml', 'showAlert', `${code}; return { saveQuoteDraft, restoreQuoteDraft, getQuoteDraft };`)(state, escapeHtml, showAlert);
        window.addEquipmentItem = data => {
            const item = document.createElement('div');
            item.className = 'equipment-item';
            item.innerHTML = `<input data-field="name"><input data-field="make"><input data-field="model"><input data-field="sn"><input data-field="id_no"><textarea data-field="notes"></textarea><textarea data-field="remarks"></textarea><select data-field="calib-type"><option value="">Choose</option></select><select data-field="calib-sample-type"><option value="">Choose</option></select><select data-field="calib-sample-name"><option value="">Choose</option></select><input type="file" data-field="images" multiple><table><thead><tr><th></th><th></th><th></th><th class="fee-cell hidden"></th><th></th><th class="total-fee-cell hidden"></th></tr></thead><tbody data-table="services"></tbody></table>`;
            for (const [key, value] of Object.entries(data || {})) {
                const field = item.querySelector(`[data-field="${key}"]`);
                if (field) field.value = value;
            }
            document.getElementById('equipment-list').appendChild(item);
        };
        window.populateDependentDropdowns = () => {};
        window.handleImagePreview = () => {};
        window.addEquipmentItem({ name: 'Meter', make: 'ACME', model: 'X1' });
        document.getElementById('customerName').value = 'Customer';
        const item = document.querySelector('.equipment-item');
        item.querySelector('[data-field="calib-type"]').add(new Option('Electrical', 'Electrical'));
        item.querySelector('[data-field="calib-type"]').value = 'Electrical';
        const row = document.createElement('tr');
        row.className = 'service-row';
        Object.assign(row.dataset, { sampleName: 'Clamp Meter', fee: '800', laboratory: 'Electrical' });
        row.innerHTML = '<input data-field="quantity" value="2">';
        item.querySelector('tbody').appendChild(row);
        const transfer = new DataTransfer();
        transfer.items.add(new File(['photo'], 'meter.jpg', { type: 'image/jpeg' }));
        item.querySelector('[data-field="images"]').files = transfer.files;
        await draft.saveQuoteDraft();
        const stored = await draft.getQuoteDraft();
        document.getElementById('equipment-list').replaceChildren();
        document.getElementById('customerName').value = '';
        await draft.restoreQuoteDraft();
        const restored = document.querySelector('.equipment-item');
        return {
            storedFiles: stored.items[0].files.length,
            name: restored.querySelector('[data-field="name"]').value,
            quantity: restored.querySelector('[data-field="quantity"]').value,
            fileName: restored.querySelector('[data-field="images"]').files[0]?.name,
            customer: document.getElementById('customerName').value
        };
    }, code);
    assert.deepEqual(result, { storedFiles: 1, name: 'Meter', quantity: '2', fileName: 'meter.jpg', customer: 'Customer' });
    console.log('Draft restores customer details, equipment, service quantity, and photo.');
} finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
}
