// --- UI HELPERS MODULE ---
import { state } from './state.js';

export const customAlertModal = document.getElementById('custom-alert-modal');
export const customAlertTitle = document.getElementById('custom-alert-title');
export const customAlertMessage = document.getElementById('custom-alert-message');
export const customAlertCloseBtn = document.getElementById('custom-alert-close-btn');

export const customConfirmModal = document.getElementById('custom-confirm-modal');
export const customConfirmTitle = document.getElementById('custom-confirm-title');
export const customConfirmMessage = document.getElementById('custom-confirm-message');
export const customConfirmCancelBtn = document.getElementById('custom-confirm-cancel-btn');
export const customConfirmOkBtn = document.getElementById('custom-confirm-ok-btn');

export const showAlert = (message, title = 'Alert') => {
    if (customAlertTitle && customAlertMessage && customAlertModal) {
        customAlertTitle.textContent = title;
        customAlertMessage.textContent = message;
        customAlertModal.classList.remove('hidden');
        document.getElementById('alert-edge-tab')?.classList.add('hidden');
    } else {
        alert(`${title}: ${message}`);
    }
};

export const showConfirm = (message, title = 'Confirm') => {
    return new Promise((resolve) => {
        if (!customConfirmTitle || !customConfirmMessage || !customConfirmModal) {
            resolve(confirm(message));
            return;
        }
        customConfirmTitle.textContent = title;
        customConfirmMessage.textContent = message;
        customConfirmModal.classList.remove('hidden');

        customConfirmOkBtn.onclick = () => {
            customConfirmModal.classList.add('hidden');
            resolve(true);
        };
        customConfirmCancelBtn.onclick = () => {
            customConfirmModal.classList.add('hidden');
            resolve(false);
        };
    });
};

export const showSpinner = (show, text = 'Loading...') => {
    const spinner = document.getElementById('loading-spinner');
    const spinnerText = document.getElementById('loading-text');
    if (spinner) spinner.classList.toggle('hidden', !show);
    if (spinnerText) spinnerText.textContent = text;
};

// Data Parsing Helper
export function parseServiceData(rawData) {
    const lines = rawData.trim().split('\n').filter(line => line.trim() !== '');
    const result = {};
    lines.forEach((line) => {
        const parts = line.split('\t');
        if (parts.length < 4) return;
        const [calibType, sampleType, sampleName, range, method, feeStr] = parts.map(p => p.trim());
        if (!calibType || !sampleType || !sampleName) return;
        const fee = parseFloat(feeStr || '0');
        if (!result[calibType]) result[calibType] = {};
        if (!result[calibType][sampleType]) result[calibType][sampleType] = {};
        if (!result[calibType][sampleType][sampleName]) result[calibType][sampleType][sampleName] = [];
        result[calibType][sampleType][sampleName].push({ range, method: method || '', fee: isNaN(fee) ? 0 : fee });
    });
    return result;
}

// Image Compression Helper
export function compressImage(file, maxWidth = 1024, quality = 0.7) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target.result;
            img.onload = () => {
                let width = img.width;
                let height = img.height;

                if (width > maxWidth) {
                    height = Math.round((height * maxWidth) / width);
                    width = maxWidth;
                }

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                canvas.toBlob((blob) => {
                    if (!blob) return reject(new Error('Canvas is empty'));
                    resolve(new File([blob], file.name, { type: 'image/jpeg', lastModified: Date.now() }));
                }, 'image/jpeg', quality);
            };
            img.onerror = (error) => reject(error);
        };
        reader.onerror = (error) => reject(error);
    });
}

// Lab color helpers
if (!window.labColorsMap) {
    window.labColorsMap = {};
    window.availableColors = [
        { bg: 'bg-blue-100', text: 'text-blue-800', border: 'border-blue-300' },
        { bg: 'bg-green-100', text: 'text-green-800', border: 'border-green-300' },
        { bg: 'bg-purple-100', text: 'text-purple-800', border: 'border-purple-300' },
        { bg: 'bg-orange-100', text: 'text-orange-800', border: 'border-orange-300' },
        { bg: 'bg-teal-100', text: 'text-teal-800', border: 'border-teal-300' },
        { bg: 'bg-pink-100', text: 'text-pink-800', border: 'border-pink-300' },
        { bg: 'bg-indigo-100', text: 'text-indigo-800', border: 'border-indigo-300' },
    ];
    window.colorIndex = 0;
}

export const getLabColor = (labName) => {
    if (!window.labColorsMap[labName]) {
        window.labColorsMap[labName] = window.availableColors[window.colorIndex % window.availableColors.length];
        window.colorIndex++;
    }
    return window.labColorsMap[labName];
};

export function getAssignedStaffArray(item) {
    if (Array.isArray(item.assignedStaff)) return item.assignedStaff;
    if (item.assignedStaff) return [item.assignedStaff];
    return [];
}

export function toggleManageSubmenu() {
    const submenu = document.getElementById('manage-submenu');
    const chevron = document.getElementById('manage-chevron');
    if (submenu && chevron) {
        if (submenu.classList.contains('hidden')) {
            submenu.classList.remove('hidden');
            chevron.classList.add('rotate-180');
        } else {
            submenu.classList.add('hidden');
            chevron.classList.remove('rotate-180');
        }
    }
}

export function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Validates a URL is safe to use in img src / onclick — blocks javascript: and data:text/ URIs
export function isSafeImageUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const lower = url.trim().toLowerCase();
    return lower.startsWith('https://') || lower.startsWith('data:image/');
}

export function initUiGlobals() {
    window.showAlert = showAlert;
    window.showConfirm = showConfirm;
    window.showSpinner = showSpinner;
    window.getLabColor = getLabColor;
    window.toggleManageSubmenu = toggleManageSubmenu;
}
