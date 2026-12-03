// --- QUOTATION STATUS STYLES ---
// The one place status colors are defined, so tables, badges and charts agree.
// Each status has its own hue and symbol (readable without color too).
// "Quote Ready" is the only solid badge: it is waiting for the archiver,
// so it must not be mistaken for the pale blue "New Request".
// Tailwind is compiled: after changing classes here, run `npm run build:css`.
import { escapeHtml } from './ui-helpers.js';

export const STATUS_STYLES = {
    'New Request':           { badge: 'bg-blue-100 text-blue-800 border-blue-300',       dot: 'bg-blue-500',   hex: '#3b82f6', icon: '●' },
    'Pending Customer Info': { badge: 'bg-orange-100 text-orange-800 border-orange-300', dot: 'bg-orange-400', hex: '#fb923c', icon: '?' },
    'Pending Pricing':       { badge: 'bg-yellow-100 text-yellow-800 border-yellow-300', dot: 'bg-yellow-400', hex: '#facc15', icon: '₱' },
    'Quote Ready':           { badge: 'bg-purple-700 text-white border-purple-700',      dot: 'bg-purple-700', hex: '#7e22ce', icon: '★' },
    'Completed':             { badge: 'bg-green-100 text-green-800 border-green-300',    dot: 'bg-green-500',  hex: '#22c55e', icon: '✓' },
    'Canceled':              { badge: 'bg-red-100 text-red-800 border-red-300',          dot: 'bg-red-400',    hex: '#f87171', icon: '✕' },
};
const FALLBACK = { badge: 'bg-gray-100 text-gray-800 border-gray-300', dot: 'bg-gray-400', hex: '#9ca3af', icon: '•' };

export const statusStyle = status => STATUS_STYLES[status] || FALLBACK;

// size: 'sm' for tables and lists, 'lg' for the quote details header.
export function statusBadge(status, size = 'sm') {
    const style = statusStyle(status);
    const sizing = size === 'lg' ? 'px-4 py-2 text-sm gap-2' : 'px-2 py-0.5 text-xs gap-1';
    return `<span class="inline-flex items-center whitespace-nowrap rounded-full border font-semibold ${sizing} ${style.badge}">`
        + `<span aria-hidden="true">${style.icon}</span>${escapeHtml(status || 'Unknown')}</span>`;
}
