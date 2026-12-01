// --- EQUIPMENT MODULE ---
import { state } from './state.js';
import { showAlert, showConfirm, getAssignedStaffArray, escapeHtml } from './ui-helpers.js';
// uuid is available globally from the CDN script tag in index.html as window.uuid

const ITEM_COLORS = [
    '#2563eb', // blue
    '#059669', // emerald
    '#7c3aed', // violet
    '#d97706', // amber
    '#dc2626', // red
    '#0891b2', // cyan
    '#db2777', // pink
    '#65a30d', // lime
];

function applyItemColor(item, index) {
    const color = ITEM_COLORS[index % ITEM_COLORS.length];
    item.style.borderLeft = `4px solid ${color}`;
    const badge = item.querySelector('.item-number-badge');
    if (badge) {
        badge.textContent = index + 1;
        badge.style.backgroundColor = color;
    }
}

export function renumberEquipmentItems() {
    const list = document.getElementById('equipment-list');
    if (!list) return;
    const items = list.getElementsByClassName('equipment-item');
    Array.from(items).forEach((item, index) => {
        const nameInput = item.querySelector('[data-field="name"]');
        if (nameInput) window.updateItemHeader(nameInput);
        applyItemColor(item, index);
    });
}

export function toggleItemCollapse(header) {
    const content = header.nextElementSibling;
    const icon = header.querySelector('svg');
    content.classList.toggle('hidden');
    if (content.classList.contains('hidden')) {
        if (icon) icon.style.transform = 'rotate(-90deg)';
    } else {
        if (icon) icon.style.transform = 'rotate(0deg)';
    }
}

export function toggleAllItems(btn) {
    const list = document.getElementById('equipment-list');
    if (!list) return;
    const items = list.querySelectorAll('.equipment-item');
    const isExpanding = btn.textContent.trim() === 'Expand All';

    items.forEach(item => {
        const header = item.querySelector('[onclick^="window.toggleItemCollapse"]');
        if (header) {
            const content = header.nextElementSibling;
            const icon = header.querySelector('svg');
            if (isExpanding) {
                if (content) content.classList.remove('hidden');
                if (icon) icon.style.transform = 'rotate(0deg)';
            } else {
                if (content) content.classList.add('hidden');
                if (icon) icon.style.transform = 'rotate(-90deg)';
            }
        }
    });

    btn.textContent = isExpanding ? 'Collapse All' : 'Expand All';
}

export async function clearAllItems() {
    const list = document.getElementById('equipment-list');
    if (!list || list.children.length === 0) return;

    const confirmed = await showConfirm("Are you sure you want to remove all equipment items? This action cannot be undone.", "Clear All Items");
    if (confirmed) {
        list.innerHTML = '';
    }
}

export function duplicateEquipmentItem(button) {
    const item = button.closest('.equipment-item');
    const data = {
        name: item.querySelector('[data-field="name"]').value,
        make: item.querySelector('[data-field="make"]').value,
        model: item.querySelector('[data-field="model"]').value,
        sn: item.querySelector('[data-field="sn"]').value,
        id_no: item.querySelector('[data-field="id_no"]').value,
        notes: item.querySelector('[data-field="notes"]').value,
        calibType: item.querySelector('[data-field="calib-type"]').value,
        sampleType: item.querySelector('[data-field="calib-sample-type"]').value,
        sampleName: item.querySelector('[data-field="calib-sample-name"]').value
    };
    addEquipmentItem(data);
    showAlert("Item duplicated successfully.", "Success");
}

export function updateItemHeader(input) {
    const item = input.closest('.equipment-item');
    if (!item) return;
    const list = document.getElementById('equipment-list');
    const index = list ? Array.from(list.children).indexOf(item) + 1 : 0;
    const name = item.querySelector('[data-field="name"]').value.trim();
    const make = item.querySelector('[data-field="make"]').value.trim();
    const model = item.querySelector('[data-field="model"]').value.trim();

    const titleEl = item.querySelector('.item-header-title');
    let titleText = `Item #${index}`;

    const details = [name, make, model].filter(Boolean).join(' / ');
    if (details) {
        titleText += ` - ${details}`;
    }

    if (titleEl) titleEl.textContent = titleText;
}

export function removeEquipmentItem(button) {
    button.closest('.equipment-item').remove();
    renumberEquipmentItems();
}

export function handleEquipmentNameInput(input) {
    updateItemHeader(input);

    const value = input.value.toLowerCase().trim();
    const suggestionsList = input.nextElementSibling;

    if (!suggestionsList || !suggestionsList.classList.contains('suggestions-list')) return;

    suggestionsList.innerHTML = '';
    suggestionsList.classList.add('hidden');

    if (value.length < 2) return;

    const matches = [];
    if (state.calibrationData) {
        for (const calibType in state.calibrationData) {
            for (const sampleType in state.calibrationData[calibType]) {
                for (const sampleName in state.calibrationData[calibType][sampleType]) {
                    if (sampleName.toLowerCase().includes(value) || sampleType.toLowerCase().includes(value)) {
                        matches.push({
                            name: sampleName,
                            calibType,
                            sampleType
                        });
                    }
                }
            }
        }
    }

    if (matches.length > 0) {
        suggestionsList.classList.remove('hidden');
        matches.sort((a, b) => {
            const aName = a.name.toLowerCase();
            const bName = b.name.toLowerCase();
            if (aName === value) return -1;
            if (bName === value) return 1;
            if (aName.startsWith(value) && !bName.startsWith(value)) return -1;
            if (!aName.startsWith(value) && bName.startsWith(value)) return 1;
            return aName.localeCompare(bName);
        });

        matches.slice(0, 10).forEach(match => {
            const div = document.createElement('div');
            div.className = 'p-2 hover:bg-blue-50 cursor-pointer text-sm border-b last:border-b-0 text-gray-700';
            div.innerHTML = `<strong>${match.name}</strong> <span class="text-xs text-gray-500 block md:inline">(${match.calibType} &rsaquo; ${match.sampleType})</span>`;
            div.onclick = () => {
                input.value = match.name;
                updateItemHeader(input);
                suggestionsList.classList.add('hidden');

                const itemBlock = input.closest('.equipment-item');
                const calibTypeSelect = itemBlock.querySelector('[data-field="calib-type"]');
                const sampleTypeSelect = itemBlock.querySelector('[data-field="calib-sample-type"]');
                const sampleNameSelect = itemBlock.querySelector('[data-field="calib-sample-name"]');

                calibTypeSelect.value = match.calibType;
                populateDependentDropdowns(calibTypeSelect, 'calib-sample-type');

                sampleTypeSelect.value = match.sampleType;
                populateDependentDropdowns(sampleTypeSelect, 'calib-sample-name');

                sampleNameSelect.value = match.name;
                showServicesForSample(sampleNameSelect);
            };
            suggestionsList.appendChild(div);
        });
    }
}

export function handleImagePreview(input) {
    const container = input.nextElementSibling;
    container.innerHTML = '';
    if (input.files.length > 3) {
        showAlert("You can only upload a maximum of 3 images per item.");
        input.value = '';
        return;
    }
    Array.from(input.files).forEach(file => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = document.createElement('img');
            img.src = e.target.result;
            img.className = 'h-16 w-16 object-cover rounded-md border shadow-sm cursor-pointer hover:opacity-80 transition-opacity';
            img.title = "Click to preview";
            img.onclick = () => window.openImagePreviewModal(e.target.result);
            container.appendChild(img);
        };
        reader.readAsDataURL(file);
    });
}

export function populateDependentDropdowns(sourceElement, targetField) {
    if (state.isRendering) return;
    const itemBlock = sourceElement.closest('.equipment-item');

    if (sourceElement.dataset.field === 'calib-type') {
        const tableBody = itemBlock.querySelector('[data-table="services"]');
        if (tableBody && itemBlock.dataset.revisionItem !== 'true') tableBody.innerHTML = '';
    }

    const targetDropdown = itemBlock.querySelector(`[data-field="${targetField}"]`);
    const typeDropdown = itemBlock.querySelector('[data-field="calib-type"]');
    const sampleTypeDropdown = itemBlock.querySelector('[data-field="calib-sample-type"]');

    targetDropdown.innerHTML = `<option value="">-- Select ${targetField.replace('calib-', '').replace('-', ' ')} --</option>`;

    let options = [];
    if (targetField === 'calib-sample-type') {
        const selectedType = typeDropdown.value;
        if (selectedType && state.calibrationData[selectedType]) {
            options = Object.keys(state.calibrationData[selectedType]);
        }
        itemBlock.querySelector('[data-field="calib-sample-name"]').innerHTML = '<option value="">-- Select Sample Name --</option>';
    } else if (targetField === 'calib-sample-name') {
        const selectedType = typeDropdown.value;
        const selectedSampleType = sampleTypeDropdown.value;
        if (selectedType && selectedSampleType && state.calibrationData[selectedType][selectedSampleType]) {
            options = Object.keys(state.calibrationData[selectedType][selectedSampleType]);
        }
    }

    targetDropdown.innerHTML += options.sort().map(opt => `<option value="${opt.replace(/"/g, '&quot;')}">${opt}</option>`).join('');
}

export function showServicesForSample(selectElement) {
    if (state.isRendering) return;
    const itemBlock = selectElement.closest('.equipment-item');
    const type = itemBlock.querySelector('[data-field="calib-type"]').value;
    const sampleType = itemBlock.querySelector('[data-field="calib-sample-type"]').value;
    const sampleName = selectElement.value;
    const tableBody = itemBlock.querySelector('[data-table="services"]');

    if (itemBlock.dataset.revisionItem !== 'true') tableBody.innerHTML = '';

    if (!type || !sampleType || !sampleName) return;

    const services = state.calibrationData[type][sampleType][sampleName];

    services.forEach(service => {
        const newRow = document.createElement('tr');
        newRow.className = 'service-row';
        newRow.dataset.sampleName = sampleName;
        newRow.dataset.range = service.range;
        newRow.dataset.method = service.method;
        newRow.dataset.fee = service.fee;
        newRow.dataset.laboratory = type;
        newRow.dataset.sampleType = sampleType;

        newRow.innerHTML = `
            <td class="p-2 border">${sampleName}${itemBlock.dataset.revisionItem === 'true' ? `<span class="block text-xs text-blue-700">${escapeHtml(type)}</span>` : ''}</td>
            <td class="p-2 border">${service.range || '-'}</td>
            <td class="p-2 border">${service.method || '-'}</td>
            <td class="p-2 border fee-cell hidden">${parseFloat(service.fee).toFixed(2)}</td>
            <td class="p-2 border">
                <input type="number" value="1" min="1" data-field="quantity" oninput="updateServiceTotal(this)" class="w-full p-1 border rounded-md">
            </td>
            <td class="p-2 border total-fee-cell hidden">${parseFloat(service.fee).toFixed(2)}</td>
            <td class="p-2 border text-center">
                <button type="button" onclick="window.removeServiceRow(this)" class="text-red-500 hover:text-red-700 font-bold">✖</button>
            </td>
        `;
        tableBody.appendChild(newRow);
        if (itemBlock.dataset.revisionItem === 'true') {
            newRow.querySelectorAll('.fee-cell, .total-fee-cell').forEach(cell => cell.classList.remove('hidden'));
        }
    });
}

export function updateServiceTotal(quantityInput) {
    if (state.isRendering) return;
    const row = quantityInput.closest('tr');
    const fee = parseFloat(row.dataset.fee) || 0;
    const quantity = parseInt(quantityInput.value, 10) || 0;
    const totalFeeCell = row.querySelector('.total-fee-cell');
    if (totalFeeCell) totalFeeCell.textContent = (fee * quantity).toFixed(2);
}

export function removeServiceRow(button) {
    button.closest('tr').remove();
}

export function addEquipmentItem(data = null, shouldFocus = true) {
    const list = document.getElementById('equipment-list');
    if (!list) return;

    const existingItems = list.querySelectorAll('.equipment-item');
    existingItems.forEach(item => {
        const header = item.querySelector('[onclick^="window.toggleItemCollapse"]');
        if (header) {
            const content = header.nextElementSibling;
            const icon = header.querySelector('svg');
            if (content && !content.classList.contains('hidden')) {
                content.classList.add('hidden');
                if (icon) icon.style.transform = 'rotate(-90deg)';
            }
        }
    });

    const itemCount = list.querySelectorAll('.equipment-item').length;
    const item = document.createElement('div');
    item.className = 'equipment-item mb-4 border rounded-lg shadow-sm bg-white overflow-hidden';

    const safeVal = (val) => escapeHtml(val || '');

    let headerText = `Item #${itemCount + 1}`;
    if (data) {
        const details = [data.name, data.make, data.model].filter(Boolean).join(' / ');
        if (details) headerText += ` - ${escapeHtml(details)}`;
    }

    item.innerHTML = `
        <div class="flex justify-between items-center p-4 bg-gray-100 cursor-pointer hover:bg-gray-200 transition-colors" onclick="window.toggleItemCollapse(this)">
            <div class="flex items-center gap-2 overflow-hidden">
                 <span class="item-number-badge flex-shrink-0 w-7 h-7 rounded-full text-white text-xs font-bold flex items-center justify-center">${itemCount + 1}</span>
                 <svg class="w-4 h-4 transform transition-transform duration-200 text-gray-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
                 <h4 class="font-bold text-lg text-gray-700 item-header-title truncate">${headerText}</h4>
            </div>
            <div class="flex items-center gap-2">
                <button type="button" onclick="event.stopPropagation(); duplicateEquipmentItem(this)" class="bg-blue-500 text-white rounded-full w-6 h-6 flex items-center justify-center hover:bg-blue-600 transition-colors" title="Duplicate Item">
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                </button>
                <button type="button" onclick="event.stopPropagation(); removeEquipmentItem(this)" class="bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center font-bold hover:bg-red-600 flex-shrink-0" title="Remove Item">-</button>
            </div>
        </div>
        <div class="p-4 space-y-4 bg-white border-t">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 pb-4 border-b">
                <div class="md:col-span-2 relative">
                    <input type="text" placeholder="Equipment Name *" class="w-full p-2 border rounded-md" data-field="name" value="${safeVal(data?.name)}" required oninput="window.handleEquipmentNameInput(this)" autocomplete="off">
                    <div class="suggestions-list absolute z-20 bg-white border border-gray-300 w-full rounded-md shadow-lg max-h-60 overflow-y-auto hidden mt-1"></div>
                </div>
                <input type="text" placeholder="Make *" class="p-2 border rounded-md" data-field="make" value="${safeVal(data?.make)}" oninput="window.updateItemHeader(this)" required>
                <input type="text" placeholder="Model *" class="p-2 border rounded-md" data-field="model" value="${safeVal(data?.model)}" oninput="window.updateItemHeader(this)" required>
                <input type="text" placeholder="SN" class="p-2 border rounded-md" data-field="sn" value="${safeVal(data?.sn)}">
                <input type="text" placeholder="ID No." class="p-2 border rounded-md" data-field="id_no" value="${safeVal(data?.id_no)}">
                <div class="md:col-span-2">
                    <label class="block text-xs font-medium text-gray-500 mb-1">Attach Images (Max 3)</label>
                    <input type="file" accept="image/*" multiple class="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100" data-field="images" onchange="window.handleImagePreview(this)">
                    <div class="image-preview-container flex gap-2 mt-2 overflow-x-auto"></div>
                </div>
                <textarea placeholder="Test or Calibration Points/Denomination" class="p-2 border rounded-md md:col-span-2" data-field="notes" rows="2">${safeVal(data?.notes)}</textarea>
                <textarea placeholder="Additional remarks" class="p-2 border rounded-md md:col-span-2" data-field="remarks" rows="2">${safeVal(data?.remarks)}</textarea>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2">
                <select data-field="calib-type" class="p-2 border rounded-md" onchange="populateDependentDropdowns(this, 'calib-sample-type')">
                    <option value="">-- Select Calibration Type --</option>
                </select>
                <select data-field="calib-sample-type" class="p-2 border rounded-md" onchange="populateDependentDropdowns(this, 'calib-sample-name')">
                    <option value="">-- Select Sample Type --</option> 
                </select>
                <select data-field="calib-sample-name" class="p-2 border rounded-md md:col-span-2" onchange="showServicesForSample(this)">
                    <option value="">-- Select Sample Name --</option>
                </select>
            </div>
            <div class="overflow-x-auto">
                <table class="w-full text-sm text-left border-collapse">
                    <thead class="bg-gray-200">
                        <tr>
                            <th class="p-2 border">Service Name</th>
                            <th class="p-2 border">Range/Capacity</th>
                            <th class="p-2 border">Method</th>
                            <th class="p-2 border hidden">Fee (PHP)</th>
                            <th class="p-2 border w-24">Quantity</th>
                            <th class="p-2 border hidden">Total Fee (PHP)</th>
                            <th class="p-2 border w-12"></th>
                        </tr>
                    </thead>
                    <tbody data-table="services">
                        <!-- Service rows will be added here -->
                    </tbody>
                </table>
            </div>
        </div>
    `;
    list.appendChild(item);
    applyItemColor(item, itemCount);

    const calibTypeDropdown = item.querySelector('[data-field="calib-type"]');
    const calibTypeOptions = Object.keys(state.calibrationData || {}).sort().map(type => `<option value="${type.replace(/"/g, '&quot;')}">${type}</option>`).join('');
    calibTypeDropdown.innerHTML += calibTypeOptions;

    if (data && data.calibType && state.calibrationData && state.calibrationData[data.calibType]) {
        calibTypeDropdown.value = data.calibType;
        populateDependentDropdowns(calibTypeDropdown, 'calib-sample-type');

        const sampleTypeDropdown = item.querySelector('[data-field="calib-sample-type"]');
        if (data.sampleType && state.calibrationData[data.calibType][data.sampleType]) {
            sampleTypeDropdown.value = data.sampleType;
            populateDependentDropdowns(sampleTypeDropdown, 'calib-sample-name');

            const sampleNameDropdown = item.querySelector('[data-field="calib-sample-name"]');
            if (data.sampleName && state.calibrationData[data.calibType][data.sampleType][data.sampleName]) {
                sampleNameDropdown.value = data.sampleName;
                showServicesForSample(sampleNameDropdown);
            }
        }
    }

    if (shouldFocus) {
        setTimeout(() => {
            item.scrollIntoView({ behavior: 'smooth', block: 'center' });
            const nameInput = item.querySelector('[data-field="name"]');
            if (nameInput) nameInput.focus();
        }, 100);
    }
}

// ============================================================================
// CSV TEMPLATE & BULK UPLOAD
// ============================================================================
export function downloadCSVTemplate() {
    const headers = ["Equipment Name", "Make", "Model", "Serial Number", "ID Number", "Calibration Type", "Sample Type", "Sample Name", "Notes"];
    const csvContent = "data:text/csv;charset=utf-8," + headers.join(",");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "nml_equipment_template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

export function handleBulkUpload(input) {
    const file = input.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
        const text = e.target.result;
        const rows = text.split('\n').map(row => row.trim()).filter(row => row);
        const dataRows = rows.slice(1); // Skip header

        if (dataRows.length === 0) {
            showAlert("CSV file is empty or invalid.");
            return;
        }

        let addedCount = 0;
        let unmappedCount = 0;

        dataRows.forEach(row => {
            // Split by comma, handling quotes
            const cols = row.split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/).map(col => col.replace(/^"|"$/g, '').trim());
            if (cols.length >= 1) {
                const itemData = {
                    name: cols[0], make: cols[1], model: cols[2], sn: cols[3], id_no: cols[4],
                    calibType: cols[5], sampleType: cols[6], sampleName: cols[7], notes: cols[8]
                };
                addEquipmentItem(itemData, false);
                addedCount++;

                if (itemData.calibType && (!state.calibrationData || !state.calibrationData[itemData.calibType])) {
                    unmappedCount++;
                }
            }
        });

        let message = `Successfully added ${addedCount} items from CSV.`;
        if (unmappedCount > 0) {
            message += `\n\nNote: ${unmappedCount} items have Calibration Types that are not in our list. Please manually select the correct Laboratory/Type for these items.`;
        }
        showAlert(message, "Bulk Upload Complete");
        input.value = '';
    };
    reader.readAsText(file);
}

// Close suggestions when clicking outside
document.addEventListener('click', (e) => {
    if (!e.target.closest('.suggestions-list') && !e.target.matches('input[data-field="name"]')) {
        document.querySelectorAll('.suggestions-list').forEach(el => el.classList.add('hidden'));
    }
});

export function initEquipmentGlobals() {
    window.toggleItemCollapse = toggleItemCollapse;
    window.toggleAllItems = toggleAllItems;
    window.clearAllItems = clearAllItems;
    window.duplicateEquipmentItem = duplicateEquipmentItem;
    window.updateItemHeader = updateItemHeader;
    window.removeEquipmentItem = removeEquipmentItem;
    window.handleEquipmentNameInput = handleEquipmentNameInput;
    window.handleImagePreview = handleImagePreview;
    window.populateDependentDropdowns = populateDependentDropdowns;
    window.showServicesForSample = showServicesForSample;
    window.updateServiceTotal = updateServiceTotal;
    window.removeServiceRow = removeServiceRow;
    window.addEquipmentItem = addEquipmentItem;
    window.downloadCSVTemplate = downloadCSVTemplate;
    window.handleBulkUpload = handleBulkUpload;
}
