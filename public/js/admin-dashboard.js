// --- ADMIN DASHBOARD & REPORTS MODULE ---
import { state } from './state.js';
import { isItemReady } from './quote-readiness.js';

function progressCircle(ready, total, status) {
    if (status === 'Canceled') return '<span class="text-gray-400 text-xs italic">—</span>';
    if (total === 0) return '<span class="text-gray-400 text-xs">0</span>';
    const pct = Math.round((ready / total) * 100);
    const r = 13;
    const circ = +(2 * Math.PI * r).toFixed(2);
    const offset = +(circ * (1 - pct / 100)).toFixed(2);
    const strokeColor = pct === 100 ? '#16a34a' : pct > 0 ? '#2563eb' : '#d1d5db';
    const textClass  = pct === 100 ? 'text-green-700' : pct > 0 ? 'text-blue-700' : 'text-gray-400';
    return `<div class="flex items-center gap-1.5">
        <div class="relative flex-shrink-0" style="width:32px;height:32px;">
            <svg width="32" height="32" viewBox="0 0 32 32" style="transform:rotate(-90deg)">
                <circle cx="16" cy="16" r="${r}" fill="none" stroke="#e5e7eb" stroke-width="3.5"/>
                <circle cx="16" cy="16" r="${r}" fill="none" stroke="${strokeColor}" stroke-width="3.5"
                    stroke-dasharray="${circ}" stroke-dashoffset="${offset}" stroke-linecap="round"/>
            </svg>
            <span class="absolute inset-0 flex items-center justify-center text-[9px] font-bold ${textClass}">${pct}%</span>
        </div>
        <span class="text-xs text-gray-500">${ready}/${total}</span>
    </div>`;
}
import { showSpinner, showAlert, showConfirm, getAssignedStaffArray, escapeHtml } from './ui-helpers.js';
import { query, collection, db, supabase, getDocs, updateDoc, doc, where, arrayUnion, serverTimestamp } from './db.js';
import { sendEmailViaGAS } from './email.js';
import { reportError } from './error-log.js';

export function describeQuotationAudit(row) {
    if (row.action === 'delete') return `Deleted request (last status: ${row.before_data?.status || 'unknown'})`;
    const before = row.before_data || {};
    const after = row.after_data || {};
    const changes = [];
    for (const key of ['status', 'validUntil', 'isArchived']) {
        if (String(before[key] ?? '') !== String(after[key] ?? '')) changes.push(`${key}: ${before[key] ?? '—'} → ${after[key] ?? '—'}`);
    }
    const oldItems = new Map((before.equipment || []).map(item => [item.id, item]));
    for (const item of after.equipment || []) {
        const old = oldItems.get(item.id);
        if (!old) { changes.push(`Added item: ${item.name || item.id}`); continue; }
        oldItems.delete(item.id);
        if (old.isReady !== item.isReady) changes.push(`${item.name}: ready ${Boolean(old.isReady)} → ${Boolean(item.isReady)}`);
        const oldServices = new Map((old.services || []).map(service => [service.id, service]));
        for (const service of item.services || []) {
            const previous = oldServices.get(service.id);
            if (!previous) { changes.push(`${item.name}: added ${service.serviceName}`); continue; }
            oldServices.delete(service.id);
            for (const field of ['price', 'quantity', 'isReady', 'serviceOffered']) {
                if (previous[field] !== service[field]) changes.push(`${item.name} / ${service.serviceName} ${field}: ${previous[field] ?? '—'} → ${service[field] ?? '—'}`);
            }
        }
        for (const service of oldServices.values()) changes.push(`${item.name}: removed ${service.serviceName}`);
    }
    for (const item of oldItems.values()) changes.push(`Removed item: ${item.name || item.id}`);
    return changes.join('; ') || 'Equipment details changed';
}

export function filterAndRenderQuotes() {
    const filterEl = document.getElementById('dashboard-lab-filter');
    const searchTerm = document.getElementById('search-bar') ? document.getElementById('search-bar').value.toLowerCase() : '';
    const selectedLab = filterEl ? filterEl.value : 'all';
    const dashboardAssignedMe = document.getElementById('dashboard-assigned-me');
    const assignedMe = dashboardAssignedMe ? dashboardAssignedMe.checked : false;
    const dashboardDateFilter = document.getElementById('dashboard-date-filter');
    const dateFilter = dashboardDateFilter ? dashboardDateFilter.value : null;
    const pendingStatuses = ['New Request', 'Pending Customer Info', 'Pending Pricing'];

    const getItemLab = (item) => {
        const assigned = getAssignedStaffArray(item);
        if (assigned.length > 0 && state.staffList) {
            const found = assigned.find(email => state.staffList[email] === selectedLab);
            if (found) return state.staffList[found];
            if (selectedLab === 'all' && state.staffList[assigned[0]]) return state.staffList[assigned[0]];
        }

        if (item.laboratory) return item.laboratory;
        if (item.services && item.services.length > 0 && state.calibrationData) {
            for (const [lab, subTypes] of Object.entries(state.calibrationData)) {
                if (!subTypes) continue;
                for (const [subType, samples] of Object.entries(subTypes)) {
                    if (samples && Object.prototype.hasOwnProperty.call(samples, item.services[0].serviceName)) return lab;
                }
            }
        }
        return "General / Unassigned";
    };

    let filteredQuotes = state.dashboardQuotes.filter(q => {
        const quote = q.data;
        const idMatch = q.id.toLowerCase().includes(searchTerm);
        const nameMatch = (quote.customerName || '').toLowerCase().includes(searchTerm);
        const companyMatch = (quote.companyName || '').toLowerCase().includes(searchTerm);
        const matchesSearch = idMatch || nameMatch || companyMatch;

        if (!matchesSearch) return false;

        if (selectedLab !== 'all') {
            const hasLabItem = (quote.equipment || []).some(item => getItemLab(item) === selectedLab);
            if (!hasLabItem) return false;
        }

        if (assignedMe && state.currentUser) {
            const isAssigned = (quote.equipment || []).some(item => getAssignedStaffArray(item).includes(state.currentUser.email));
            if (!isAssigned) return false;
        }

        if (dateFilter) {
            if (!quote.createdAt) return false;
            const qDate = quote.createdAt.toDate().toISOString().split('T')[0];
            if (qDate !== dateFilter) return false;
        }

        return true;
    });

    filteredQuotes.sort((a, b) => {
        const quoteA = a.data;
        const quoteB = b.data;

        const isAOverdue = quoteA.createdAt && pendingStatuses.includes(quoteA.status) && (new Date() - quoteA.createdAt.toDate()) > (2 * 24 * 60 * 60 * 1000);
        const isBOverdue = quoteB.createdAt && pendingStatuses.includes(quoteB.status) && (new Date() - quoteB.createdAt.toDate()) > (2 * 24 * 60 * 60 * 1000);

        if (isAOverdue && !isBOverdue) return -1;
        if (!isAOverdue && isBOverdue) return 1;

        const isAAssigned = state.isStaffUser && state.currentUser && quoteA.equipment?.some(item => getAssignedStaffArray(item).includes(state.currentUser.email) && !item.isReady);
        const isBAssigned = state.isStaffUser && state.currentUser && quoteB.equipment?.some(item => getAssignedStaffArray(item).includes(state.currentUser.email) && !item.isReady);

        if (isAAssigned && !isBAssigned) return -1;
        if (!isAAssigned && isBAssigned) return 1;

        const dateA = quoteA.createdAt ? quoteA.createdAt.toDate() : new Date(0);
        const dateB = quoteB.createdAt ? quoteB.createdAt.toDate() : new Date(0);
        return dateB - dateA;
    });

    const totalItems = filteredQuotes.length;
    const totalPages = Math.ceil(totalItems / state.dashboardItemsPerPage);

    if (state.dashboardCurrentPage > totalPages) state.dashboardCurrentPage = totalPages || 1;
    if (state.dashboardCurrentPage < 1) state.dashboardCurrentPage = 1;

    const startIdx = (state.dashboardCurrentPage - 1) * state.dashboardItemsPerPage;
    const endIdx = startIdx + state.dashboardItemsPerPage;
    const pagedQuotes = filteredQuotes.slice(startIdx, endIdx);

    const paginationInfo = document.getElementById('pagination-info');
    if (paginationInfo) paginationInfo.textContent = `Showing ${totalItems > 0 ? startIdx + 1 : 0}-${Math.min(endIdx, totalItems)} of ${totalItems}`;
    
    const prevBtn = document.getElementById('prev-page-btn');
    const nextBtn = document.getElementById('next-page-btn');
    if (prevBtn) prevBtn.disabled = state.dashboardCurrentPage <= 1;
    if (nextBtn) nextBtn.disabled = state.dashboardCurrentPage >= totalPages;

    renderQuotesTable(pagedQuotes);
}

export function renderQuotesTable(quotes) {
    const tableBody = document.getElementById('quote-table-body');
    if (!tableBody) return;

    const statusStyles = {
        'Completed': 'bg-green-100 text-green-800',
        'New Request': 'bg-blue-100 text-blue-800',
        'Pending Customer Info': 'bg-yellow-100 text-yellow-800',
        'Pending Pricing': 'bg-yellow-100 text-yellow-800',
        'Quote Ready': 'bg-indigo-100 text-indigo-800',
        'Canceled': 'bg-red-100 text-red-800',
        'default': 'bg-gray-100 text-gray-800'
    };
    const pendingStatuses = ['New Request', 'Pending Customer Info', 'Pending Pricing'];

    if (quotes.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="7" class="p-4 text-center text-gray-500">No quotes found.</td></tr>';
        return;
    }
    tableBody.innerHTML = '';
    quotes.forEach(q => {
        const quote = q.data;

        let assignedNotificationHtml = '';
        if (state.isStaffUser && state.currentUser && quote.equipment && quote.equipment.length > 0) {
            const isAssignedAndNotReady = quote.equipment.some(item =>
                getAssignedStaffArray(item).includes(state.currentUser.email) && !item.isReady
            );
            if (isAssignedAndNotReady) {
                assignedNotificationHtml = `<span class="ml-2 h-3 w-3 flex-shrink-0" title="You have items assigned in this quote">
                                                <span class="relative flex h-3 w-3">
                                                    <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                                                    <span class="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
                                                </span>
                                            </span>`;
            }
        }

        const statusClass = statusStyles[quote.status] || statusStyles.default;

        let unreadMessageHtml = '';
        if (quote.messages && quote.messages.length > 0) {
            const lastMessage = quote.messages[quote.messages.length - 1];
            const lastSeen = parseInt(localStorage.getItem(`lastSeenMessage_${q.id}`), 10) || 0;
            const isIncoming = state.isStaffUser ? (lastMessage.sender === 'Customer') : (lastMessage.sender !== 'Customer');

            if (isIncoming && (lastMessage.timestamp.toDate ? lastMessage.timestamp.toDate().getTime() : new Date(lastMessage.timestamp).getTime()) > lastSeen) {
                unreadMessageHtml = `<span class="ml-2 inline-block w-3 h-3 bg-red-500 rounded-full animate-pulse" title="New Message"></span>`;
            }
        }

        let unreadItemMsgHtml = '';
        const allItemMsgs = Object.values(quote.itemMessages || {}).flat();
        if (allItemMsgs.length > 0) {
            const lastSeenItem = parseInt(localStorage.getItem(`lastSeenItemMsg_${q.id}`), 10) || 0;
            const hasNewIncoming = allItemMsgs.some(m => {
                const isIncoming = m.sender === 'Customer';
                const ts = m.timestamp?.toDate?.()?.getTime?.() || (m.timestamp ? new Date(m.timestamp).getTime() : 0);
                return isIncoming && ts > lastSeenItem;
            });
            if (hasNewIncoming) {
                unreadItemMsgHtml = `<span class="ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-orange-100 text-orange-700" title="New item chat message from customer">
                    <svg class="w-2.5 h-2.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M18 10c0 3.866-3.582 7-8 7a8.841 8.841 0 01-4.083-.98L2 17l1.338-3.123C2.493 12.767 2 11.434 2 10c0-3.866 3.582-7 8-7s8 3.134 8 7zM7 9H5v2h2V9zm8 0h-2v2h2V9zM9 9h2v2H9V9z" clip-rule="evenodd"/></svg>
                    Item
                </span>`;
            }
        }

        let overdueWarningHtml = '';
        if (quote.createdAt && pendingStatuses.includes(quote.status)) {
            const now = new Date();
            const createdAt = quote.createdAt.toDate();
            const daysDifference = (now.getTime() - createdAt.getTime()) / (1000 * 3600 * 24);
            if (daysDifference > 2) {
                overdueWarningHtml = `
                    <span class="ml-2" title="This request has been pending for over 2 days.">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 text-red-500 inline-block" viewBox="0 0 20 20" fill="currentColor">
                            <path fill-rule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.21 3.03-1.742 3.03H4.42c-1.532 0-2.492-1.696-1.742-3.03l5.58-9.92zM10 13a1 1 0 110-2 1 1 0 010 2zm-1-4a1 1 0 011-1h.01a1 1 0 110 2H10a1 1 0 01-1-1z" clip-rule="evenodd" />
                        </svg>
                    </span>`;
            }
        }

        let archiveButtonHtml = '';
        if (state.isArchiver || state.isAdmin) {
            if (quote.isArchived) {
                archiveButtonHtml = `<button onclick="toggleArchiveStatus('${q.id}', false)" title="Unarchive Quote" class="p-2 text-yellow-600 rounded-full hover:bg-yellow-100 transition-colors">
                                        <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M3 10h10a8 8 0 018 8v2M3 10l6-6m0 0l6 6" /></svg>
                                     </button>`;
            } else if (quote.status === 'Completed' || quote.status === 'Canceled') {
                archiveButtonHtml = `<button onclick="toggleArchiveStatus('${q.id}', true)" title="Archive Quote" class="p-2 text-gray-500 rounded-full hover:bg-gray-100 transition-colors">
                                        <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" /></svg>
                                     </button>`;
            }
        }

        const equipmentList = quote.equipment || [];
        const itemCount = equipmentList.length;
        const readyCount = equipmentList.filter(isItemReady).length;

        const analysts = new Set();
        equipmentList.forEach(item => {
            getAssignedStaffArray(item).forEach(email => analysts.add(email.split('@')[0]));
        });
        const analystsStr = analysts.size > 0 ? Array.from(analysts).join(', ') : '<span class="text-gray-400 italic">Unassigned</span>';

        const row = document.createElement('tr');
        row.innerHTML = `
            <td class="py-3 px-4 flex items-center gap-1">${q.id} ${assignedNotificationHtml} ${unreadMessageHtml} ${unreadItemMsgHtml}</td>
            <td class="py-3 px-4">${quote.customerName || ''}</td>
            <td class="py-3 px-4"><div class="truncate max-w-[150px]" title="${quote.companyName || ''}">${quote.companyName || ''}</div></td>
            <td class="py-3 px-4 text-sm text-gray-600">${analystsStr}</td>
            <td class="py-3 px-4">${progressCircle(readyCount, itemCount, quote.status)}</td>
            <td class="py-3 px-4"><span class="px-2 py-1 font-semibold leading-tight rounded-full ${statusClass}">${quote.status}</span></td>
            <td class="py-3 px-4 flex items-center">${quote.createdAt ? quote.createdAt.toDate().toLocaleDateString() : 'N/A'} ${overdueWarningHtml}</td>
            <td class="py-3 px-4">
                <div class="flex items-center justify-start gap-1">
                    <button onclick="router.navigate('/quote/${q.id}')" title="View Details" class="p-2 text-blue-600 rounded-full hover:bg-blue-100 transition-colors">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path d="M10 12a2 2 0 100-4 2 2 0 000 4z" /><path fill-rule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.022 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clip-rule="evenodd" /></svg>
                    </button>
                    ${archiveButtonHtml}
                    ${state.isAdmin ? `<button type="button" data-delete-quote-id="${escapeHtml(q.id)}" title="Delete Request" class="p-2 text-red-600 rounded-full hover:bg-red-100 transition-colors" aria-label="Delete request ${escapeHtml(q.id)}">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M3 6h18m-2 0-1 14H6L5 6m3 0V4h8v2m-6 4v7m4-7v7" /></svg>
                    </button>` : ''}
                </div>
            </td>
        `;
        tableBody.appendChild(row);
    });
}

// ============================================================================
// DASHBOARD / INSIGHTS PAGE
// ============================================================================
export async function loadAdminInsights() {
    const container = document.getElementById('staff-insights-content');
    if (!container) return;

    container.innerHTML = `<div class="p-6 text-center text-gray-400">Loading insights...</div>`;

    try {
        const snap = await getDocs(query(collection(db, `artifacts/${state.appId}/public/data/quotations`)));
        const allQuotes = snap.docs.map(d => ({ id: d.id, data: d.data() }));
        const active = allQuotes.filter(q => !q.data.isArchived);
        const archived = allQuotes.filter(q => q.data.isArchived);

        const now = new Date();
        const pendingStatuses = ['New Request', 'Pending Customer Info', 'Pending Pricing'];
        const total = active.length;
        const counts = { new: 0, inProgress: 0, ready: 0, completed: 0, canceled: 0, overdue: 0 };
        const labCounts = {};

        active.forEach(q => {
            const s = q.data.status;
            if (s === 'New Request') counts.new++;
            else if (s === 'Pending Customer Info' || s === 'Pending Pricing') counts.inProgress++;
            else if (s === 'Quote Ready') counts.ready++;
            else if (s === 'Completed') counts.completed++;
            else if (s === 'Canceled') counts.canceled++;
            if (pendingStatuses.includes(s) && q.data.createdAt) {
                const days = (now - q.data.createdAt.toDate()) / (1000 * 3600 * 24);
                if (days > 2) counts.overdue++;
            }
            (q.data.equipment || []).forEach(item => {
                const labs = new Set();
                if (item.laboratory) labs.add(item.laboratory);
                (item.services || []).forEach(s => { if (s.laboratory) labs.add(s.laboratory); });
                if (labs.size === 0) labs.add('General');
                labs.forEach(lab => { labCounts[lab] = (labCounts[lab] || 0) + 1; });
            });
        });

        const statCard = (label, value, bg, textColor, iconSvg, sub = '') => `
            <div class="bg-white rounded-xl border shadow-sm p-5 flex items-center gap-4 hover:shadow-md transition-shadow">
                <div class="p-3 rounded-xl ${bg} flex-shrink-0">${iconSvg}</div>
                <div>
                    <p class="text-3xl font-bold ${textColor}">${value}</p>
                    <p class="text-sm text-gray-500 font-medium">${label}</p>
                    ${sub ? `<p class="text-xs text-gray-400 mt-0.5">${sub}</p>` : ''}
                </div>
            </div>`;

        const pct = (n, t) => t > 0 ? ((n / t) * 100).toFixed(1) : 0;

        const statusSegments = [
            { label: 'New Request',  count: counts.new,        color: 'bg-blue-500',   hex: '#3b82f6' },
            { label: 'In Progress',  count: counts.inProgress, color: 'bg-yellow-400', hex: '#facc15' },
            { label: 'Quote Ready',  count: counts.ready,      color: 'bg-purple-500', hex: '#a855f7' },
            { label: 'Completed',    count: counts.completed,  color: 'bg-green-500',  hex: '#22c55e' },
            { label: 'Canceled',     count: counts.canceled,   color: 'bg-red-400',    hex: '#f87171' },
        ].filter(s => s.count > 0);

        const labEntries = Object.entries(labCounts).sort((a, b) => b[1] - a[1]);
        const maxLabCount = labEntries[0]?.[1] || 1;

        const recentQuotes = [...active]
            .sort((a, b) => {
                const ta = a.data.updatedAt?.toDate?.() || a.data.createdAt?.toDate?.() || new Date(0);
                const tb = b.data.updatedAt?.toDate?.() || b.data.createdAt?.toDate?.() || new Date(0);
                return tb - ta;
            })
            .slice(0, 6);

        const statusBadge = (s) => {
            const styles = {
                'Completed': 'bg-green-100 text-green-800',
                'New Request': 'bg-blue-100 text-blue-800',
                'Pending Customer Info': 'bg-yellow-100 text-yellow-800',
                'Pending Pricing': 'bg-yellow-100 text-yellow-800',
                'Quote Ready': 'bg-purple-100 text-purple-800',
                'Canceled': 'bg-red-100 text-red-800',
            };
            return `<span class="text-xs px-2 py-0.5 rounded-full font-semibold ${styles[s] || 'bg-gray-100 text-gray-700'}">${s}</span>`;
        };

        container.innerHTML = `
            <div class="mb-6 flex items-center justify-between">
                <div>
                    <h2 class="text-2xl font-bold text-gray-800">Dashboard</h2>
                    <p class="text-sm text-gray-500 mt-0.5">Overview of all active quotes as of ${now.toLocaleDateString('en-PH', { dateStyle: 'long' })}</p>
                </div>
                <button onclick="window.loadAdminInsights()" class="text-xs text-blue-600 hover:underline font-medium flex items-center gap-1">
                    <svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
                    Refresh
                </button>
            </div>

            <!-- Stat cards -->
            <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 mb-6">
                ${statCard('Total Active', total, 'bg-blue-50', 'text-blue-700',
                    `<svg class="h-6 w-6 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2"/></svg>`,
                    `${archived.length} archived`)}
                ${statCard('New Requests', counts.new, 'bg-indigo-50', 'text-indigo-700',
                    `<svg class="h-6 w-6 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>`)}
                ${statCard('In Progress', counts.inProgress, 'bg-yellow-50', 'text-yellow-700',
                    `<svg class="h-6 w-6 text-yellow-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`)}
                ${statCard('Quote Ready', counts.ready, 'bg-purple-50', 'text-purple-700',
                    `<svg class="h-6 w-6 text-purple-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`)}
                ${statCard('Overdue', counts.overdue,
                    counts.overdue > 0 ? 'bg-red-50' : 'bg-gray-50',
                    counts.overdue > 0 ? 'text-red-700' : 'text-gray-400',
                    `<svg class="h-6 w-6 ${counts.overdue > 0 ? 'text-red-600' : 'text-gray-400'}" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>`,
                    counts.overdue > 0 ? 'pending &gt; 2 days' : '')}
            </div>

            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
                <!-- Status distribution -->
                <div class="bg-white rounded-xl border shadow-sm p-5">
                    <div class="flex items-center justify-between mb-3">
                        <h3 class="font-semibold text-gray-700">Status Breakdown</h3>
                        <span class="text-xs text-gray-400">${total} active quote${total !== 1 ? 's' : ''}</span>
                    </div>
                    ${total === 0 ? '<p class="text-gray-400 text-sm text-center py-4">No active quotes.</p>' : `
                    <div class="flex rounded-full overflow-hidden h-4 w-full mb-4 bg-gray-100">
                        ${statusSegments.map(s => `<div class="h-4 ${s.color} transition-all" style="width:${pct(s.count, total)}%" title="${s.label}: ${s.count}"></div>`).join('')}
                    </div>
                    <div class="space-y-2">
                        ${statusSegments.map(s => `
                            <div class="flex items-center gap-2">
                                <span class="inline-block h-2.5 w-2.5 rounded-full ${s.color} flex-shrink-0"></span>
                                <span class="text-sm text-gray-600 flex-1">${s.label}</span>
                                <span class="text-sm font-bold text-gray-800">${s.count}</span>
                                <span class="text-xs text-gray-400 w-10 text-right">${pct(s.count, total)}%</span>
                            </div>`).join('')}
                    </div>`}
                </div>

                <!-- Lab workload -->
                <div class="bg-white rounded-xl border shadow-sm p-5">
                    <div class="flex items-center justify-between mb-3">
                        <h3 class="font-semibold text-gray-700">Items by Lab</h3>
                        <span class="text-xs text-gray-400">active items</span>
                    </div>
                    ${labEntries.length === 0 ? '<p class="text-gray-400 text-sm text-center py-4">No items.</p>' : `
                    <div class="space-y-2.5">
                        ${labEntries.map(([lab, count]) => `
                            <div>
                                <div class="flex items-center justify-between mb-0.5">
                                    <span class="text-sm text-gray-600">${escapeHtml(lab)}</span>
                                    <span class="text-sm font-bold text-gray-800">${count}</span>
                                </div>
                                <div class="w-full bg-gray-100 rounded-full h-2">
                                    <div class="bg-blue-500 h-2 rounded-full transition-all" style="width:${((count / maxLabCount) * 100).toFixed(1)}%"></div>
                                </div>
                            </div>`).join('')}
                    </div>`}
                </div>
            </div>

            <!-- Recent activity -->
            <div class="bg-white rounded-xl border shadow-sm p-5">
                <div class="flex items-center justify-between mb-3">
                    <h3 class="font-semibold text-gray-700">Recently Updated Quotes</h3>
                    <button onclick="router.navigate('/admin')" class="text-xs text-blue-600 hover:underline">View all</button>
                </div>
                ${recentQuotes.length === 0 ? '<p class="text-gray-400 text-sm text-center py-4">No quotes yet.</p>' : `
                <div class="divide-y divide-gray-100">
                    ${recentQuotes.map(q => {
                        const updatedAt = q.data.updatedAt?.toDate?.() || q.data.createdAt?.toDate?.() || null;
                        const timeStr = updatedAt ? updatedAt.toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
                        const totalItems = (q.data.equipment || []).length;
                        const readyItems = (q.data.equipment || []).filter(isItemReady).length;
                        return `<div class="flex items-center gap-3 py-2.5">
                            <div class="flex-1 min-w-0">
                                <button onclick="router.navigate('/quote/${q.id}')" class="text-sm font-semibold text-blue-600 hover:underline truncate block">${q.id}</button>
                                <p class="text-xs text-gray-500 truncate">${escapeHtml(q.data.customerName || '')}${q.data.companyName ? ' · ' + escapeHtml(q.data.companyName) : ''}</p>
                            </div>
                            <div class="flex items-center gap-2 shrink-0">
                                ${statusBadge(q.data.status)}
                                <span class="text-xs text-gray-400">${readyItems}/${totalItems} items</span>
                            </div>
                            <span class="text-xs text-gray-400 shrink-0 hidden sm:block">${timeStr}</span>
                        </div>`;
                    }).join('')}
                </div>`}
            </div>`;
    } catch (err) {
        reportError('admin-dashboard:loadAdminInsights', err);
        container.innerHTML = `<p class="p-8 text-center text-red-500">Failed to load insights: ${escapeHtml(err.message || 'Unknown error')}</p>`;
    }
}

export async function loadAdminDashboard(archived = false) {
    const tableBody = document.getElementById('quote-table-body');
    if (!tableBody) return;
    tableBody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-gray-500">Loading quotes...</td></tr>';

    const searchBar = document.getElementById('search-bar');
    if (searchBar) searchBar.value = '';

    try {
        const quotesRef = collection(db, `artifacts/${state.appId}/public/data/quotations`);
        const q = query(quotesRef, where("isArchived", "==", archived));
        const querySnapshot = await getDocs(q);

        state.dashboardQuotes = querySnapshot.docs.map(docSnap => ({ id: docSnap.id, data: docSnap.data() }));

        const filterEl = document.getElementById('dashboard-lab-filter');
        if (filterEl) {
            const currentLab = filterEl.value;
            filterEl.innerHTML = '<option value="all">All Laboratories</option>';
            if (state.staffList) {
                const uniqueLabs = new Set(Object.values(state.staffList));
                uniqueLabs.forEach(lab => {
                    filterEl.innerHTML += `<option value="${lab}">${lab}</option>`;
                });
            }
            if (currentLab) filterEl.value = currentLab;
        }

        filterAndRenderQuotes();

    } catch (error) {
        reportError('admin-dashboard:loadAdminDashboard', error);
        tableBody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-red-500">Failed to load quotes. Please try refreshing.</td></tr>';
    }
}

export async function loadNotOfferedItemsPage() {
    const tableBody = document.getElementById('not-offered-table-body');
    if (!tableBody) return;
    tableBody.innerHTML = '<tr><td colspan="6" class="p-4 text-center text-gray-500">Loading data...</td></tr>';

    try {
        const q = query(collection(db, `artifacts/${state.appId}/public/data/quotations`));
        const querySnapshot = await getDocs(q);

        let notOfferedItems = [];

        querySnapshot.forEach(docSnap => {
            const quote = docSnap.data();
            if (quote.equipment) {
                quote.equipment.forEach(item => {
                    if (item.isNotOffered) {
                        notOfferedItems.push({
                            quoteId: docSnap.id,
                            customerName: quote.customerName,
                            itemName: item.name,
                            notes: item.staffNotes || 'Marked as Not Offered',
                            date: quote.createdAt ? quote.createdAt.toDate() : new Date(),
                            type: 'Item'
                        });
                    }
                    if (item.services) {
                        item.services.forEach(service => {
                            if (service.serviceOffered === false) {
                                notOfferedItems.push({
                                    quoteId: docSnap.id,
                                    customerName: quote.customerName,
                                    itemName: `${item.name} - ${service.serviceName}`,
                                    notes: service.staffNotes || 'Service not offered.',
                                    date: quote.createdAt ? quote.createdAt.toDate() : new Date(),
                                    type: 'Service'
                                });
                            }
                        });
                    }
                });
            }
        });

        notOfferedItems.sort((a, b) => b.date - a.date);

        if (notOfferedItems.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="6" class="p-4 text-center text-gray-500">No unoffered items found.</td></tr>';
            return;
        }

        tableBody.innerHTML = notOfferedItems.map(item => `
            <tr class="hover:bg-gray-50">
                <td class="py-3 px-4">${item.date.toLocaleDateString()}</td>
                <td class="py-3 px-4 font-mono">${item.quoteId}</td>
                <td class="py-3 px-4">${item.customerName}</td>
                <td class="py-3 px-4 font-medium">${item.itemName}</td>
                <td class="py-3 px-4 text-sm text-gray-600">${item.notes}</td>
                <td class="py-3 px-4 text-right">
                    <button onclick="router.navigate('/quote/${item.quoteId}')" class="text-blue-600 hover:text-blue-800 font-medium">View Quote</button>
                </td>
            </tr>
        `).join('');

    } catch (e) {
        reportError('admin-dashboard:loadNotOfferedItemsPage', e);
        tableBody.innerHTML = '<tr><td colspan="6" class="p-4 text-center text-red-500">Failed to load data.</td></tr>';
    }
}

// ============================================================================
// REPORTS PAGE (Full implementation)
// ============================================================================
export function populateMonthFilter(quotes) {
    const filterSelect = document.getElementById('month-filter');
    if (!filterSelect) return;
    filterSelect.innerHTML = '';

    const monthOptions = new Set();
    quotes.forEach(quote => {
        if (quote.createdAt) {
            const date = quote.createdAt.toDate ? quote.createdAt.toDate() : new Date(quote.createdAt);
            const year = date.getFullYear();
            const month = date.getMonth() + 1;
            monthOptions.add(`${year}-${String(month).padStart(2, '0')}`);
        }
    });

    const sortedMonths = Array.from(monthOptions).sort().reverse();
    const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    let optionsHtml = '<option value="all">All Time</option>';
    sortedMonths.forEach(monthStr => {
        const [year, month] = monthStr.split('-');
        optionsHtml += `<option value="${monthStr}">${monthNames[parseInt(month) - 1]} ${year}</option>`;
    });
    filterSelect.innerHTML = optionsHtml;
}

export function populateSectionFilter() {
    const filterSelect = document.getElementById('section-filter');
    if (!filterSelect) return;
    const sections = new Set(Object.values(state.staffList || {}));
    let optionsHtml = '<option value="all">All Sections</option>';
    sections.forEach(section => {
        optionsHtml += `<option value="${section}">${section}</option>`;
    });
    filterSelect.innerHTML = optionsHtml;
}

export function renderMonthlyQuotesChart(quotes) {
    const canvas = document.getElementById('monthly-quotes-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const counts = {};
    quotes.forEach(quote => {
        if (quote.createdAt) {
            const date = quote.createdAt.toDate ? quote.createdAt.toDate() : new Date(quote.createdAt);
            const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
            counts[monthKey] = (counts[monthKey] || 0) + 1;
        }
    });

    const labels = [];
    const data = [];
    const sortedMonths = Object.keys(counts).sort();
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    sortedMonths.forEach(monthKey => {
        const [year, month] = monthKey.split('-');
        labels.push(`${monthNames[parseInt(month) - 1]} ${year}`);
        data.push(counts[monthKey]);
    });

    if (window.myMonthlyChart) {
        window.myMonthlyChart.destroy();
    }

    if (typeof Chart !== 'undefined') {
        window.myMonthlyChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Quotes Created',
                    data: data,
                    borderColor: 'rgb(59, 130, 246)',
                    backgroundColor: 'rgba(59, 130, 246, 0.1)',
                    fill: true,
                    tension: 0.1
                }]
            },
            options: {
                scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } },
                plugins: { legend: { display: false } }
            }
        });
    }
}

export function exportReportsToCSV(quotes) {
    if (!quotes || quotes.length === 0) {
        showAlert("No data to export.");
        return;
    }

    let csvContent = "data:text/csv;charset=utf-8,";
    const headers = ["Quote ID", "Status", "Customer Name", "Company", "Item Name", "Item Fee", "Assigned Staff", "Total Price", "Date Created"];
    csvContent += headers.join(",") + "\r\n";

    quotes.forEach(quote => {
        if (quote.equipment && quote.equipment.length > 0) {
            quote.equipment.forEach(item => {
                const assignedStaffEmails = getAssignedStaffArray(item);
                const assignedStaffName = assignedStaffEmails.length > 0 ? assignedStaffEmails.map(e => e.split('@')[0]).join('; ') : 'Unassigned';
                const itemFee = item.isNotOffered ? 0 : (item.services || []).reduce((sum, service) => {
                    if (service.serviceOffered === false) return sum;
                    return sum + ((service.price || 0) * (service.quantity || 1)) + (service.isOnsite ? (service.onsiteFee || 0) : 0);
                }, 0);
                const row = [
                    `"${quote.id}"`,
                    quote.status,
                    `"${quote.customerName}"`,
                    `"${quote.companyName}"`,
                    `"${(item.name || '').replace(/"/g, '""')}"`,
                    itemFee.toFixed(2),
                    `"${assignedStaffName}"`,
                    quote.totalPrice || 0,
                    quote.createdAt ? (quote.createdAt.toDate ? quote.createdAt.toDate().toLocaleDateString() : new Date(quote.createdAt).toLocaleDateString()) : ''
                ];
                csvContent += row.join(",") + "\r\n";
            });
        }
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "nml_quotes_report.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

export function loadReports(monthFilterValue = null, sectionFilterValue = 'all') {
    const reportsContent = document.getElementById('reports-content');
    if (!reportsContent) return;
    reportsContent.innerHTML = '<p>Loading report data...</p>';

    if (!state.allQuotesDataCache) {
        reportsContent.innerHTML = '<p class="text-red-500">Report data not loaded. Please refresh.</p>';
        return;
    }

    let filteredQuotes = state.allQuotesDataCache;

    if (monthFilterValue) {
        filteredQuotes = filteredQuotes.filter(quote => {
            if (!quote.createdAt) return false;
            const quoteDate = quote.createdAt.toDate ? quote.createdAt.toDate() : new Date(quote.createdAt);
            return quoteDate.getFullYear() === monthFilterValue.year && (quoteDate.getMonth() + 1) === monthFilterValue.month;
        });
    }

    if (sectionFilterValue !== 'all') {
        filteredQuotes = filteredQuotes.filter(quote =>
            (quote.equipment || []).some(item => {
                const assigned = getAssignedStaffArray(item);
                return assigned.some(email => state.staffList && state.staffList[email] === sectionFilterValue);
            })
        );
    }

    // Status cards
    const statuses = {};
    filteredQuotes.forEach(q => {
        const s = q.status || 'Unknown';
        statuses[s] = (statuses[s] || 0) + 1;
    });

    reportsContent.innerHTML = Object.entries(statuses).map(([status, count]) => `
        <div class="bg-white rounded-lg border p-4 flex flex-col items-center">
            <p class="text-3xl font-bold text-blue-700">${count}</p>
            <p class="text-sm text-gray-500 mt-1">${status}</p>
        </div>
    `).join('') || '<p class="text-gray-400 col-span-4 text-center py-4">No data found.</p>';

    // Top 10 items
    const itemCounts = {};
    filteredQuotes.forEach(quote => {
        (quote.equipment || []).forEach(item => {
            const name = item.name || 'Unknown';
            itemCounts[name] = (itemCounts[name] || 0) + 1;
        });
    });

    const sortedItems = Object.entries(itemCounts).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const topItemsBody = document.getElementById('top-items-table-body');
    if (topItemsBody) {
        topItemsBody.innerHTML = sortedItems.map(([name, count], index) => `
            <tr class="hover:bg-gray-50">
                <td class="py-2 px-4 text-gray-500 font-mono">${index + 1}</td>
                <td class="py-2 px-4 font-medium text-gray-800">${name}</td>
                <td class="py-2 px-4 text-right font-bold text-blue-600">${count}</td>
            </tr>
        `).join('') || '<tr><td colspan="3" class="p-4 text-center text-gray-500">No items found.</td></tr>';
    }

    renderMonthlyQuotesChart(filteredQuotes);
}

export async function initializeReportsPage() {
    const container = document.getElementById('staff-reports-content');
    if (!container) return;

    showSpinner(true, 'Initializing Reports...');
    try {
        const q = query(collection(db, `artifacts/${state.appId}/public/data/quotations`));
        const querySnapshot = await getDocs(q);
        state.allQuotesDataCache = querySnapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));

        populateMonthFilter(state.allQuotesDataCache);
        populateSectionFilter();

        const now = new Date();
        const currentMonthValue = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const monthFilterSelect = document.getElementById('month-filter');

        if (monthFilterSelect && Array.from(monthFilterSelect.options).some(opt => opt.value === currentMonthValue)) {
            monthFilterSelect.value = currentMonthValue;
            loadReports({ year: now.getFullYear(), month: now.getMonth() + 1 }, 'all');
        } else {
            if (monthFilterSelect) monthFilterSelect.value = 'all';
            loadReports(null, 'all');
        }
    } catch (error) {
        reportError('admin-dashboard:initializeReportsPage', error);
        const reportsContent = document.getElementById('reports-content');
        if (reportsContent) reportsContent.innerHTML = '<p class="text-red-500">Could not initialize report data.</p>';
    } finally {
        showSpinner(false);
    }
}

// ============================================================================
// SERVICES MANAGEMENT PAGE
// ============================================================================
export function loadServicesManagementPage() {
    const container = document.getElementById('staff-manage-services-content');
    if (!container) return;

    if (!state.calibrationData || Object.keys(state.calibrationData).length === 0) {
        container.innerHTML = '<p class="p-4 text-gray-500">No services data loaded. Please refresh the page.</p>';
        return;
    }

    let html = '<div class="p-4 space-y-4">';
    for (const [calibType, sampleTypes] of Object.entries(state.calibrationData)) {
        html += `<div class="border rounded-lg overflow-hidden">
            <div class="bg-blue-50 px-4 py-3 font-bold text-blue-800">${calibType}</div>
            <div class="divide-y">`;
        for (const [sampleType, samples] of Object.entries(sampleTypes || {})) {
            html += `<div class="px-4 py-2"><p class="font-semibold text-gray-700 text-sm">${sampleType}</p>`;
            for (const [sampleName, services] of Object.entries(samples || {})) {
                const minFee = Math.min(...services.map(s => s.fee || 0));
                html += `<div class="ml-4 py-1 text-sm flex justify-between">
                    <span class="text-gray-600">${sampleName}</span>
                    <span class="font-mono text-green-700">₱${minFee.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
                </div>`;
            }
            html += `</div>`;
        }
        html += '</div></div>';
    }
    html += '</div>';
    container.innerHTML = html;
}

// ============================================================================
// BACKUP PAGE
// ============================================================================
export async function backupQuotesToPDF() {
    const startInput = document.getElementById('backup-start-date');
    const endInput = document.getElementById('backup-end-date');
    if (!startInput?.value || !endInput?.value) {
        showAlert('Please select both a start and end date.', 'Info');
        return;
    }

    const startDate = new Date(startInput.value);
    const endDate = new Date(endInput.value);
    endDate.setHours(23, 59, 59, 999);

    if (startDate > endDate) {
        showAlert('Start date must be before end date.', 'Info');
        return;
    }

    if (!state.allQuotesDataCache) {
        showSpinner(true, 'Loading quotations...');
        try {
            const q = query(collection(db, `artifacts/${state.appId}/public/data/quotations`));
            const snap = await getDocs(q);
            state.allQuotesDataCache = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        } catch (e) {
            reportError('admin-dashboard:backupQuotesToPDF', e);
            showAlert('Could not load quotations.', 'Error');
            showSpinner(false);
            return;
        }
        showSpinner(false);
    }

    const filtered = state.allQuotesDataCache.filter(q => {
        const created = q.createdAt ? (q.createdAt.toDate ? q.createdAt.toDate() : new Date(q.createdAt)) : null;
        return created && created >= startDate && created <= endDate;
    });

    if (filtered.length === 0) {
        showAlert('No quotations found in the selected date range.', 'Info');
        return;
    }

    if (!window.jspdf) {
        showAlert('PDF library not loaded. Please refresh the page.', 'Error');
        return;
    }

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

    const PAGE_W = 297, PAGE_H = 210, MARGIN = 10, ROW_H = 8, HEADER_H = 9;
    const cols = [
        { label: '#',          width: 8  },
        { label: 'Quote ID',   width: 40 },
        { label: 'Customer',   width: 60 },
        { label: 'Company',    width: 55 },
        { label: 'Status',     width: 25 },
        { label: 'Items',      width: 15 },
        { label: 'Total (PHP)',width: 32 },
        { label: 'Date',       width: 30 },
    ];
    const tableW = cols.reduce((s, c) => s + c.width, 0);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13);
    pdf.text(`NMLPhil Quotation Backup  —  ${startInput.value}  to  ${endInput.value}`, MARGIN, MARGIN + 6);
    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`Generated: ${new Date().toLocaleString('en-PH')}   |   Records: ${filtered.length}`, MARGIN, MARGIN + 12);

    let y = MARGIN + 18;

    const drawHeader = () => {
        pdf.setFillColor(30, 64, 175);
        pdf.rect(MARGIN, y, tableW, HEADER_H, 'F');
        pdf.setTextColor(255, 255, 255);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.5);
        let x = MARGIN;
        cols.forEach(c => { pdf.text(c.label, x + 1.5, y + HEADER_H - 2.5); x += c.width; });
        y += HEADER_H;
        pdf.setTextColor(0, 0, 0);
    };

    drawHeader();

    filtered
        .slice()
        .sort((a, b) => {
            const ta = a.createdAt ? (a.createdAt.toDate ? a.createdAt.toDate() : new Date(a.createdAt)) : 0;
            const tb = b.createdAt ? (b.createdAt.toDate ? b.createdAt.toDate() : new Date(b.createdAt)) : 0;
            return ta - tb;
        })
        .forEach((quote, i) => {
            if (y + ROW_H > PAGE_H - MARGIN) {
                pdf.addPage();
                y = MARGIN;
                drawHeader();
            }

            const created = quote.createdAt ? (quote.createdAt.toDate ? quote.createdAt.toDate() : new Date(quote.createdAt)) : null;
            const rowData = [
                String(i + 1),
                (quote.id || '—').substring(0, 20),
                (quote.customerName || '—').substring(0, 30),
                (quote.companyName || '—').substring(0, 28),
                quote.status || '—',
                String((quote.equipment || []).length),
                (quote.totalPrice || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 }),
                created ? created.toLocaleDateString('en-PH') : '—',
            ];

            if (i % 2 === 0) {
                pdf.setFillColor(248, 250, 252);
                pdf.rect(MARGIN, y, tableW, ROW_H, 'F');
            }

            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(7.5);
            let x = MARGIN;
            rowData.forEach((cell, ci) => {
                pdf.text(String(cell), x + 1.5, y + ROW_H - 2.5);
                x += cols[ci].width;
            });

            pdf.setDrawColor(220, 220, 220);
            pdf.line(MARGIN, y + ROW_H, MARGIN + tableW, y + ROW_H);
            y += ROW_H;
        });

    pdf.save(`NMLPhil_Backup_${startInput.value}_to_${endInput.value}.pdf`);
}

// ============================================================================
// FEEDBACK PAGE
// ============================================================================
export async function loadFeedbackPage() {
    const container = document.getElementById('staff-feedback-content');
    if (!container) return;

    container.innerHTML = `
        <div class="p-6">
            <div class="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div>
                    <h3 class="text-lg font-bold text-gray-800">User Feedback</h3>
                    <p class="text-sm text-gray-500">All feedback submitted through the app.</p>
                </div>
                <div class="flex flex-wrap gap-2 items-center">
                    <label class="text-xs font-medium text-gray-600">From:</label>
                    <input type="date" id="feedback-filter-from" class="border border-gray-300 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-400">
                    <label class="text-xs font-medium text-gray-600">To:</label>
                    <input type="date" id="feedback-filter-to" class="border border-gray-300 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-400">
                    <select id="feedback-filter-category" class="border border-gray-300 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-400">
                        <option value="">All Categories</option>
                        <option value="general">General</option>
                        <option value="bug">Bug / Issue</option>
                        <option value="feature">Feature Suggestion</option>
                        <option value="ui">Design / UI</option>
                        <option value="performance">Performance</option>
                        <option value="other">Other</option>
                    </select>
                    <button onclick="window._applyFeedbackFilter()" class="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-3 py-1.5 rounded-lg transition-colors">Filter</button>
                    <button onclick="window._exportFeedbackCSV()" class="border border-gray-300 hover:bg-gray-50 text-gray-700 text-sm font-semibold px-3 py-1.5 rounded-lg transition-colors">Export CSV</button>
                </div>
            </div>
            <div id="feedback-table-wrapper" class="overflow-x-auto rounded-lg border border-gray-200">
                <p class="p-8 text-center text-gray-400">Loading feedback...</p>
            </div>
        </div>`;

    // Default date range: last 30 days
    const today = new Date();
    const monthAgo = new Date(today);
    monthAgo.setDate(monthAgo.getDate() - 30);
    const toInput = document.getElementById('feedback-filter-to');
    const fromInput = document.getElementById('feedback-filter-from');
    if (toInput) toInput.value = today.toISOString().split('T')[0];
    if (fromInput) fromInput.value = monthAgo.toISOString().split('T')[0];

    window._feedbackData = [];

    window._renderFeedbackTable = function(data) {
        const wrapper = document.getElementById('feedback-table-wrapper');
        if (!wrapper) return;
        if (!data || data.length === 0) {
            wrapper.innerHTML = '<p class="p-8 text-center text-gray-400">No feedback entries found for the selected filters.</p>';
            return;
        }
        const categoryLabels = { general: 'General', bug: '🐛 Bug', feature: '💡 Feature', ui: '🎨 Design', performance: '⚡ Performance', other: 'Other' };
        const stars = n => n ? '⭐'.repeat(n) + '☆'.repeat(5 - n) : '—';
        wrapper.innerHTML = `
            <table class="min-w-full divide-y divide-gray-200 text-sm">
                <thead class="bg-gray-50">
                    <tr>
                        <th class="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Date</th>
                        <th class="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Category</th>
                        <th class="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Rating</th>
                        <th class="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Message</th>
                        <th class="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Submitted By</th>
                    </tr>
                </thead>
                <tbody class="bg-white divide-y divide-gray-100">
                    ${data.map(row => {
                        const dateStr = row.submitted_at ? new Date(row.submitted_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
                        const submitter = row.is_anonymous ? '<span class="text-gray-400 italic">Anonymous</span>' : (row.submitter_name || row.submitter_email || '<span class="text-gray-400 italic">Unknown</span>');
                        const catLabel = categoryLabels[row.category] || row.category || '—';
                        return `<tr class="hover:bg-gray-50">
                            <td class="px-4 py-3 whitespace-nowrap text-gray-500">${dateStr}</td>
                            <td class="px-4 py-3"><span class="px-2 py-1 rounded-full text-xs font-semibold bg-indigo-100 text-indigo-700">${catLabel}</span></td>
                            <td class="px-4 py-3 whitespace-nowrap text-yellow-500">${stars(row.rating)}</td>
                            <td class="px-4 py-3 max-w-sm">${row.message || ''}</td>
                            <td class="px-4 py-3 text-gray-600">${submitter}</td>
                        </tr>`;
                    }).join('')}
                </tbody>
            </table>`;
    };

    window._applyFeedbackFilter = async function() {
        const from = document.getElementById('feedback-filter-from')?.value;
        const to = document.getElementById('feedback-filter-to')?.value;
        const cat = document.getElementById('feedback-filter-category')?.value;
        const wrapper = document.getElementById('feedback-table-wrapper');
        if (wrapper) wrapper.innerHTML = '<p class="p-8 text-center text-gray-400">Loading feedback entries...</p>';

        try {
            let req = supabase.from('feedback').select('*').order('submitted_at', { ascending: false }).limit(200);

            if (from) req = req.gte('submitted_at', `${from}T00:00:00`);
            if (to) req = req.lte('submitted_at', `${to}T23:59:59`);
            if (cat) req = req.eq('category', cat);

            const { data, error } = await req;

            if (error) {
                if (error.code === 'PGRST205' || error.message?.includes('schema cache') || error.status === 404) {
                    if (wrapper) {
                        wrapper.innerHTML = `
                            <div class="p-6 bg-yellow-50 border border-yellow-200 rounded-lg text-left">
                                <h4 class="font-bold text-yellow-800 text-base mb-2">⚠️ Feedback Table Not Found in Supabase</h4>
                                <p class="text-sm text-yellow-700 mb-3">The database table <code>public.feedback</code> has not been created in your Supabase project yet.</p>
                                <p class="text-sm font-semibold text-yellow-800 mb-1">How to fix this:</p>
                                <ol class="list-decimal list-inside text-xs text-yellow-800 space-y-1 mb-3">
                                    <li>Open your <strong>Supabase Dashboard</strong> (supabase.com)</li>
                                    <li>Go to <strong>SQL Editor</strong></li>
                                    <li>Copy & paste the <code>feedback</code> table SQL from <code>supabase-schema.sql</code> and click <strong>Run</strong>.</li>
                                </ol>
                            </div>`;
                    }
                    return;
                }
                throw error;
            }

            window._feedbackData = data || [];
            window._renderFeedbackTable(window._feedbackData);
        } catch (err) {
            reportError('admin-dashboard:_applyFeedbackFilter', err);
            if (wrapper) wrapper.innerHTML = `<p class="p-8 text-center text-red-500">Failed to load feedback: ${err.message || 'Unknown error'}</p>`;
        }
    };

    window._exportFeedbackCSV = function() {
        const data = window._feedbackData || [];
        if (data.length === 0) { alert('No data to export.'); return; }
        const headers = ['Date', 'Category', 'Rating', 'Message', 'Anonymous', 'Submitter Email', 'Submitter Name'];
        const rows = data.map(r => [
            r.submitted_at ? new Date(r.submitted_at).toLocaleString() : '',
            r.category || '',
            r.rating || '',
            `"${(r.message || '').replace(/"/g, '""')}"`,
            r.is_anonymous ? 'Yes' : 'No',
            r.is_anonymous ? '' : (r.submitter_email || ''),
            r.is_anonymous ? '' : (r.submitter_name || '')
        ].join(','));
        const csv = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\r\n');
        const link = document.createElement('a');
        link.setAttribute('href', encodeURI(csv));
        link.setAttribute('download', `nml_feedback_${new Date().toISOString().split('T')[0]}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    // Auto-load
    window._applyFeedbackFilter();
}

// ============================================================================
// ACTIVITY LOG PAGE — terminal UI with pagination and CSV export
// ============================================================================
export async function loadAdminActivityLog() {
    const container = document.getElementById('staff-activity-log-content');
    if (!container) return;

    const LOG_PAGE_SIZE = 50;
    let logCurrentPage = 1;
    let allEvents = [];
    let filteredEvents = [];

    container.innerHTML = `
        <div class="mb-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
                <h2 class="text-2xl font-bold text-gray-800">Activity Log</h2>
                <p class="text-sm text-gray-500 mt-0.5">Staff logins and quote events — live terminal view.</p>
            </div>
            <div class="flex flex-wrap gap-2 items-center">
                <select id="activity-log-filter" class="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-green-500">
                    <option value="all">All Events</option>
                    <option value="login">Logins Only</option>
                    <option value="quote">Quote Changes Only</option>
                </select>
                <button id="activity-log-export-btn" class="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded bg-gray-800 text-green-400 hover:bg-gray-700 font-mono border border-gray-600 transition-colors">
                    <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
                    Export CSV
                </button>
            </div>
        </div>
        <div class="rounded-xl overflow-hidden shadow-2xl border border-gray-700">
            <div class="bg-gray-800 flex items-center gap-2 px-4 py-2.5">
                <span class="h-3 w-3 rounded-full bg-red-500"></span>
                <span class="h-3 w-3 rounded-full bg-yellow-400"></span>
                <span class="h-3 w-3 rounded-full bg-green-500"></span>
                <span class="ml-3 text-gray-400 text-xs font-mono select-none">nml-system-log — bash</span>
                <span id="activity-log-count" class="ml-auto text-xs font-mono text-gray-500"></span>
            </div>
            <div id="activity-log-body" class="bg-gray-950 min-h-[420px] max-h-[560px] overflow-y-auto p-4 font-mono text-xs leading-relaxed">
                <span class="text-green-500">$ </span><span class="text-gray-300">Initializing log stream</span><span class="text-green-400 animate-pulse">_</span>
            </div>
        </div>
        <div class="mt-2 flex items-center justify-between bg-gray-900 rounded-b-lg px-4 py-2.5 border border-gray-700">
            <span id="activity-log-page-info" class="text-xs font-mono text-gray-400"></span>
            <div class="flex gap-2">
                <button id="activity-log-prev" class="px-3 py-1 text-xs font-mono rounded bg-gray-800 text-green-400 border border-gray-600 hover:bg-gray-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors">&#9664; Prev</button>
                <button id="activity-log-next" class="px-3 py-1 text-xs font-mono rounded bg-gray-800 text-green-400 border border-gray-600 hover:bg-gray-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors">Next &#9654;</button>
            </div>
        </div>`;

    const renderPage = () => {
        const body = document.getElementById('activity-log-body');
        const pageInfo = document.getElementById('activity-log-page-info');
        const prevBtn = document.getElementById('activity-log-prev');
        const nextBtn = document.getElementById('activity-log-next');
        const countEl = document.getElementById('activity-log-count');
        if (!body) return;

        const totalPages = Math.max(1, Math.ceil(filteredEvents.length / LOG_PAGE_SIZE));
        if (logCurrentPage > totalPages) logCurrentPage = totalPages;
        if (logCurrentPage < 1) logCurrentPage = 1;

        const start = (logCurrentPage - 1) * LOG_PAGE_SIZE;
        const end = start + LOG_PAGE_SIZE;
        const pageEvents = filteredEvents.slice(start, end);

        if (pageInfo) pageInfo.textContent = `Page ${logCurrentPage} / ${totalPages}  —  ${filteredEvents.length > 0 ? start + 1 : 0}–${Math.min(end, filteredEvents.length)} of ${filteredEvents.length} events`;
        if (prevBtn) prevBtn.disabled = logCurrentPage <= 1;
        if (nextBtn) nextBtn.disabled = logCurrentPage >= totalPages;
        if (countEl) countEl.textContent = `${filteredEvents.length} events`;

        if (pageEvents.length === 0) {
            body.innerHTML = `<span class="text-green-500">$ </span><span class="text-gray-500">no events matching filter.</span>`;
            return;
        }

        const promptLine = `<div class="mb-1 text-green-500 select-none">$ tail -f /var/log/nml/activity.log</div>`;
        body.innerHTML = promptLine + pageEvents.map(ev => {
            const ts = ev.timestamp
                ? ev.timestamp.toLocaleString('en-PH', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
                : '----/--/-- --:--:--';
            const typeLabel = ev.type === 'login' ? 'LOGIN' : ev.type === 'audit' ? 'AUDIT' : 'QUOTE';
            const typeColor = ev.type === 'login' ? 'text-green-400' : ev.type === 'audit' ? 'text-cyan-400' : 'text-amber-400';
            const quoteRef = ev.quoteId && /^[a-zA-Z0-9-]+$/.test(ev.quoteId)
                ? ` <span class="text-blue-400 hover:underline cursor-pointer" onclick="router.navigate('/quote/${ev.quoteId}')">#${ev.quoteId}</span>`
                : '';
            return `<div class="flex flex-wrap gap-x-2 hover:bg-white/5 py-0.5 px-1 rounded">
                <span class="text-gray-500 select-none shrink-0">[${ts}]</span>
                <span class="${typeColor} font-bold w-[46px] shrink-0">${typeLabel}</span>
                <span class="text-cyan-300 shrink-0">${escapeHtml(ev.actor)}</span>
                <span class="text-gray-300">&quot;${escapeHtml(ev.action)}&quot;</span>${quoteRef}
            </div>`;
        }).join('');
    };

    const applyFilter = () => {
        const val = document.getElementById('activity-log-filter')?.value || 'all';
        filteredEvents = val === 'login' ? allEvents.filter(e => e.type === 'login')
            : val === 'quote' ? allEvents.filter(e => e.type !== 'login')
            : [...allEvents];
        logCurrentPage = 1;
        renderPage();
    };

    const exportCSV = () => {
        const rows = [['Timestamp', 'Type', 'Actor', 'Action', 'Quote ID']];
        filteredEvents.forEach(ev => rows.push([
            ev.timestamp ? ev.timestamp.toISOString() : '',
            ev.type,
            ev.actor,
            ev.action,
            ev.quoteId || ''
        ]));
        const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `nml-activity-log-${new Date().toISOString().split('T')[0]}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    document.getElementById('activity-log-filter')?.addEventListener('change', applyFilter);
    document.getElementById('activity-log-export-btn')?.addEventListener('click', exportCSV);
    document.getElementById('activity-log-prev')?.addEventListener('click', () => { logCurrentPage--; renderPage(); });
    document.getElementById('activity-log-next')?.addEventListener('click', () => { logCurrentPage++; renderPage(); });

    try {
        const { data: loginRows, error: loginErr } = await supabase
            .from('admin_activity_log')
            .select('*')
            .order('timestamp', { ascending: false })
            .limit(500);

        if (!loginErr && loginRows) {
            loginRows.forEach(row => allEvents.push({
                timestamp: new Date(row.timestamp),
                actor: row.staff_email,
                action: row.action_type === 'login' ? 'Logged in to staff portal' : (row.details || row.action_type),
                quoteId: row.target_id || null,
                type: row.action_type === 'login' ? 'login' : 'quote'
            }));
        }

        const { data: auditRows } = await supabase.from('quotation_audit')
            .select('*').order('changed_at', { ascending: false }).limit(500);
        (auditRows || []).forEach(row => allEvents.push({
            timestamp: new Date(row.changed_at), actor: row.actor_email,
            action: describeQuotationAudit(row), quoteId: row.quote_id, type: 'audit'
        }));

        const quotesSource = (state.dashboardQuotes && state.dashboardQuotes.length > 0)
            ? state.dashboardQuotes
            : await (async () => {
                const snap = await getDocs(query(collection(db, `artifacts/${state.appId}/public/data/quotations`)));
                return snap.docs.map(d => ({ id: d.id, data: d.data() }));
            })();

        quotesSource.forEach(q => {
            (q.data.logs || []).forEach(log => {
                const ts = log.timestamp
                    ? (log.timestamp.toDate ? log.timestamp.toDate() : new Date(log.timestamp))
                    : null;
                allEvents.push({
                    timestamp: ts,
                    actor: log.user || 'System',
                    action: log.action || 'Update',
                    quoteId: q.id,
                    type: 'quote'
                });
            });
        });

        allEvents.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        filteredEvents = [...allEvents];
        renderPage();
    } catch (err) {
        reportError('admin-dashboard:activityLog', err);
        const body = document.getElementById('activity-log-body');
        if (body) body.innerHTML = `<span class="text-red-400">$ error: ${escapeHtml(err.message || 'Unknown error')}</span>`;
    }
}

export function initAdminDashboardGlobals() {
    window.loadAdminInsights = loadAdminInsights;
    window.loadAdminDashboard = loadAdminDashboard;
    window.loadNotOfferedItemsPage = loadNotOfferedItemsPage;
    window.filterAndRenderQuotes = filterAndRenderQuotes;
    window.initializeReportsPage = initializeReportsPage;
    window.loadServicesManagementPage = loadServicesManagementPage;
    window.backupQuotesToPDF = backupQuotesToPDF;
    window.loadFeedbackPage = loadFeedbackPage;
    window.loadAdminActivityLog = loadAdminActivityLog;
    window.loadReports = loadReports;
    window.exportReportsToCSV = exportReportsToCSV;

    const deleteDialog = document.getElementById('delete-quote-dialog');
    const deleteInput = document.getElementById('delete-quote-confirmation');
    const deleteButton = document.getElementById('delete-quote-submit');
    document.getElementById('quote-table-body')?.addEventListener('click', event => {
        const button = event.target.closest('[data-delete-quote-id]');
        if (!button || !state.isAdmin) return;
        deleteDialog.dataset.quoteId = button.dataset.deleteQuoteId;
        document.getElementById('delete-quote-number').textContent = button.dataset.deleteQuoteId;
        deleteInput.value = '';
        deleteButton.disabled = true;
        document.getElementById('delete-quote-error').classList.add('hidden');
        deleteDialog.showModal();
        deleteInput.focus();
    });
    deleteInput?.addEventListener('input', () => {
        deleteButton.disabled = deleteInput.value !== deleteDialog.dataset.quoteId;
        document.getElementById('delete-quote-error').classList.add('hidden');
    });
    document.getElementById('delete-quote-cancel')?.addEventListener('click', () => deleteDialog.close());
    document.getElementById('delete-quote-form')?.addEventListener('submit', async event => {
        event.preventDefault();
        const quoteId = deleteDialog.dataset.quoteId;
        if (!state.isAdmin || !quoteId || deleteInput.value !== quoteId) {
            document.getElementById('delete-quote-error').classList.remove('hidden');
            return;
        }
        deleteButton.disabled = true;
        showSpinner(true, 'Deleting request...');
        try {
            const { data, error } = await supabase.from('quotations').delete().eq('id', quoteId).select('id');
            if (error) throw error;
            if (data?.length !== 1) throw new Error('Request was not deleted. Check admin permissions.');
            deleteDialog.close();
            state.dashboardQuotes = (state.dashboardQuotes || []).filter(quote => quote.id !== quoteId);
            filterAndRenderQuotes();
            let logError;
            try {
                ({ error: logError } = await supabase.from('admin_activity_log').insert({
                    staff_email: state.currentUser?.email || 'Admin', action_type: 'quote_delete',
                    target_id: quoteId, details: 'Request permanently deleted'
                }));
            } catch (error) {
                reportError('admin-dashboard:deleteQuote (activity log)', error);
                logError = error;
            }
            showAlert(logError ? 'Request deleted, but the activity log could not be saved.' : 'Request deleted permanently.', logError ? 'Warning' : 'Deleted');
        } catch (error) {
            reportError('admin-dashboard:deleteQuote', error);
            showAlert(`Could not delete request: ${error.message}`, 'Delete Failed');
            deleteButton.disabled = deleteInput.value !== quoteId;
        } finally {
            showSpinner(false);
        }
    });

    // Wire dashboard event listeners
    const searchBar = document.getElementById('search-bar');
    if (searchBar) {
        searchBar.value = '';
        setTimeout(() => { searchBar.value = ''; }, 300);
    }
    const dashboardLabFilter = document.getElementById('dashboard-lab-filter');
    const dashboardAssignedMe = document.getElementById('dashboard-assigned-me');
    const dashboardDateFilter = document.getElementById('dashboard-date-filter');
    const dashboardPerPage = document.getElementById('dashboard-per-page');
    const prevPageBtn = document.getElementById('prev-page-btn');
    const nextPageBtn = document.getElementById('next-page-btn');
    const monthFilter = document.getElementById('month-filter');
    const sectionFilter = document.getElementById('section-filter');
    const exportCsvBtn = document.getElementById('export-csv-btn');

    if (searchBar) searchBar.addEventListener('input', () => filterAndRenderQuotes());
    if (dashboardLabFilter) dashboardLabFilter.addEventListener('change', () => filterAndRenderQuotes());
    if (dashboardAssignedMe) dashboardAssignedMe.addEventListener('change', () => filterAndRenderQuotes());
    if (dashboardDateFilter) dashboardDateFilter.addEventListener('change', () => filterAndRenderQuotes());
    if (dashboardPerPage) dashboardPerPage.addEventListener('change', () => {
        state.dashboardItemsPerPage = parseInt(dashboardPerPage.value);
        state.dashboardCurrentPage = 1;
        filterAndRenderQuotes();
    });
    if (prevPageBtn) prevPageBtn.addEventListener('click', () => {
        if (state.dashboardCurrentPage > 1) { state.dashboardCurrentPage--; filterAndRenderQuotes(); }
    });
    if (nextPageBtn) nextPageBtn.addEventListener('click', () => {
        state.dashboardCurrentPage++;
        filterAndRenderQuotes();
    });

    const handleFilterChange = () => {
        const monthValue = monthFilter ? monthFilter.value : 'all';
        const sectionValue = sectionFilter ? sectionFilter.value : 'all';
        let monthFilterVal = null;
        if (monthValue !== 'all') {
            const [year, month] = monthValue.split('-').map(Number);
            monthFilterVal = { year, month };
        }
        if (window.loadReports) window.loadReports(monthFilterVal, sectionValue);
    };

    if (monthFilter) monthFilter.addEventListener('change', handleFilterChange);
    if (sectionFilter) sectionFilter.addEventListener('change', handleFilterChange);
    if (exportCsvBtn) exportCsvBtn.addEventListener('click', () => {
        if (window.exportReportsToCSV && state.allQuotesDataCache) {
            window.exportReportsToCSV(state.allQuotesDataCache);
        }
    });
}
