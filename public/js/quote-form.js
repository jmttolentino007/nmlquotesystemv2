// --- NEW QUOTE FORM MODULE ---
import { supabase, db, doc, getDoc, createDoc, serverTimestamp } from './db.js';
import { reportError } from './error-log.js';
import { state, appId } from './state.js';
import { router } from './router.js';
import { showAlert, showSpinner, showConfirm, compressImage, escapeHtml } from './ui-helpers.js';
import { uploadFileToDrive } from './drive.js';
import { sendNewQuoteNotificationEmail, sendStaffNewQuoteNotification } from './email.js';
import { getQuoteDraft, deleteQuoteDraft, saveQuoteDraft, restoreQuoteDraft, discardQuoteDraft } from './quote-draft.js';

// Returns the next Transaction ID (NMLQ + yyyymmdd + 4-digit series that runs
// through the year), or null if no number could be reserved.
export async function generateNewQuoteId() {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const dateString = `${yyyy}${mm}${dd}`;
    const counterKey = String(yyyy); // daily_counters.date holds the year

    try {
        let count;
        // Preferred: one atomic increment in the database, so two submits at
        // the same moment can never get the same number.
        const { data, error } = await supabase.rpc('next_quote_number', { p_key: counterKey });
        if (!error) {
            count = data;
        } else if (error.code === 'PGRST202' || error.code === '42883') {
            // Function not installed yet (migration 20261203 not run): fall back to
            // read-then-write. A duplicate here is still caught when the quote is inserted.
            const { data: rows, error: readError } = await supabase
                .from('daily_counters').select('count').eq('date', counterKey).limit(1);
            if (readError) throw readError;
            count = (Number(rows?.[0]?.count) || 0) + 1;
            const { error: writeError } = await supabase
                .from('daily_counters').upsert({ date: counterKey, id: counterKey, count });
            if (writeError) throw writeError;
        } else {
            throw error;
        }
        if (!Number.isInteger(count) || count < 1) throw new Error(`Counter returned ${JSON.stringify(count)}`);
        return `NMLQ${dateString}${String(count).padStart(4, '0')}`;
    } catch (error) {
        reportError('generateNewQuoteId', error);
        return null;
    }
}

export function resetQuoteForm() {
    const quoteForm = document.getElementById('quote-form');
    if (quoteForm) {
        quoteForm.reset();
        delete quoteForm.dataset.revisedFromQuoteId;
    }
    document.getElementById('revision-banner')?.classList.add('hidden');
    document.getElementById('draft-banner')?.classList.add('hidden');
    const draftStatus = document.getElementById('draft-status');
    if (draftStatus) draftStatus.textContent = '';
    const equipmentList = document.getElementById('equipment-list');
    if (equipmentList) equipmentList.innerHTML = '';
    document.getElementById('reference-materials-list')?.replaceChildren();
    window.setQuoteRequestType?.('');
}

const REFERENCE_MATERIALS_LAB = 'Metrology in Chemistry';
const REFERENCE_MATERIALS_TYPE = 'Reference Materials';

function referenceKey(name, range) {
    return `${name}\u0000${range}`;
}

function renderReferenceMaterials(selectedMaterials = []) {
    const tbody = document.getElementById('reference-materials-list');
    if (!tbody) return;
    const selected = new Map(selectedMaterials.map(material => [referenceKey(material.sampleName, material.range), material]));
    const products = Object.entries(state.calibrationData?.[REFERENCE_MATERIALS_LAB]?.[REFERENCE_MATERIALS_TYPE] || {})
        .flatMap(([sampleName, variants]) => variants.map(variant => ({ sampleName, ...variant })))
        .sort((a, b) => a.sampleName.localeCompare(b.sampleName) || (a.range || '').localeCompare(b.range || ''));

    tbody.innerHTML = products.length ? products.map(product => {
        const saved = selected.get(referenceKey(product.sampleName, product.range || '')) || {};
        return `<tr data-reference-material-row data-reference-name="${escapeHtml(product.sampleName)}" data-reference-range="${escapeHtml(product.range || '')}" data-reference-method="${escapeHtml(product.method || '')}" data-reference-fee="${Number(product.fee) || 0}" data-source-service-id="${escapeHtml(saved.sourceServiceId || '')}">
            <td class="p-3 font-medium text-gray-800">${escapeHtml(product.sampleName)}</td>
            <td class="p-3 text-gray-600">${escapeHtml(product.range || '—')}</td>
            <td class="p-3"><input type="number" min="0" step="1" value="${Math.max(0, Number(saved.quantity) || 0)}" data-reference-quantity aria-label="Quantity for ${escapeHtml(product.sampleName)}" class="w-24 p-2 border border-gray-300 rounded-md"></td>
        </tr>`;
    }).join('') : '<tr><td colspan="3" class="p-4 text-center text-amber-700">Reference Materials are not loaded. Please contact the laboratory.</td></tr>';
}

export function setQuoteRequestType(type, selectedMaterials) {
    const form = document.getElementById('quote-form');
    if (!form) return;
    const typeInput = form.querySelector(`input[name="requestType"][value="${type}"]`);
    form.querySelectorAll('input[name="requestType"]').forEach(input => { input.checked = input === typeInput; });

    const calibrationPanel = document.getElementById('calibration-request-fields');
    const materialsPanel = document.getElementById('reference-material-request-fields');
    const updatePanel = (panel, active) => {
        if (!panel) return;
        panel.classList.toggle('hidden', !active);
        panel.querySelectorAll('input, select, textarea, button').forEach(control => { control.disabled = !active; });
    };
    updatePanel(calibrationPanel, type === 'Calibration/Testing');
    updatePanel(materialsPanel, type === REFERENCE_MATERIALS_TYPE);

    if (type === REFERENCE_MATERIALS_TYPE) {
        const tbody = document.getElementById('reference-materials-list');
        if (selectedMaterials === undefined) {
            selectedMaterials = [...(tbody?.querySelectorAll('[data-reference-material-row]') || [])].map(row => ({
                sampleName: row.dataset.referenceName,
                range: row.dataset.referenceRange,
                quantity: row.querySelector('[data-reference-quantity]')?.value,
                sourceServiceId: row.dataset.sourceServiceId
            }));
        }
        renderReferenceMaterials(selectedMaterials);
    }
}

export async function startQuoteRevision(quoteId) {
    if (!state.currentUser || state.isStaffUser) return;
    try {
        const sourceSnap = await getDoc(doc(db, `artifacts/${appId}/public/data/quotations`, quoteId));
        if (!sourceSnap.exists()) throw new Error('Quotation not found.');
        const source = sourceSnap.data();
        if (source.creatorId !== state.currentUser.uid || source.status !== 'Completed') {
            throw new Error('Only your completed quotations can be copied.');
        }
        state.revisionSource = { id: quoteId, ...source };
        router.navigate('/new-quote');
    } catch (error) {
        reportError('quote-form:startQuoteRevision', error);
        showAlert(error.message || 'Could not copy this quotation.');
    }
}

export async function prefillRevisionQuoteForm() {
    const source = state.revisionSource;
    state.revisionSource = null;
    if (!source) {
        setQuoteRequestType('');
        window.addEquipmentItem?.(null, false);
        try {
            if (await getQuoteDraft()) document.getElementById('draft-banner')?.classList.remove('hidden');
        } catch { /* Private browsing may disable local draft storage. */ }
        return;
    }

    const form = document.getElementById('quote-form');
    form.dataset.revisedFromQuoteId = source.id;
    for (const [field, value] of Object.entries({
        salutation: source.salutation,
        customerName: source.customerName,
        customerPosition: source.customerPosition,
        companyName: source.companyName,
        customerAddress: source.customerAddress
    })) {
        const input = document.getElementById(field);
        if (input) input.value = value || '';
    }
    const banner = document.getElementById('revision-banner');
    if (banner) {
        banner.textContent = `New request based on completed quotation ${source.id}. Remove or edit items and services below. Copied unit prices are retained; staff will review and mark the new quotation ready.`;
        banner.classList.remove('hidden');
    }

    const referenceItems = (source.equipment || []).filter(item => item.requestType === REFERENCE_MATERIALS_TYPE ||
        (item.services || []).some(service => service.sampleType === REFERENCE_MATERIALS_TYPE));
    if (source.requestType === REFERENCE_MATERIALS_TYPE || referenceItems.length) {
        setQuoteRequestType(REFERENCE_MATERIALS_TYPE, referenceItems.flatMap(item => (item.services || [])
            .filter(service => service.sampleType === REFERENCE_MATERIALS_TYPE).map(service => ({
                sampleName: service.serviceName,
                range: service.range || '',
                quantity: service.quantity || 1,
                sourceServiceId: service.id || ''
            }))));
        return;
    }
    setQuoteRequestType('Calibration/Testing');

    for (const original of source.equipment || []) {
        if (original.isNotOffered) continue;
        window.addEquipmentItem?.(original, false);
        const item = document.querySelector('#equipment-list > .equipment-item:last-child');
        if (!item) continue;
        const labSelect = item.querySelector('[data-field="calib-type"]');
        if (original.laboratory && ![...labSelect.options].some(option => option.value === original.laboratory)) {
            labSelect.add(new Option(original.laboratory, original.laboratory));
        }
        labSelect.value = original.laboratory || '';
        item.dataset.revisionItem = 'true';
        item.dataset.sourceItemId = original.id;
        item.dataset.existingImages = JSON.stringify(Array.isArray(original.imageUrls) ? original.imageUrls : (original.imageUrl ? [original.imageUrl] : []));
        const table = item.querySelector('table');
        table.querySelectorAll('thead th:nth-child(4), thead th:nth-child(6)').forEach(cell => cell.classList.remove('hidden'));
        table.querySelectorAll('.fee-cell, .total-fee-cell').forEach(cell => cell.classList.remove('hidden'));
        const body = item.querySelector('[data-table="services"]');
        for (const service of original.services || []) {
            if (service.serviceOffered === false) continue;
            const row = document.createElement('tr');
            row.className = 'service-row';
            Object.assign(row.dataset, {
                sampleName: service.serviceName || '',
                range: service.range || '',
                method: service.method || '',
                fee: String(service.price || 0),
                laboratory: service.laboratory || original.laboratory || '',
                sampleType: service.sampleType || '',
                nominalValue: service.nominalValue || '',
                isOnsite: service.isOnsite ? 'true' : 'false',
                onsiteFee: String(service.onsiteFee || 0)
            });
            if (service.id) row.dataset.sourceServiceId = service.id;
            const quantity = service.quantity || 1;
            row.innerHTML = `
                <td class="p-2 border">${escapeHtml(service.serviceName || '')}<span class="block text-xs text-blue-700">${escapeHtml(service.laboratory || original.laboratory || '')}</span></td>
                <td class="p-2 border"><input data-field="range" value="${escapeHtml(service.range || '')}" aria-label="Range or calibration point" class="w-full p-1 border rounded-md"></td>
                <td class="p-2 border">${escapeHtml(service.method || '-')}</td>
                <td class="p-2 border fee-cell">₱${Number(service.price || 0).toFixed(2)}</td>
                <td class="p-2 border"><input type="number" value="${quantity}" min="1" data-field="quantity" oninput="updateServiceTotal(this)" class="w-full p-1 border rounded-md"></td>
                <td class="p-2 border total-fee-cell">₱${(Number(service.price || 0) * quantity).toFixed(2)}</td>
                <td class="p-2 border text-center"><button type="button" onclick="window.removeServiceRow(this)" class="text-red-500 hover:text-red-700 font-bold" aria-label="Remove service">✖</button></td>`;
            body.appendChild(row);
        }
    }
    if (!document.querySelector('#equipment-list > .equipment-item')) window.addEquipmentItem?.(null, false);
}

export async function handleNewQuoteRequest() {
    state.revisionSource = null;
    if (state.currentUser && state.isStaffUser) {
        const changeRole = await showConfirm("You are currently in Staff mode. To request a quote, you need to switch to Customer mode. This requires signing out and signing back in. Would you like to proceed?", "Switch Role");
        if (changeRole) {
            if (window.signOutUser) window.signOutUser();
        }
        return;
    }

    if (state.currentUser) {
        router.navigate('/new-quote');
    } else {
        sessionStorage.setItem('postLoginRedirect', '#/new-quote');
        if (window.openEmailAuthModal) window.openEmailAuthModal('customer');
    }
}

export async function handleNewQuoteWithEmail() {
    state.revisionSource = null;
    if (state.currentUser && state.isStaffUser) {
        const changeRole = await showConfirm("You are currently in Staff mode. To request a quote, you need to switch to Customer mode. This requires signing out and signing back in. Would you like to proceed?", "Switch Role");
        if (changeRole) {
            if (window.signOutUser) window.signOutUser();
        }
        return;
    }

    if (state.currentUser) {
        router.navigate('/new-quote');
    } else {
        sessionStorage.setItem('postLoginRedirect', '#/new-quote');
        if (window.openEmailAuthModal) window.openEmailAuthModal('customer');
    }
}

export function validateRequestForm(form) {
    const errors = document.getElementById('quote-form-errors');
    const invalid = [...form.querySelectorAll('input, select, textarea')].filter(field => field.willValidate && !field.checkValidity());
    const requestType = form.querySelector('input[name="requestType"]:checked')?.value || '';
    const equipmentCount = form.querySelectorAll('#equipment-list > .equipment-item').length;
    const selectedReferenceMaterials = [...form.querySelectorAll('[data-reference-material-row]')]
        .filter(row => Number(row.querySelector('[data-reference-quantity]')?.value) > 0);
    const itemCount = requestType === REFERENCE_MATERIALS_TYPE ? selectedReferenceMaterials.length
        : requestType === 'Calibration/Testing' ? equipmentCount : 0;

    form.querySelectorAll('[aria-invalid="true"]').forEach(field => {
        field.classList.remove('border-red-500', 'ring-1', 'ring-red-500');
        field.removeAttribute('aria-invalid');
    });
    form.querySelectorAll('.equipment-item').forEach(item => item.classList.remove('border-red-500'));
    document.getElementById('request-type-choice')?.classList.remove('border-red-500');
    document.getElementById('reference-materials-quantity-fields')?.classList.remove('border-red-500', 'ring-1', 'ring-red-500');

    if (!invalid.length && itemCount) {
        errors.classList.add('hidden');
        errors.textContent = '';
        return true;
    }

    const labels = invalid.map(field => {
        field.classList.add('border-red-500', 'ring-1', 'ring-red-500');
        field.setAttribute('aria-invalid', 'true');
        const item = field.closest('.equipment-item');
        if (item) {
            item.classList.add('border-red-500');
            const content = item.firstElementChild?.nextElementSibling;
            content?.classList.remove('hidden');
            const icon = item.firstElementChild?.querySelector('svg');
            if (icon) icon.style.transform = 'rotate(0deg)';
        }
        const label = field.id && form.querySelector(`label[for="${field.id}"]`);
        const name = field.name === 'requestType' ? 'Request type'
            : field.id === 'terms-agree' ? 'Privacy policy and terms agreement'
            : field.placeholder?.replace(/\s*\*$/, '') || label?.textContent.trim() || 'Required field';
        return item ? `Item ${[...item.parentElement.children].indexOf(item) + 1}: ${name}` : name;
    });
    if (!requestType) document.getElementById('request-type-choice')?.classList.add('border-red-500');
    if (requestType === REFERENCE_MATERIALS_TYPE && !itemCount) {
        const quantityFields = document.getElementById('reference-materials-quantity-fields');
        quantityFields?.classList.add('border-red-500', 'ring-1', 'ring-red-500');
    }
    if (!invalid.length && !itemCount && requestType === REFERENCE_MATERIALS_TYPE) {
        errors.textContent = 'Enter a quantity greater than zero for at least one Reference Material.';
        errors.classList.remove('hidden');
        const target = form.querySelector('[data-reference-quantity]') || document.getElementById('reference-materials-quantity-fields');
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target?.focus?.({ preventScroll: true });
        return false;
    }
    const missingItems = requestType === REFERENCE_MATERIALS_TYPE && !itemCount
        ? 'Select a quantity greater than zero for at least one Reference Material.'
        : requestType === 'Calibration/Testing' && !itemCount ? 'Please add at least one equipment item.' : '';
    errors.textContent = labels.length
        ? `Please complete or correct the highlighted fields: ${labels.join(', ')}.${missingItems ? ` ${missingItems}` : ''}`
        : missingItems;
    errors.classList.remove('hidden');
    const target = invalid[0] || errors;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (invalid[0]) invalid[0].focus({ preventScroll: true });
    return false;
}

export function initQuoteFormListeners() {
    const quoteForm = document.getElementById('quote-form');
    if (quoteForm) {
        quoteForm.addEventListener('input', (e) => {
            if (e.target.matches('[aria-invalid="true"]') && e.target.checkValidity()) {
                e.target.classList.remove('border-red-500', 'ring-1', 'ring-red-500');
                e.target.removeAttribute('aria-invalid');
                const item = e.target.closest('.equipment-item');
                if (item && !item.querySelector('[aria-invalid="true"]')) item.classList.remove('border-red-500');
            }
            if (e.target.matches('[data-reference-quantity]') && Number(e.target.value) > 0) {
                document.getElementById('reference-materials-quantity-fields')?.classList.remove('border-red-500', 'ring-1', 'ring-red-500');
            }
        });
        quoteForm.addEventListener('change', (e) => {
            if (e.target.matches('[aria-invalid="true"]') && e.target.checkValidity()) {
                e.target.classList.remove('border-red-500', 'ring-1', 'ring-red-500');
                e.target.removeAttribute('aria-invalid');
            }
            if (e.target.name === 'requestType') document.getElementById('request-type-choice')?.classList.remove('border-red-500');
            if (e.target.matches('[data-reference-quantity]') && Number(e.target.value) > 0) {
                document.getElementById('reference-materials-quantity-fields')?.classList.remove('border-red-500', 'ring-1', 'ring-red-500');
            }
        });
        quoteForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!validateRequestForm(quoteForm)) return;
            if (!state.currentUser) {
                showAlert("Please sign in to submit a quote.", "Authentication Required");
                handleNewQuoteRequest();
                return;
            }

            showSpinner(true, 'Generating Transaction ID...');
            let quoteId = await generateNewQuoteId();
            if (!quoteId) {
                showAlert("Could not generate a Transaction ID. Please try again.");
                showSpinner(false);
                return;
            }

            showSpinner(true, 'Saving quote...');

            try {
                let sourceQuote = null;
                if (quoteForm.dataset.revisedFromQuoteId) {
                    const sourceSnap = await getDoc(doc(db, `artifacts/${appId}/public/data/quotations`, quoteForm.dataset.revisedFromQuoteId));
                    if (!sourceSnap.exists()) throw new Error('Original quotation not found.');
                    sourceQuote = sourceSnap.data();
                    if (sourceQuote.creatorId !== state.currentUser.uid || sourceQuote.status !== 'Completed') {
                        throw new Error('The original quotation is no longer available for copying.');
                    }
                }
                const equipmentItems = [];
                const requestType = quoteForm.querySelector('input[name="requestType"]:checked')?.value;
                if (requestType === REFERENCE_MATERIALS_TYPE) {
                    const selectedRows = [...document.querySelectorAll('[data-reference-material-row]')]
                        .filter(row => Number(row.querySelector('[data-reference-quantity]')?.value) > 0);
                    const sourceServices = (sourceQuote?.equipment || []).flatMap(item => item.services || []);
                    selectedRows.forEach(row => {
                        const sourceService = sourceServices.find(service => service.id === row.dataset.sourceServiceId);
                        if (row.dataset.sourceServiceId && !sourceService) throw new Error('A copied reference material is no longer in the original quotation.');
                        const service = {
                            id: window.uuid.v4(),
                            serviceName: row.dataset.referenceName,
                            range: row.dataset.referenceRange || '',
                            method: row.dataset.referenceMethod || '',
                            laboratory: REFERENCE_MATERIALS_LAB,
                            sampleType: REFERENCE_MATERIALS_TYPE,
                            price: sourceService ? Number(sourceService.price) || 0 : Number(row.dataset.referenceFee) || 0,
                            quantity: Math.max(1, parseInt(row.querySelector('[data-reference-quantity]').value, 10) || 1),
                            staffNotes: '', isReady: false, readyBy: '', readyAt: null, assignedStaff: '',
                            isOnsite: false, onsiteFee: 0, serviceOffered: true
                        };
                        equipmentItems.push({
                            id: window.uuid.v4(),
                            requestType: REFERENCE_MATERIALS_TYPE,
                            name: row.dataset.referenceName,
                            laboratory: REFERENCE_MATERIALS_LAB,
                            make: '', model: '', sn: '', id_no: '', notes: '', remarks: '',
                            imageUrls: [], imageUrl: '', services: [service],
                            isReady: false, isNotOffered: false, readyBy: '', readyAt: null
                        });
                    });
                } else {
                const itemNodes = document.querySelectorAll('#equipment-list > .equipment-item');

                for (const itemNode of itemNodes) {
                    const name = itemNode.querySelector('[data-field="name"]').value;
                    const laboratory = itemNode.querySelector('[data-field="calib-type"]').value;
                    if (name) {
                        const sourceItem = sourceQuote?.equipment?.find(item => item.id === itemNode.dataset.sourceItemId);
                        if (itemNode.dataset.sourceItemId && !sourceItem) throw new Error('A copied item is no longer in the original quotation.');
                        const services = [];
                        itemNode.querySelectorAll('.service-row').forEach(serviceRow => {
                            const quantity = Math.max(1, parseInt(serviceRow.querySelector('[data-field="quantity"]').value, 10) || 1);
                            const sourceService = sourceItem?.services?.find(service => service.id === serviceRow.dataset.sourceServiceId);
                            if (serviceRow.dataset.sourceServiceId && !sourceService) throw new Error('A copied service is no longer in the original quotation.');
                            const price = sourceService ? Number(sourceService.price) || 0 : parseFloat(serviceRow.dataset.fee) || 0;
                            services.push({
                                id: window.uuid.v4(),
                                serviceName: sourceService?.serviceName || serviceRow.dataset.sampleName,
                                range: serviceRow.querySelector('[data-field="range"]')?.value?.trim() ?? serviceRow.dataset.range ?? '',
                                method: sourceService?.method || serviceRow.dataset.method || '',
                                laboratory: sourceService?.laboratory || serviceRow.dataset.laboratory || laboratory,
                                sampleType: sourceService?.sampleType || serviceRow.dataset.sampleType || '',
                                nominalValue: sourceService?.nominalValue || serviceRow.dataset.nominalValue || '',
                                price: price,
                                quantity: quantity,
                                staffNotes: '',
                                isReady: false,
                                readyBy: '',
                                readyAt: null,
                                assignedStaff: '',
                                isOnsite: sourceService ? Boolean(sourceService.isOnsite) : serviceRow.dataset.isOnsite === 'true',
                                onsiteFee: sourceService ? Number(sourceService.onsiteFee) || 0 : parseFloat(serviceRow.dataset.onsiteFee) || 0,
                                serviceOffered: true
                            });
                        });

                        // Handle Image Uploads
                        const imageInput = itemNode.querySelector('[data-field="images"]');
                        const imageUrls = JSON.parse(itemNode.dataset.existingImages || '[]');
                        if (imageInput && imageInput.files.length > 0) {
                            for (let i = 0; i < imageInput.files.length; i++) {
                                const file = imageInput.files[i];
                                const compressedFile = await compressImage(file);

                                const fileExtension = compressedFile.name.split('.').pop() || 'jpg';
                                const uniqueFileName = `${window.uuid.v4()}.${fileExtension}`;

                                const renamedFile = new File([compressedFile], uniqueFileName, { type: compressedFile.type });
                                const url = await uploadFileToDrive(renamedFile, `quote_attachments/${quoteId}`);
                                imageUrls.push(url);
                            }
                        }

                        equipmentItems.push({
                            id: window.uuid.v4(),
                            name: name,
                            laboratory: laboratory,
                            make: itemNode.querySelector('[data-field="make"]').value,
                            model: itemNode.querySelector('[data-field="model"]').value,
                            sn: itemNode.querySelector('[data-field="sn"]').value,
                            id_no: itemNode.querySelector('[data-field="id_no"]').value,
                            notes: itemNode.querySelector('[data-field="notes"]').value,
                            remarks: itemNode.querySelector('[data-field="remarks"]')?.value || '',
                            imageUrls: imageUrls,
                            imageUrl: imageUrls.length > 0 ? imageUrls[0] : '',
                            services: services,
                            isReady: false,
                            isNotOffered: false,
                            readyBy: '',
                            readyAt: null,
                        });
                    }
                }
                }

                if (equipmentItems.length === 0) {
                    throw new Error(requestType === REFERENCE_MATERIALS_TYPE
                        ? 'Please select a quantity for at least one Reference Material.'
                        : 'Please add at least one piece of equipment.');
                }

                const quoteData = {
                    creatorId: state.currentUser.uid,
                    salutation: document.getElementById('salutation').value,
                    customerName: document.getElementById('customerName').value,
                    customerPosition: document.getElementById('customerPosition').value,
                    companyName: document.getElementById('companyName').value,
                    customerAddress: document.getElementById('customerAddress').value,
                    customerEmail: document.getElementById('customerEmail').value,
                    requestType,
                    equipment: equipmentItems,
                    status: 'New Request',
                    cancellationReason: '',
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                    isArchived: false,
                    logs: [
                        { action: 'Quote Created', user: 'Customer', timestamp: new Date() },
                        ...(quoteForm.dataset.revisedFromQuoteId ? [{ action: `Revised from completed quotation ${quoteForm.dataset.revisedFromQuoteId}`, user: 'Customer', timestamp: new Date() }] : [])
                    ],
                    messages: [],
                    totalPrice: 0,
                };

                // Insert (never upsert) so a duplicate Transaction ID can't overwrite
                // another request; if the ID is taken, reserve a new one and retry.
                for (let attempt = 1; ; attempt++) {
                    try {
                        await createDoc(doc(db, `artifacts/${appId}/public/data/quotations`, quoteId), quoteData);
                        break;
                    } catch (insertError) {
                        if (insertError?.code !== '23505' || attempt >= 3) throw insertError;
                        reportError('submitQuote: duplicate Transaction ID', insertError);
                        const retryId = await generateNewQuoteId();
                        if (!retryId) throw insertError;
                        quoteId = retryId;
                    }
                }

                // The request is saved even if email delivery fails.
                let emailFailed = false;
                try {
                    await sendNewQuoteNotificationEmail(quoteId, quoteData);
                } catch (emailError) {
                    reportError('quote-form:newQuoteEmail', emailError);
                    emailFailed = true;
                }
                // Notify metrology inbox — non-blocking, failure must not affect submission
                sendStaffNewQuoteNotification(quoteId, quoteData).catch(e => reportError('quote-form:staffNewQuoteEmail', e));

                sessionStorage.setItem('showSuccessMessage', emailFailed ? 'emailFailed' : 'true');
                await deleteQuoteDraft().catch(e => reportError('quote-form:deleteQuoteDraft', e));
                delete quoteForm.dataset.revisedFromQuoteId;
                router.navigate(`/quote/${quoteId}`);
            } catch (error) {
                reportError('quote-form:submitQuote', error);
                showAlert(error.message || "Error submitting quote. Please try again.", "Submission Failed");
            } finally {
                showSpinner(false);
            }
        });
    }
}

export function initQuoteFormGlobals() {
    window.handleNewQuoteRequest = handleNewQuoteRequest;
    window.handleNewQuoteWithEmail = handleNewQuoteWithEmail;
    window.resetQuoteForm = resetQuoteForm;
    window.generateNewQuoteId = generateNewQuoteId;
    window.startQuoteRevision = startQuoteRevision;
    window.prefillRevisionQuoteForm = prefillRevisionQuoteForm;
    window.setQuoteRequestType = setQuoteRequestType;
    window.saveQuoteDraft = saveQuoteDraft;
    window.restoreQuoteDraft = restoreQuoteDraft;
    window.discardQuoteDraft = discardQuoteDraft;
}
