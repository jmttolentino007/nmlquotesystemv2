// --- QUOTE DETAILS MODULE ---
import { state } from './state.js';
import { showAlert, showConfirm, showSpinner, getLabColor, getAssignedStaffArray, escapeHtml, isSafeImageUrl, compressImage } from './ui-helpers.js';
import { db, doc, getDoc, updateDoc, onSnapshot, runTransaction, serverTimestamp, arrayUnion } from './db.js';
import { router } from './router.js';
import { sendQuoteReadyNotificationEmail, sendChatMessageNotification, sendChatReminderEmail, sendAnalystBatchNotification, addLogEntry, sendEmailViaGAS } from './email.js';
import { uploadFileToDrive } from './drive.js';
import { generateQuotePDF } from './printing.js';
import { isItemReady, isQuoteReady, statusAfterEquipmentChange } from './quote-readiness.js';
import { reportError } from './error-log.js';

const MASS_NOMINAL_TYPES = ['Free Nominal Test Weights', 'Test Weight'];
const needsNominal = (svc) => svc.laboratory === 'Mass Standards' && MASS_NOMINAL_TYPES.includes(svc.sampleType);

function getPendingAnalystItemMap(equipment) {
    const map = {};
    equipment.forEach(item => {
        if (isItemReady(item)) return;
        const pendingServices = (item.services || []).filter(service => !service.isReady && service.serviceOffered !== false);
        getAssignedStaffArray(item).forEach(email => {
            const lab = state.staffList?.[email.toLowerCase()];
            if (lab && item.services?.length && !pendingServices.some(service => (service.laboratory || item.laboratory) === lab)) return;
            (map[email] ||= []).push(item.name || 'Unnamed Item');
        });
    });
    return map;
}

// ============================================================================
// LOAD QUOTE DETAILS (sets up real-time listener)
// ============================================================================
export function loadQuoteDetails(quoteId) {
    const container = document.getElementById('quote-details-container');
    if (!container) return;
    container.innerHTML = '<div class="p-8 text-center text-gray-500">Loading quote details...</div>';

    // Clean up previous listener and reset render guards so a re-visit to the
    // same quote doesn't get blocked by the fingerprint cache or a stuck isRendering flag.
    if (state.currentQuoteListener) {
        state.currentQuoteListener();
        state.currentQuoteListener = null;
    }
    state.isRendering = false;
    state.lastRenderedQuoteFingerprint = null;

    const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);

    state.currentQuoteListener = onSnapshot(docRef, (docSnap) => {
        if (!docSnap.exists()) {
            container.innerHTML = '<div class="p-8 text-center text-red-500">Quote not found. It may have been deleted.</div>';
            return;
        }
        const quoteData = docSnap.data();
        renderQuoteDetails(quoteId, quoteData);

        // Check for success message flag
        const submitMessage = sessionStorage.getItem('showSuccessMessage');
        if (submitMessage === 'true' || submitMessage === 'emailFailed') {
            sessionStorage.removeItem('showSuccessMessage');
            showAlert(submitMessage === 'emailFailed'
                ? 'Your quotation request was saved, but the confirmation email could not be sent. You can view the request here.'
                : 'Your quotation request has been submitted successfully! We will review it and get back to you.', 'Request Submitted!');
        }
    });
}

// ============================================================================
// RENDER QUOTE DETAILS
// ============================================================================
export function renderQuoteDetails(quoteId, quoteData) {
    if (state.isRendering) return;

    // --- Second-layer change guard ---
    // Skip a full DOM rebuild if the data fingerprint matches the last render.
    // This prevents images from flickering when the polling loop fires but nothing changed.
    const dataFingerprint = JSON.stringify(quoteData);
    if (state.lastRenderedQuoteFingerprint === dataFingerprint && document.getElementById('quote-details-container')?.children.length > 0) {
        return; // Nothing changed — leave the existing DOM (and images) alone
    }
    state.lastRenderedQuoteFingerprint = dataFingerprint;

    state.isRendering = true;

    try {

    const container = document.getElementById('quote-details-container');
    if (!container) { state.isRendering = false; return; }

    const isStaff = state.isStaffUser;
    const isAdmin = state.isAdmin;
    const isArchiver = state.isArchiver;

    const status = quoteData.status || 'New Request';
    const isLocked = status === 'Completed' || status === 'Canceled';
    const validUntil = quoteData.validUntil || '';
    const todayLocal = new Date();
    const todayDate = `${todayLocal.getFullYear()}-${String(todayLocal.getMonth() + 1).padStart(2, '0')}-${String(todayLocal.getDate()).padStart(2, '0')}`;
    const validityText = validUntil ? new Date(`${validUntil}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' }) : '';
    const isExpired = status === 'Completed' && validUntil && validUntil < todayDate;
    const revisionSourceId = (quoteData.logs || []).find(log => log.action?.startsWith('Revised from completed quotation '))?.action?.slice('Revised from completed quotation '.length);
    const showPricing = isStaff || status === 'Completed' || Boolean(revisionSourceId);
    const equipment = quoteData.equipment || [];
    const messages = quoteData.messages || [];
    const logs = quoteData.logs || [];

    const allItemsReady = isQuoteReady(equipment);

    const emailAlreadySent = Array.isArray(logs) && logs.some(log => log.action === 'Email sent to customer successfully.');

    // Show reminder button when the last staff-sent message hasn't been replied to by the customer
    const lastMainMsg = messages[messages.length - 1];
    const hasUnreadMain = !!(lastMainMsg && lastMainMsg.sender !== 'Customer');
    const hasUnreadItem = Object.values(quoteData.itemMessages || {}).some(msgs => {
        const last = msgs[msgs.length - 1];
        return last && last.sender !== 'Customer';
    });
    const hasUnreadByCustomer = hasUnreadMain || hasUnreadItem;

    // Only analysts with unfinished assigned work are offered a notification.
    const analystItemMap = getPendingAnalystItemMap(equipment);
    const assignedAnalysts = Object.keys(analystItemMap);

    // Status badge styling
    const statusStyles = {
        'Completed': 'bg-green-100 text-green-800 border-green-300',
        'New Request': 'bg-blue-100 text-blue-800 border-blue-300',
        'Pending Customer Info': 'bg-yellow-100 text-yellow-800 border-yellow-300',
        'Pending Pricing': 'bg-yellow-100 text-yellow-800 border-yellow-300',
        'Quote Ready': 'bg-indigo-100 text-indigo-800 border-indigo-300',
        'Canceled': 'bg-red-100 text-red-800 border-red-300',
    };
    const statusClass = statusStyles[status] || 'bg-gray-100 text-gray-800 border-gray-300';

    // Calculate total
    let totalPrice = 0;
    equipment.forEach(item => {
        if (item.isNotOffered) return;
        (item.services || []).forEach(svc => {
            if (svc.serviceOffered !== false) {
                totalPrice += (svc.price || 0) * (svc.quantity || 1);
                if (svc.isOnsite && svc.onsiteFee) totalPrice += svc.onsiteFee;
            }
        });
    });

    // Build equipment HTML
    const itemMessages = quoteData.itemMessages || {};
    const equipmentHtml = buildEquipmentHtml(quoteId, equipment, isStaff, isAdmin, isLocked, itemMessages, showPricing);

    // Build messages HTML
    const messagesHtml = buildMessagesHtml(messages);

    // Build logs HTML
    const logsHtml = buildLogsHtml(logs);

    // Build status dropdown (staff only)
    let statusDropdownHtml = '';
    if (isStaff) {
        const statuses = ['New Request', 'Pending Customer Info', 'Pending Pricing', 'Quote Ready', 'Completed', 'Canceled'];

        const completedDisabled = !allItemsReady ? `disabled title="All items must be marked 'Ready' to complete the quote."` : '';
        const completedArchiverDisabled = !isArchiver && !isAdmin ? `disabled title="Only Admin or Archiver can set this status."` : '';
        const canceledDisabled = !isArchiver && !isAdmin ? `disabled title="Only Admin or Archiver can cancel a quote."` : '';

        const optionsHtml = statuses.map(s => {
            let disabledAttr = '';
            if (s === 'Completed') disabledAttr = completedDisabled || completedArchiverDisabled;
            if (s === 'Quote Ready' && !allItemsReady) disabledAttr = completedDisabled;
            if (s === 'Canceled') disabledAttr = canceledDisabled;
            return `<option value="${s}" ${s === status ? 'selected' : ''} ${disabledAttr}>${s}</option>`;
        }).join('');

        statusDropdownHtml = `
            <div class="mt-4 p-4 bg-gray-50 rounded-lg border">
                <label class="block text-sm font-semibold text-gray-700 mb-2">Update Status</label>
                <div class="flex gap-2">
                    <select id="status-dropdown-${quoteId}" class="flex-grow p-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500">
                        ${optionsHtml}
                    </select>
                    <button onclick="window.updateStatus('${quoteId}')" class="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-4 rounded-md text-sm transition-colors">
                        Save Status
                    </button>
                </div>
                ${(isArchiver || isAdmin) ? `<label for="valid-until-required-${quoteId}" class="mt-3 inline-flex items-center gap-2 text-sm font-medium text-gray-700">
                    <input id="valid-until-required-${quoteId}" type="checkbox" ${quoteData.validityRequired !== false ? 'checked' : ''} onchange="document.getElementById('valid-until-${quoteId}').required=this.checked" class="rounded border-gray-300">
                    Require a quotation validity date to complete
                </label>
                <label for="valid-until-${quoteId}" class="block mt-2 text-sm text-gray-700">Quotation valid until</label>
                <input id="valid-until-${quoteId}" type="date" min="${todayDate}" value="${escapeHtml(validUntil)}" ${quoteData.validityRequired !== false ? 'required' : ''} class="mt-1 p-2 border border-gray-300 rounded-md text-sm">` : ''}
                ${quoteData.cancellationReason ? `<p class="mt-2 text-sm text-red-600"><strong>Cancellation Reason:</strong> ${quoteData.cancellationReason}</p>` : ''}
            </div>`;
    }

    // Archive button (staff + archiver or admin)
    let archiveBtnHtml = '';
    if ((isArchiver || isAdmin) && isStaff) {
        if (quoteData.isArchived) {
            archiveBtnHtml = `<button onclick="window.toggleArchiveStatus('${quoteId}', false)" class="bg-yellow-100 text-yellow-700 hover:bg-yellow-200 text-sm font-bold py-2 px-4 rounded-lg border border-yellow-300 transition-colors">
                Unarchive Quote
            </button>`;
        } else if (isLocked) {
            archiveBtnHtml = `<button onclick="window.toggleArchiveStatus('${quoteId}', true)" class="bg-gray-100 text-gray-700 hover:bg-gray-200 text-sm font-bold py-2 px-4 rounded-lg border border-gray-300 transition-colors">
                Archive Quote
            </button>`;
        }
    }

    container.innerHTML = `
        <div class="max-w-5xl mx-auto p-4">
            <!-- Header -->
            <div class="bg-white rounded-xl shadow-sm border p-6 mb-4">
                <div class="flex flex-wrap justify-between items-start gap-4">
                    <div>
                        <button onclick="history.back()" class="text-blue-600 hover:text-blue-800 text-sm font-medium mb-2 flex items-center gap-1">
                            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/></svg>
                            Back
                        </button>
                        <h1 class="text-2xl font-bold text-gray-900">Quote: <span class="font-mono text-blue-700">${quoteId}</span></h1>
                        <p class="text-gray-500 text-sm mt-1">Submitted: ${quoteData.createdAt ? quoteData.createdAt.toDate().toLocaleString() : 'N/A'}</p>
                        ${status === 'Completed' ? `<p class="text-sm mt-1 ${isExpired ? 'text-red-700 font-semibold' : 'text-gray-600'}">${validUntil ? `Quotation ${isExpired ? 'expired' : 'valid until'}: ${escapeHtml(validityText)}` : 'Validity date not recorded'}</p>` : ''}
                        ${revisionSourceId ? `<p class="text-sm text-blue-700 mt-1">Revised request based on <a class="underline" href="#/quote/${escapeHtml(revisionSourceId)}">${escapeHtml(revisionSourceId)}</a>. Copied prices await staff confirmation.</p>` : ''}
                    </div>
                    <div class="flex flex-col items-end gap-2">
                        <span class="px-4 py-2 rounded-full font-semibold border ${statusClass}">${status}</span>
                        ${archiveBtnHtml}
                    </div>
                </div>
            </div>

            <!-- Staff info banners -->
            ${isStaff && allItemsReady && status !== 'Completed' && status !== 'Canceled' ? `
            <div class="flex items-start gap-3 bg-blue-50 border border-blue-200 rounded-xl p-4 mb-4 text-sm text-blue-900">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 mt-0.5 shrink-0 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                <div>
                    <p class="font-semibold">All items are ready!</p>
                    <p class="text-blue-700 mt-0.5">Change the status to <strong>Completed</strong> to finalize this quotation and unlock the email button.</p>
                </div>
            </div>` : ''}
            ${isStaff && status === 'Completed' && !emailAlreadySent ? `
            <div class="flex items-start gap-3 bg-yellow-50 border border-yellow-300 rounded-xl p-4 mb-4 text-sm text-yellow-900">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 mt-0.5 shrink-0 text-yellow-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>
                <div>
                    <p class="font-semibold">Completion email not yet sent.</p>
                    <p class="text-yellow-800 mt-0.5">This quote is marked <strong>Completed</strong> but the customer hasn't been notified. Click <strong>Email Completed Quote</strong> below to send.</p>
                </div>
            </div>` : ''}
            ${isStaff && assignedAnalysts.length > 0 ? `
            <div class="flex items-start gap-3 bg-indigo-50 border border-indigo-200 rounded-xl p-4 mb-4 text-sm text-indigo-900">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 mt-0.5 shrink-0 text-indigo-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
                <div class="flex-1">
                    <p class="font-semibold">Analysts with pending items: ${assignedAnalysts.map(e => escapeHtml(e.split('@')[0])).join(', ')}</p>
                    <p class="text-indigo-700 mt-0.5">Send one grouped email per analyst listing only their assigned items that are not ready.</p>
                </div>
                <button onclick="window.notifyAllAnalysts('${quoteId}')" class="flex-shrink-0 flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-2 px-3 rounded-md text-xs transition-colors">
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
                    Notify Analysts
                </button>
            </div>` : ''}
            ${isStaff && hasUnreadByCustomer ? `
            <div class="flex items-start gap-3 bg-orange-50 border border-orange-200 rounded-xl p-4 mb-4 text-sm text-orange-900">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 mt-0.5 shrink-0 text-orange-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"/></svg>
                <div class="flex-1">
                    <p class="font-semibold">Customer may not have seen your latest message.</p>
                    <p class="text-orange-700 mt-0.5">The last message in this quote's chat is from staff. Send a reminder to <strong>${escapeHtml(quoteData.customerEmail)}</strong> to check their messages.</p>
                </div>
                <button onclick="window.sendChatReminder('${quoteId}')" class="flex-shrink-0 flex items-center gap-1.5 bg-orange-600 hover:bg-orange-700 text-white font-bold py-2 px-3 rounded-md text-xs transition-colors">
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
                    Send Reminder
                </button>
            </div>` : ''}

            <!-- Customer Info -->
            <div class="bg-white rounded-xl shadow-sm border p-6 mb-4">
                <div class="flex justify-between items-center mb-3">
                    <h2 class="text-lg font-bold text-gray-800">Customer Information</h2>
                    ${isStaff && !isLocked ? `
                    <button onclick="window.editCustomerInfo('${quoteId}')" id="edit-cust-btn-${quoteId}" class="text-sm text-blue-600 hover:text-blue-800 font-medium flex items-center gap-1">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                        Edit
                    </button>` : ''}
                </div>
                <div id="cust-info-view-${quoteId}"
                     data-salutation="${escapeHtml(quoteData.salutation || '')}"
                     data-name="${escapeHtml(quoteData.customerName || '')}"
                     data-position="${escapeHtml(quoteData.customerPosition || '')}"
                     data-company="${escapeHtml(quoteData.companyName || '')}"
                     data-address="${escapeHtml(quoteData.customerAddress || '')}"
                     data-email="${escapeHtml(quoteData.customerEmail || '')}"
                     class="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                    <div><span class="text-gray-500">Name:</span> <span class="font-medium">${escapeHtml(quoteData.salutation)} ${escapeHtml(quoteData.customerName)}</span></div>
                    <div><span class="text-gray-500">Position:</span> <span class="font-medium">${escapeHtml(quoteData.customerPosition)}</span></div>
                    <div><span class="text-gray-500">Company:</span> <span class="font-medium">${escapeHtml(quoteData.companyName)}</span></div>
                    <div><span class="text-gray-500">Address:</span> <span class="font-medium">${escapeHtml(quoteData.customerAddress)}</span></div>
                    <div><span class="text-gray-500">Email:</span> <span class="font-medium">${escapeHtml(quoteData.customerEmail)}</span></div>
                </div>
            </div>

            <!-- Status Controls (Staff only) -->
            ${statusDropdownHtml}

            <!-- Equipment Items -->
            <div class="bg-white rounded-xl shadow-sm border p-6 mb-4">
                <div class="flex justify-between items-center mb-4">
                    <h2 class="text-lg font-bold text-gray-800">${quoteData.requestType === 'Reference Materials' ? 'Reference Materials' : 'Equipment Items'}</h2>
                    ${showPricing ? `<div class="text-right">
                        <p class="text-sm text-gray-500">Estimated Total</p>
                        <p class="text-2xl font-bold text-green-700">₱ ${totalPrice.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                    </div>` : '<p class="text-sm text-gray-400 italic">Pricing available upon completion</p>'}
                </div>

                ${(() => {
                    const total = equipment.length;
                    const ready = equipment.filter(isItemReady).length;
                    const pct = total > 0 ? Math.round((ready / total) * 100) : 0;
                    const barColor = pct === 100 ? 'bg-green-500' : pct >= 50 ? 'bg-blue-500' : 'bg-yellow-400';
                    return `
                    <div class="mb-4">
                        <div class="flex justify-between text-sm text-gray-600 mb-1">
                            <span>Quotation Progress</span>
                            <span class="font-semibold">${ready} / ${total} items ready (${pct}%)</span>
                        </div>
                        <div class="w-full bg-gray-200 rounded-full h-3">
                            <div class="${barColor} h-3 rounded-full transition-all duration-500" style="width: ${pct}%"></div>
                        </div>
                    </div>`;
                })()}

                ${(() => {
                    if (!showPricing) return '';
                    const readyItems = equipment.filter(isItemReady);
                    if (readyItems.length === 0) return '';

                    let readyTotal = 0;
                    const itemRows = readyItems.map(item => {
                        const offeredServices = item.isNotOffered ? [] : (item.services || []).filter(s => s.serviceOffered !== false);
                        let itemSubtotal = 0;

                        const svcRows = offeredServices.map(s => {
                            const lineTotal = (s.price || 0) * (s.quantity || 1);
                            const onsiteFee = s.isOnsite ? (s.onsiteFee || 0) : 0;
                            itemSubtotal += lineTotal + onsiteFee;
                            const detailParts = [];
                            if (s.range) detailParts.push(`Range / Calibration point: ${escapeHtml(s.range)}`);
                            if (s.sampleType && MASS_NOMINAL_TYPES.includes(s.sampleType) && s.nominalValue) detailParts.push(`Nominal: ${escapeHtml(s.nominalValue)}`);
                            if (s.method) detailParts.push(`Method: ${escapeHtml(s.method)}`);
                            const svcLine = `<div class="flex justify-between text-xs text-gray-600 py-0.5 pl-3">
                                <span>
                                    <span>${escapeHtml(s.serviceName || '')}${s.quantity > 1 ? ` × ${s.quantity}` : ''}</span>
                                    ${detailParts.length > 0 ? `<span class="block text-blue-700">${detailParts.join(' | ')}</span>` : ''}
                                </span>
                                <span class="font-mono">₱${lineTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
                            </div>`;
                            const onsiteLine = (s.isOnsite && onsiteFee) ? `<div class="flex justify-between text-xs text-amber-700 py-0.5 pl-3 italic">
                                <span>On-site Fee (${escapeHtml(s.serviceName || '')})</span>
                                <span class="font-mono">₱${onsiteFee.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
                            </div>` : '';
                            return svcLine + onsiteLine;
                        }).join('');

                        readyTotal += itemSubtotal;

                        return `<div class="px-4 py-2 border-b border-green-100 last:border-0">
                            <div class="flex justify-between items-center mb-0.5">
                                <span class="font-semibold text-sm text-gray-800">${escapeHtml(item.name || 'Unnamed')}</span>
                                <span class="font-bold text-sm text-green-800">₱${itemSubtotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
                            </div>
                            ${item.isNotOffered ? '<p class="text-xs text-red-500 italic pl-3">Service Not Offered</p>' : svcRows}
                        </div>`;
                    }).join('');

                    return `<div class="mb-4 border border-green-200 rounded-lg overflow-hidden">
                        <button onclick="document.getElementById('ready-breakdown-${quoteId}').classList.toggle('hidden')"
                            class="w-full px-4 py-2.5 bg-green-50 hover:bg-green-100 border-b border-green-200 flex justify-between items-center transition-colors">
                            <span class="font-semibold text-green-800 text-sm flex items-center gap-1.5">
                                <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/>
                                </svg>
                                Ready Items Breakdown (${readyItems.length} of ${equipment.length})
                            </span>
                            <span class="font-bold text-green-800 text-sm">₱${readyTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
                        </button>
                        <div id="ready-breakdown-${quoteId}" class="bg-white">
                            ${itemRows}
                            <div class="flex justify-between items-center px-4 py-2 bg-green-50 border-t border-green-200">
                                <span class="text-sm font-bold text-green-800">Subtotal (Ready Items)</span>
                                <span class="text-sm font-bold text-green-800 font-mono">₱${readyTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
                            </div>
                        </div>
                    </div>`;
                })()}

                ${equipmentHtml}
                ${!isStaff && !isLocked ? `
                <div class="mt-4 pt-4 border-t border-gray-100">
                    <button onclick="window.openCustomerAddItemModal('${quoteId}')"
                        class="flex items-center gap-2 text-sm font-bold py-2 px-4 rounded-lg border bg-blue-50 text-blue-700 border-blue-300 hover:bg-blue-100 transition-colors">
                        <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                        Add Equipment Item
                    </button>
                </div>` : ''}
            </div>

            <!-- Messages -->
            <div class="bg-white rounded-xl shadow-sm border p-6 mb-4">
                <h2 class="text-lg font-bold text-gray-800 mb-3">Messages</h2>
                <div id="messages-container-${quoteId}" class="space-y-3 max-h-80 overflow-y-auto mb-4 p-2">
                    ${messagesHtml || '<p class="text-gray-400 text-sm text-center py-4">No messages yet.</p>'}
                </div>
                ${!isLocked ? `
                <div class="flex gap-2 pt-3 border-t">
                    <textarea id="message-input-${quoteId}" class="flex-grow p-2 border border-gray-300 rounded-md text-sm resize-none focus:ring-2 focus:ring-blue-500" rows="2" placeholder="Type a message..."></textarea>
                    <button onclick="window.sendMessage('${quoteId}')" class="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-4 rounded-md text-sm self-end transition-colors">
                        Send
                    </button>
                </div>` : '<p class="text-gray-400 text-sm text-center pt-3 border-t">Messaging disabled for closed quotes.</p>'}
            </div>

            <!-- Activity Log -->
            <div class="bg-white rounded-xl shadow-sm border p-6 mb-4">
                <h2 class="text-lg font-bold text-gray-800 mb-3">Activity Log</h2>
                <div class="space-y-2 max-h-60 overflow-y-auto text-sm">
                    ${logsHtml || '<p class="text-gray-400 text-center py-4">No activity recorded.</p>'}
                </div>
            </div>

            <!-- Action Buttons -->
            <div class="flex justify-end gap-3 mt-4 flex-wrap">
                ${!isStaff && status === 'Completed' && quoteData.creatorId === state.currentUser?.uid ? `
                <button onclick="window.startQuoteRevision('${quoteId}')" class="font-bold py-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white">
                    Request a Revised Quote
                </button>` : ''}
                ${isStaff ? `
                <button onclick="window.handleSendCompletionEmail('${quoteId}')" ${status !== 'Completed' ? `disabled title="Status must be set to 'Completed' before sending the email."` : ''} class="flex items-center gap-2 font-bold py-2 px-4 rounded-lg border transition-colors ${status === 'Completed' ? 'bg-green-600 hover:bg-green-700 text-white border-green-600' : 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'}">
                    <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
                    Email Completed Quote
                </button>` : ''}
                <button onclick="window.handleDownloadPDF('${quoteId}')" ${status !== 'Completed' ? `disabled title="PDF is only available once the status is set to 'Completed'."` : ''} class="font-bold py-2 px-4 rounded-lg border transition-colors flex items-center gap-2 ${status === 'Completed' ? 'bg-gray-100 hover:bg-gray-200 text-gray-700 border-gray-300' : 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'}">
                    <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg>
                    Download PDF
                </button>
            </div>

            <!-- Hidden print container -->
            <div id="full-quote-print-container" class="hidden">
                <div class="print-only">
                    <div id="print-header-container" style="margin-bottom: 0;">
                        <img src="./letterheadheader.png" alt="Letterhead Header" onerror="this.style.display='none'" style="width:100%; display:block;">
                    </div>

                    <div class="print-content-area" style="font-family: Arial, sans-serif; font-size: 13px; line-height: 1.6; color: #000; padding: 8mm 20mm 0 20mm;">
                        <!-- Date and Quote Number -->
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1.5rem;">
                            <div>
                                <p style="margin:0;">${(function(){
                                    let completedDate = quoteData.createdAt?.toDate?.() || quoteData.createdAt || Date.now();
                                    if (Array.isArray(quoteData.logs)) {
                                        const completedLog = [...quoteData.logs].reverse().find(log => log.action && log.action.includes('Status changed to Completed'));
                                        if (completedLog && completedLog.timestamp) {
                                            completedDate = completedLog.timestamp?.toDate?.() || completedLog.timestamp;
                                        }
                                    }
                                    return new Date(completedDate).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
                                })()}</p>
                            </div>
                            <div style="text-align: right;">
                                <p style="font-weight: bold; margin:0;">Quotation Number: ${quoteId}</p>
                                ${validUntil ? `<p style="margin:4px 0 0;font-size:11px;">Valid until: ${escapeHtml(validityText)}</p>` : ''}
                                <div id="qrcode-container-print" style="margin-top: 0.5rem; display: flex; justify-content: flex-end;"></div>
                            </div>
                        </div>

                        <!-- Customer Address Block -->
                        <div style="margin-bottom: 1.5rem;">
                            <address style="font-style: normal;">
                                <strong>${escapeHtml(quoteData.salutation)} ${escapeHtml((quoteData.customerName || '').toUpperCase())}</strong><br>
                                ${quoteData.customerPosition ? `${escapeHtml(quoteData.customerPosition)}<br>` : ''}
                                ${escapeHtml(quoteData.companyName)}<br>
                                ${escapeHtml(quoteData.customerAddress || '').replace(/\n/g, '<br>')}
                            </address>
                        </div>

                        <h1 style="text-align: center; font-weight: bold; font-size: 18px; margin-bottom: 1.5rem;">QUOTATION</h1>

                        <!-- Greeting -->
                        <div style="margin-bottom: 1rem; text-align: justify;">
                            <p style="margin:0;">Dear ${quoteData.salutation || ''} ${(quoteData.customerName || '').toUpperCase()},</p>
                            <p style="margin-top: 0.75rem;">Good day. Thank you for your inquiry. Please see below your requested quotation:</p>
                        </div>

                        <!-- Equipment Table -->
                        <div class="print-table-wrapper" style="overflow-x: auto; margin-bottom: 1rem;">
                            <table class="quotation-table" style="width: 100%; border-collapse: collapse; font-size: 12px;">
                                <thead style="background-color: #e5e7eb;">
                                    <tr>
                                        <th style="border: 1px solid #000; padding: 6px 8px; text-align: left;">Service</th>
                                        <th style="border: 1px solid #000; padding: 6px 8px; text-align: center; width: 60px;">Quantity</th>
                                        <th style="border: 1px solid #000; padding: 6px 8px; text-align: right; width: 110px;">Fee per Unit (₱)*</th>
                                        <th style="border: 1px solid #000; padding: 6px 8px; text-align: right; width: 110px;">Total Amount (₱)</th>
                                        <th style="border: 1px solid #000; padding: 6px 8px; text-align: left; width: 130px;">Remarks</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${equipment.map(item => {
                                        const itemServices = item.services || [];
                                        const onsiteServices = item.isNotOffered ? [] : itemServices.filter(s => s.isOnsite && s.onsiteFee);
                                        const remarkRows = 1 + (item.isNotOffered ? 1 : itemServices.length) + onsiteServices.length;
                                        const itemHeader = `<tr class="pdf-equipment-header" style="background-color: #f3f4f6; font-weight: bold;">
                                            <td colspan="4" style="border: 1px solid #000; padding: 6px 8px;">
                                                ${escapeHtml(item.name || '')}
                                                ${item.requestType === 'Reference Materials'
                                                    ? '<span style="font-size:11px; font-weight:normal;"> — Metrology in Chemistry · Reference Materials</span>'
                                                    : `<span style="font-size:11px; font-weight:normal;"> — Make: ${escapeHtml(item.make || '-')}, Model: ${escapeHtml(item.model || '-')}, SN/ID: ${escapeHtml(item.sn || item.id_no || '-')}</span>`}
                                                 ${item.isNotOffered ? '<div style="color:#b91c1c;font-size:10px;font-weight:bold;margin-top:3px;">Not Offered by NML</div>' : ''}
                                                 ${item.isSuspended ? '<div style="color:#92400e;font-size:10px;font-weight:bold;margin-top:3px;">&#9888; Service Temporarily Suspended</div>' : ''}
                                            </td>
                                            <td rowspan="${remarkRows}" style="border: 1px solid #000; padding: 6px 8px; font-size: 11px; font-weight: normal; vertical-align: top; background-color: #fff;">${escapeHtml(item.staffRemarks || '').replace(/\n/g, '<br>')}</td>
                                        </tr>`;
                                        const serviceRows = item.isNotOffered
                                            ? `<tr class="pdf-service-row"><td colspan="4" style="border:1px solid #000; padding:5px 8px; color:#b91c1c; font-style:italic;">Requested item/service: Not Offered</td></tr>`
                                            : itemServices.map((s) => {
                                            const serviceName = escapeHtml(item.requestType === 'Reference Materials' ? 'Reference Material' : (s.serviceName || 'Service'));
                                            const range = escapeHtml(s.range || '');
                                            if (s.serviceOffered === false) return `<tr class="pdf-service-row"><td colspan="4" style="border:1px solid #000; padding:5px 8px; color:#888; font-style:italic;">• ${serviceName}${range ? ` — ${range}` : ''}: Not Offered</td></tr>`;
                                            const qty = s.quantity || 1;
                                            const unitPrice = s.price || 0;
                                            const lineTotal = (unitPrice * qty);
                                            const detailParts = [];
                                            if (range) detailParts.push(`<strong>${s.sampleType === 'Reference Materials' ? 'Package' : 'Range / Calibration point'}:</strong> ${range}`);
                                            if (s.sampleType && MASS_NOMINAL_TYPES.includes(s.sampleType) && s.nominalValue) detailParts.push(`<strong>Nominal:</strong> ${escapeHtml(s.nominalValue)}`);
                                            if (s.method) detailParts.push(`<strong>Method:</strong> ${escapeHtml(s.method)}`);
                                            const serviceDetails = detailParts.length > 0
                                                ? `<div style="font-size:10px;color:#1f4e79;margin-top:2px;">${detailParts.join(' &nbsp;|&nbsp; ')}</div>`
                                                : '';
                                            return `<tr class="pdf-service-row">
                                                <td style="border: 1px solid #000; padding: 5px 8px; padding-left: 16px;">• ${serviceName}${serviceDetails}</td>
                                                <td style="border: 1px solid #000; padding: 5px 8px; text-align: center;">${qty}</td>
                                                <td style="border: 1px solid #000; padding: 5px 8px; text-align: right;">${unitPrice.toLocaleString('en-PH', {minimumFractionDigits: 2})}</td>
                                                <td style="border: 1px solid #000; padding: 5px 8px; text-align: right;">${lineTotal.toLocaleString('en-PH', {minimumFractionDigits: 2})}</td>
                                            </tr>`;
                                            }).join('');
                                        // Add onsite fee breakdown row per service
                                        const onsiteRows = onsiteServices.map(s => {
                                            return `<tr class="pdf-service-row" style="background-color: #fef9c3;">
                                                <td colspan="2" style="border: 1px solid #000; padding: 5px 8px; font-style: italic; font-size: 11px;">On-site Fee (${escapeHtml(s.serviceName || 'Service')})</td>
                                                <td style="border: 1px solid #000; padding: 5px 8px; text-align: right; font-size: 11px;">—</td>
                                                <td style="border: 1px solid #000; padding: 5px 8px; text-align: right; font-weight: bold;">₱${Number(s.onsiteFee).toLocaleString('en-PH', {minimumFractionDigits: 2})}</td>
                                            </tr>`;
                                        }).join('');
                                        return itemHeader + serviceRows + onsiteRows;
                                    }).join('')}
                                </tbody>
                                <tfoot>
                                    <tr class="pdf-grand-total">
                                        <td colspan="3" style="border: 1px solid #000; padding: 6px 8px; text-align: right; font-weight: bold;">GRAND TOTAL</td>
                                        <td style="border: 1px solid #000; padding: 6px 8px; text-align: right; font-weight: bold;">₱ ${totalPrice.toLocaleString('en-PH', {minimumFractionDigits: 2})}</td>
                                        <td style="border: 1px solid #000;"></td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>

                        <!-- Footer message -->
                        <div class="quotation-terms" style="margin-top: 1rem; margin-bottom: 2rem; text-align: justify;">
                            <p style="margin:0 0 6px; font-style: italic;">*The quotation provided in the table is based on customer-declared information and is subject to change after sample validation by NML staff.</p>
                            <p style="margin:0 0 6px;">Please be reminded that full payment is required prior to rendering of services. This includes service fees as well as surcharge and mobilization fee in case of on-site services.</p>
                            <p style="margin:0 0 6px;">Payments can be made in the form of cash or check. Please make check payment payable to: ITDI or INDUSTRIAL TECHNOLOGY DEVELOPMENT INSTITUTE. For Government Offices/Agencies, please make payment directly thru National Treasury for deposit to ITDI-BTR Account No. 3402-2870-11, and request for immediate issuance of Official Receipt by presenting a validated LDDAP-ADA. As National Government Agency, ITDI is not subject to Expanded Withholding Tax pursuant to section 2.57.5 of BIR Revenue Regulation No. 2-98.</p>
                            <p style="margin:0 0 6px;">If a Statement of Account is required prior to payment, proceed to Accounting Section of the Financial Management Division (FMD) - ITDI to secure it, otherwise proceed to the ITDI Cashier for full payment of fees.</p>
                            <p style="margin:0 0 6px;">Refund of fees is not allowed. Legal basis is Article VI, Sec 29 of the 1987 Constitution: "No money shall be paid out of the treasury except in pursuance of an appropriation made by law."</p>
                            <p style="margin:0 0 6px;">For more information, you may reach us at +632 8683 7750 to 69 extensions 2238 / 2272 or email us at metrology@itdi.dost.gov.ph or visit our Facebook page ITDI – National Metrology Division (http://facebook.com/PhilippineMetrology) from time to time for further announcement / updates.</p>
                            <p style="margin:0 0 6px;">For detailed pricing information, please refer to the ITDI Citizen's Charter, which can be accessed and downloaded at https://itdi.dost.gov.ph/wp-content/uploads/2026/08/ITDI_CC_03262026.pdf, specifically pages 56 to 114, or scan the QR code:</p>
                            <div style="margin: 0 0 12px 0; text-align: center;">
                                <img src="./qrcodecc.png" alt="Citizen's Charter QR Code" style="width: 120px; height: 120px; display: inline-block;" onerror="this.style.display='none'">
                            </div>
                            <div style="height: 80px;"></div>
                            <p style="margin:0;">Sincerely,</p>
                            <p style="margin-top: 1.5rem; font-weight: bold; margin-bottom: 0;">ELVIE M OCSAN (Sgd.)</p>
                            <p style="margin:0;">NML Secretariat</p>
                        </div>
                    </div>

                    <div id="print-footer-container" style="margin-top: 0;">
                        <img src="./letterheadfooter.png" alt="Letterhead Footer" onerror="this.style.display='none'" style="width:100%; display:block;">
                    </div>
                </div>
            </div>
        </div>
    `;

    // Track last seen message
    if (messages.length > 0) {
        localStorage.setItem(`lastSeenMessage_${quoteId}`, messages[messages.length - 1].timestamp?.toDate?.()?.getTime?.() || Date.now());
    }
    // Track last seen item chat messages
    const allItemMsgTimes = Object.values(quoteData.itemMessages || {}).flatMap(msgs =>
        msgs.map(m => m.timestamp?.toDate?.()?.getTime?.() || (m.timestamp ? new Date(m.timestamp).getTime() : 0))
    );
    if (allItemMsgTimes.length > 0) {
        localStorage.setItem(`lastSeenItemMsg_${quoteId}`, Math.max(...allItemMsgTimes));
    }

    } finally {
        state.isRendering = false;
    }

    // --- Generate QR Codes ---
    setTimeout(() => {
        if (window.QRCode) {
            const baseUrl = window.location.href.split('#')[0].split('?')[0];
            const qrUrl = `${baseUrl}#/quote/${quoteId}`;

            const qrPrintContainer = document.getElementById('qrcode-container-print');
            if (qrPrintContainer) {
                qrPrintContainer.innerHTML = '';
                new window.QRCode(qrPrintContainer, { text: qrUrl, width: 80, height: 80 });
            }
        }
    }, 100);
}

// ============================================================================
// BUILD EQUIPMENT HTML
// ============================================================================
function buildEquipmentHtml(quoteId, equipment, isStaff, isAdmin, isLocked, itemMessages = {}, showPricing = true) {
    if (!equipment || equipment.length === 0) {
        return '<p class="text-gray-400 text-center py-4">No equipment items.</p>';
    }

    const hasMultipleItems = equipment.length > 1;
    const itemAccentColors = [
        { borderClass: 'border-l-blue-400',   badgeClass: 'bg-blue-100 text-blue-700 border-blue-300'   },
        { borderClass: 'border-l-purple-400', badgeClass: 'bg-purple-100 text-purple-700 border-purple-300' },
        { borderClass: 'border-l-orange-400', badgeClass: 'bg-orange-100 text-orange-700 border-orange-300' },
        { borderClass: 'border-l-teal-400',   badgeClass: 'bg-teal-100 text-teal-700 border-teal-300'   },
        { borderClass: 'border-l-pink-400',   badgeClass: 'bg-pink-100 text-pink-700 border-pink-300'   },
        { borderClass: 'border-l-indigo-400', badgeClass: 'bg-indigo-100 text-indigo-700 border-indigo-300' },
        { borderClass: 'border-l-yellow-400', badgeClass: 'bg-yellow-100 text-yellow-700 border-yellow-300' },
    ];

    // Returns all unique labs responsible for an item based on its primary lab + any
    // service-level laboratory fields stored when services were added via + Add Service.
    const getItemLabs = (item) => {
        const labs = new Set();
        if (item.laboratory) labs.add(item.laboratory);
        (item.services || []).forEach(s => { if (s.laboratory) labs.add(s.laboratory); });
        if (labs.size === 0) labs.add('General');
        return [...labs];
    };

    const renderedItems = equipment.map((item, index) => {
        const assignedStaff = getAssignedStaffArray(item);
        const itemLabs = getItemLabs(item);
        const itemReady = isItemReady(item);
        const accentColor = hasMultipleItems ? itemAccentColors[index % itemAccentColors.length] : null;
        const itemMsgs = itemMessages[item.id] || [];
        const itemChatHtml = buildItemChatHtml(quoteId, item.id, itemMsgs, isLocked, accentColor);

        const services = item.services || [];
        const itemTotal = item.isNotOffered ? 0 : services.reduce((sum, s) => {
            if (s.serviceOffered === false) return sum;
            return sum + (s.price || 0) * (s.quantity || 1) + (s.isOnsite ? (s.onsiteFee || 0) : 0);
        }, 0);

        const buildServiceRow = (svc) => {
            const isNotOffered = item.isNotOffered || svc.serviceOffered === false;
            const rowClass = isNotOffered ? 'opacity-50 line-through' : '';
            const serviceTitle = item.requestType === 'Reference Materials' ? 'Reference Material' : (svc.serviceName || '');
            const serviceRange = item.requestType === 'Reference Materials' && svc.range
                ? `Package: ${escapeHtml(svc.range)}` : escapeHtml(svc.range || '');

            // Nominal Value field for Mass Standards-specific sample types
            const showNominal = needsNominal(svc);
            let nominalHtml = '';
            if (showNominal) {
                if (isStaff && !isLocked && !item.isReady && !item.isNotOffered) {
                    const borderCls = svc.nominalValue ? 'border-gray-300' : 'border-red-400';
                    nominalHtml = ` &nbsp;·&nbsp; Nominal: <input type="text" value="${escapeHtml(svc.nominalValue || '')}" onblur="window.updateServiceField('${quoteId}', '${item.id}', '${svc.id}', 'nominalValue', this.value)" class="border-b ${borderCls} bg-transparent outline-none w-20" placeholder="required">`;
                } else {
                    const missCls = svc.nominalValue ? '' : 'text-red-500 font-semibold';
                    nominalHtml = ` &nbsp;·&nbsp; Nominal: <span class="${missCls}">${escapeHtml(svc.nominalValue || '—')}</span>`;
                }
            }

            let staffControls = '';
            if (isStaff && !isLocked && !item.isReady && !item.isNotOffered) {
                staffControls = `
                    <div class="flex items-center gap-2 mt-1 flex-wrap">
                        <input type="number" min="1" value="${svc.quantity || 1}"
                            onchange="window.updateServiceQuantity('${quoteId}', '${item.id}', '${svc.id}', this.value)"
                            class="w-16 p-1 border rounded text-sm" ${isNotOffered ? 'disabled' : ''}>
                        <input type="number" step="0.01" value="${svc.price || 0}"
                            onchange="window.updateServicePrice('${quoteId}', '${item.id}', '${svc.id}', this.value)"
                            class="w-24 p-1 border rounded text-sm" placeholder="Price" ${isNotOffered ? 'disabled' : ''}>
                        <label class="flex items-center gap-1 text-xs cursor-pointer ${isNotOffered ? 'text-red-600 font-semibold' : ''}">
                            <input type="checkbox" ${isNotOffered ? 'checked' : ''} onchange="window.toggleServiceOffered('${quoteId}', '${item.id}', '${svc.id}', this.checked)">
                            ${isNotOffered ? 'Not Offered (uncheck to undo)' : 'Not Offered'}
                        </label>
                        <label class="flex items-center gap-1 cursor-pointer whitespace-nowrap">
                            <input type="checkbox" id="onsite-checkbox-${svc.id}" ${svc.isOnsite ? 'checked' : ''} onchange="window.toggleOnsiteFee('${quoteId}', '${item.id}', '${svc.id}', this.checked)">
                            <span>On-site</span>
                        </label>
                        ${svc.isOnsite ? `<input type="number" step="0.01" value="${svc.onsiteFee || 0}"
                            onchange="window.updateOnsiteFee('${quoteId}', '${item.id}', '${svc.id}', this.value)"
                            class="w-24 p-1 border rounded text-sm" placeholder="Onsite fee">` : ''}
                        <button onclick="window.openEditServiceModal('${quoteId}', '${item.id}', '${svc.id}', this)"
                            data-name="${escapeHtml(svc.serviceName || '')}"
                            data-range="${escapeHtml(svc.range || '')}"
                            data-method="${escapeHtml(svc.method || '')}"
                            data-sample-type="${escapeHtml(svc.sampleType || '')}"
                            data-nominal="${escapeHtml(svc.nominalValue || '')}"
                            class="text-xs font-bold py-0.5 px-2 rounded border bg-blue-50 text-blue-600 border-blue-300 hover:bg-blue-100 transition-colors">Edit</button>
                        <button onclick="window.deleteServiceFromItem('${quoteId}', '${item.id}', '${svc.id}')" class="ml-auto text-xs font-bold py-0.5 px-2 rounded border bg-red-50 text-red-600 border-red-300 hover:bg-red-100 transition-colors">Delete</button>
                    </div>`;
            }
            return `
                <div class="text-sm py-1 border-b last:border-0 ${rowClass}">
                    <div class="flex justify-between items-start">
                        <span class="font-medium">${escapeHtml(serviceTitle)}</span>
                        ${showPricing ? `<span class="text-gray-600 font-mono text-xs">₱${(isNotOffered ? 0 : (svc.price || 0) * (svc.quantity || 1)).toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>` : ''}
                    </div>
                    <div class="text-gray-400 text-xs">${serviceRange}${nominalHtml}${svc.method ? ` | ${escapeHtml(svc.method)}` : ''} | Qty: ${svc.quantity || 1}</div>
                    ${isNotOffered ? '<span class="text-xs text-red-500 font-medium">Service Not Offered</span>' : ''}
                    ${svc.isReady ? '<span class="text-xs text-green-600 font-medium">✓ Ready</span>' : ''}
                    ${staffControls}
                </div>`;
        };

        // Group services by lab — dividers only appear when more than one lab is present
        const svcByLab = new Map();
        services.forEach(svc => {
            const lab = svc.laboratory || item.laboratory || '';
            if (!svcByLab.has(lab)) svcByLab.set(lab, []);
            svcByLab.get(lab).push(svc);
        });
        const isMultiLab = svcByLab.size > 1;

        let servicesHtml;
        if (isMultiLab) {
            const parts = [];
            svcByLab.forEach((svcs, lab) => {
                const lc = lab ? getLabColor(lab) : { bg: 'bg-gray-100', text: 'text-gray-600' };
                const allLabReady = svcs.every(s => s.isReady || s.serviceOffered === false);
                const labReadyBtn = (isStaff && !isLocked && !item.isNotOffered) ? `
                    <button data-lab="${escapeHtml(lab)}" onclick="window.markLabReady('${quoteId}', '${item.id}', this.dataset.lab, ${!allLabReady})"
                        class="ml-auto text-xs font-bold py-0.5 px-2 rounded border transition-colors ${allLabReady ? 'bg-green-100 text-green-700 border-green-300' : 'bg-gray-100 text-gray-600 border-gray-300'}">
                        ${allLabReady ? '✓ Not Ready' : 'Mark Ready'}
                    </button>` : '';
                parts.push(`
                    <div class="mt-1 rounded overflow-hidden border border-gray-100">
                        <div class="flex items-center gap-1.5 px-2 py-1 ${lc.bg} ${lc.text} text-xs font-semibold">
                            <svg class="h-3 w-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-2 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"/>
                            </svg>
                            ${escapeHtml(lab || 'Unspecified Lab')}
                            ${labReadyBtn}
                        </div>
                        <div class="px-1">${svcs.map(buildServiceRow).join('')}</div>
                    </div>`);
            });
            servicesHtml = parts.join('');
        } else {
            servicesHtml = services.map(buildServiceRow).join('');
        }

        let staffItemControls = '';
        if (isStaff && !isLocked) {
            const assignOptions = state.staffList ? Object.entries(state.staffList).map(([email, lab]) =>
                `<option value="${email}" ${assignedStaff.includes(email) ? 'selected' : ''}>${email.split('@')[0]} (${lab})</option>`
            ).join('') : '';

            const hasServices = services.length > 0;
            const markReadyDisabled = !hasServices && !item.isReady;

            staffItemControls = `
                <div class="mt-3 pt-3 border-t space-y-2">
                    <div class="flex flex-wrap gap-2 items-center">
                        <label class="text-xs text-gray-500">Assign Staff:</label>
                        <select onchange="window.assignStaff('${quoteId}', '${item.id}', this.value)" class="p-1 border rounded text-sm flex-grow">
                            <option value="">-- Select Staff --</option>
                            ${assignOptions}
                        </select>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        ${!isMultiLab && !item.isNotOffered ? `
                        <button onclick="${!markReadyDisabled ? `window.toggleItemReady('${quoteId}', '${item.id}', ${!itemReady})` : ''}"
                            ${markReadyDisabled ? 'disabled title="Add services before marking ready"' : ''}
                            class="text-xs font-bold py-1 px-3 rounded-full border transition-colors ${itemReady ? 'bg-green-100 text-green-700 border-green-300' : markReadyDisabled ? 'bg-gray-50 text-gray-300 border-gray-200 cursor-not-allowed' : 'bg-gray-100 text-gray-600 border-gray-300'}">
                            ${itemReady ? '✓ Mark Not Ready' : 'Mark Ready'}
                        </button>` : ''}
                        ${!item.isNotOffered ? `<button onclick="window.toggleItemSuspended('${quoteId}', '${item.id}', ${!item.isSuspended})"
                            class="text-xs font-bold py-1 px-3 rounded-full border transition-colors ${item.isSuspended ? 'bg-amber-100 text-amber-700 border-amber-300' : 'bg-gray-100 text-gray-600 border-gray-300'}">
                            ${item.isSuspended ? '⚠ Resume Service' : 'Temporarily Suspend'}
                        </button>` : ''}
                        <button onclick="window.toggleItemNotOffered('${quoteId}', '${item.id}', ${!item.isNotOffered})"
                            class="text-xs font-bold py-1 px-3 rounded-full border transition-colors ${item.isNotOffered ? 'bg-red-100 text-red-700 border-red-300' : 'bg-white text-red-600 border-red-300 hover:bg-red-50'}">
                            ${item.isNotOffered ? 'Restore Item' : 'Not Offered'}
                        </button>
                        ${!itemReady ? `
                        ${item.requestType !== 'Reference Materials' ? `<button onclick="window.openEditItemModal('${quoteId}', '${item.id}')" class="text-xs font-bold py-1 px-3 rounded-full border bg-blue-50 text-blue-700 border-blue-300 transition-colors">
                            Edit Details
                        </button>` : ''}
                        <button onclick="window.openQuoteAddServiceModal('${quoteId}', '${item.id}')" class="text-xs font-bold py-1 px-3 rounded-full border bg-purple-50 text-purple-700 border-purple-300 transition-colors">
                            + Add Service
                        </button>
                        ${isAdmin ? `<button onclick="window.deleteEquipmentItem('${quoteId}', '${item.id}')" class="text-xs font-bold py-1 px-3 rounded-full border bg-red-50 text-red-700 border-red-300 transition-colors">Delete Item</button>` : ''}
                        ` : ''}
                    </div>
                    <div>
                        <label class="text-xs text-gray-500">Staff Notes (Internal):</label>
                        <input type="text" value="${escapeHtml(item.staffNotes || '')}"
                            onchange="window.updateItemStaffNotes('${quoteId}', '${item.id}', this.value)"
                            class="w-full p-1 border rounded text-sm mt-1" placeholder="Internal notes (not visible to customer)...">
                    </div>
                    <div>
                        <label class="text-xs text-amber-700 font-medium">Remarks (visible to customer &amp; on PDF):</label>
                        <textarea rows="2" onchange="window.updateItemStaffRemarks('${quoteId}', '${item.id}', this.value)"
                            class="w-full p-1 border border-amber-300 rounded text-sm mt-1 resize-none"
                            placeholder="Remarks visible to customer and printed on PDF...">${escapeHtml(item.staffRemarks || '')}</textarea>
                    </div>
                </div>`;
        }

        const imagesHtml = (item.imageUrls || (item.imageUrl ? [item.imageUrl] : []))
            .filter(url => isSafeImageUrl(url))
            .map(url => {
            const escapedSrc = escapeHtml(url);
            const jsUrl = url.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            return `<img src="${escapedSrc}" loading="eager" class="h-16 w-16 object-cover rounded-md cursor-pointer border hover:opacity-80 transition-opacity"
                onclick="window.openImagePreviewModal('${jsUrl}')" onerror="window.handleDriveImgError(this)">`;
        }).join('');

        const itemHtml = `
            <div class="border rounded-lg mb-3 overflow-hidden ${accentColor ? `border-l-4 ${accentColor.borderClass}` : ''} ${item.isNotOffered ? 'border-red-300 bg-red-50' : itemReady ? 'border-green-300 bg-green-50' : 'border-gray-200 bg-white'}">
                <div class="flex item-card-row">
                    <div class="flex-1 p-4 min-w-0">
                        <div class="flex justify-between items-start mb-2">
                            <div>
                                <h3 class="font-bold text-gray-800">${index + 1}. ${escapeHtml(item.name || 'Unnamed Item')}</h3>
                                <div class="flex flex-wrap gap-1 mt-0.5">
                                    ${itemLabs.filter(l => l !== 'General').map(lab => {
                                        const lc = getLabColor(lab);
                                        return `<span class="text-xs font-semibold px-2 py-0.5 rounded-full ${lc.bg} ${lc.text}">${escapeHtml(lab)}</span>`;
                                    }).join('')}
                                </div>
                            </div>
                            <div class="text-right flex flex-col items-end gap-1">
                                ${accentColor ? `<span class="text-xs font-bold px-2 py-0.5 rounded-full border ${accentColor.badgeClass}">Item #${index + 1} of ${equipment.length}</span>` : ''}
                                ${item.isNotOffered
                                    ? '<span class="text-xs font-bold text-red-700 bg-red-100 border border-red-300 px-2 py-0.5 rounded-full">Not Offered</span>'
                                    : itemReady ? '<span class="text-xs font-bold text-green-700 bg-green-100 border border-green-300 px-2 py-0.5 rounded-full">Ready</span>' : ''}
                                ${showPricing ? `<p class="text-sm font-bold text-gray-800">₱${itemTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</p>` : ''}
                                ${!isStaff && !isLocked && !itemReady ? `
                                    ${item.requestType !== 'Reference Materials' ? `<button onclick="window.openEditItemModal('${quoteId}', '${item.id}')" class="text-xs font-bold py-0.5 px-2 rounded border bg-blue-50 text-blue-600 border-blue-300 hover:bg-blue-100 transition-colors mt-1">Edit Details</button>` : ''}
                                    <button onclick="window.deleteCustomerItem('${quoteId}', '${item.id}')" class="text-xs font-bold py-0.5 px-2 rounded border bg-red-50 text-red-600 border-red-300 hover:bg-red-100 transition-colors mt-1">Remove</button>
                                ` : ''}
                            </div>
                        </div>
                        <div class="text-xs text-gray-500 mb-2 space-y-0.5">
                            ${item.make ? `<span class="mr-2">Make: ${escapeHtml(item.make)}</span>` : ''}
                            ${item.model ? `<span class="mr-2">Model: ${escapeHtml(item.model)}</span>` : ''}
                            ${item.sn ? `<span class="mr-2">S/N: ${escapeHtml(item.sn)}</span>` : ''}
                            ${item.id_no ? `<span>ID No: ${escapeHtml(item.id_no)}</span>` : ''}
                            ${item.notes ? `<p class="text-xs text-gray-600 mt-1"><span class="font-medium text-gray-700">Cal. Points / Denomination:</span> ${escapeHtml(item.notes)}</p>` : ''}
                            ${item.remarks ? `<p class="text-xs text-gray-600"><span class="font-medium text-gray-700">Remarks:</span> ${escapeHtml(item.remarks)}</p>` : ''}
                        </div>
                        ${imagesHtml ? `<div class="flex gap-2 mb-2 flex-wrap">${imagesHtml}</div>` : ''}
                        ${assignedStaff.length > 0 ? `
                        <div class="flex flex-wrap gap-1 mb-2">
                            ${assignedStaff.map(e => `
                                <span class="inline-flex items-center gap-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-full text-xs px-2 py-0.5">
                                    ${escapeHtml(e.split('@')[0])}
                                    ${isStaff && !isLocked ? `<button onclick="window.unassignStaff('${quoteId}','${item.id}','${e}')" class="ml-0.5 text-blue-400 hover:text-red-500 font-bold leading-none" title="Remove assignment">&times;</button>` : ''}
                                </span>`).join('')}
                        </div>` : ''}
                        ${item.staffNotes && !isStaff ? '' : (item.staffNotes ? `<p class="text-xs text-gray-500 italic mb-2">Note: ${escapeHtml(item.staffNotes)}</p>` : '')}
                        ${item.isSuspended ? `
                        <div class="flex items-center gap-2 mb-2 text-xs font-semibold text-amber-800 bg-amber-100 border border-amber-300 rounded px-2 py-1.5">
                            <svg class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
                            </svg>
                            Service Temporarily Suspended
                        </div>` : ''}
                        ${item.isNotOffered ? `
                        <div class="flex items-center gap-2 mb-2 text-xs font-semibold text-red-800 bg-red-100 border border-red-300 rounded px-2 py-1.5">
                            Requested item or service is not offered by NML.
                        </div>` : ''}
                        ${item.staffRemarks ? `
                        <div class="mb-2 text-xs bg-blue-50 border border-blue-200 rounded px-2 py-1.5">
                            <span class="font-semibold text-blue-700">Remarks:</span> <span class="text-blue-800">${escapeHtml(item.staffRemarks)}</span>
                        </div>` : ''}
                        <div class="bg-gray-50 rounded-md p-2">
                            ${servicesHtml || '<p class="text-gray-400 text-xs">No services specified.</p>'}
                        </div>
                        ${staffItemControls}
                    </div>
                    ${itemChatHtml}
                </div>
            </div>`;
        return { html: itemHtml, labs: getItemLabs(item) };
    });

    const safeId = (lab) => lab.replace(/[^a-zA-Z0-9]/g, '-');
    const allHtml = renderedItems.map(r => r.html).join('');

    // Collect unique labs in order of first appearance, General always last
    const labOrder = [];
    const labMap = new Map();
    renderedItems.forEach(({ html, labs }) => {
        labs.forEach(lab => {
            if (!labMap.has(lab)) { labMap.set(lab, []); labOrder.push(lab); }
            labMap.get(lab).push(html);
        });
    });
    labOrder.sort((a, b) => {
        if (a === 'General') return 1;
        if (b === 'General') return -1;
        return a.localeCompare(b);
    });

    if (labOrder.length <= 1) return allHtml;

    const tabsHtml = ['all', ...labOrder].map(lab => {
        const label = lab === 'all' ? 'All' : lab;
        const isActive = lab === 'all';
        const cls = isActive
            ? 'bg-blue-600 text-white border-blue-600'
            : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50';
        return `<button id="lab-tab-${quoteId}-${safeId(lab)}" onclick="window.switchQuoteLabTab('${quoteId}','${lab.replace(/'/g, "\\'")}')" class="px-3 py-1.5 text-xs font-semibold border rounded-full transition-colors ${cls}">${escapeHtml(label)}</button>`;
    }).join('');

    const groupsHtml = [
        `<div id="lab-group-${quoteId}-all">${allHtml}</div>`,
        ...labOrder.map(lab => `<div id="lab-group-${quoteId}-${safeId(lab)}" class="hidden">${labMap.get(lab).join('')}</div>`)
    ].join('');

    return `<div class="flex flex-wrap gap-1.5 mb-4 pb-3 border-b border-gray-100">${tabsHtml}</div>${groupsHtml}`;
}

// ============================================================================
// BUILD ITEM CHAT HTML
// ============================================================================
// Tracks pending image File objects keyed by `${quoteId}-${itemId}`
const _pendingItemImages = new Map();

function buildItemChatHtml(quoteId, itemId, messages, isLocked, accentColor) {
    const msgCount = messages.length;
    const headerColor = accentColor ? accentColor.badgeClass : 'bg-gray-100 text-gray-600 border-gray-300';

    const msgsHtml = messages.map(msg => {
        const isStaffMsg = msg.sender !== 'Customer';
        const time = msg.timestamp ? (msg.timestamp.toDate ? msg.timestamp.toDate().toLocaleString() : new Date(msg.timestamp).toLocaleString()) : '';
        const imgHtml = msg.imageUrl && isSafeImageUrl(msg.imageUrl)
            ? `<img src="${escapeHtml(msg.imageUrl)}" referrerpolicy="no-referrer" class="mt-1 max-w-full rounded border cursor-pointer hover:opacity-90 transition-opacity" style="max-height:120px;object-fit:contain;" onclick="window.openImagePreviewModal('${escapeHtml(msg.imageUrl)}')" onerror="window.handleDriveImgError(this)">`
            : '';
        return `
            <div class="flex ${isStaffMsg ? 'justify-start' : 'justify-end'} mb-1">
                <div class="max-w-[90%] rounded-lg px-2 py-1 text-xs shadow-sm ${isStaffMsg ? 'bg-white border text-gray-700' : 'bg-blue-600 text-white'}">
                    <p class="font-semibold text-xs mb-0.5 ${isStaffMsg ? 'text-gray-400' : 'text-blue-200'}">${escapeHtml(msg.sender || 'Unknown')}</p>
                    ${msg.text ? `<p>${escapeHtml(msg.text).replace(/\n/g, '<br>')}</p>` : ''}
                    ${imgHtml}
                    <p class="text-xs mt-0.5 ${isStaffMsg ? 'text-gray-300' : 'text-blue-200'}">${escapeHtml(time)}</p>
                </div>
            </div>`;
    }).join('');

    const inputHtml = !isLocked ? `
        <div class="p-2 border-t bg-white">
            <div id="item-img-preview-${quoteId}-${itemId}" class="hidden mb-1.5 flex items-center gap-2 bg-blue-50 border border-blue-200 rounded p-1.5">
                <img id="item-img-thumb-${quoteId}-${itemId}" class="h-10 w-10 object-cover rounded shrink-0" src="" alt="">
                <span id="item-img-name-${quoteId}-${itemId}" class="text-xs text-blue-700 truncate flex-1"></span>
                <button type="button" onclick="window.clearItemImage('${quoteId}', '${itemId}')" class="text-gray-400 hover:text-red-500 shrink-0 text-sm leading-none">&times;</button>
            </div>
            <div class="flex gap-1.5 items-end">
                <input type="file" id="item-img-input-${quoteId}-${itemId}" accept="image/*" class="hidden"
                    onchange="window.handleItemImageSelect('${quoteId}', '${itemId}', this)">
                <button type="button" onclick="document.getElementById('item-img-input-${quoteId}-${itemId}').click()"
                    title="Attach image"
                    class="p-1.5 text-gray-400 hover:text-blue-500 transition-colors shrink-0">
                    <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                            d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13"/>
                    </svg>
                </button>
                <textarea id="item-msg-input-${quoteId}-${itemId}"
                    class="flex-grow p-1.5 border border-gray-300 rounded text-xs resize-none focus:outline-none focus:ring-1 focus:ring-blue-400"
                    rows="2" placeholder="Message about this item..."></textarea>
                <button id="item-send-btn-${quoteId}-${itemId}" onclick="window.sendItemMessage('${quoteId}', '${itemId}')"
                    class="bg-blue-600 hover:bg-blue-700 text-white font-bold py-1.5 px-3 rounded text-xs shrink-0 transition-colors">
                    Send
                </button>
            </div>
        </div>` : '';

    return `
        <div class="w-80 border-l shrink-0 flex flex-col bg-gray-50 item-chat-panel">
            <div class="px-3 py-2 border-b text-xs font-semibold flex items-center gap-1.5 ${headerColor}">
                <svg class="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                        d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/>
                </svg>
                Item Chat${msgCount > 0 ? ` (${msgCount})` : ''}
            </div>
            <div id="item-msgs-scroll-${quoteId}-${itemId}" class="overflow-y-auto p-2 min-h-24 max-h-64">
                ${msgsHtml || '<p class="text-gray-400 text-xs text-center py-4">No messages yet.</p>'}
            </div>
            ${inputHtml}
        </div>`;
}

// ============================================================================
// BUILD MESSAGES HTML
// ============================================================================
function buildMessagesHtml(messages) {
    if (!messages || !Array.isArray(messages) || messages.length === 0) return '';
    return messages.map(msg => {
        const isStaffMsg = msg.sender !== 'Customer';
        const time = msg.timestamp ? (msg.timestamp.toDate ? msg.timestamp.toDate().toLocaleString() : new Date(msg.timestamp).toLocaleString()) : '';
        return `
            <div class="flex ${isStaffMsg ? 'justify-start' : 'justify-end'}">
                <div class="max-w-[85%] rounded-lg px-3 py-2 text-sm shadow-sm ${isStaffMsg ? 'bg-gray-100 text-gray-800' : 'bg-blue-600 text-white'}">
                    <p class="font-semibold text-xs mb-1 ${isStaffMsg ? 'text-gray-500' : 'text-blue-200'}">${escapeHtml(msg.sender || 'Unknown')}</p>
                    <p>${escapeHtml(msg.text || '').replace(/\n/g, '<br>')}</p>
                    <p class="text-xs mt-1 ${isStaffMsg ? 'text-gray-400' : 'text-blue-200'}">${escapeHtml(time)}</p>
                </div>
            </div>`;
    }).join('');
}

// ============================================================================
// BUILD LOGS HTML
// ============================================================================
function buildLogsHtml(logs) {
    if (!logs || !Array.isArray(logs) || logs.length === 0) return '';
    return [...logs].reverse().map(log => {
        const time = log.timestamp ? (log.timestamp.toDate ? log.timestamp.toDate().toLocaleString() : new Date(log.timestamp).toLocaleString()) : '';
        return `
            <div class="flex items-start gap-2 py-1">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 text-gray-400 mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                <div>
                    <span class="text-gray-800">${escapeHtml(log.action || '')}</span>
                    <span class="text-gray-400 ml-1">by ${escapeHtml(log.user || 'System')} — ${escapeHtml(time)}</span>
                </div>
            </div>`;
    }).join('');
}

// ============================================================================
// UPDATE STATUS
// ============================================================================
export async function updateStatus(quoteId) {
    const dropdown = document.getElementById(`status-dropdown-${quoteId}`);
    if (!dropdown) return;
    const newStatus = dropdown.value;
    const validUntil = document.getElementById(`valid-until-${quoteId}`)?.value || '';
    const validityRequired = document.getElementById(`valid-until-required-${quoteId}`)?.checked ?? true;

    if (!state.currentUser) {
        showAlert("You must be signed in to update the status.", "Authentication Required");
        return;
    }

    // Admin or Archiver can set Completed or Canceled
    if ((newStatus === 'Completed' || newStatus === 'Canceled') && !state.isAdmin && !state.isArchiver) {
        showAlert("Only an Admin or Archiver can set this status.", "Permission Denied");
        return;
    }

    if (newStatus === 'Completed' && validityRequired) {
        const now = new Date();
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil) || validUntil < today) {
            showAlert('Choose a validity date of today or later, or uncheck the requirement to complete without one.', 'Validity Date Required');
            document.getElementById(`valid-until-${quoteId}`)?.focus();
            return;
        }
    }

    if (newStatus === 'Completed' && validUntil) {
        const now = new Date();
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil) || validUntil < today) {
            showAlert('The quotation validity date must be today or later.', 'Invalid Validity Date');
            document.getElementById(`valid-until-${quoteId}`)?.focus();
            return;
        }
    }

    if (newStatus === 'Canceled') {
        const reason = prompt("Please enter a reason for cancellation:");
        if (!reason) return;
        showSpinner(true, 'Canceling quote...');
        try {
            const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
            await updateDoc(docRef, {
                status: newStatus,
                cancellationReason: reason,
                updatedAt: serverTimestamp(),
                logs: arrayUnion({ action: `Status changed to ${newStatus}. Reason: ${reason}`, user: state.currentUser.displayName || state.currentUser.email, timestamp: new Date() })
            });
        } catch (error) {
            reportError('quote-details:updateStatus', error);
            showAlert("Failed to update status. Please try again.");
        } finally {
            showSpinner(false);
        }
        return;
    }

    showSpinner(true, 'Updating status...');
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) throw new Error("Quote not found.");
        const quoteData = docSnap.data();

        if (newStatus === 'Completed' || newStatus === 'Quote Ready') {
            if (!isQuoteReady(quoteData.equipment || [])) {
                showAlert("All items must be marked 'Ready' before setting this status.", "Cannot Update Status");
                return;
            }
        }

        await updateDoc(docRef, {
            status: newStatus,
            ...(newStatus === 'Completed' ? { validUntil: validUntil || null, validityRequired } : {}),
            updatedAt: serverTimestamp(),
            logs: arrayUnion({ action: `Status changed to ${newStatus}`, user: state.currentUser.displayName || state.currentUser.email, timestamp: new Date() })
        });

        showAlert(`Status updated to "${newStatus}" successfully.`, 'Success');
    } catch (error) {
        reportError('quote-details:updateStatus', error);
        showAlert("Failed to update status. Please try again.");
    } finally {
        showSpinner(false);
    }
}

// ============================================================================
// TOGGLE ARCHIVE STATUS
// ============================================================================
export async function toggleArchiveStatus(quoteId, archive) {
    if (!state.isArchiver && !state.isAdmin) {
        showAlert("Only an Admin or Archiver can archive quotes.", "Permission Denied");
        return;
    }

    const action = archive ? "archive" : "unarchive";
    const confirmed = await showConfirm(`Are you sure you want to ${action} this quote?`, `${action.charAt(0).toUpperCase() + action.slice(1)} Quote`);
    if (!confirmed) return;

    showSpinner(true, `${action.charAt(0).toUpperCase() + action.slice(1)}ing quote...`);
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await updateDoc(docRef, {
            isArchived: archive,
            updatedAt: serverTimestamp(),
            logs: arrayUnion({ action: `Quote ${archive ? 'archived' : 'unarchived'}`, user: state.currentUser?.displayName || 'Staff', timestamp: new Date() })
        });
        showAlert(`Quote ${archive ? 'archived' : 'unarchived'} successfully.`, 'Success');
        const currentHash = window.location.hash.replace('#', '');
        if (archive) {
            if (currentHash !== '/admin') {
                router.navigate('/admin');
            } else {
                // Already on /admin — same hash means no hashchange fires; force reload
                if (window.loadAdminDashboard) window.loadAdminDashboard(false);
            }
        } else if (currentHash === '/admin-archived') {
            if (window.loadAdminDashboard) window.loadAdminDashboard(true);
        }
    } catch (error) {
        reportError('quote-details:toggleArchiveStatus', error);
        showAlert("Failed to update archive status. Please try again.");
    } finally {
        showSpinner(false);
    }
}

// ============================================================================
// SEND MESSAGE
// ============================================================================
export async function sendMessage(quoteId) {
    const input = document.getElementById(`message-input-${quoteId}`);
    if (!input || !input.value.trim()) return;
    const text = input.value.trim();
    const sender = state.isStaffUser ? (state.currentUser?.displayName || 'Staff') : 'Customer';

    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        const message = { sender, text, timestamp: new Date() };

        await updateDoc(docRef, {
            messages: arrayUnion(message),
            updatedAt: serverTimestamp()
        });
        input.value = '';

        // Email notification
        try {
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) {
                await sendChatMessageNotification(quoteId, docSnap.data(), message);
            }
        } catch (emailErr) { reportError('quote-details:messageEmail (message was saved)', emailErr); }
    } catch (error) {
        reportError('quote-details:sendMessage', error);
        showAlert("Failed to send message. Please try again.");
    }
}

// ============================================================================
// SEND CHAT REMINDER (staff-triggered manual reminder to customer)
// ============================================================================
export async function sendChatReminder(quoteId) {
    const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
    try {
        showSpinner(true, 'Sending reminder...');
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) return;
        const quoteData = docSnap.data();
        await sendChatReminderEmail(quoteId, quoteData);
        await addLogEntry(quoteId, `Chat reminder email sent to ${quoteData.customerEmail}`);
        showAlert(`Reminder sent to ${quoteData.customerEmail}.`, 'Reminder Sent');
    } catch (e) {
        reportError('quote-details:sendChatReminder', e);
        showAlert('Failed to send reminder. Please try again.', 'Error');
    } finally {
        showSpinner(false);
    }
}

// ============================================================================
// NOTIFY ALL ANALYSTS (one grouped email per unique analyst, no duplicates)
// ============================================================================
export async function notifyAllAnalysts(quoteId) {
    const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
    try {
        showSpinner(true, 'Sending analyst notifications...');
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) return;
        const quoteData = docSnap.data();

        const analystItemMap = getPendingAnalystItemMap(quoteData.equipment || []);

        const analysts = Object.keys(analystItemMap);
        if (analysts.length === 0) {
            showAlert('No assigned analysts have items that are not ready.', 'Nothing to Notify');
            return;
        }

        for (const email of analysts) {
            await sendAnalystBatchNotification(quoteId, quoteData, email, analystItemMap[email]);
        }

        await addLogEntry(quoteId, `Assignment notification sent to ${analysts.length} analyst(s): ${analysts.join(', ')}`);
        showAlert(`Notifications sent to ${analysts.length} analyst(s).`, 'Notifications Sent');
    } catch (e) {
        reportError('quote-details:notifyAllAnalysts', e);
        showAlert('Failed to send analyst notifications. Please try again.', 'Error');
    } finally {
        showSpinner(false);
    }
}

// ============================================================================
// SEND ITEM MESSAGE (per-item chat, no email notification)
// ============================================================================
export async function sendItemMessage(quoteId, itemId) {
    const input = document.getElementById(`item-msg-input-${quoteId}-${itemId}`);
    const text = input?.value.trim() || '';
    const key = `${quoteId}-${itemId}`;
    const pendingFile = _pendingItemImages.get(key);

    if (!text && !pendingFile) return;

    const sender = state.isStaffUser
        ? (state.staffList?.[state.currentUser?.email] || state.currentUser?.displayName || 'Staff')
        : 'Customer';

    const sendBtn = document.getElementById(`item-send-btn-${quoteId}-${itemId}`);
    if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = '...'; }

    try {
        let imageUrl = null;
        if (pendingFile) {
            showSpinner(true, 'Uploading image...');
            imageUrl = await uploadFileToDrive(pendingFile, 'NML-Item-Chat-Images');
            showSpinner(false);
        }

        const message = { sender, text, timestamp: new Date() };
        if (imageUrl) message.imageUrl = imageUrl;

        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await updateDoc(docRef, {
            [`itemMessages.${itemId}`]: arrayUnion(message),
            updatedAt: serverTimestamp()
        });

        if (input) input.value = '';
        clearItemImage(quoteId, itemId);

        // Scroll to bottom after onSnapshot re-renders the chat
        setTimeout(() => {
            const scrollEl = document.getElementById(`item-msgs-scroll-${quoteId}-${itemId}`);
            if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
        }, 400);
    } catch (error) {
        reportError('quote-details:sendItemMessage', error);
        showSpinner(false);
        showAlert("Failed to send message. Please try again.");
    } finally {
        if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = 'Send'; }
    }
}

export function handleItemImageSelect(quoteId, itemId, input) {
    const file = input.files?.[0];
    if (!file) return;
    _pendingItemImages.set(`${quoteId}-${itemId}`, file);

    const preview = document.getElementById(`item-img-preview-${quoteId}-${itemId}`);
    const thumb = document.getElementById(`item-img-thumb-${quoteId}-${itemId}`);
    const nameEl = document.getElementById(`item-img-name-${quoteId}-${itemId}`);
    if (!preview) return;

    thumb.src = URL.createObjectURL(file);
    nameEl.textContent = file.name;
    preview.classList.remove('hidden');
}

export function clearItemImage(quoteId, itemId) {
    _pendingItemImages.delete(`${quoteId}-${itemId}`);
    const preview = document.getElementById(`item-img-preview-${quoteId}-${itemId}`);
    const fileInput = document.getElementById(`item-img-input-${quoteId}-${itemId}`);
    if (preview) preview.classList.add('hidden');
    if (fileInput) fileInput.value = '';
}

// ============================================================================
// STAFF ITEM ACTIONS
// ============================================================================
export async function toggleItemReady(quoteId, itemId, isReady) {
    if (!state.isStaffUser) return;
    showSpinner(true, 'Updating item...');

    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found.");
            const data = docSnap.data();
            const equipment = [...data.equipment];
            const idx = equipment.findIndex(i => i.id === itemId);
            if (idx === -1) throw new Error("Item not found.");
            
            const item = equipment[idx];
            const readyBy = isReady ? (state.currentUser?.displayName || state.currentUser?.email) : '';
            const readyAt = isReady ? new Date() : null;
            equipment[idx] = {
                ...item, isReady, readyBy, readyAt,
                services: (item.services || []).map(service => service.serviceOffered === false
                    ? service
                    : { ...service, isReady, readyBy, readyAt })
            };
            
            let updates = { equipment, updatedAt: serverTimestamp() };
            
            updates.status = statusAfterEquipmentChange(data.status, equipment);

            await transaction.update(docRef, updates);
        });

        await addLogEntry(quoteId, `${isReady ? 'marked' : 'unmarked'} item as Ready.`);

    } catch (error) {
        reportError('quote-details:toggleItemReady', error);
        showAlert("Failed to update item. Please try again.");
    } finally {
        showSpinner(false);
    }
}

export async function assignStaff(quoteId, itemId, email) {
    if (!state.isStaffUser || !email) return;
    showSpinner(true, 'Assigning staff...');
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found.");
            const data = docSnap.data();
            const equipment = [...data.equipment];
            const idx = equipment.findIndex(i => i.id === itemId);
            if (idx === -1) throw new Error("Item not found.");
            const currentAssigned = getAssignedStaffArray(equipment[idx]);
            if (!currentAssigned.includes(email)) {
                equipment[idx] = { ...equipment[idx], assignedStaff: [...currentAssigned, email] };
                await transaction.update(docRef, { equipment, updatedAt: serverTimestamp(),
                    logs: arrayUnion({ action: `Assigned ${email} to item "${equipment[idx].name}"`, user: state.currentUser?.email || 'Staff', timestamp: new Date() })
                });
            }
        });
    } catch (error) {
        reportError('quote-details:assignStaff', error);
        showAlert("Failed to assign staff. Please try again.");
    } finally {
        showSpinner(false);
    }
}

export async function unassignStaff(quoteId, itemId, email) {
    if (!state.isStaffUser || !email) return;
    showSpinner(true, 'Removing assignment...');
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found.");
            const data = docSnap.data();
            const equipment = [...data.equipment];
            const idx = equipment.findIndex(i => i.id === itemId);
            if (idx === -1) throw new Error("Item not found.");
            const currentAssigned = getAssignedStaffArray(equipment[idx]);
            equipment[idx] = { ...equipment[idx], assignedStaff: currentAssigned.filter(e => e !== email) };
            await transaction.update(docRef, {
                equipment,
                updatedAt: serverTimestamp(),
                logs: arrayUnion({ action: `Removed ${email} from item "${equipment[idx].name}"`, user: state.currentUser?.email || 'Staff', timestamp: new Date() })
            });
        });
    } catch (error) {
        reportError('quote-details:unassignStaff', error);
        showAlert("Failed to remove assignment. Please try again.");
    } finally {
        showSpinner(false);
    }
}

export async function updateServicePrice(quoteId, itemId, serviceId, newPrice) {
    if (!state.isStaffUser) return;
    const price = parseFloat(newPrice) || 0;
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found.");
            const data = docSnap.data();
            const equipment = data.equipment.map(item => {
                if (item.id !== itemId) return item;
                return { ...item, isReady: false, services: item.services.map(s => s.id === serviceId ? { ...s, price, isReady: false } : s) };
            });
            await transaction.update(docRef, { equipment, status: statusAfterEquipmentChange(data.status, equipment), updatedAt: serverTimestamp() });
        });
    } catch (error) {
        reportError('quote-details:updateServicePrice', error);
        showAlert("Failed to update price. Please try again.");
    }
}

export async function updateServiceQuantity(quoteId, itemId, serviceId, newQty) {
    if (!state.isStaffUser) return;
    const quantity = parseInt(newQty, 10) || 1;
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found.");
            const data = docSnap.data();
            const equipment = data.equipment.map(item => {
                if (item.id !== itemId) return item;
                return { ...item, isReady: false, services: item.services.map(s => s.id === serviceId ? { ...s, quantity, isReady: false } : s) };
            });
            await transaction.update(docRef, { equipment, status: statusAfterEquipmentChange(data.status, equipment), updatedAt: serverTimestamp() });
        });
    } catch (error) {
        reportError('quote-details:updateServiceQuantity', error);
        showAlert("Failed to update quantity. Please try again.");
    }
}

export async function toggleServiceOffered(quoteId, itemId, serviceId, notOffered) {
    if (!state.isStaffUser) return;
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found.");
            const data = docSnap.data();
            const equipment = data.equipment.map(item => {
                if (item.id !== itemId) return item;
                return { ...item, isReady: false, services: item.services.map(s => s.id === serviceId ? { ...s, serviceOffered: !notOffered, isReady: false } : s) };
            });
            await transaction.update(docRef, { equipment, status: statusAfterEquipmentChange(data.status, equipment), updatedAt: serverTimestamp() });
        });
    } catch (error) {
        reportError('quote-details:toggleServiceOffered', error);
        showAlert("Failed to update service. Please try again.");
    }
}

export async function toggleOnsiteFee(quoteId, itemId, serviceId, isOnsite) {
    if (!state.isStaffUser) return;

    if (!isOnsite) {
        // User unchecked — clear onsite data directly
        try {
            const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
            await runTransaction(db, async (transaction) => {
                const docSnap = await transaction.get(docRef);
                if (!docSnap.exists()) throw new Error("Quote not found.");
                const data = docSnap.data();
                const equipment = data.equipment.map(item => {
                    if (item.id !== itemId) return item;
                    return {
                        ...item,
                        isReady: false,
                        isOnsite: false,
                        onsiteFee: 0,
                        onsiteDays: 0,
                        within50km: null,
                        services: item.services.map(s => s.id === serviceId ? { ...s, isOnsite: false, onsiteFee: 0, isReady: false } : s)
                    };
                });
                await transaction.update(docRef, { equipment, status: statusAfterEquipmentChange(data.status, equipment), updatedAt: serverTimestamp() });
            });
        } catch (error) {
            reportError('quote-details:toggleOnsiteFee', error);
            showAlert("Failed to remove on-site fee. Please try again.");
            // recheck the checkbox since it failed
            const cb = document.getElementById(`onsite-checkbox-${serviceId}`);
            if (cb) cb.checked = true;
        }
        return;
    }

    // User checked — show the modal to collect days + radius
    const modal = document.getElementById('onsite-fee-modal');
    if (!modal) {
        showAlert('On-site fee modal not found in the page.', 'Error');
        const cb = document.getElementById(`onsite-checkbox-${serviceId}`);
        if (cb) cb.checked = false;
        return;
    }
    document.getElementById('onsite-quote-id').value = quoteId;
    document.getElementById('onsite-item-id').value = itemId;
    document.getElementById('onsite-service-id').value = serviceId;
    document.getElementById('onsite-days-input').value = 1;
    const withinRadio = document.getElementById('radius-within');
    if (withinRadio) withinRadio.checked = true;
    modal.classList.remove('hidden');
}

export async function updateOnsiteFee(quoteId, itemId, serviceId, fee) {
    if (!state.isStaffUser) return;
    const onsiteFee = parseFloat(fee) || 0;
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found.");
            const data = docSnap.data();
            const equipment = data.equipment.map(item => {
                if (item.id !== itemId) return item;
                return { ...item, isReady: false, services: item.services.map(s => s.id === serviceId ? { ...s, onsiteFee, isReady: false } : s) };
            });
            await transaction.update(docRef, { equipment, status: statusAfterEquipmentChange(data.status, equipment), updatedAt: serverTimestamp() });
        });
    } catch (error) {
        reportError('quote-details:updateOnsiteFee', error);
        showAlert("Failed to update on-site fee. Please try again.");
    }
}

export async function updateItemStaffNotes(quoteId, itemId, notes) {
    if (!state.isStaffUser) return;
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found.");
            const data = docSnap.data();
            const equipment = data.equipment.map(item => item.id === itemId ? { ...item, staffNotes: notes } : item);
            await transaction.update(docRef, { equipment, updatedAt: serverTimestamp() });
        });
    } catch (error) {
        reportError('quote-details:updateItemStaffNotes', error);
        showAlert("Failed to update notes. Please try again.");
    }
}

export async function deleteServiceFromItem(quoteId, itemId, serviceId) {
    const confirmed = await showConfirm("Delete this service from the item?", "Delete Service");
    if (!confirmed) return;

    showSpinner(true, 'Deleting service...');
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) throw new Error("Quote not found.");

        const data = docSnap.data();
        const equipmentBefore = data.equipment || [];
        const targetItem = equipmentBefore.find(i => i.id === itemId);
        if (!targetItem) throw new Error("Item not found.");
        const serviceFound = (targetItem.services || []).some(s => s.id === serviceId);
        if (!serviceFound) throw new Error("Service not found.");

        const equipment = equipmentBefore.map(item => {
            if (item.id !== itemId) return item;
            return { ...item, isReady: false, services: (item.services || []).filter(s => s.id !== serviceId) };
        });

        await updateDoc(docRef, {
            equipment,
            status: statusAfterEquipmentChange(data.status, equipment),
            updatedAt: serverTimestamp(),
            logs: arrayUnion({ action: 'Service deleted from equipment item', user: state.currentUser?.email || 'Staff', timestamp: new Date().toISOString() })
        });
        showAlert('Service deleted successfully.', 'Done');
    } catch (error) {
        reportError('quote-details:deleteServiceFromItem', error);
        showAlert("Failed to delete service. Please try again.");
    } finally {
        showSpinner(false);
    }
}

export async function deleteEquipmentItem(quoteId, itemId) {
    if (!state.isAdmin) {
        showAlert("Only an Admin can delete equipment items.", "Permission Denied");
        return;
    }
    const confirmed = await showConfirm("Are you sure you want to delete this item? This cannot be undone.", "Delete Item");
    if (!confirmed) return;
    showSpinner(true, 'Deleting item...');
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found.");
            const data = docSnap.data();
            const equipment = data.equipment.filter(item => item.id !== itemId);
            await transaction.update(docRef, { equipment, status: statusAfterEquipmentChange(data.status, equipment), updatedAt: serverTimestamp(),
                logs: arrayUnion({ action: 'Equipment item deleted by Admin', user: state.currentUser?.email || 'Admin', timestamp: new Date() })
            });
        });
    } catch (error) {
        reportError('quote-details:deleteEquipmentItem', error);
        showAlert("Failed to delete item. Please try again.");
    } finally {
        showSpinner(false);
    }
}

export function openEditItemModal(quoteId, itemId) {
    const modal = document.getElementById('edit-item-modal');
    if (!modal) return;

    // Populate form from current quote state (loaded via listener)
    const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
    getDoc(docRef).then(docSnap => {
        if (!docSnap.exists()) return;
        const item = (docSnap.data().equipment || []).find(i => i.id === itemId);
        if (!item) return;

        const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ''; };
        setVal('edit-quote-id', quoteId);
        setVal('edit-item-id', itemId);
        setVal('edit-item-name', item.name);
        setVal('edit-item-make', item.make);
        setVal('edit-item-model', item.model);
        setVal('edit-item-serialNumber', item.sn);
        setVal('edit-item-idNumber', item.id_no);
        setVal('edit-item-notes', item.notes);
        setVal('edit-item-remarks', item.remarks);
        setVal('edit-item-quantity', item.quantity || 1);
        const currentImages = document.getElementById('edit-item-current-images');
        if (currentImages) {
            const urls = Array.isArray(item.imageUrls) && item.imageUrls.length ? item.imageUrls : (item.imageUrl ? [item.imageUrl] : []);
            currentImages.innerHTML = urls.filter(isSafeImageUrl).map(url =>
                `<img src="${escapeHtml(url)}" alt="Current equipment image" class="h-16 w-16 object-cover rounded-md border">`
            ).join('') || '<span class="text-xs text-gray-400">No current images</span>';
        }
        const imageInput = document.getElementById('edit-item-images');
        if (imageInput) imageInput.value = '';
        const imagePreview = document.getElementById('edit-item-image-preview');
        if (imagePreview) imagePreview.innerHTML = '';
        modal.classList.remove('hidden');
    });
}

// ============================================================================
// SERVICE TOTAL CALCULATION HELPER (for details view)
// ============================================================================
export function updateServiceTotalInDetails(inputElement) {
    if (state.isRendering) return;
    const row = inputElement.closest('tr');
    if (!row) return;

    const priceInput = row.querySelector('input[data-field="price"]');
    const quantityInput = row.querySelector('input[data-field="quantity"]');
    const totalDisplay = row.querySelector('strong[data-field="service-total"]');

    if (!priceInput || !quantityInput || !totalDisplay) return;

    const price = parseFloat(priceInput.value) || 0;
    const quantityValue = parseInt(quantityInput.value, 10);
    const quantity = isNaN(quantityValue) || quantityValue < 0 ? 1 : quantityValue;

    totalDisplay.textContent = `Php ${(price * quantity).toFixed(2)}`;
}

// ============================================================================
// SEND COMPLETION EMAIL WITH PDF ATTACHMENT
// ============================================================================
export async function handleSendCompletionEmail(quoteId) {
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        const docSnap = await getDoc(docRef);

        if (!docSnap.exists()) {
            throw new Error("Quote document not found.");
        }
        const quoteData = docSnap.data();

        const emailSentLog = Array.isArray(quoteData.logs) ? quoteData.logs.find(log => log.action === 'Email sent to customer successfully.') : null;
        if (emailSentLog) {
            const proceed = await showConfirm('An email has already been sent for this completed quote. Are you sure you want to send it again?', 'Confirm Resend');
            if (!proceed) return;
        }

        showSpinner(true, 'Generating PDF...');

        let pdfBlob = null;
        const printElement = document.querySelector('#full-quote-print-container .print-only');
        if (printElement && window.jspdf && window.html2canvas) {
            pdfBlob = await generateQuotePDF(printElement, quoteId);
        }

        showSpinner(true, 'Preparing Email...');

        const attachmentsPayload = [];
        if (pdfBlob) {
            // Send PDF as base64 directly to GAS — avoids Cloudinary 3rd-party fetch (401)
            const base64Data = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(pdfBlob);
            });
            attachmentsPayload.push({
                data: base64Data,
                mimeType: 'application/pdf',
                fileName: `NML_Quotation_${quoteId}.pdf`
            });
        }

        const hasOnsite = (quoteData.equipment || []).some(item =>
            item.services?.some(s => s.isOnsite) || item.isOnsite
        );
        const onsiteHtml = hasOnsite
            ? `<p><strong>Note:</strong> Since your quote includes on-site services, please fill out the <a href="https://tinyurl.com/NMLOnsiteForm">On-site Service Request Form</a>.</p>`
            : '';

        const subject = `NMLPhil Online Quotation System: Quotation Completed (${quoteId})`;
        const htmlBody = `
            <p>Dear ${quoteData.customerName},</p>
            <p>Your quotation <strong>${quoteId}</strong> has been finalized.</p>
            ${quoteData.validUntil ? `<p>This quotation is valid until <strong>${escapeHtml(new Date(`${quoteData.validUntil}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' }))}</strong>.</p>` : ''}
            <p>You may now view and print your official quotation from the system.</p>
            ${onsiteHtml}
            <p><a href="${window.location.origin}${window.location.pathname}#/quote/${quoteId}">View & Print Quotation</a></p>
            <br>
            <p>Best regards,<br>NMLPhil Online Quotation System</p>
        `;
        await sendEmailViaGAS(quoteData.customerEmail, subject, htmlBody, attachmentsPayload);
        await addLogEntry(quoteId, 'Email sent to customer successfully.');
        showAlert('Email sent to the customer successfully!', 'Success');

    } catch (error) {
        reportError('quote-details:handleSendCompletionEmail', error);
        showAlert(`Could not send the email. ${error.message || 'Please try again.'}`, 'Error');
    } finally {
        showSpinner(false);
    }
}

// ============================================================================
// INIT GLOBALS
// ============================================================================
export async function sendQuoteReadyEmail(quoteId) {
    try {
        showSpinner(true, 'Sending email notification...');
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) throw new Error('Quote not found.');
        const quoteData = docSnap.data();
        await sendQuoteReadyNotificationEmail(quoteId, quoteData);
        await addLogEntry(quoteId, 'sent "Quote Ready" email notification to customer.');
        showAlert('Email sent successfully to ' + quoteData.customerEmail, 'Email Sent!');
    } catch (error) {
        reportError('quote-details:sendQuoteReadyEmail', error);
        showAlert('Failed to send email: ' + error.message, 'Error');
    } finally {
        showSpinner(false);
    }
}

// ============================================================================
// ADD SERVICE TO QUOTE ITEM (Staff)
// ============================================================================
export function openQuoteAddServiceModal(quoteId, itemId) {
    const modal = document.getElementById('quote-add-service-modal');
    if (!modal) return;

    document.getElementById('q-add-service-quote-id').value = quoteId;
    document.getElementById('q-add-service-item-id').value = itemId;

    // Reset form state
    const manualToggle = document.getElementById('q-add-service-manual-toggle');
    if (manualToggle) manualToggle.checked = false;
    document.getElementById('q-add-service-dropdowns')?.classList.remove('hidden');
    document.getElementById('q-add-service-manual-fields')?.classList.add('hidden');
    document.getElementById('q-add-service-variants-container')?.classList.add('hidden');
    document.getElementById('q-add-service-variants-list').innerHTML = '';
    document.getElementById('q-add-service-qty').value = 1;

    // Populate calibration type dropdown
    const calibTypeSelect = document.getElementById('q-add-service-calib-type');
    calibTypeSelect.innerHTML = '<option value="">-- Select --</option>';
    calibTypeSelect.innerHTML += Object.keys(state.calibrationData || {}).sort()
        .map(t => `<option value="${t.replace(/"/g, '&quot;')}">${t}</option>`).join('');

    document.getElementById('q-add-service-sample-type').innerHTML = '<option value="">-- Select --</option>';
    document.getElementById('q-add-service-sample-name').innerHTML = '<option value="">-- Select --</option>';

    modal.classList.remove('hidden');
}

export function toggleQuoteAddServiceMode() {
    const isManual = document.getElementById('q-add-service-manual-toggle').checked;
    document.getElementById('q-add-service-dropdowns').classList.toggle('hidden', isManual);
    document.getElementById('q-add-service-manual-fields').classList.toggle('hidden', !isManual);
    document.getElementById('q-add-service-qty-wrapper')?.classList.toggle('hidden', !isManual);
}

export function populateQuoteAddServiceDropdowns(level) {
    const calibType = document.getElementById('q-add-service-calib-type').value;
    const sampleType = document.getElementById('q-add-service-sample-type').value;

    if (level === 'type') {
        const sampleTypeSelect = document.getElementById('q-add-service-sample-type');
        sampleTypeSelect.innerHTML = '<option value="">-- Select --</option>';
        document.getElementById('q-add-service-sample-name').innerHTML = '<option value="">-- Select --</option>';
        document.getElementById('q-add-service-variants-container').classList.add('hidden');
        if (calibType && state.calibrationData[calibType]) {
            sampleTypeSelect.innerHTML += Object.keys(state.calibrationData[calibType]).sort()
                .map(st => `<option value="${st.replace(/"/g, '&quot;')}">${st}</option>`).join('');
        }
    } else if (level === 'sampleType') {
        const sampleNameSelect = document.getElementById('q-add-service-sample-name');
        sampleNameSelect.innerHTML = '<option value="">-- Select --</option>';
        document.getElementById('q-add-service-variants-container').classList.add('hidden');
        if (calibType && sampleType && state.calibrationData[calibType]?.[sampleType]) {
            sampleNameSelect.innerHTML += Object.keys(state.calibrationData[calibType][sampleType]).sort()
                .map(sn => `<option value="${sn.replace(/"/g, '&quot;')}">${sn}</option>`).join('');
        }
    } else if (level === 'sampleName') {
        const sampleName = document.getElementById('q-add-service-sample-name').value;
        const container = document.getElementById('q-add-service-variants-container');
        const list = document.getElementById('q-add-service-variants-list');
        list.innerHTML = '';
        if (!sampleName) { container.classList.add('hidden'); return; }
        const services = state.calibrationData?.[calibType]?.[sampleType]?.[sampleName] || [];
        if (services.length === 0) { container.classList.add('hidden'); return; }
        container.classList.remove('hidden');
        const showNominalCol = calibType === 'Mass Standards' && MASS_NOMINAL_TYPES.includes(sampleType);
        list.innerHTML = `
            <table class="w-full text-sm">
                <thead>
                    <tr class="text-xs text-gray-500 font-semibold border-b">
                        <th class="text-left pb-1 pr-2 font-medium">Range/Capacity</th>
                        ${showNominalCol ? '<th class="text-left pb-1 pr-2 font-medium">Nominal Value <span class="text-red-500">*</span></th>' : ''}
                        <th class="text-left pb-1 pr-2 font-medium">Method</th>
                        <th class="text-right pb-1 pr-2 font-medium">Fee</th>
                        <th class="text-center pb-1 font-medium w-16">Qty</th>
                    </tr>
                </thead>
                <tbody>
                    ${services.map((svc, idx) => `
                    <tr class="border-b last:border-0">
                        <td class="py-1.5 pr-2 text-gray-700">${svc.range || '—'}</td>
                        ${showNominalCol ? `<td class="py-1.5 pr-2"><input type="text" id="q-sv-nominal-${idx}" class="w-full p-1 border border-amber-300 rounded text-sm" placeholder="Required"></td>` : ''}
                        <td class="py-1.5 pr-2 text-gray-700">${svc.method || '—'}</td>
                        <td class="py-1.5 pr-2 text-green-700 font-mono text-right">₱${parseFloat(svc.fee || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })}</td>
                        <td class="py-1.5 text-center"><input type="number" id="q-sv-qty-${idx}" value="1" min="0" class="w-14 p-1 border rounded text-sm text-center"></td>
                    </tr>`).join('')}
                </tbody>
            </table>`;
    }
}

export function openEditServiceModal(quoteId, itemId, serviceId, btn) {
    document.getElementById('edit-svc-quote-id').value = quoteId;
    document.getElementById('edit-svc-item-id').value = itemId;
    document.getElementById('edit-svc-service-id').value = serviceId;
    document.getElementById('edit-svc-name').value = btn.dataset.name || '';
    document.getElementById('edit-svc-range').value = btn.dataset.range || '';
    document.getElementById('edit-svc-method').value = btn.dataset.method || '';
    const sampleType = btn.dataset.sampleType || '';
    document.getElementById('edit-svc-sample-type').value = sampleType;
    const showNominal = MASS_NOMINAL_TYPES.includes(sampleType);
    const nominalRow = document.getElementById('edit-svc-nominal-row');
    if (nominalRow) nominalRow.classList.toggle('hidden', !showNominal);
    if (showNominal) document.getElementById('edit-svc-nominal').value = btn.dataset.nominal || '';
    document.getElementById('edit-service-modal').classList.remove('hidden');
}

export async function saveEditService() {
    const quoteId = document.getElementById('edit-svc-quote-id').value;
    const itemId = document.getElementById('edit-svc-item-id').value;
    const serviceId = document.getElementById('edit-svc-service-id').value;
    const name = document.getElementById('edit-svc-name').value.trim();
    const range = document.getElementById('edit-svc-range').value.trim();
    const method = document.getElementById('edit-svc-method').value.trim();
    const sampleType = document.getElementById('edit-svc-sample-type').value || '';
    const showNominal = MASS_NOMINAL_TYPES.includes(sampleType);
    const nominalValue = showNominal ? (document.getElementById('edit-svc-nominal')?.value?.trim() || '') : undefined;

    if (!name) { showAlert('Service name is required.', 'Required'); return; }
    if (showNominal && !nominalValue) { showAlert('Nominal Value is required for this service type.', 'Required'); return; }
    document.getElementById('edit-service-modal').classList.add('hidden');
    showSpinner(true, 'Updating service...');
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error('Quote not found.');
            const data = docSnap.data();
            const equipment = data.equipment.map(item => {
                if (item.id !== itemId) return item;
                return {
                    ...item,
                    isReady: false,
                    services: item.services.map(s => {
                        if (s.id !== serviceId) return s;
                        const updated = { ...s, serviceName: name, range, method, isReady: false };
                        if (showNominal) updated.nominalValue = nominalValue;
                        return updated;
                    })
                };
            });
            await transaction.update(docRef, { equipment, status: statusAfterEquipmentChange(data.status, equipment), updatedAt: serverTimestamp() });
        });
    } catch (error) {
        reportError('quote-details:saveEditService', error);
        showAlert('Failed to update service: ' + error.message);
    } finally {
        showSpinner(false);
    }
}

export function initQuoteAddServiceModal() {
    const form = document.getElementById('q-add-service-form');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const quoteId = document.getElementById('q-add-service-quote-id').value;
        const itemId = document.getElementById('q-add-service-item-id').value;
        const isManual = document.getElementById('q-add-service-manual-toggle').checked;
        const quantity = parseInt(document.getElementById('q-add-service-qty').value, 10) || 1;

        let newService;

        if (isManual) {
            const name = document.getElementById('q-manual-service-name').value.trim();
            if (!name) { showAlert('Please enter a service name.', 'Required'); return; }
            newService = {
                id: window.uuid.v4(),
                serviceName: name,
                range: document.getElementById('q-manual-service-range').value.trim(),
                method: document.getElementById('q-manual-service-method').value.trim(),
                price: parseFloat(document.getElementById('q-manual-service-fee').value) || 0,
                quantity, isReady: false, readyBy: '', readyAt: null,
                assignedStaff: '', isOnsite: false, onsiteFee: 0, serviceOffered: true
            };
        } else {
            const calibType = document.getElementById('q-add-service-calib-type').value;
            const sampleType = document.getElementById('q-add-service-sample-type').value;
            const sampleName = document.getElementById('q-add-service-sample-name').value;
            if (!calibType || !sampleType || !sampleName) {
                showAlert('Please select a Calibration Type, Sample Type, and Sample Name.', 'Required');
                return;
            }
            const services = state.calibrationData?.[calibType]?.[sampleType]?.[sampleName] || [];
            const newServices = [];
            const isNominalRequired = calibType === 'Mass Standards' && MASS_NOMINAL_TYPES.includes(sampleType);
            let nominalError = false;
            services.forEach((svc, idx) => {
                if (nominalError) return;
                const qty = parseInt(document.getElementById(`q-sv-qty-${idx}`)?.value, 10) || 0;
                if (qty <= 0) return;
                const nominalValue = isNominalRequired ? (document.getElementById(`q-sv-nominal-${idx}`)?.value?.trim() || '') : '';
                if (isNominalRequired && !nominalValue) { nominalError = true; return; }
                newServices.push({
                    id: window.uuid.v4(),
                    serviceName: sampleName,
                    laboratory: calibType,
                    sampleType,
                    range: svc.range || '',
                    method: svc.method || '',
                    price: svc.fee || 0,
                    quantity: qty,
                    ...(isNominalRequired ? { nominalValue } : {}),
                    isReady: false, readyBy: '', readyAt: null,
                    assignedStaff: '', isOnsite: false, onsiteFee: 0, serviceOffered: true
                });
            });
            if (nominalError) {
                showAlert('Nominal Value is required for all selected Mass Standards services.', 'Required');
                return;
            }
            if (newServices.length === 0) {
                showAlert('Set at least one quantity greater than 0.', 'Required');
                return;
            }

            document.getElementById('quote-add-service-modal')?.classList.add('hidden');
            showSpinner(true, 'Adding service...');
            try {
                const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
                await runTransaction(db, async (transaction) => {
                    const docSnap = await transaction.get(docRef);
                    if (!docSnap.exists()) throw new Error('Quote not found.');
                    const data = docSnap.data();
                    const equipment = data.equipment.map(item =>
                        item.id === itemId
                            ? { ...item, isReady: false, services: [...(item.services || []), ...newServices] }
                            : item
                    );
                    await transaction.update(docRef, {
                        equipment,
                        status: statusAfterEquipmentChange(data.status, equipment),
                        updatedAt: serverTimestamp(),
                        logs: arrayUnion({ action: `Added ${newServices.length} service variant(s) of "${sampleName}" to item`, user: state.currentUser?.displayName || state.currentUser?.email || 'Staff', timestamp: new Date() })
                    });
                });
            } catch (error) {
                reportError('quote-details:addServiceForm', error);
                showAlert('Failed to add service: ' + error.message);
            } finally {
                showSpinner(false);
            }
            return;
        }

        document.getElementById('quote-add-service-modal')?.classList.add('hidden');
        showSpinner(true, 'Adding service...');
        try {
            const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
            await runTransaction(db, async (transaction) => {
                const docSnap = await transaction.get(docRef);
                if (!docSnap.exists()) throw new Error('Quote not found.');
                const data = docSnap.data();
                const equipment = data.equipment.map(item =>
                    item.id === itemId
                        ? { ...item, isReady: false, services: [...(item.services || []), newService] }
                        : item
                );
                await transaction.update(docRef, {
                    equipment,
                    status: statusAfterEquipmentChange(data.status, equipment),
                    updatedAt: serverTimestamp(),
                    logs: arrayUnion({ action: `Added service "${newService.serviceName}" to item`, user: state.currentUser?.displayName || state.currentUser?.email || 'Staff', timestamp: new Date() })
                });
            });
        } catch (error) {
            reportError('quote-details:addServiceForm', error);
            showAlert('Failed to add service: ' + error.message);
        } finally {
            showSpinner(false);
        }
    });
}

export function initOnsiteFeeModal() {
    const modal = document.getElementById('onsite-fee-modal');
    const form = document.getElementById('onsite-fee-form');
    const cancelBtn = document.getElementById('cancel-onsite-fee-btn');
    if (!modal || !form || !cancelBtn) return;

    cancelBtn.addEventListener('click', () => {
        const serviceId = document.getElementById('onsite-service-id').value;
        // Uncheck the checkbox since user cancelled
        const cb = document.getElementById(`onsite-checkbox-${serviceId}`);
        if (cb) cb.checked = false;
        modal.classList.add('hidden');
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const quoteId = document.getElementById('onsite-quote-id').value;
        const itemId = document.getElementById('onsite-item-id').value;
        const serviceId = document.getElementById('onsite-service-id').value;
        const days = parseInt(document.getElementById('onsite-days-input').value, 10);
        const radiusEl = document.querySelector('input[name="onsite-radius"]:checked');
        const radius = radiusEl ? radiusEl.value : 'within';
        const within50km = radius === 'within';

        if (isNaN(days) || days <= 0) {
            showAlert('Please enter a valid number of days.', 'Invalid Input');
            return;
        }

        const onsiteFee = within50km ? days * 2000 : days * 3000;
        showSpinner(true, 'Updating on-site fee...');
        modal.classList.add('hidden');

        try {
            const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
            await runTransaction(db, async (transaction) => {
                const docSnap = await transaction.get(docRef);
                if (!docSnap.exists()) throw new Error('Quote not found.');
                const data = docSnap.data();
                const equipment = data.equipment.map(item => {
                    if (item.id !== itemId) return item;
                    return {
                        ...item,
                        isReady: false,
                        isOnsite: true,
                        onsiteFee,
                        onsiteDays: days,
                        within50km,
                        services: item.services.map(s => s.id === serviceId ? { ...s, isOnsite: true, onsiteFee, isReady: false } : s)
                    };
                });
                await transaction.update(docRef, { equipment, status: statusAfterEquipmentChange(data.status, equipment), updatedAt: serverTimestamp() });
            });
            await addLogEntry(quoteId, `set on-site fee to ₱${onsiteFee.toLocaleString()} (${days} day/s, ${within50km ? 'within' : 'beyond'} 50km).`);
        } catch (error) {
            reportError('quote-details:onsiteFeeForm', error);
            showAlert('Failed to update on-site fee: ' + error.message);
            const cb = document.getElementById(`onsite-checkbox-${serviceId}`);
            if (cb) cb.checked = false;
        } finally {
            showSpinner(false);
        }
    });
}

// ============================================================================
// CUSTOMER ADD / DELETE ITEM
// ============================================================================
export function openCustomerAddItemModal(quoteId) {
    const modal = document.getElementById('customer-add-item-modal');
    if (!modal) return;

    const hiddenId = document.getElementById('customer-add-item-quote-id');
    if (hiddenId) hiddenId.value = quoteId;

    const itemBlock = modal.querySelector('.equipment-item');
    if (!itemBlock) return;

    // Reset all inputs
    itemBlock.querySelectorAll('input:not([type="file"]), textarea').forEach(el => { el.value = ''; });
    const fileInput = itemBlock.querySelector('[data-field="images"]');
    if (fileInput) fileInput.value = '';
    const previewContainer = itemBlock.querySelector('.image-preview-container');
    if (previewContainer) previewContainer.innerHTML = '';

    // Populate calibration type dropdown fresh from state
    const calibTypeDropdown = itemBlock.querySelector('[data-field="calib-type"]');
    if (calibTypeDropdown && state.calibrationData) {
        const opts = Object.keys(state.calibrationData).sort()
            .map(t => `<option value="${t.replace(/"/g, '&quot;')}">${t}</option>`).join('');
        calibTypeDropdown.innerHTML = '<option value="">-- Calibration Type --</option>' + opts;
    }
    const sampleTypeDropdown = itemBlock.querySelector('[data-field="calib-sample-type"]');
    if (sampleTypeDropdown) sampleTypeDropdown.innerHTML = '<option value="">-- Sample Type --</option>';
    const sampleNameDropdown = itemBlock.querySelector('[data-field="calib-sample-name"]');
    if (sampleNameDropdown) sampleNameDropdown.innerHTML = '<option value="">-- Sample Name --</option>';

    const servicesTable = itemBlock.querySelector('[data-table="services"]');
    if (servicesTable) servicesTable.innerHTML = '';
    const suggestions = itemBlock.querySelector('.suggestions-list');
    if (suggestions) { suggestions.innerHTML = ''; suggestions.classList.add('hidden'); }

    modal.classList.remove('hidden');
    setTimeout(() => { itemBlock.querySelector('[data-field="name"]')?.focus(); }, 100);
}

export async function handleCustomerAddItem() {
    const modal = document.getElementById('customer-add-item-modal');
    const hiddenId = document.getElementById('customer-add-item-quote-id');
    if (!modal || !hiddenId) return;

    const quoteId = hiddenId.value;
    if (!quoteId) return;

    const itemBlock = modal.querySelector('.equipment-item');
    if (!itemBlock) return;

    const name  = itemBlock.querySelector('[data-field="name"]')?.value?.trim();
    const make  = itemBlock.querySelector('[data-field="make"]')?.value?.trim();
    const model = itemBlock.querySelector('[data-field="model"]')?.value?.trim();

    if (!name)  { showAlert('Please enter an equipment name.', 'Required'); return; }
    if (!make)  { showAlert('Please enter the make / brand.', 'Required'); return; }
    if (!model) { showAlert('Please enter the model.', 'Required'); return; }

    const services = [];
    itemBlock.querySelectorAll('.service-row').forEach(row => {
        services.push({
            id: window.uuid.v4(),
            serviceName: row.dataset.sampleName || '',
            range: row.dataset.range || '',
            method: row.dataset.method || '',
            price: parseFloat(row.dataset.fee) || 0,
            quantity: parseInt(row.querySelector('[data-field="quantity"]')?.value, 10) || 1,
            staffNotes: '', isReady: false, readyBy: '', readyAt: null,
            assignedStaff: '', isOnsite: false, onsiteFee: 0, serviceOffered: true
        });
    });

    showSpinner(true, 'Saving item...');
    try {
        const imageUrls = [];
        const fileInput = itemBlock.querySelector('[data-field="images"]');
        if (fileInput && fileInput.files.length > 0) {
            showSpinner(true, 'Uploading images...');
            for (const file of fileInput.files) {
                const compressed = await compressImage(file);
                const ext = compressed.name.split('.').pop() || 'jpg';
                const renamed = new File([compressed], `${window.uuid.v4()}.${ext}`, { type: compressed.type });
                imageUrls.push(await uploadFileToDrive(renamed, `quote_attachments/${quoteId}`));
            }
        }

        const newItem = {
            id: window.uuid.v4(),
            name,
            laboratory: itemBlock.querySelector('[data-field="calib-type"]')?.value || '',
            make,
            model,
            sn:    itemBlock.querySelector('[data-field="sn"]')?.value?.trim()    || '',
            id_no: itemBlock.querySelector('[data-field="id_no"]')?.value?.trim() || '',
            notes: itemBlock.querySelector('[data-field="notes"]')?.value?.trim() || '',
            imageUrls,
            imageUrl: imageUrls[0] || '',
            services,
            isReady: false,
            isNotOffered: false,
            addedByCustomer: true,
        };

        showSpinner(true, 'Adding item...');
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error('Quote not found.');
            const data = docSnap.data();
            if (data.creatorId !== state.currentUser?.uid || ['Completed', 'Canceled'].includes(data.status)) throw new Error('This quotation cannot be edited.');
            const equipment = [...(data.equipment || []), newItem];
            await transaction.update(docRef, {
                equipment,
                status: statusAfterEquipmentChange(data.status, equipment),
                updatedAt: serverTimestamp(),
                logs: arrayUnion({ action: `Customer added equipment item: "${name}"`, user: state.currentUser?.displayName || state.currentUser?.email || 'Customer', timestamp: new Date() })
            });
        });

        modal.classList.add('hidden');
        showAlert(`"${name}" has been added to your quote.`, 'Item Added');
    } catch (error) {
        reportError('quote-details:handleCustomerAddItem', error);
        showAlert('Failed to add item. Please try again.');
    } finally {
        showSpinner(false);
    }
}

export async function deleteCustomerItem(quoteId, itemId) {
    if (state.isStaffUser) return;

    const confirmed = await showConfirm('Remove this item from your quote? This cannot be undone.', 'Remove Item');
    if (!confirmed) return;

    showSpinner(true, 'Removing item...');
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error('Quote not found.');
            const data = docSnap.data();
            if (data.creatorId !== state.currentUser?.uid || ['Completed', 'Canceled'].includes(data.status)) throw new Error('This quotation cannot be edited.');
            const item = (data.equipment || []).find(i => i.id === itemId);
            if (!item) throw new Error('Item not found.');
            if (item.isReady) throw new Error('This item has been marked ready by staff and cannot be removed.');
            const equipment = data.equipment.filter(i => i.id !== itemId);
            await transaction.update(docRef, {
                equipment,
                status: statusAfterEquipmentChange(data.status, equipment),
                updatedAt: serverTimestamp(),
                logs: arrayUnion({ action: `Customer removed equipment item: "${item.name}"`, user: state.currentUser?.displayName || state.currentUser?.email || 'Customer', timestamp: new Date() })
            });
        });
    } catch (error) {
        reportError('quote-details:deleteCustomerItem', error);
        showAlert(error.message || 'Failed to remove item. Please try again.');
    } finally {
        showSpinner(false);
    }
}

// ============================================================================
// EDIT CUSTOMER INFORMATION (staff only)
// ============================================================================
export function editCustomerInfo(quoteId) {
    const viewEl = document.getElementById(`cust-info-view-${quoteId}`);
    if (!viewEl) return;

    const sal  = viewEl.dataset.salutation;
    const name = viewEl.dataset.name;
    const pos  = viewEl.dataset.position;
    const co   = viewEl.dataset.company;
    const addr = viewEl.dataset.address;
    const email = viewEl.dataset.email;

    const editBtn = document.getElementById(`edit-cust-btn-${quoteId}`);
    if (editBtn) editBtn.style.display = 'none';

    const salutations = ['', 'Dr.', 'Engr.', 'Mr.', 'Ms.', 'Mrs.'];
    const salOptions = salutations.map(s => `<option value="${s}" ${s === sal ? 'selected' : ''}>${s || '—'}</option>`).join('');

    viewEl.className = '';
    viewEl.innerHTML = `
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
                <label class="text-xs text-gray-500 block mb-0.5">Salutation</label>
                <select id="ci-sal-${quoteId}" class="w-full border border-gray-300 rounded p-2 text-sm focus:ring-2 focus:ring-blue-500">${salOptions}</select>
            </div>
            <div>
                <label class="text-xs text-gray-500 block mb-0.5">Name <span class="text-red-500">*</span></label>
                <input id="ci-name-${quoteId}" type="text" value="${escapeHtml(name)}" class="w-full border border-gray-300 rounded p-2 text-sm focus:ring-2 focus:ring-blue-500" placeholder="Customer Name">
            </div>
            <div>
                <label class="text-xs text-gray-500 block mb-0.5">Position</label>
                <input id="ci-pos-${quoteId}" type="text" value="${escapeHtml(pos)}" class="w-full border border-gray-300 rounded p-2 text-sm focus:ring-2 focus:ring-blue-500" placeholder="Position / Title">
            </div>
            <div>
                <label class="text-xs text-gray-500 block mb-0.5">Company</label>
                <input id="ci-co-${quoteId}" type="text" value="${escapeHtml(co)}" class="w-full border border-gray-300 rounded p-2 text-sm focus:ring-2 focus:ring-blue-500" placeholder="Company / Agency">
            </div>
            <div class="md:col-span-2">
                <label class="text-xs text-gray-500 block mb-0.5">Address</label>
                <input id="ci-addr-${quoteId}" type="text" value="${escapeHtml(addr)}" class="w-full border border-gray-300 rounded p-2 text-sm focus:ring-2 focus:ring-blue-500" placeholder="Address">
            </div>
            <div>
                <label class="text-xs text-gray-500 block mb-0.5">Email <span class="text-red-500">*</span></label>
                <input id="ci-email-${quoteId}" type="email" value="${escapeHtml(email)}" class="w-full border border-gray-300 rounded p-2 text-sm focus:ring-2 focus:ring-blue-500" placeholder="Email address">
            </div>
            <div class="md:col-span-2 flex gap-2 pt-1">
                <button onclick="window.saveCustomerInfo('${quoteId}')" class="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-4 rounded text-sm transition-colors">Save Changes</button>
                <button onclick="window.cancelCustomerInfoEdit('${quoteId}')" class="bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold py-2 px-4 rounded text-sm transition-colors">Cancel</button>
            </div>
        </div>`;
}

export function cancelCustomerInfoEdit(quoteId) {
    const viewEl = document.getElementById(`cust-info-view-${quoteId}`);
    if (!viewEl) return;

    const sal  = viewEl.dataset.salutation;
    const name = viewEl.dataset.name;
    const pos  = viewEl.dataset.position;
    const co   = viewEl.dataset.company;
    const addr = viewEl.dataset.address;
    const email = viewEl.dataset.email;

    viewEl.className = 'grid grid-cols-2 md:grid-cols-3 gap-3 text-sm';
    viewEl.innerHTML = `
        <div><span class="text-gray-500">Name:</span> <span class="font-medium">${escapeHtml(sal)} ${escapeHtml(name)}</span></div>
        <div><span class="text-gray-500">Position:</span> <span class="font-medium">${escapeHtml(pos)}</span></div>
        <div><span class="text-gray-500">Company:</span> <span class="font-medium">${escapeHtml(co)}</span></div>
        <div><span class="text-gray-500">Address:</span> <span class="font-medium">${escapeHtml(addr)}</span></div>
        <div><span class="text-gray-500">Email:</span> <span class="font-medium">${escapeHtml(email)}</span></div>`;

    const editBtn = document.getElementById(`edit-cust-btn-${quoteId}`);
    if (editBtn) editBtn.style.display = '';
}

export async function saveCustomerInfo(quoteId) {
    const sal   = document.getElementById(`ci-sal-${quoteId}`)?.value?.trim() || '';
    const name  = document.getElementById(`ci-name-${quoteId}`)?.value?.trim() || '';
    const pos   = document.getElementById(`ci-pos-${quoteId}`)?.value?.trim() || '';
    const co    = document.getElementById(`ci-co-${quoteId}`)?.value?.trim() || '';
    const addr  = document.getElementById(`ci-addr-${quoteId}`)?.value?.trim() || '';
    const email = document.getElementById(`ci-email-${quoteId}`)?.value?.trim() || '';

    if (!name) { showAlert('Customer name is required.', 'Validation Error'); return; }
    if (!email) { showAlert('Customer email is required.', 'Validation Error'); return; }

    showSpinner(true, 'Saving customer information...');
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await updateDoc(docRef, {
            salutation: sal,
            customerName: name,
            customerPosition: pos,
            companyName: co,
            customerAddress: addr,
            customerEmail: email,
            updatedAt: serverTimestamp(),
            logs: arrayUnion({ action: 'Customer information updated by staff.', user: state.currentUser?.displayName || state.currentUser?.email || 'Staff', timestamp: new Date() })
        });
        // onSnapshot re-render closes the form automatically
    } catch (error) {
        reportError('quote-details:saveCustomerInfo', error);
        showAlert('Failed to save customer information. Please try again.', 'Save Failed');
    } finally {
        showSpinner(false);
    }
}

export async function toggleItemSuspended(quoteId, itemId, isSuspended) {
    showSpinner(true, isSuspended ? 'Suspending...' : 'Resuming...');
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error('Quote not found.');
            const data = docSnap.data();
            const equipment = data.equipment.map(i => i.id === itemId ? { ...i, isSuspended } : i);
            await transaction.update(docRef, {
                equipment, updatedAt: serverTimestamp(),
                logs: arrayUnion({ action: `${isSuspended ? 'Temporarily suspended' : 'Resumed'} item service.`, user: state.currentUser?.email || 'Staff', timestamp: new Date() })
            });
        });
    } catch (error) {
        reportError('quote-details:toggleItemSuspended', error);
        showAlert('Failed to update. Please try again.');
    } finally {
        showSpinner(false);
    }
}

export async function toggleItemNotOffered(quoteId, itemId, isNotOffered) {
    if (!state.isStaffUser) return;
    if (isNotOffered) {
        const confirmed = await showConfirm(
            'Mark this entire item as Not Offered? All of its service charges will be excluded. Add a customer-visible remark explaining why.',
            'Mark Item Not Offered'
        );
        if (!confirmed) return;
    }

    showSpinner(true, isNotOffered ? 'Marking item as not offered...' : 'Restoring item...');
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error('Quote not found.');
            const data = docSnap.data();
            const equipment = (data.equipment || []).map(item => item.id === itemId
                ? {
                    ...item, isNotOffered, isReady: false, readyBy: '', readyAt: null,
                    isSuspended: isNotOffered ? false : item.isSuspended,
                    services: (item.services || []).map(service => ({ ...service, isReady: false, readyBy: '', readyAt: null }))
                }
                : item);
            if (!equipment.some(item => item.id === itemId)) throw new Error('Item not found.');

            const updates = {
                equipment,
                updatedAt: serverTimestamp(),
                logs: arrayUnion({
                    action: `${isNotOffered ? 'Marked' : 'Restored'} item ${isNotOffered ? 'as Not Offered' : 'from Not Offered'}.`,
                    user: state.currentUser?.email || 'Staff',
                    timestamp: new Date()
                })
            };
            updates.status = statusAfterEquipmentChange(data.status, equipment);
            await transaction.update(docRef, updates);
        });
    } catch (error) {
        reportError('quote-details:toggleItemNotOffered', error);
        showAlert('Failed to update the item. Please try again.');
    } finally {
        showSpinner(false);
    }
}

export async function updateItemStaffRemarks(quoteId, itemId, remarks) {
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error('Quote not found.');
            const data = docSnap.data();
            const equipment = data.equipment.map(i => i.id === itemId ? { ...i, staffRemarks: remarks } : i);
            await transaction.update(docRef, { equipment, updatedAt: serverTimestamp() });
        });
    } catch (error) {
        reportError('quote-details:updateItemStaffRemarks', error);
        showAlert('Failed to save remarks. Please try again.');
    }
}

export async function markLabReady(quoteId, itemId, labName, ready) {
    if (!state.isStaffUser) return;
    showSpinner(true, ready ? 'Marking lab ready...' : 'Unmarking lab ready...');
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error('Quote not found.');
            const data = docSnap.data();
            const equipment = [...data.equipment];
            const idx = equipment.findIndex(i => i.id === itemId);
            if (idx === -1) throw new Error('Item not found.');
            const item = equipment[idx];
            const updatedServices = (item.services || []).map(svc =>
                (svc.laboratory === labName || (!svc.laboratory && labName === (item.laboratory || '')))
                    ? { ...svc, isReady: ready, readyBy: ready ? (state.currentUser?.email || 'Staff') : '', readyAt: ready ? new Date() : null }
                    : svc
            );
            equipment[idx] = { ...item, isReady: false, services: updatedServices };
            let updates = { equipment, updatedAt: serverTimestamp() };
            updates.status = statusAfterEquipmentChange(data.status, equipment);
            await transaction.update(docRef, updates);
        });
        await addLogEntry(quoteId, `${ready ? 'marked' : 'unmarked'} ${labName} services as Ready.`);
    } catch (error) {
        reportError('quote-details:markLabReady', error);
        showAlert('Failed to update. Please try again.');
    } finally {
        showSpinner(false);
    }
}

export async function updateServiceField(quoteId, itemId, serviceId, field, value) {
    try {
        const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error('Quote not found.');
            const data = docSnap.data();
            const equipment = data.equipment.map(item => {
                if (item.id !== itemId) return item;
                return { ...item, isReady: false, services: item.services.map(s => s.id === serviceId ? { ...s, [field]: value, isReady: false } : s) };
            });
            await transaction.update(docRef, { equipment, status: statusAfterEquipmentChange(data.status, equipment), updatedAt: serverTimestamp() });
        });
    } catch (error) {
        reportError('quote-details:updateServiceField', error);
        showAlert('Failed to save. Please try again.');
    }
}

export function initQuoteDetailsGlobals() {
    window.loadQuoteDetails = loadQuoteDetails;
    window.updateStatus = updateStatus;
    window.toggleArchiveStatus = toggleArchiveStatus;
    window.sendMessage = sendMessage;
    window.sendChatReminder = sendChatReminder;
    window.notifyAllAnalysts = notifyAllAnalysts;
    window.sendItemMessage = sendItemMessage;
    window.handleItemImageSelect = handleItemImageSelect;
    window.clearItemImage = clearItemImage;
    window.toggleItemReady = toggleItemReady;
    window.assignStaff = assignStaff;
    window.unassignStaff = unassignStaff;
    window.updateServicePrice = updateServicePrice;
    window.updateServiceQuantity = updateServiceQuantity;
    window.toggleServiceOffered = toggleServiceOffered;
    window.toggleOnsiteFee = toggleOnsiteFee;
    window.updateOnsiteFee = updateOnsiteFee;
    window.updateItemStaffNotes = updateItemStaffNotes;
    window.deleteServiceFromItem = deleteServiceFromItem;
    window.deleteEquipmentItem = deleteEquipmentItem;
    window.openEditItemModal = openEditItemModal;
    window.sendQuoteReadyEmail = sendQuoteReadyEmail;
    window.handleSendCompletionEmail = handleSendCompletionEmail;
    window.updateServiceTotalInDetails = updateServiceTotalInDetails;
    window.openQuoteAddServiceModal = openQuoteAddServiceModal;
    window.toggleQuoteAddServiceMode = toggleQuoteAddServiceMode;
    window.populateQuoteAddServiceDropdowns = populateQuoteAddServiceDropdowns;
    window.openEditServiceModal = openEditServiceModal;
    window.saveEditService = saveEditService;
    window.openCustomerAddItemModal = openCustomerAddItemModal;
    window.handleCustomerAddItem = handleCustomerAddItem;
    window.deleteCustomerItem = deleteCustomerItem;
    window.editCustomerInfo = editCustomerInfo;
    window.saveCustomerInfo = saveCustomerInfo;
    window.cancelCustomerInfoEdit = cancelCustomerInfoEdit;
    window.toggleItemSuspended = toggleItemSuspended;
    window.toggleItemNotOffered = toggleItemNotOffered;
    window.updateItemStaffRemarks = updateItemStaffRemarks;
    window.markLabReady = markLabReady;
    window.updateServiceField = updateServiceField;

    window.switchQuoteLabTab = (quoteId, lab) => {
        const safeId = (l) => l.replace(/[^a-zA-Z0-9]/g, '-');
        document.querySelectorAll(`[id^="lab-group-${quoteId}-"]`).forEach(el => el.classList.add('hidden'));
        const group = document.getElementById(`lab-group-${quoteId}-${safeId(lab)}`);
        if (group) group.classList.remove('hidden');
        document.querySelectorAll(`[id^="lab-tab-${quoteId}-"]`).forEach(btn => {
            btn.classList.remove('bg-blue-600', 'text-white', 'border-blue-600');
            btn.classList.add('bg-white', 'text-gray-600', 'border-gray-300');
        });
        const activeTab = document.getElementById(`lab-tab-${quoteId}-${safeId(lab)}`);
        if (activeTab) {
            activeTab.classList.remove('bg-white', 'text-gray-600', 'border-gray-300');
            activeTab.classList.add('bg-blue-600', 'text-white', 'border-blue-600');
        }
    };

    // Attach modal listeners
    initOnsiteFeeModal();
    initQuoteAddServiceModal();
}
