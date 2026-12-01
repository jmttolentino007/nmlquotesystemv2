import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { isQuoteReady, statusAfterEquipmentChange } from '../public/js/quote-readiness.js';

assert.equal(isQuoteReady([{ services: [{ isReady: true }, { isReady: false }] }]), false);
assert.equal(statusAfterEquipmentChange('Quote Ready', [{ services: [{ isReady: false }] }]), 'Pending Pricing');
assert.equal(statusAfterEquipmentChange('Pending Pricing', [{ services: [{ isReady: true }] }]), 'Quote Ready');

const source = readFileSync(new URL('../public/js/quote-form.js', import.meta.url), 'utf8');
const prefillStart = source.indexOf('export async function prefillRevisionQuoteForm()');
const submitStart = source.indexOf('export function initQuoteFormListeners()');
const submitEnd = source.indexOf('export function initQuoteFormGlobals()', submitStart);
assert.ok(prefillStart > 0 && submitStart > prefillStart && submitEnd > submitStart);
const prefillCode = source.slice(prefillStart, source.indexOf('export async function handleNewQuoteRequest()', prefillStart)).replace('export ', '');
const validationCode = source.slice(source.indexOf('export function validateRequestForm('), submitStart).replace('export ', '');
const submitCode = source.slice(submitStart, submitEnd).replace('export ', '');
const equipmentSource = readFileSync(new URL('../public/js/equipment.js', import.meta.url), 'utf8');
const dependentStart = equipmentSource.indexOf('export function populateDependentDropdowns(');
const servicesStart = equipmentSource.indexOf('export function showServicesForSample(', dependentStart);
const servicesEnd = equipmentSource.indexOf('export function updateServiceTotal(', servicesStart);
assert.ok(dependentStart > 0 && servicesStart > dependentStart && servicesEnd > servicesStart);
const dependentCode = equipmentSource.slice(dependentStart, servicesStart).replace('export ', '');
const servicesCode = equipmentSource.slice(servicesStart, servicesEnd).replace('export ', '');

const original = {
    id: 'NMLQ-OLD', creatorId: 'customer-1', status: 'Completed',
    salutation: 'Ms.', customerName: 'Sample Customer', customerPosition: 'Supervisor',
    companyName: 'Sample Company', customerAddress: 'Sample Address',
    equipment: [{
        id: 'old-item', name: 'Thermohygrobarometer', laboratory: 'Thermometry and Hygrometry',
        make: 'Lutron', model: 'MHB', notes: 'Original points', imageUrls: [],
        services: [
            { id: 'old-service-1', serviceName: 'Thermo-hygrometer', range: '20–30 °C', price: 1274, quantity: 1, isReady: true },
            { id: 'old-service-2', serviceName: 'Pressure Gauge', range: '0–20 bar', price: 3055, quantity: 1, isReady: true }
        ]
    }, {
        id: 'old-item-2', name: 'Second instrument', laboratory: 'Pressure and Force',
        make: 'Example', model: 'P-1', imageUrls: [],
        services: [{ id: 'old-service-3', serviceName: 'Pressure Calibration', range: '0–5 bar', price: 900, quantity: 1, isReady: true }]
    }]
};

const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    args: ['--no-sandbox']
});
try {
    const page = await browser.newPage();
    await page.setContent(`<div id="revision-banner" class="hidden"></div><form id="quote-form"><div id="quote-form-errors" class="hidden"></div>
        <input id="salutation"><input id="customerName"><input id="customerPosition">
        <input id="companyName"><input id="customerAddress"><input id="customerEmail" value="customer@example.test">
        <div id="equipment-list"></div></form>`);
    const result = await page.evaluate(async ({ prefillCode, validationCode, submitCode, dependentCode, servicesCode, original }) => {
        const saved = [];
        const state = {
            currentUser: { uid: 'customer-1' }, revisionSource: structuredClone(original),
            calibrationData: { 'Pressure and Force': { 'Pressure Instruments': { 'New Gauge': [{ range: '0–10 bar', method: 'Comparison', fee: 2000 }] } } }
        };
        window.state = state;
        window.uuid = { v4: () => `new-${Math.random()}` };
        window.db = {};
        window.appId = 'test';
        window.doc = (_db, _path, id) => ({ id });
        window.getDoc = async () => ({ exists: () => true, data: () => original });
        window.setDoc = async (_ref, data) => { saved.push(data); };
        window.serverTimestamp = () => new Date();
        window.generateNewQuoteId = async () => 'NMLQ-NEW';
        window.showSpinner = () => {};
        window.showAlert = message => { throw new Error(message); };
        window.sendNewQuoteNotificationEmail = async () => {};
        window.sendStaffNewQuoteNotification = async () => {};
        window.router = { navigate: () => {} };
        window.addEquipmentItem = itemData => {
            const item = document.createElement('div');
            item.className = 'equipment-item';
            item.innerHTML = `<input data-field="name"><select data-field="calib-type"><option value="Thermometry and Hygrometry">Thermometry and Hygrometry</option><option value="Pressure and Force">Pressure and Force</option></select>
                <select data-field="calib-sample-type"></select><select data-field="calib-sample-name"></select>
                <input data-field="make"><input data-field="model"><input data-field="sn"><input data-field="id_no">
                <input data-field="notes"><input data-field="remarks"><input type="file" data-field="images">
                <table><thead><tr><th></th><th></th><th></th><th class="hidden"></th><th></th><th class="hidden"></th></tr></thead>
                <tbody data-table="services"></tbody></table>`;
            for (const field of ['name', 'make', 'model', 'sn', 'id_no', 'notes', 'remarks']) {
                item.querySelector(`[data-field="${field}"]`).value = itemData?.[field] || '';
            }
            document.getElementById('equipment-list').appendChild(item);
        };
        const escapeHtml = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        new Function('state', 'escapeHtml', `${prefillCode}\nprefillRevisionQuoteForm();`)(state, escapeHtml);
        const rows = [...document.querySelectorAll('.service-row')];
        const { populateDependentDropdowns, showServicesForSample } = new Function('state', 'escapeHtml', `${dependentCode}\n${servicesCode}\nreturn { populateDependentDropdowns, showServicesForSample };`)(state, escapeHtml);
        const firstItem = document.querySelector('.equipment-item');
        const labSelect = firstItem.querySelector('[data-field="calib-type"]');
        labSelect.value = 'Pressure and Force';
        populateDependentDropdowns(labSelect, 'calib-sample-type');
        const typeSelect = firstItem.querySelector('[data-field="calib-sample-type"]');
        typeSelect.value = 'Pressure Instruments';
        populateDependentDropdowns(typeSelect, 'calib-sample-name');
        const nameSelect = firstItem.querySelector('[data-field="calib-sample-name"]');
        nameSelect.value = 'New Gauge';
        showServicesForSample(nameSelect);
        const addedLab = firstItem.querySelector('.service-row:last-child').dataset.laboratory;
        rows[0].dataset.fee = '1';
        rows[0].querySelector('[data-field="quantity"]').value = '2';
        rows[0].querySelector('[data-field="range"]').value = '25 °C';
        rows[1].remove();
        document.querySelectorAll('.equipment-item')[1].remove();
        const deleteQuoteDraft = async () => {};
        new Function('state', 'deleteQuoteDraft', validationCode + submitCode + '\ninitQuoteFormListeners();')(state, deleteQuoteDraft);
        document.getElementById('quote-form').dispatchEvent(new Event('submit', { cancelable: true }));
        for (let i = 0; i < 100 && !saved.length; i++) await new Promise(resolve => setTimeout(resolve, 10));
        return { copiedRows: rows.length, addedLab, saved: saved[0], sourceStatus: original.status, sourceItems: original.equipment.length, sourcePrice: original.equipment[0].services[0].price };
    }, { prefillCode, validationCode, submitCode, dependentCode, servicesCode, original });
    assert.equal(result.copiedRows, 3);
    assert.equal(result.saved.status, 'New Request');
    assert.equal(result.saved.equipment.length, 1);
    assert.equal(result.saved.equipment[0].isReady, false);
    assert.equal(result.addedLab, 'Pressure and Force');
    assert.equal(result.saved.equipment[0].services.length, 2);
    assert.equal(result.saved.equipment[0].services[0].price, 1274);
    assert.equal(result.saved.equipment[0].services[0].laboratory, 'Thermometry and Hygrometry');
    assert.equal(result.saved.equipment[0].services[1].price, 2000);
    assert.equal(result.saved.equipment[0].services[1].laboratory, 'Pressure and Force');
    assert.equal(result.saved.equipment[0].services[0].quantity, 2);
    assert.equal(result.saved.equipment[0].services[0].range, '25 °C');
    assert.equal(result.saved.equipment[0].services[0].isReady, false);
    assert.equal(result.sourcePrice, 1274);
    assert.equal(result.sourceStatus, 'Completed');
    assert.equal(result.sourceItems, 2);
    assert.ok(result.saved.logs.some(log => log.action.includes('NMLQ-OLD')));
    console.log('Copied quotation keeps saved prices and resets readiness.');
} finally {
    await browser.close();
}
