import { state } from './state.js';
import { escapeHtml, showAlert } from './ui-helpers.js';
import { reportError } from './error-log.js';

const DB_NAME = 'nml-quotation-drafts';

function openDraftDb() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('drafts', { keyPath: 'userId' });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function draftOperation(mode, action) {
    if (!state.currentUser?.uid) throw new Error('Sign in to manage a draft.');
    const db = await openDraftDb();
    try {
        return await new Promise((resolve, reject) => {
            const transaction = db.transaction('drafts', mode);
            const request = action(transaction.objectStore('drafts'));
            let result;
            request.onsuccess = () => { result = request.result; };
            transaction.oncomplete = () => resolve(result);
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    } finally {
        db.close();
    }
}

export const getQuoteDraft = () => draftOperation('readonly', store => store.get(state.currentUser.uid));
export const deleteQuoteDraft = () => draftOperation('readwrite', store => store.delete(state.currentUser.uid));

export async function saveQuoteDraft() {
    const form = document.getElementById('quote-form');
    if (!form) return;
    const fields = Object.fromEntries(['salutation', 'customerName', 'customerPosition', 'customerEmail', 'companyName', 'customerAddress']
        .map(id => [id, document.getElementById(id)?.value || '']));
    const items = [...form.querySelectorAll('#equipment-list > .equipment-item')].map(item => ({
        fields: Object.fromEntries(['name', 'make', 'model', 'sn', 'id_no', 'notes', 'remarks', 'calib-type', 'calib-sample-type', 'calib-sample-name']
            .map(key => [key, item.querySelector(`[data-field="${key}"]`)?.value || ''])),
        revisionItem: item.dataset.revisionItem === 'true',
        sourceItemId: item.dataset.sourceItemId || '',
        existingImages: item.dataset.existingImages || '[]',
        files: [...(item.querySelector('[data-field="images"]')?.files || [])],
        services: [...item.querySelectorAll('.service-row')].map(row => ({
            data: { ...row.dataset },
            range: row.querySelector('[data-field="range"]')?.value || row.dataset.range || '',
            quantity: row.querySelector('[data-field="quantity"]')?.value || '1'
        }))
    }));
    const draft = { userId: state.currentUser.uid, savedAt: new Date().toISOString(), fields, items,
        requestType: form.querySelector('input[name="requestType"]:checked')?.value || '',
        referenceMaterials: [...form.querySelectorAll('[data-reference-material-row]')].map(row => ({
            sampleName: row.dataset.referenceName,
            range: row.dataset.referenceRange,
            quantity: row.querySelector('[data-reference-quantity]')?.value || '0',
            sourceServiceId: row.dataset.sourceServiceId || ''
        })),
        revisedFromQuoteId: form.dataset.revisedFromQuoteId || '' };
    try {
        await draftOperation('readwrite', store => store.put(draft));
        const status = document.getElementById('draft-status');
        if (status) status.textContent = 'Draft saved on this device.';
    } catch (error) {
        reportError('quote-draft:saveQuoteDraft', error);
        showAlert(`Could not save draft: ${error.message}`, 'Draft Not Saved');
    }
}

function setSelectValue(select, value) {
    if (!select || !value) return;
    if (![...select.options].some(option => option.value === value)) select.add(new Option(value, value));
    select.value = value;
}

export async function restoreQuoteDraft() {
    try { await restoreQuoteDraftContents(); }
    catch (error) { reportError('quote-draft:restoreQuoteDraft', error); showAlert(`Could not restore draft: ${error.message}`, 'Draft Not Restored'); }
}

async function restoreQuoteDraftContents() {
    const draft = await getQuoteDraft();
    if (!draft) return;
    const form = document.getElementById('quote-form');
    form.reset();
    document.getElementById('equipment-list').replaceChildren();
    const requestType = draft.requestType || (draft.items?.length ? 'Calibration/Testing' : '');
    window.setQuoteRequestType(requestType, draft.referenceMaterials || []);
    for (const [id, value] of Object.entries(draft.fields || {})) {
        const input = document.getElementById(id);
        if (input && !input.readOnly) input.value = value;
    }
    if (draft.revisedFromQuoteId) {
        form.dataset.revisedFromQuoteId = draft.revisedFromQuoteId;
        const banner = document.getElementById('revision-banner');
        banner.textContent = `Draft revision of quotation ${draft.revisedFromQuoteId}. Copied unit prices will be checked against the original when submitted.`;
        banner.classList.remove('hidden');
    } else {
        delete form.dataset.revisedFromQuoteId;
        document.getElementById('revision-banner')?.classList.add('hidden');
    }
    for (const saved of draft.items || []) {
        const fields = saved.fields || {};
        window.addEquipmentItem(fields, false);
        const item = document.querySelector('#equipment-list > .equipment-item:last-child');
        item.dataset.revisionItem = saved.revisionItem ? 'true' : 'false';
        if (saved.sourceItemId) item.dataset.sourceItemId = saved.sourceItemId;
        item.dataset.existingImages = saved.existingImages || '[]';
        const lab = item.querySelector('[data-field="calib-type"]');
        setSelectValue(lab, fields['calib-type']);
        window.populateDependentDropdowns(lab, 'calib-sample-type');
        const sampleType = item.querySelector('[data-field="calib-sample-type"]');
        setSelectValue(sampleType, fields['calib-sample-type']);
        window.populateDependentDropdowns(sampleType, 'calib-sample-name');
        setSelectValue(item.querySelector('[data-field="calib-sample-name"]'), fields['calib-sample-name']);
        if (saved.revisionItem) item.querySelectorAll('.fee-cell, .total-fee-cell, thead th:nth-child(4), thead th:nth-child(6)').forEach(cell => cell.classList.remove('hidden'));
        const body = item.querySelector('[data-table="services"]');
        for (const service of saved.services || []) {
            const row = document.createElement('tr');
            row.className = 'service-row';
            Object.assign(row.dataset, service.data);
            row.innerHTML = `<td class="p-2 border">${escapeHtml(service.data.sampleName || '')}</td>
                <td class="p-2 border"><input data-field="range" value="${escapeHtml(service.range || '')}" class="w-full p-1 border rounded-md"></td>
                <td class="p-2 border">${escapeHtml(service.data.method || '-')}</td>
                <td class="p-2 border fee-cell ${saved.revisionItem ? '' : 'hidden'}">₱${Number(service.data.fee || 0).toFixed(2)}</td>
                <td class="p-2 border"><input type="number" min="1" data-field="quantity" value="${escapeHtml(service.quantity || '1')}" oninput="updateServiceTotal(this)" class="w-full p-1 border rounded-md"></td>
                <td class="p-2 border total-fee-cell ${saved.revisionItem ? '' : 'hidden'}">₱${(Number(service.data.fee || 0) * Number(service.quantity || 1)).toFixed(2)}</td>
                <td class="p-2 border text-center"><button type="button" onclick="window.removeServiceRow(this)" class="text-red-500 font-bold" aria-label="Remove service">✖</button></td>`;
            body.appendChild(row);
        }
        const input = item.querySelector('[data-field="images"]');
        if (input && saved.files?.length) {
            const transfer = new DataTransfer();
            saved.files.forEach(file => transfer.items.add(file));
            input.files = transfer.files;
            window.handleImagePreview(input);
        }
    }
    if (!draft.items?.length && requestType !== 'Reference Materials') window.addEquipmentItem(null, false);
    document.getElementById('draft-banner')?.classList.add('hidden');
    const status = document.getElementById('draft-status');
    if (status) status.textContent = 'Draft restored from this device.';
}

export async function discardQuoteDraft() {
    try {
        await deleteQuoteDraft();
        document.getElementById('draft-banner')?.classList.add('hidden');
        const status = document.getElementById('draft-status');
        if (status) status.textContent = 'Saved draft discarded.';
    } catch (error) {
        reportError('quote-draft:discardQuoteDraft', error);
        showAlert(`Could not discard draft: ${error.message}`);
    }
}
