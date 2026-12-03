// --- SERVICES CRUD MODULE ---
import { state } from './state.js';
import { showSpinner, showAlert, showConfirm, escapeHtml } from './ui-helpers.js';
import { supabase } from './db.js';
import { reportError } from './error-log.js';

function renderVariantRows(count) {
    const container = document.getElementById('add-service-variants-list');
    if (!container) return;
    let html = '';
    for (let i = 0; i < count; i++) {
        html += `
            <div class="grid grid-cols-3 gap-2 border rounded-md p-2 bg-gray-50">
                <div>
                    <label class="block text-xs font-medium text-gray-600 mb-1">Range/Capacity</label>
                    <input type="text" id="add-sv-range-${i}" class="w-full p-1.5 border rounded text-sm" placeholder="e.g. 0-25 mm">
                </div>
                <div>
                    <label class="block text-xs font-medium text-gray-600 mb-1">Method</label>
                    <input type="text" id="add-sv-method-${i}" class="w-full p-1.5 border rounded text-sm">
                </div>
                <div>
                    <label class="block text-xs font-medium text-gray-600 mb-1">Fee (PHP)</label>
                    <input type="number" id="add-sv-fee-${i}" step="0.01" class="w-full p-1.5 border rounded text-sm" placeholder="0.00">
                </div>
            </div>`;
    }
    container.innerHTML = html;
}

export async function loadServicesManagementPage() {
    const container = document.getElementById('staff-manage-services-content');
    if (!container) return;
    if (!state.isStaffUser) {
        container.innerHTML = '<p class="p-4 text-red-500">Access Denied.</p>';
        return;
    }

    await window.ensureCalibrationDataIsLoaded();
    renderServicesCRUD();
}

function renderServicesCRUD() {
    const treeContainer = document.getElementById('services-tree-container');
    const detailsContainer = document.getElementById('service-details-container');
    if (!treeContainer) return;

    const data = state.calibrationData;

    // Reset details panel
    if (detailsContainer) {
        detailsContainer.innerHTML = '<p class="text-gray-500 text-center pt-10">Select a sample name from the tree to view or edit its details.</p>';
    }

    if (!data || Object.keys(data).length === 0) {
        treeContainer.innerHTML = '<p class="text-gray-500 text-sm">No services data loaded.</p>';
        return;
    }

    let hasFallbackData = false;
    for (const calib in data) {
        for (const st in data[calib]) {
            for (const sn in data[calib][st]) {
                if (data[calib][st][sn].length > 0 && !data[calib][st][sn][0].id) {
                    hasFallbackData = true;
                    break;
                }
            }
            if (hasFallbackData) break;
        }
        if (hasFallbackData) break;
    }

    let html = '';
    
    if (hasFallbackData) {
        html += `
        <div class="mb-4 p-4 bg-yellow-50 border border-yellow-200 rounded-md shadow-sm">
            <div class="flex items-start">
                <div class="flex-shrink-0">
                    <svg class="h-5 w-5 text-yellow-400" fill="currentColor" viewBox="0 0 20 20">
                        <path fill-rule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clip-rule="evenodd"/>
                    </svg>
                </div>
                <div class="ml-3">
                    <h3 class="text-sm font-medium text-yellow-800">Local Data Mode</h3>
                    <div class="mt-2 text-sm text-yellow-700">
                        <p>You are currently viewing the default offline services. To edit or delete these services, you must first migrate them to the cloud database.</p>
                    </div>
                    <div class="mt-3">
                        <button onclick="window.migrateFallbackData()" class="bg-yellow-600 text-white text-xs font-bold py-1.5 px-3 rounded hover:bg-yellow-700 shadow-sm transition-colors">
                            Migrate All Services to Cloud
                        </button>
                    </div>
                </div>
            </div>
        </div>`;
    }

    for (const [calibType, sampleTypes] of Object.entries(data)) {
        html += `
            <div class="mb-3">
                <div class="flex justify-between items-center bg-blue-100 px-3 py-2 rounded font-bold text-blue-800 text-sm cursor-pointer select-none" onclick="this.nextElementSibling.classList.toggle('hidden')">
                    <span>${calibType}</span>
                    <button onclick="event.stopPropagation(); window.openAddServiceModal('${calibType.replace(/'/g, "\\'")}')" class="text-xs bg-blue-600 text-white px-2 py-0.5 rounded hover:bg-blue-700">+ Add</button>
                </div>
                <div class="ml-2 mt-1 space-y-1">`;
        for (const [sampleType, samples] of Object.entries(sampleTypes || {})) {
            html += `<p class="text-xs font-semibold text-gray-500 uppercase px-1 mt-2">${sampleType}</p>`;
            for (const [sampleName] of Object.entries(samples || {})) {
                const safeCT = calibType.replace(/'/g, "\\'");
                const safeST = sampleType.replace(/'/g, "\\'");
                const safeSN = sampleName.replace(/'/g, "\\'");
                html += `
                    <div class="flex justify-between items-center px-2 py-1 rounded hover:bg-gray-100 group cursor-pointer" onclick="window.showServiceDetails('${safeCT}','${safeST}','${safeSN}')">
                        <span class="text-sm text-gray-700 truncate">${sampleName}</span>
                        <button onclick="event.stopPropagation(); window.deleteService('${safeCT}','${safeST}','${safeSN}')" class="text-red-400 hover:text-red-600 text-xs opacity-0 group-hover:opacity-100 flex-shrink-0 ml-1" title="Delete">✕</button>
                    </div>`;
            }
        }
        html += `</div></div>`;
    }
    treeContainer.innerHTML = html;
}

export function showServiceDetails(calibType, sampleType, sampleName) {
    const detailsContainer = document.getElementById('service-details-container');
    if (!detailsContainer) return;

    const services = state.calibrationData[calibType]?.[sampleType]?.[sampleName];
    if (!services) return;

    let rows = services.map((s, idx) => `
        <tr class="border-b hover:bg-gray-50">
            <td class="py-2 px-3 text-sm">${s.range || '—'}</td>
            <td class="py-2 px-3 text-sm">${s.method || '—'}</td>
            <td class="py-2 px-3 text-sm font-mono text-green-700">₱${(s.fee || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })}</td>
            <td class="py-2 px-3 text-center">
                <button onclick="window.editServiceRow('${calibType.replace(/'/g,"\\'") }','${sampleType.replace(/'/g,"\\'")}','${sampleName.replace(/'/g,"\\'")}',${idx})" class="text-blue-600 hover:text-blue-800 text-xs font-semibold mr-2">Edit</button>
                <button onclick="window.deleteServiceRow('${calibType.replace(/'/g,"\\'") }','${sampleType.replace(/'/g,"\\'")}','${sampleName.replace(/'/g,"\\'")}',${idx})" class="text-red-500 hover:text-red-700 text-xs font-semibold">Del</button>
            </td>
        </tr>`).join('');

    detailsContainer.innerHTML = `
        <div class="flex justify-between items-start mb-4">
            <div>
                <h4 class="font-bold text-gray-800 text-lg">${sampleName}</h4>
                <p class="text-xs text-gray-500">${calibType} › ${sampleType}</p>
            </div>
            <button onclick="window.openAddServiceRowModal('${calibType.replace(/'/g,"\\'")}','${sampleType.replace(/'/g,"\\'")}','${sampleName.replace(/'/g,"\\'")}')" class="bg-green-600 text-white text-xs font-bold py-1.5 px-3 rounded hover:bg-green-700">+ Add Variant</button>
        </div>
        <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse text-sm">
                <thead class="bg-gray-100">
                    <tr>
                        <th class="py-2 px-3 font-semibold text-gray-600">Range / Capacity</th>
                        <th class="py-2 px-3 font-semibold text-gray-600">Method</th>
                        <th class="py-2 px-3 font-semibold text-gray-600">Fee (PHP)</th>
                        <th class="py-2 px-3 font-semibold text-gray-600 text-center">Actions</th>
                    </tr>
                </thead>
                <tbody>${rows || '<tr><td colspan="4" class="p-4 text-gray-400 text-center">No variants found.</td></tr>'}</tbody>
            </table>
        </div>`;
}

export async function editServiceRow(calibType, sampleType, sampleName, idx) {
    const services = state.calibrationData[calibType]?.[sampleType]?.[sampleName];
    if (!services || !services[idx]) return;
    const service = services[idx];

    // Populate the add-service-modal in edit mode
    const modal = document.getElementById('add-service-modal');
    if (!modal) return;

    if (!service.id) {
        showAlert('This service is from the local fallback data and cannot be edited. Please ensure the Supabase database is connected.');
        return;
    }

    document.getElementById('edit-service-id').value = service.id;
    document.getElementById('edit-calib-type').value = calibType;
    document.getElementById('edit-sample-type').value = sampleType;
    document.getElementById('edit-sample-name').value = sampleName;
    document.getElementById('edit-service-range').value = service.range || '';
    document.getElementById('edit-service-method').value = service.method || '';
    document.getElementById('edit-service-fee').value = service.fee || '';
    document.getElementById('add-service-modal-title').textContent = `Edit: ${sampleName}`;
    document.getElementById('add-service-form-mode').value = 'edit';

    // Show edit fields, hide new-service dropdowns
    document.getElementById('add-service-new-section').classList.add('hidden');
    document.getElementById('add-service-edit-section').classList.remove('hidden');

    modal.classList.remove('hidden');
}

export async function deleteServiceRow(calibType, sampleType, sampleName, idx) {
    const services = state.calibrationData[calibType]?.[sampleType]?.[sampleName];
    if (!services || !services[idx]) return;
    const service = services[idx];

    if (!service.id) {
        showAlert('This service is from the local fallback data and cannot be deleted. Please ensure the Supabase database is connected.');
        return;
    }

    const confirmed = await showConfirm(
        `Delete the variant "${service.range || sampleName}" (Fee: ₱${service.fee})?\n\nThis cannot be undone.`,
        'Delete Variant'
    );
    if (!confirmed) return;

    showSpinner(true, 'Deleting...');
    try {
        const { error } = await supabase.from('calibration_services').delete().eq('id', service.id);
        if (error) throw error;
        showAlert('Variant deleted.', 'Success');
        if (window.clearCalibrationDataCache) window.clearCalibrationDataCache();
        await window.ensureCalibrationDataIsLoaded();
        renderServicesCRUD();
        showServiceDetails(calibType, sampleType, sampleName);
    } catch (err) {
        reportError('services-crud:deleteServiceRow', err);
        showAlert('Failed to delete: ' + err.message);
    } finally {
        showSpinner(false);
    }
}

export async function openAddServiceModal(suggestedCalibType = '') {
    const modal = document.getElementById('add-service-modal');
    if (!modal) return;

    // Reset to "Add New Service" mode
    document.getElementById('add-service-modal-title').textContent = 'Add New Service';
    document.getElementById('add-service-form-mode').value = 'add';
    document.getElementById('add-service-new-section').classList.remove('hidden');
    document.getElementById('add-service-edit-section').classList.add('hidden');

    const calibTypeInput = document.getElementById('add-service-calib-type');
    const sampleTypeInput = document.getElementById('add-service-sample-type');
    const sampleNameInput = document.getElementById('add-service-new-name');
    
    const calibTypeList = document.getElementById('calib-types-list');
    const sampleTypeList = document.getElementById('sample-types-list');
    const sampleNameList = document.getElementById('sample-names-list');

    // Populate datalists
    if (calibTypeList) {
        calibTypeList.innerHTML = Object.keys(state.calibrationData || {}).sort().map(t => `<option value="${t}">`).join('');
    }
    if (sampleTypeList) sampleTypeList.innerHTML = '';
    if (sampleNameList) sampleNameList.innerHTML = '';

    calibTypeInput.value = suggestedCalibType || '';
    sampleTypeInput.value = '';
    sampleNameInput.value = '';

    calibTypeInput.oninput = () => {
        const type = calibTypeInput.value.trim();
        if (type && state.calibrationData[type]) {
            sampleTypeList.innerHTML = Object.keys(state.calibrationData[type]).sort().map(st => `<option value="${st}">`).join('');
        } else {
            sampleTypeList.innerHTML = '';
        }
        sampleTypeInput.value = '';
        sampleNameInput.value = '';
        sampleNameList.innerHTML = '';
    };

    sampleTypeInput.oninput = () => {
        const type = calibTypeInput.value.trim();
        const st = sampleTypeInput.value.trim();
        if (type && st && state.calibrationData[type]?.[st]) {
            sampleNameList.innerHTML = Object.keys(state.calibrationData[type][st]).sort().map(sn => `<option value="${sn}">`).join('');
        } else {
            sampleNameList.innerHTML = '';
        }
        sampleNameInput.value = '';
    };

    if (suggestedCalibType) calibTypeInput.oninput();

    // Reset variant rows
    const variantCountInput = document.getElementById('add-service-variant-count');
    if (variantCountInput) {
        variantCountInput.value = 1;
        variantCountInput.oninput = () => {
            const n = Math.max(1, Math.min(20, parseInt(variantCountInput.value) || 1));
            renderVariantRows(n);
        };
    }
    renderVariantRows(1);

    modal.classList.remove('hidden');
}

export async function openAddServiceRowModal(calibType, sampleType, sampleName) {
    const modal = document.getElementById('add-service-modal');
    if (!modal) return;

    document.getElementById('add-service-modal-title').textContent = `Add Variant to: ${sampleName}`;
    document.getElementById('add-service-form-mode').value = 'add-row';
    document.getElementById('add-service-new-section').classList.add('hidden');
    document.getElementById('add-service-edit-section').classList.remove('hidden');

    document.getElementById('edit-service-id').value = '';
    document.getElementById('edit-calib-type').value = calibType;
    document.getElementById('edit-sample-type').value = sampleType;
    document.getElementById('edit-sample-name').value = sampleName;
    document.getElementById('edit-service-range').value = '';
    document.getElementById('edit-service-method').value = '';
    document.getElementById('edit-service-fee').value = '';

    modal.classList.remove('hidden');
}

export async function saveServiceForm(e) {
    e.preventDefault();
    const mode = document.getElementById('add-service-form-mode').value;

    if (mode === 'edit') {
        // Update existing row
        const id = document.getElementById('edit-service-id').value;
        const range = document.getElementById('edit-service-range').value.trim();
        const method = document.getElementById('edit-service-method').value.trim();
        const fee = parseFloat(document.getElementById('edit-service-fee').value) || 0;
        const sampleName = document.getElementById('edit-sample-name').value.trim();

        if (!id) { showAlert('No service ID found. Cannot update.'); return; }
        showSpinner(true, 'Updating...');
        try {
            const { error } = await supabase.from('calibration_services')
                .update({ sample_name: sampleName, range, method, fee })
                .eq('id', id);
            if (error) throw error;
            showAlert('Service updated!', 'Success');
            document.getElementById('add-service-modal').classList.add('hidden');
            if (window.clearCalibrationDataCache) window.clearCalibrationDataCache();
            await window.ensureCalibrationDataIsLoaded();
            renderServicesCRUD();
            showServiceDetails(document.getElementById('edit-calib-type').value, document.getElementById('edit-sample-type').value, sampleName);
        } catch (err) {
            reportError('services-crud:saveServiceForm', err);
            showAlert('Failed to update: ' + err.message);
        } finally { showSpinner(false); }

    } else if (mode === 'add-row') {
        // Insert new variant row for existing sample name
        const calibType = document.getElementById('edit-calib-type').value;
        const sampleType = document.getElementById('edit-sample-type').value;
        const sampleName = document.getElementById('edit-sample-name').value.trim();
        const range = document.getElementById('edit-service-range').value.trim();
        const method = document.getElementById('edit-service-method').value.trim();
        const fee = parseFloat(document.getElementById('edit-service-fee').value) || 0;

        showSpinner(true, 'Saving...');
        try {
            const { error } = await supabase.from('calibration_services').insert({
                calib_type: calibType, sample_type: sampleType, sample_name: sampleName, range, method, fee
            });
            if (error) throw error;
            showAlert('Variant added!', 'Success');
            document.getElementById('add-service-modal').classList.add('hidden');
            if (window.clearCalibrationDataCache) window.clearCalibrationDataCache();
            await window.ensureCalibrationDataIsLoaded();
            renderServicesCRUD();
            showServiceDetails(calibType, sampleType, sampleName);
        } catch (err) {
            reportError('services-crud:saveServiceForm', err);
            showAlert('Failed to add variant: ' + err.message);
        } finally { showSpinner(false); }

    } else {
        // Add brand-new service (with multi-variant support)
        const calibType = document.getElementById('add-service-calib-type').value.trim() || 'General';
        const sampleType = document.getElementById('add-service-sample-type').value.trim() || 'General';
        const sampleName = document.getElementById('add-service-new-name').value.trim();

        if (!sampleName) { showAlert('Please enter a sample name.'); return; }

        const variantCount = parseInt(document.getElementById('add-service-variant-count')?.value) || 1;
        const rows = [];
        for (let i = 0; i < variantCount; i++) {
            rows.push({
                calib_type: calibType,
                sample_type: sampleType,
                sample_name: sampleName,
                range: document.getElementById(`add-sv-range-${i}`)?.value.trim() || '',
                method: document.getElementById(`add-sv-method-${i}`)?.value.trim() || '',
                fee: parseFloat(document.getElementById(`add-sv-fee-${i}`)?.value) || 0
            });
        }

        showSpinner(true, 'Saving...');
        try {
            const { error } = await supabase.from('calibration_services').insert(rows);
            if (error) throw error;
            showAlert(`${rows.length} variant${rows.length > 1 ? 's' : ''} added!`, 'Success');
            document.getElementById('add-service-modal').classList.add('hidden');
            if (window.clearCalibrationDataCache) window.clearCalibrationDataCache();
            await window.ensureCalibrationDataIsLoaded();
            renderServicesCRUD();
        } catch (err) {
            reportError('services-crud:saveServiceForm', err);
            showAlert('Failed to save: ' + err.message);
        } finally { showSpinner(false); }
    }
}

export async function deleteService(calibType, sampleType, sampleName) {
    const services = state.calibrationData[calibType]?.[sampleType]?.[sampleName];
    if (!services || services.length === 0) return;

    // Reject if we don't have IDs (meaning fallback data is active)
    const validIds = services.map(s => s.id).filter(Boolean);
    if (validIds.length === 0) {
        showAlert('These services are from the local fallback data and cannot be deleted. Please ensure the Supabase database is connected.');
        return;
    }

    const confirmed = await showConfirm(
        `Delete ALL variants of "${sampleName}"?\n\nThis removes ${validIds.length} row(s) from the database.`,
        'Delete Service'
    );
    if (!confirmed) return;

    showSpinner(true, 'Deleting...');
    try {
        const { error } = await supabase.from('calibration_services').delete().in('id', validIds);
        if (error) throw error;
        showAlert('Service deleted.', 'Success');
        if (window.clearCalibrationDataCache) window.clearCalibrationDataCache();
        await window.ensureCalibrationDataIsLoaded();
        renderServicesCRUD();
        const detailsContainer = document.getElementById('service-details-container');
        if (detailsContainer) {
            detailsContainer.innerHTML = '<p class="text-gray-500 text-center pt-10">Select a sample name from the tree to view or edit its details.</p>';
        }
    } catch (err) {
        reportError('services-crud:deleteService', err);
        showAlert('Failed to delete: ' + err.message);
    } finally { showSpinner(false); }
}

// ============================================================================
// CSV / JSON IMPORT & EXPORT
// ============================================================================

function flattenServicesData() {
    const rows = [];
    for (const [calibType, sampleTypes] of Object.entries(state.calibrationData || {})) {
        for (const [sampleType, samples] of Object.entries(sampleTypes || {})) {
            for (const [sampleName, services] of Object.entries(samples || {})) {
                for (const s of (services || [])) {
                    rows.push({
                        id: s.id || '',
                        calib_type: calibType,
                        sample_type: sampleType,
                        sample_name: sampleName,
                        range: s.range || '',
                        method: s.method || '',
                        fee: s.fee ?? 0
                    });
                }
            }
        }
    }
    return rows;
}

function csvEscape(val) {
    const str = String(val ?? '');
    return (str.includes(',') || str.includes('"') || str.includes('\n'))
        ? `"${str.replace(/"/g, '""')}"`
        : str;
}

function parseCSV(text) {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim().split('\n');
    const parseRow = (line) => {
        const fields = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
                if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
                else inQuotes = !inQuotes;
            } else if (ch === ',' && !inQuotes) {
                fields.push(current.trim());
                current = '';
            } else {
                current += ch;
            }
        }
        fields.push(current.trim());
        return fields;
    };
    const headers = parseRow(lines[0] || '');
    const rows = lines.slice(1).filter(l => l.trim()).map(l => {
        const vals = parseRow(l);
        const obj = {};
        headers.forEach((h, i) => { obj[h] = vals[i] !== undefined ? vals[i] : ''; });
        return obj;
    });
    return { headers, rows };
}

function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

export function exportServicesToCSV() {
    const rows = flattenServicesData();
    if (rows.length === 0) { showAlert('No services data to export.', 'Info'); return; }
    const headers = ['id', 'calib_type', 'sample_type', 'sample_name', 'range', 'method', 'fee'];
    const csv = [headers.join(','), ...rows.map(r => headers.map(h => csvEscape(r[h])).join(','))].join('\r\n');
    triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
        `NMLPhil_Services_${new Date().toISOString().split('T')[0]}.csv`);
}

export function backupServicesToJSON() {
    const rows = flattenServicesData();
    if (rows.length === 0) { showAlert('No services data to back up.', 'Info'); return; }
    triggerDownload(new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json;charset=utf-8;' }),
        `NMLPhil_Services_Backup_${new Date().toISOString().split('T')[0]}.json`);
}

let _pendingImportRows = null;

export function triggerServicesCSVImport() {
    const input = document.getElementById('services-csv-import-input');
    if (input) { input.value = ''; input.click(); }
}

export async function previewServicesCSVImport(fileInput) {
    const file = fileInput.files[0];
    if (!file) return;

    const { headers, rows } = parseCSV(await file.text());
    const required = ['calib_type', 'sample_type', 'sample_name', 'fee'];
    const missing = required.filter(h => !headers.includes(h));
    if (missing.length > 0) {
        showAlert(`Invalid CSV — missing columns: ${missing.join(', ')}`, 'Error');
        return;
    }

    const existingIds = new Set();
    for (const ct of Object.values(state.calibrationData || {}))
        for (const st of Object.values(ct || {}))
            for (const services of Object.values(st || {}))
                for (const s of (services || []))
                    if (s.id) existingIds.add(String(s.id));

    const toUpdate = [], toInsert = [], unknownId = [];
    rows.forEach((row, i) => {
        const id = String(row.id || '').trim();
        const tagged = { ...row, _rowNum: i + 2 };
        if (!id) toInsert.push(tagged);
        else if (existingIds.has(id)) toUpdate.push(tagged);
        else unknownId.push(tagged);
    });

    _pendingImportRows = { toUpdate, toInsert, unknownId };

    const modal = document.getElementById('services-import-modal');
    const summaryEl = document.getElementById('services-import-summary');
    const tableEl = document.getElementById('services-import-preview-table');
    if (!modal || !summaryEl || !tableEl) return;

    const parts = [];
    if (toUpdate.length) parts.push(`<span class="text-blue-700 font-semibold">${toUpdate.length} update${toUpdate.length !== 1 ? 's' : ''}</span>`);
    if (toInsert.length) parts.push(`<span class="text-green-700 font-semibold">${toInsert.length} new insert${toInsert.length !== 1 ? 's' : ''}</span>`);
    if (unknownId.length) parts.push(`<span class="text-yellow-700 font-semibold">${unknownId.length} unknown ID (inserted as new)</span>`);
    summaryEl.innerHTML = `${rows.length} rows total — ${parts.join(', ')} &nbsp;·&nbsp; <em>A backup is auto-downloaded before applying.</em>`;

    const rowHtml = (row, bg, badge) => `
        <tr class="${bg} border-b border-gray-100 text-xs">
            <td class="px-2 py-1 text-gray-400 font-mono">${row._rowNum}</td>
            <td class="px-2 py-1">${badge}</td>
            <td class="px-2 py-1">${escapeHtml(row.calib_type || '')}</td>
            <td class="px-2 py-1">${escapeHtml(row.sample_type || '')}</td>
            <td class="px-2 py-1 font-medium">${escapeHtml(row.sample_name || '')}</td>
            <td class="px-2 py-1">${escapeHtml(row.range || '')}</td>
            <td class="px-2 py-1">${escapeHtml(row.method || '')}</td>
            <td class="px-2 py-1 text-right font-mono">₱${parseFloat(row.fee || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })}</td>
        </tr>`;

    let html = `<table class="w-full text-left border-collapse">
        <thead class="bg-gray-100 sticky top-0 z-10">
            <tr class="text-xs font-semibold text-gray-600">
                <th class="px-2 py-2">Row</th><th class="px-2 py-2">Action</th>
                <th class="px-2 py-2">Calib Type</th><th class="px-2 py-2">Sample Type</th>
                <th class="px-2 py-2">Sample Name</th><th class="px-2 py-2">Range</th>
                <th class="px-2 py-2">Method</th><th class="px-2 py-2 text-right">Fee</th>
            </tr>
        </thead><tbody>`;
    toUpdate.forEach(r => { html += rowHtml(r, 'bg-blue-50', '<span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-bold text-xs">UPDATE</span>'); });
    toInsert.forEach(r => { html += rowHtml(r, 'bg-green-50', '<span class="px-1.5 py-0.5 rounded bg-green-100 text-green-700 font-bold text-xs">INSERT</span>'); });
    unknownId.forEach(r => { html += rowHtml(r, 'bg-yellow-50', '<span class="px-1.5 py-0.5 rounded bg-yellow-100 text-yellow-700 font-bold text-xs">INSERT*</span>'); });
    html += '</tbody></table>';

    tableEl.innerHTML = html;
    modal.classList.remove('hidden');
}

export async function applyServicesImport() {
    if (!_pendingImportRows) return;
    const { toUpdate, toInsert, unknownId } = _pendingImportRows;

    backupServicesToJSON();
    document.getElementById('services-import-modal')?.classList.add('hidden');
    showSpinner(true, 'Applying import...');
    try {
        for (const row of toUpdate) {
            const { error } = await supabase.from('calibration_services').update({
                calib_type: row.calib_type, sample_type: row.sample_type,
                sample_name: row.sample_name, range: row.range || '',
                method: row.method || '', fee: parseFloat(row.fee) || 0
            }).eq('id', row.id);
            if (error) throw error;
        }

        const allInserts = [...toInsert, ...unknownId].map(row => ({
            calib_type: row.calib_type, sample_type: row.sample_type,
            sample_name: row.sample_name, range: row.range || '',
            method: row.method || '', fee: parseFloat(row.fee) || 0
        }));
        for (let i = 0; i < allInserts.length; i += 50) {
            const { error } = await supabase.from('calibration_services').insert(allInserts.slice(i, i + 50));
            if (error) throw error;
        }

        _pendingImportRows = null;
        showAlert(`Import complete — ${toUpdate.length} updated, ${allInserts.length} inserted.`, 'Success');
        if (window.clearCalibrationDataCache) window.clearCalibrationDataCache();
        await window.ensureCalibrationDataIsLoaded();
        renderServicesCRUD();
    } catch (err) {
        reportError('services-crud:applyServicesImport', err);
        showAlert('Import failed: ' + err.message, 'Error');
    } finally {
        showSpinner(false);
    }
}

export function triggerServicesBackupRestore() {
    const input = document.getElementById('services-json-restore-input');
    if (input) { input.value = ''; input.click(); }
}

export async function restoreServicesFromJSON(fileInput) {
    const file = fileInput.files[0];
    if (!file) return;

    let rows;
    try {
        rows = JSON.parse(await file.text());
        if (!Array.isArray(rows)) throw new Error('File must contain a JSON array.');
    } catch (e) {
        showAlert('Invalid backup file: ' + e.message, 'Error');
        return;
    }

    const required = ['calib_type', 'sample_type', 'sample_name'];
    const missing = required.filter(k => !(k in (rows[0] || {})));
    if (missing.length > 0) {
        showAlert(`Backup file is missing fields: ${missing.join(', ')}`, 'Error');
        return;
    }

    const currentCount = flattenServicesData().length;
    const confirmed = await showConfirm(
        `This will DELETE all ${currentCount} existing service rows and replace them with ${rows.length} rows from the backup.\n\nA copy of your current data will be auto-downloaded first.\n\nContinue?`,
        'Restore from Backup'
    );
    if (!confirmed) return;

    backupServicesToJSON();
    showSpinner(true, 'Restoring backup...');
    try {
        const { data: existing, error: fetchErr } = await supabase.from('calibration_services').select('id');
        if (fetchErr) throw fetchErr;

        for (let i = 0; i < existing.length; i += 100) {
            const ids = existing.slice(i, i + 100).map(r => r.id);
            const { error } = await supabase.from('calibration_services').delete().in('id', ids);
            if (error) throw error;
        }

        const inserts = rows.map(r => ({
            calib_type: String(r.calib_type || ''), sample_type: String(r.sample_type || ''),
            sample_name: String(r.sample_name || ''), range: String(r.range || ''),
            method: String(r.method || ''), fee: parseFloat(r.fee) || 0
        }));
        for (let i = 0; i < inserts.length; i += 50) {
            const { error } = await supabase.from('calibration_services').insert(inserts.slice(i, i + 50));
            if (error) throw error;
        }

        showAlert(`Restore complete — ${inserts.length} services restored.`, 'Success');
        if (window.clearCalibrationDataCache) window.clearCalibrationDataCache();
        await window.ensureCalibrationDataIsLoaded();
        renderServicesCRUD();
    } catch (err) {
        reportError('services-crud:restoreServicesFromJSON', err);
        showAlert('Restore failed: ' + err.message, 'Error');
    } finally {
        showSpinner(false);
    }
}

export async function migrateFallbackData() {
    const confirmed = await showConfirm(
        'This will upload all the default services into your live cloud database so you can edit and manage them. This may take a minute. Continue?', 
        'Migrate to Cloud'
    );
    if (!confirmed) return;

    showSpinner(true, 'Migrating data to cloud...');
    try {
        const inserts = [];
        for (const calibType in state.calibrationData) {
            for (const sampleType in state.calibrationData[calibType]) {
                for (const sampleName in state.calibrationData[calibType][sampleType]) {
                    const services = state.calibrationData[calibType][sampleType][sampleName];
                    for (const s of services) {
                        inserts.push({
                            calib_type: calibType,
                            sample_type: sampleType,
                            sample_name: sampleName,
                            range: s.range || '',
                            method: s.method || '',
                            fee: parseFloat(s.fee) || 0
                        });
                    }
                }
            }
        }

        // Bulk insert in chunks of 50 to avoid payload limits
        for (let i = 0; i < inserts.length; i += 50) {
            const chunk = inserts.slice(i, i + 50);
            const { error } = await supabase.from('calibration_services').insert(chunk);
            if (error) throw error;
        }

        showAlert('Migration complete! All services are now editable in the cloud.', 'Success');
        if (window.clearCalibrationDataCache) window.clearCalibrationDataCache();
        await window.ensureCalibrationDataIsLoaded();
        renderServicesCRUD();
    } catch (err) {
        reportError('services-crud:migrateFallbackData', err);
        showAlert('Migration failed: ' + err.message);
    } finally {
        showSpinner(false);
    }
}

export function initServicesCRUDGlobals() {
    // Override the read-only version registered by admin-dashboard.js
    window.loadServicesManagementPage = loadServicesManagementPage;
    window.openAddServiceModal = openAddServiceModal;
    window.openAddServiceRowModal = openAddServiceRowModal;
    window.saveServiceForm = saveServiceForm;
    window.showServiceDetails = showServiceDetails;
    window.editServiceRow = editServiceRow;
    window.deleteServiceRow = deleteServiceRow;
    window.deleteService = deleteService;
    window.migrateFallbackData = migrateFallbackData;
    window.exportServicesToCSV = exportServicesToCSV;
    window.backupServicesToJSON = backupServicesToJSON;
    window.triggerServicesCSVImport = triggerServicesCSVImport;
    window.previewServicesCSVImport = previewServicesCSVImport;
    window.applyServicesImport = applyServicesImport;
    window.triggerServicesBackupRestore = triggerServicesBackupRestore;
    window.restoreServicesFromJSON = restoreServicesFromJSON;

    // Wire up the Add-Service modal close button
    const closeBtn = document.getElementById('add-service-modal-close');
    if (closeBtn) closeBtn.addEventListener('click', () => {
        document.getElementById('add-service-modal').classList.add('hidden');
    });

    // Wire save button (form submit)
    const form = document.getElementById('add-service-form');
    if (form) form.addEventListener('submit', saveServiceForm);
}
