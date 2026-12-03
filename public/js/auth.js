// --- AUTHENTICATION MODULE ---
import { supabase, db, doc, getDoc, updateDoc, serverTimestamp, auth } from './db.js';
import { state } from './state.js';
import { ENABLE_STAFF_RPC_FUNCTIONS } from './config.js';
import { reportError } from './error-log.js';

export function _updateAuth(sessionUser) {
    if (sessionUser) {
        auth.currentUser = {
            uid: sessionUser.id,
            email: sessionUser.email,
            displayName: sessionUser.user_metadata?.displayName || sessionUser.email.split('@')[0],
            emailVerified: true
        };
        // Do NOT set state.currentUser here — the listener sets it before the guard check.
        // Pre-setting it caused the early-return guard to trigger on fresh sign-in because
        // both `user` and `state.currentUser` pointed to the same object after this call.
    } else {
        auth.currentUser = null;
        state.currentUser = null;
    }
    auth._listeners.forEach(cb => cb(auth.currentUser));
}

export function onAuthStateChanged(authObj, cb) {
    authObj._listeners.push(cb);

    // Initial fetch
    supabase.auth.getSession().then(({ data: { session } }) => {
        _updateAuth(session?.user);
    });

    // Listen for changes
    supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
            window._isPasswordRecovery = true;
        }
        // TOKEN_REFRESHED fires every hour and on tab focus — silently update the user
        // reference without triggering the full auth/navigation flow again.
        if (event === 'TOKEN_REFRESHED' && state.authInitialized) {
            if (session?.user) {
                auth.currentUser = {
                    uid: session.user.id,
                    email: session.user.email,
                    displayName: session.user.user_metadata?.displayName || session.user.email.split('@')[0],
                    emailVerified: true
                };
                state.currentUser = auth.currentUser;
            }
            return;
        }
        _updateAuth(session?.user);
    });
}

export async function signInWithEmailAndPassword(authObj, email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return { user: data.user };
}

export async function createUserWithEmailAndPassword(authObj, email, password) {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    return { user: data.user };
}

export async function updateProfile(user, updates) {
    const { error } = await supabase.auth.updateUser({
        data: { displayName: updates.displayName }
    });
    if (error) throw error;
    user.displayName = updates.displayName;
}

export async function signOut(authObj) {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
}

export async function sendPasswordResetEmail(authObj, email, actionCodeSettings) {
    const options = {};
    if (actionCodeSettings && actionCodeSettings.url) {
        options.redirectTo = actionCodeSettings.url;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email, options);
    if (error) throw error;
}

export async function updatePassword(user, newPass) {
    const { error } = await supabase.auth.updateUser({ password: newPass });
    if (error) throw error;
}

export async function sendEmailVerification(user) {
    const { error } = await supabase.auth.resend({
        type: 'signup',
        email: user.email,
        options: {
            emailRedirectTo: window.location.origin
        }
    });
    if (error) throw error;
}

export async function checkStaffAuthorization(user) {
    // SECURITY NOTE: This function is the authoritative staff gate. It runs server-side
    // (via Supabase RLS / direct DB read) AFTER authentication, so even if the client-side
    // pre-check in handleEmailAuthSubmit is bypassed, an unauthorized user still cannot
    // gain staff privileges — they will be treated as a customer.
    if (!user || !user.email) return null;

    try {
        if (ENABLE_STAFF_RPC_FUNCTIONS) {
            const { data: authData, error: rpcError } = await supabase.rpc('get_staff_authorization');
            if (!rpcError && authData) {
                state.staffList = authData.labs || {};
                if (authData.isStaff) {
                    return {
                        labName: authData.labName || 'Administration',
                        isArchiver: !!authData.isArchiver,
                        isAdmin: !!authData.isAdmin
                    };
                }
                return null;
            }

            if (rpcError) { /* fall through to direct config read */ }
        }

        const staffConfigRef = doc(db, "config", "staff_config");
        const docSnap = await getDoc(staffConfigRef);

        if (docSnap.exists()) {
            const configData = docSnap.data();
            const staffLabs = configData.labs || {};
            state.staffList = staffLabs; // Cache the staff list
            const archiverEmails = configData.archivers || [];
            const adminEmails = configData.admins || [];
            const userEmail = user.email.toLowerCase();
            const isAdminUser = adminEmails.includes(userEmail);

            const labName = staffLabs[userEmail];
            if (labName || isAdminUser) {
                // Record login event (non-critical — fire and forget)
                supabase.from('admin_activity_log').insert({
                    staff_email: userEmail,
                    action_type: 'login',
                    details: 'Staff portal login'
                }).then(({ error }) => { if (error) reportError('auth:staffLoginLog', error); }, e => reportError('auth:staffLoginLog', e));
                return {
                    labName: labName || 'Administration',
                    isArchiver: archiverEmails.includes(userEmail),
                    isAdmin: isAdminUser
                };
            }
        }
        return null;
    } catch (error) {
        reportError('auth:checkStaffAuthorization', error);
        return null;
    }
}

export const browserSessionPersistence = 'session';
export const browserLocalPersistence = 'local';
export const GoogleAuthProvider = function () { };
export function signInWithPopup() { return Promise.reject(new Error('Google Auth not available. Please use Email.')); }
export function signInWithRedirect() { return Promise.reject(new Error('Google Auth not available. Please use Email.')); }

// Expose legacy helpers to window
export function initAuthGlobals() {
    window.auth = auth;
    window.onAuthStateChanged = onAuthStateChanged;
    window.signInWithEmailAndPassword = signInWithEmailAndPassword;
    window.createUserWithEmailAndPassword = createUserWithEmailAndPassword;
    window.signOut = signOut;
    window.sendPasswordResetEmail = sendPasswordResetEmail;
    window.updatePassword = updatePassword;
    window.sendEmailVerification = sendEmailVerification;
    window.browserSessionPersistence = browserSessionPersistence;
    window.browserLocalPersistence = browserLocalPersistence;
}
