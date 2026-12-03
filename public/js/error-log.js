// --- CLIENT ERROR REPORTING ---
// reportError() prints a caught error to the console and saves it to the
// Supabase table public.client_errors (see supabase-migrations/20261203_*.sql)
// so staff can see what failed for real users. It never throws.
import { supabase } from './db.js';

const MAX_SAVED_PER_PAGE = 25;
const seen = new Set();
let saved = 0;
let tableMissing = false;

const clip = (value, max) => (value == null ? null : String(value).slice(0, max));

export function reportError(context, error) {
    try {
        const message = error?.message || (typeof error === 'string' ? error : JSON.stringify(error)) || 'Unknown error';
        const code = error?.code || error?.status || null;
        // Polling loops can hit the same failure every few seconds: report each one once per page load.
        const key = `${context}|${code}|${message}`;
        if (seen.has(key)) return;
        seen.add(key);

        console.error(`[${context}]`, error);

        if (tableMissing || saved >= MAX_SAVED_PER_PAGE) return;
        saved++;
        const details = [error?.details, error?.hint].filter(Boolean).join(' | ');
        supabase.from('client_errors').insert({
            context: clip(context, 200),
            message: clip(details ? `${message} (${details})` : message, 2000),
            code: clip(code, 100),
            stack: clip(error?.stack, 4000),
            page: clip(location.pathname + location.hash, 500),
            user_agent: clip(navigator.userAgent, 500)
        }).then(({ error: insertError }) => {
            // Table not created yet (migration not run): stop trying this page load.
            if (insertError && ['42P01', 'PGRST205'].includes(insertError.code)) tableMissing = true;
        }, () => {});
    } catch {
        // Reporting must never break the page.
    }
}

// Errors nothing caught.
window.addEventListener('error', (event) => {
    // Ignore failed <img>/<script> loads (no error object) such as blocked trackers.
    if (event.error) reportError('window.onerror', event.error);
});
window.addEventListener('unhandledrejection', (event) => {
    reportError('unhandledrejection', event.reason);
});
