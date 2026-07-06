// --- FILE UPLOAD MODULE (Cloudinary) ---
import { CLOUDINARY_CLOUD_NAME, CLOUDINARY_UPLOAD_PRESET, GAS_UPLOAD_URL, GAS_AUTH_TOKEN } from './config.js';
import { showAlert } from './ui-helpers.js';

export async function uploadFileToDrive(file, folderPath) {
    if (!CLOUDINARY_CLOUD_NAME || CLOUDINARY_CLOUD_NAME.includes('INSERT')) {
        showAlert("Image upload is not configured. Please contact the administrator.");
        throw new Error("Cloudinary not configured.");
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    // Use folderPath as the Cloudinary folder so files stay organized
    formData.append('folder', folderPath);

    const response = await fetch(
        `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/auto/upload`,
        { method: 'POST', body: formData }
    );

    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err?.error?.message || `Upload failed (${response.status})`);
    }

    const data = await response.json();
    return data.secure_url;
}

// No-op fallback — Cloudinary URLs never fail due to sharing settings.
// Kept so existing onerror="window.handleDriveImgError(this)" attributes still work.
export function handleDriveImgError(img) {
    img.style.display = 'none';
}

export function initDriveGlobals() {
    window.handleDriveImgError = handleDriveImgError;
}
