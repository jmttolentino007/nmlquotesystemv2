// --- DATABASE UTILITIES MODULE ---
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { reportError } from './error-log.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// We keep the auth object to maintain compatibility with existing code
export const auth = { currentUser: null, _listeners: [] };

export const db = {};

// Helper to map complex paths to Supabase tables
export function getTableName(path) {
    if (path.includes('quotations')) return 'quotations';
    if (path.includes('counter')) return 'daily_counters';
    if (path.includes('staff') || path === 'config') return 'staff_config';
    if (path.includes('calibrationServices')) return 'calibration_services';
    return path.split('/').pop();
}

function getPrimaryKey(table) {
    return table === 'daily_counters' ? 'date' : 'id';
}

function withPrimaryKey(table, id, data = {}) {
    const pk = getPrimaryKey(table);
    if (table === 'daily_counters') {
        return { [pk]: id, id: id, ...data };
    }
    return { [pk]: id, ...data };
}

// Helper: wraps ISO timestamp strings in objects with a .toDate() method
// so existing Firebase-style code like quote.createdAt.toDate() still works.
export function wrapTimestamps(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(wrapTimestamps);
    const result = {};
    for (const key of Object.keys(obj)) {
        const val = obj[key];
        if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.test(val)) {
            // It's an ISO datetime string — wrap it
            result[key] = { _isoString: val, toDate: () => new Date(val), toString: () => val };
        } else if (val && typeof val === 'object' && !Array.isArray(val)) {
            result[key] = wrapTimestamps(val);
        } else {
            result[key] = val;
        }
    }
    return result;
}

// Helper: unwraps wrapped timestamp objects back to raw ISO strings for DB writes
export function unwrapTimestamps(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(unwrapTimestamps);
    if (obj instanceof Date) return obj.toISOString();
    if (obj._isoString && typeof obj._isoString === 'string') return obj._isoString;
    const result = {};
    for (const key of Object.keys(obj)) {
        const val = obj[key];
        if (val && typeof val === 'object') {
            if (val._isoString && typeof val._isoString === 'string') {
                result[key] = val._isoString;
            } else if (Array.isArray(val)) {
                result[key] = val.map(unwrapTimestamps);
            } else {
                result[key] = unwrapTimestamps(val);
            }
        } else {
            result[key] = val;
        }
    }
    return result;
}

export function doc(dbObj, path, id) {
    if (arguments.length === 3) return { path, id, isDoc: true };
    const parts = path.split('/');
    return { path: parts.slice(0, -1).join('/'), id: parts[parts.length - 1], isDoc: true };
}

export function collection(dbObj, path) {
    return { path, isCollection: true };
}

// Accepts optional options param (e.g. { merge: true }) for Firestore compat
export async function setDoc(docRef, data, options) {
    const table = getTableName(docRef.path);
    const pk = getPrimaryKey(table);
    const cleanData = unwrapTimestamps(data);
    // When merge is true, fetch existing first then merge (like Firestore's set with merge)
    if (options && options.merge) {
        const { data } = await supabase.from(table).select('*').eq(pk, docRef.id).limit(1);
        const existing = data && data.length > 0 ? data[0] : null;
        const merged = existing ? { ...existing, ...cleanData } : cleanData;
        const { error } = await supabase.from(table).upsert(withPrimaryKey(table, docRef.id, merged));
        if (error) throw error;
    } else {
        const { error } = await supabase.from(table).upsert(withPrimaryKey(table, docRef.id, cleanData));
        if (error) throw error;
    }
}

// Inserts a new row and fails (error code 23505) if the id already exists,
// unlike setDoc, which would overwrite it.
export async function createDoc(docRef, data) {
    const table = getTableName(docRef.path);
    const { error } = await supabase.from(table).insert(withPrimaryKey(table, docRef.id, unwrapTimestamps(data)));
    if (error) throw error;
}

export async function addDoc(colRef, data) {
    const table = getTableName(colRef.path);
    const id = Date.now().toString(); // Fallback ID if not provided
    const { error } = await supabase.from(table).insert({ id, ...data });
    if (error) throw error;
    return { id };
}

export async function getDoc(docRef) {
    const table = getTableName(docRef.path);
    const pk = getPrimaryKey(table);
    const { data, error } = await supabase.from(table).select('*').eq(pk, docRef.id).limit(1);
    if (error) reportError(`db:getDoc ${table}`, error);
    const row = data && data.length > 0 ? data[0] : null;
    const wrapped = row ? wrapTimestamps(row) : null;
    return {
        exists: () => !!wrapped,
        data: () => wrapped,
        id: docRef.id
    };
}

export async function updateDoc(docRef, updates) {
    const table = getTableName(docRef.path);
    const pk = getPrimaryKey(table);
    const { data, error: fetchErr } = await supabase.from(table).select('*').eq(pk, docRef.id).limit(1);
    if (fetchErr && fetchErr.code !== 'PGRST116') throw fetchErr;

    const current = data && data.length > 0 ? data[0] : null;
    const obj = current || {};
    for (const key in updates) {
        const parts = key.split('.');
        let currLevel = obj;
        for (let i = 0; i < parts.length - 1; i++) {
            if (!currLevel[parts[i]]) currLevel[parts[i]] = {};
            currLevel = currLevel[parts[i]];
        }
        if (updates[key] && updates[key]._isDelete) {
            delete currLevel[parts[parts.length - 1]];
        } else if (updates[key] && updates[key]._isArrayUnion) {
            if (!Array.isArray(currLevel[parts[parts.length - 1]])) {
                currLevel[parts[parts.length - 1]] = [];
            }
            currLevel[parts[parts.length - 1]].push(updates[key].val);
        } else {
            currLevel[parts[parts.length - 1]] = updates[key];
        }
    }

    const payload = unwrapTimestamps(obj);
    const { data: retData, error } = await supabase.from(table).update(payload).eq(pk, docRef.id).select();
    if (error) throw error;
    if (!retData || retData.length === 0) {
        throw new Error(`updateDoc: 0 rows updated in "${table}" for id="${docRef.id}". Check Supabase RLS policies.`);
    }
}

export function query(colRef, ...constraints) {
    return { colRef, constraints };
}

export function where(field, op, value) {
    return { field, op, value, isWhere: true };
}

export async function getDocs(q) {
    let table = getTableName(q.isCollection ? q.path : q.colRef.path);
    let supaQuery = supabase.from(table).select('*');

    if (q.constraints) {
        q.constraints.forEach(c => {
            if (c.isWhere) {
                if (c.op === '==') supaQuery = supaQuery.eq(c.field, c.value);
                if (c.op === '!=') supaQuery = supaQuery.neq(c.field, c.value);
                if (c.op === '>') supaQuery = supaQuery.gt(c.field, c.value);
                if (c.op === '<') supaQuery = supaQuery.lt(c.field, c.value);
            }
        });
    }

    const { data, error } = await supaQuery;
    if (error) throw error;

    const docs = (data || []).map(row => {
        const wrapped = wrapTimestamps(row);
        return {
            id: row.id ?? row.date,
            data: () => wrapped
        };
    });

    return {
        empty: !data || data.length === 0,
        docs,
        forEach: (callback) => docs.forEach(callback)
    };
}

export function onSnapshot(ref, callback) {
    // Cache the last serialised snapshot so we can skip re-renders when nothing changed.
    let lastSnapshot = null;

    const fetchAndCall = async () => {
        try {
            let result;
            if (ref.isDoc) {
                result = await getDoc(ref);
            } else {
                result = await getDocs(ref.constraints ? ref : { colRef: ref, constraints: [] });
            }

            // Fingerprint the new data to detect real changes
            const newSnapshot = JSON.stringify(
                result.exists ? result.data() : (result.docs || []).map(d => d.data())
            );

            // Only invoke the callback when something actually changed
            if (newSnapshot !== lastSnapshot) {
                lastSnapshot = newSnapshot;
                callback(result);
            }
        } catch (err) {
            reportError('db:onSnapshot poll', err);
        }
    };

    // Call immediately (first load always triggers callback)
    fetchAndCall();

    // Then poll every 5 seconds, but skip re-render when data is unchanged
    const interval = setInterval(fetchAndCall, 5000);
    return () => clearInterval(interval);
}

// Cache for runTransaction to prevent re-reading stale data
const _transactionCache = {};

export function runTransaction(dbObj, callback) {
    // Clear cache for fresh transaction
    Object.keys(_transactionCache).forEach(k => delete _transactionCache[k]);

    const transaction = {
        get: async (ref) => {
            if (_transactionCache[ref.id]) return _transactionCache[ref.id];
            const result = await getDoc(ref);
            _transactionCache[ref.id] = result;
            return result;
        },
        update: async (ref, data) => {
            const table = getTableName(ref.path);
            const pk = getPrimaryKey(table);

            // Resolve arrayUnion fields using the cached snapshot so we append correctly
            const cached = _transactionCache[ref.id];
            const currentData = cached?.data() || {};
            const resolved = {};
            for (const key of Object.keys(data)) {
                const val = data[key];
                if (val && val._isArrayUnion) {
                    const existing = Array.isArray(currentData[key]) ? currentData[key] : [];
                    resolved[key] = [...existing, unwrapTimestamps(val.val)];
                } else {
                    resolved[key] = val;
                }
            }

            const payload = unwrapTimestamps(resolved);
            const { data: retData, error } = await supabase.from(table).update(payload).eq(pk, ref.id).select();
            if (error) throw error;
            if (!retData || retData.length === 0) {
                throw new Error(`Update failed: 0 rows affected. RLS may be blocking the UPDATE for id='${ref.id}'`);
            }

            // Update cache with resolved data for subsequent reads in the same transaction
            _transactionCache[ref.id] = {
                exists: () => true,
                data: () => resolved,
                id: ref.id
            };
        },
        set: (ref, data, options) => setDoc(ref, data, options)
    };
    return callback(transaction);
}

export function serverTimestamp() {
    return new Date().toISOString();
}

export function arrayUnion(val) {
    return { _isArrayUnion: true, val };
}

export function deleteField() {
    return { _isDelete: true };
}
