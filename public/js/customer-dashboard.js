// --- CUSTOMER DASHBOARD MODULE ---
import { state } from './state.js';
import { isItemReady } from './quote-readiness.js';

function validityBadge(quote) {
    if (quote.status !== 'Completed' || !quote.validUntil) return '';
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const expired = quote.validUntil < today;
    const date = new Date(`${quote.validUntil}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
    return `<span class="block mt-1 text-xs ${expired ? 'text-red-700 font-semibold' : 'text-gray-600'}">${expired ? 'Expired' : 'Valid until'} ${date}</span>`;
}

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
import { query, collection, db, where, getDocs } from './db.js';
import { reportError } from './error-log.js';

// Safely converts a Supabase/Firebase timestamp or raw ISO string to a JS Date.
function toDateSafe(val) {
    if (!val) return null;
    if (typeof val.toDate === 'function') return val.toDate();
    if (val instanceof Date) return val;
    if (typeof val === 'string') return new Date(val);
    return null;
}

export async function loadCustomerQuotes() {
    if (!state.currentUser) return;
    const container = document.getElementById('customer-quotes-list');
    const wrapper = document.getElementById('customer-quotes-container');
    if (!container || !wrapper) return;

    container.innerHTML = '<div class="p-8 text-center text-gray-500">Loading your quotes...</div>';
    wrapper.classList.remove('hidden');

    const q = query(
        collection(db, `artifacts/${state.appId}/public/data/quotations`),
        where("creatorId", "==", state.currentUser.uid)
    );

    try {
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) {
            container.innerHTML = '<div class="p-8 text-center text-gray-500">You haven\'t requested any quotes yet.</div>';
            return;
        }

        let html = `
            <table class="min-w-full text-sm text-left">
                <thead class="bg-gray-50 text-gray-600 font-medium border-b">
                    <tr>
                        <th class="py-3 px-4">Date</th>
                        <th class="py-3 px-4">Transaction ID</th>
                        <th class="py-3 px-4">Progress</th>
                        <th class="py-3 px-4">Status</th>
                        <th class="py-3 px-4 text-right">Action</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-gray-100">
        `;

        const quotes = querySnapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
        quotes.sort((a, b) => (toDateSafe(b.createdAt) || 0) - (toDateSafe(a.createdAt) || 0));

        const statusColors = {
            'Completed': 'bg-green-100 text-green-800',
            'Canceled': 'bg-red-100 text-red-800',
            'New Request': 'bg-blue-100 text-blue-800',
            'default': 'bg-yellow-100 text-yellow-800'
        };

        quotes.forEach(quote => {
            const statusClass = statusColors[quote.status] || statusColors['default'];
            const equipmentList = quote.equipment || [];
            const itemCount = equipmentList.length;
            const readyCount = equipmentList.filter(isItemReady).length;

            let itemMsgBadge = '';
            const allItemMsgs = Object.values(quote.itemMessages || {}).flat();
            if (allItemMsgs.length > 0) {
                const lastSeenItem = parseInt(localStorage.getItem(`lastSeenItemMsg_${quote.id}`), 10) || 0;
                const hasNew = allItemMsgs.some(m => {
                    const ts = m.timestamp?.toDate?.()?.getTime?.() || (m.timestamp ? new Date(m.timestamp).getTime() : 0);
                    return m.sender !== 'Customer' && ts > lastSeenItem;
                });
                if (hasNew) {
                    itemMsgBadge = `<span class="ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-orange-100 text-orange-700" title="New item chat message from staff">
                        <svg class="w-2.5 h-2.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M18 10c0 3.866-3.582 7-8 7a8.841 8.841 0 01-4.083-.98L2 17l1.338-3.123C2.493 12.767 2 11.434 2 10c0-3.866 3.582-7 8-7s8 3.134 8 7zM7 9H5v2h2V9zm8 0h-2v2h2V9zM9 9h2v2H9V9z" clip-rule="evenodd"/></svg>
                        Item
                    </span>`;
                }
            }

            html += `
                <tr class="hover:bg-gray-50 transition-colors">
                    <td class="py-3 px-4">${toDateSafe(quote.createdAt)?.toLocaleDateString() ?? 'N/A'}</td>
                    <td class="py-3 px-4 font-mono text-gray-600"><span class="inline-flex items-center gap-1">${quote.id}${itemMsgBadge}</span></td>
                    <td class="py-3 px-4">${progressCircle(readyCount, itemCount, quote.status)}</td>
                    <td class="py-3 px-4"><span class="px-2 py-1 rounded-full text-xs font-semibold ${statusClass}">${quote.status}</span>${validityBadge(quote)}</td>
                    <td class="py-3 px-4 text-right">
                        <button onclick="router.navigate('/quote/${quote.id}')" class="text-blue-600 hover:text-blue-800 font-medium">View Details</button>
                        ${quote.status === 'Completed' ? `<button onclick="window.startQuoteRevision('${quote.id}')" class="ml-3 text-green-700 hover:text-green-800 font-medium">Request Revision</button>` : ''}
                    </td>
                </tr>
            `;
        });

        html += `</tbody></table>`;
        container.innerHTML = html;

    } catch (error) {
        reportError('customer-dashboard:loadCustomerQuotes', error);
        container.innerHTML = '<div class="p-8 text-center text-red-500">Failed to load quotes. Please try refreshing the page.</div>';
    }
}

export async function loadCustomerDashboard() {
    if (!state.currentUser) return;
    const container = document.getElementById('customer-dashboard-list');
    if (!container) return;

    container.innerHTML = '<div class="p-8 text-center text-gray-500">Loading your quotes...</div>';

    const q = query(
        collection(db, `artifacts/${state.appId}/public/data/quotations`),
        where("creatorId", "==", state.currentUser.uid)
    );

    try {
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) {
            container.innerHTML = '<div class="p-8 text-center text-gray-500">You haven\'t requested any quotes yet.</div>';
            return;
        }

        let html = `
            <table class="min-w-full text-sm text-left">
                <thead class="bg-gray-50 text-gray-600 font-medium border-b">
                    <tr>
                        <th class="py-3 px-4">Date</th>
                        <th class="py-3 px-4">Transaction ID</th>
                        <th class="py-3 px-4">Progress</th>
                        <th class="py-3 px-4">Status</th>
                        <th class="py-3 px-4 text-right">Action</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-gray-100">
        `;

        const quotes = querySnapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
        quotes.sort((a, b) => (toDateSafe(b.createdAt) || 0) - (toDateSafe(a.createdAt) || 0));

        const statusColors = {
            'Completed': 'bg-green-100 text-green-800',
            'Canceled': 'bg-red-100 text-red-800',
            'New Request': 'bg-blue-100 text-blue-800',
            'default': 'bg-yellow-100 text-yellow-800'
        };

        quotes.forEach(quote => {
            const statusClass = statusColors[quote.status] || statusColors['default'];
            const equipmentList = quote.equipment || [];
            const itemCount = equipmentList.length;
            const readyCount = equipmentList.filter(isItemReady).length;

            let itemMsgBadge = '';
            const allItemMsgs = Object.values(quote.itemMessages || {}).flat();
            if (allItemMsgs.length > 0) {
                const lastSeenItem = parseInt(localStorage.getItem(`lastSeenItemMsg_${quote.id}`), 10) || 0;
                const hasNew = allItemMsgs.some(m => {
                    const ts = m.timestamp?.toDate?.()?.getTime?.() || (m.timestamp ? new Date(m.timestamp).getTime() : 0);
                    return m.sender !== 'Customer' && ts > lastSeenItem;
                });
                if (hasNew) {
                    itemMsgBadge = `<span class="ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-orange-100 text-orange-700" title="New item chat message from staff">
                        <svg class="w-2.5 h-2.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M18 10c0 3.866-3.582 7-8 7a8.841 8.841 0 01-4.083-.98L2 17l1.338-3.123C2.493 12.767 2 11.434 2 10c0-3.866 3.582-7 8-7s8 3.134 8 7zM7 9H5v2h2V9zm8 0h-2v2h2V9zM9 9h2v2H9V9z" clip-rule="evenodd"/></svg>
                        Item
                    </span>`;
                }
            }

            html += `
                <tr class="hover:bg-gray-50 transition-colors">
                    <td class="py-3 px-4">${toDateSafe(quote.createdAt)?.toLocaleDateString() ?? 'N/A'}</td>
                    <td class="py-3 px-4 font-mono text-gray-600"><span class="inline-flex items-center gap-1">${quote.id}${itemMsgBadge}</span></td>
                    <td class="py-3 px-4">${progressCircle(readyCount, itemCount, quote.status)}</td>
                    <td class="py-3 px-4"><span class="px-2 py-1 rounded-full text-xs font-semibold ${statusClass}">${quote.status}</span>${validityBadge(quote)}</td>
                    <td class="py-3 px-4 text-right">
                        <button onclick="router.navigate('/quote/${quote.id}')" class="text-blue-600 hover:text-blue-800 font-medium">View Details</button>
                        ${quote.status === 'Completed' ? `<button onclick="window.startQuoteRevision('${quote.id}')" class="ml-3 text-green-700 hover:text-green-800 font-medium">Request Revision</button>` : ''}
                    </td>
                </tr>
            `;
        });

        html += `</tbody></table>`;
        container.innerHTML = html;

    } catch (error) {
        reportError('customer-dashboard:loadCustomerDashboard', error);
        container.innerHTML = '<div class="p-8 text-center text-red-500">Failed to load quotes. Please try refreshing the page.</div>';
    }
}

export function initCustomerGlobals() {
    window.loadCustomerQuotes = loadCustomerQuotes;
    window.loadCustomerDashboard = loadCustomerDashboard;
}
