// =============================================================================
// app.js — APPLICATION ENTRY POINT
// This file is intentionally thin. All business logic lives in the modules below.
// =============================================================================

import { rawData } from "../initial-services-data.js";
import { ENABLE_STAFF_RPC_FUNCTIONS, SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

// Expose config to non-module scripts (e.g. inline feedback form)
window._nmlConfig = { SUPABASE_URL, SUPABASE_ANON_KEY };

// --- MODULE IMPORTS ---
import { state, initGlobalState } from './state.js';
import { supabase, auth, doc, db, getDoc, updateDoc, serverTimestamp } from './db.js';
import { initAuthGlobals, onAuthStateChanged, checkStaffAuthorization, signOut, sendPasswordResetEmail, signInWithEmailAndPassword, createUserWithEmailAndPassword, updatePassword, sendEmailVerification, browserLocalPersistence, browserSessionPersistence } from './auth.js';
import { router, initRouterGlobals } from './router.js';
import { showAlert, showConfirm, showSpinner, parseServiceData, compressImage, initUiGlobals } from './ui-helpers.js';
import { initChatbotGlobals } from './chatbot.js';
import { initDriveGlobals, uploadFileToDrive } from './drive.js';
import { initQuoteFormListeners, initQuoteFormGlobals } from './quote-form.js';
import { initAdminDashboardGlobals } from './admin-dashboard.js';
import { initCustomerGlobals, loadCustomerQuotes } from './customer-dashboard.js';
import { initStaffManagementGlobals } from './staff-management.js';
import { initPrintingGlobals } from './printing.js';
import { initBrochureGlobals } from './services-brochure.js';
import { initQuoteDetailsGlobals } from './quote-details.js';
import { isItemReady } from './quote-readiness.js';

import { initEquipmentGlobals } from './equipment.js';
import { initServicesCRUDGlobals } from './services-crud.js';
import { reportError } from './error-log.js';

// =============================================================================
// 1. CALIBRATION DATA LOADER (Supabase-backed with fallback)
// =============================================================================
let calibrationDataPromise = null;

async function loadCalibrationData() {
    // Try loading from Supabase first (allows CRUD)
    try {
        const { data, error } = await supabase
            .from('calibration_services')
            .select('*')
            .order('id');

        if (error) { /* handled by fallback below */ }

        if (!error && data && data.length > 0) {
            // Parse Supabase records into the same nested structure
            const parsed = {};
            data.forEach(row => {
                const calibType = row.calib_type || 'General';
                const sampleType = row.sample_type || 'General';
                const sampleName = row.sample_name || 'Unknown';
                
                if (!parsed[calibType]) parsed[calibType] = {};
                if (!parsed[calibType][sampleType]) parsed[calibType][sampleType] = {};
                if (!parsed[calibType][sampleType][sampleName]) parsed[calibType][sampleType][sampleName] = [];
                
                parsed[calibType][sampleType][sampleName].push({
                    range: row.range || '',
                    method: row.method || '',
                    fee: row.fee || 0,
                    id: row.id // keep DB id for editing
                });
            });
            state.calibrationData = parsed;
            return state.calibrationData;
        }
    } catch (e) { reportError('app:loadServices (using local fallback)', e); }
    
    state.calibrationData = parseServiceData(rawData);
    return state.calibrationData;
}

function ensureCalibrationDataIsLoaded() {
    if (!calibrationDataPromise) {
        calibrationDataPromise = loadCalibrationData();
    }
    return calibrationDataPromise;
}

window.clearCalibrationDataCache = () => {
    calibrationDataPromise = null;
};

async function loadPricesForAI() {
    try {
        await ensureCalibrationDataIsLoaded();
    } catch (e) {
        reportError('app:loadPricesForAI', e);
    }

    if (!state.calibrationData || Object.keys(state.calibrationData).length === 0) {
        state.aiPriceKnowledge = "Please log in for specific pricing.";
        return;
    }

    let priceList = "Here is a summary of available services and their fees (in PHP):\n";
    const servicePrices = new Map();

    for (const calibType in state.calibrationData) {
        for (const sampleType in state.calibrationData[calibType]) {
            for (const sampleName in state.calibrationData[calibType][sampleType]) {
                const services = state.calibrationData[calibType][sampleType][sampleName];
                if (services && services.length > 0) {
                    const minFee = Math.min(...services.map(s => s.fee).filter(f => !isNaN(f)));
                    if (!servicePrices.has(sampleName) && isFinite(minFee)) {
                        servicePrices.set(sampleName, minFee);
                    }
                }
            }
        }
    }

    const sortedServices = Array.from(servicePrices.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    sortedServices.forEach(([name, price]) => {
        priceList += `- ${name}: Starts from Php ${price}\n`;
    });

    state.aiPriceKnowledge = priceList;
}

// =============================================================================
// 2. NAVIGATION UI UPDATER
// =============================================================================
function updateNavUI() {
    const clientPortalBtn = document.getElementById('client-portal-btn');
    const staffInfo = document.getElementById('staff-info');
    const customerInfo = document.getElementById('customer-info');
    const staffNameEl = document.getElementById('staff-name');
    const customerWelcomeNameEl = document.getElementById('customer-welcome-name');
    const sidebarManageGroup = document.getElementById('sidebar-manage-group');
    const footerVersionInfo = document.getElementById('footer-version-info');
    const mobileMenuBtn = document.getElementById('mobile-menu-btn');
    const mobileNavMenu = document.getElementById('mobile-nav-menu');

    staffInfo?.classList.add('hidden');
    customerInfo?.classList.add('hidden');
    footerVersionInfo?.classList.add('hidden');
    clientPortalBtn?.classList.remove('hidden');
    mobileMenuBtn?.classList.remove('hidden');

    const displayName = state.currentUser
        ? (state.currentUser.displayName || state.currentUser.email?.split('@')[0] || '')
        : '';

    if (state.isStaffUser && state.currentUser) {
        staffInfo?.classList.remove('hidden');
        staffInfo?.classList.add('flex');
        if (staffNameEl) staffNameEl.textContent = displayName;
        const staffNameMobile = document.getElementById('staff-name-mobile');
        if (staffNameMobile) staffNameMobile.textContent = displayName;
        sidebarManageGroup?.classList.toggle('hidden', !state.isAdmin);
        footerVersionInfo?.classList.remove('hidden');
        clientPortalBtn?.classList.add('hidden');
        mobileMenuBtn?.classList.add('hidden');
        mobileNavMenu?.classList.add('hidden');
    } else if (state.isCustomerUser && state.currentUser) {
        customerInfo?.classList.remove('hidden');
        customerInfo?.classList.add('flex');
        if (customerWelcomeNameEl) customerWelcomeNameEl.textContent = displayName;
        const customerNameMobile = document.getElementById('customer-welcome-name-mobile');
        if (customerNameMobile) customerNameMobile.textContent = displayName;
        const switchToStaffBtn = document.getElementById('switch-to-staff-btn');
        const switchToStaffDivider = document.getElementById('switch-to-staff-divider');
        if (switchToStaffBtn) switchToStaffBtn.classList.toggle('hidden', !state.isStaffCapable);
        if (switchToStaffDivider) switchToStaffDivider.classList.toggle('hidden', !state.isStaffCapable);
        clientPortalBtn?.classList.add('hidden');
        mobileMenuBtn?.classList.add('hidden');
        mobileNavMenu?.classList.add('hidden');
    }
}

// =============================================================================
// 3. LOGIN FLOW FINISHER
// =============================================================================
function finishLoginFlow() {
    updateNavUI();
    const redirectPath = sessionStorage.getItem('postLoginRedirect');
    if (redirectPath && !state.isStaffUser) {
        sessionStorage.removeItem('postLoginRedirect');
        router.navigate(redirectPath.replace('#', ''));
        router.handleLocation();
    } else if (state.isStaffUser) {
        sessionStorage.removeItem('postLoginRedirect');
        const currentHash = window.location.hash.replace('#', '');
        if (!currentHash || currentHash === '/' || currentHash === '' || currentHash === '/portal' || currentHash === '/admin-login') {
            router.navigate('/admin');
            if (state.authInitialized) router.handleLocation();
        } else {
            router.handleLocation();
        }
    } else {
        const currentHash = window.location.hash;
        if (!currentHash || currentHash === '#/' || currentHash === '#/portal' || currentHash === '') {
            router.navigate('/customer-dashboard');
            if (state.authInitialized) router.handleLocation();
        } else {
            router.handleLocation();
        }
    }
}

// =============================================================================
// 4. AUTH MODAL HANDLERS
// =============================================================================
window.openEmailAuthModal = (intent) => {
    sessionStorage.setItem('loginIntent', intent);
    const modal = document.getElementById('email-auth-modal');
    if (modal) {
        modal.classList.remove('hidden');
        document.getElementById('email-auth-form')?.reset();

        const tabRegister = document.getElementById('tab-register');
        const tabSignin   = document.getElementById('tab-signin');
        const isRegisterCheckbox = document.getElementById('auth-is-register');

        if (intent === 'staff') {
            if (tabRegister) tabRegister.style.display = 'none';
            if (isRegisterCheckbox) isRegisterCheckbox.checked = false;
        } else {
            if (tabRegister) tabRegister.style.display = 'block';
            // Always open in Sign In mode — reset checkbox and tab visuals to defaults
            if (isRegisterCheckbox) isRegisterCheckbox.checked = false;
            if (tabSignin)   tabSignin.className  = 'flex-1 py-2 text-sm rounded bg-white shadow text-blue-700 font-bold transition-all';
            if (tabRegister) tabRegister.className = 'flex-1 py-2 text-sm rounded text-gray-500 font-medium transition-all';
        }

        // Clear any leftover error from a previous session
        const errorMsg = document.getElementById('auth-error-message');
        if (errorMsg) { errorMsg.textContent = ''; errorMsg.classList.add('hidden'); }

        if (window.toggleAuthFields) window.toggleAuthFields();
        const emailInput = document.getElementById('auth-email');
        if (emailInput) emailInput.focus();
    }
};

window.handleForgotPassword = async () => {
    const email = document.getElementById('auth-email')?.value;
    if (!email) {
        alert("Please enter your email address in the field above to reset your password.");
        return;
    }
    if (confirm(`Send password reset email to ${email}?`)) {
        try {
            const actionCodeSettings = { url: window.location.origin, handleCodeInApp: false };
            await sendPasswordResetEmail(auth, email, actionCodeSettings);
            alert("Password reset email sent! Please check your inbox and spam/junk folder.");
            document.getElementById('email-auth-modal')?.classList.add('hidden');
        } catch (error) {
            reportError('app:handleForgotPassword', error);
            alert(error.message);
        }
    }
};

window.toggleAuthFields = () => {
    const isRegister = document.getElementById('auth-is-register')?.checked;
    const nameContainer = document.getElementById('auth-name-container');
    const nameInput = document.getElementById('auth-name');
    const termsContainer = document.getElementById('auth-terms-container');
    const termsInput = document.getElementById('auth-terms');
    const rememberContainer = document.getElementById('auth-remember-container');
    const forgotPwLink = document.getElementById('forgot-pw-link');
    const submitBtn = document.querySelector('#email-auth-form button[type="submit"]');

    if (nameContainer && nameInput) {
        if (isRegister) {
            nameContainer.classList.remove('hidden');
            nameInput.setAttribute('required', 'true');
            termsContainer?.classList.remove('hidden');
            termsInput?.setAttribute('required', 'true');
            rememberContainer?.classList.add('hidden');
            if (forgotPwLink) forgotPwLink.classList.add('hidden');
            if (submitBtn) submitBtn.textContent = 'Create NML Account';
        } else {
            nameContainer.classList.add('hidden');
            nameInput.removeAttribute('required');
            termsContainer?.classList.add('hidden');
            termsInput?.removeAttribute('required');
            rememberContainer?.classList.remove('hidden');
            if (forgotPwLink) forgotPwLink.classList.remove('hidden');
            if (submitBtn) submitBtn.textContent = 'Sign In to NML System';
        }
    }
};

window.handleEmailAuthSubmit = async (event) => {
    event.preventDefault();
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const name = document.getElementById('auth-name').value.trim();
    const isRegister = document.getElementById('auth-is-register').checked;
    const rememberMe = document.getElementById('auth-remember')?.checked;
    const modal = document.getElementById('email-auth-modal');
    const errorMsg = document.getElementById('auth-error-message');
    const intent = sessionStorage.getItem('loginIntent');

    errorMsg?.classList.add('hidden');
    showSpinner(true, 'Processing...');

    window.submitForcePasswordChange = async () => {
        const newPw     = document.getElementById('force-new-password')?.value || '';
        const confirmPw = document.getElementById('force-confirm-password')?.value || '';
        const errorDiv  = document.getElementById('force-pw-error');
        errorDiv?.classList.add('hidden');

        if (newPw.length < 8) {
            if (errorDiv) { errorDiv.textContent = 'Password must be at least 8 characters.'; errorDiv.classList.remove('hidden'); }
            return;
        }
        if (newPw !== confirmPw) {
            if (errorDiv) { errorDiv.textContent = 'Passwords do not match.'; errorDiv.classList.remove('hidden'); }
            return;
        }

        showSpinner(true, 'Updating password...');
        try {
            const { error: updateErr } = await supabase.auth.updateUser({ password: newPw });
            if (updateErr) throw updateErr;

            // Remove from pendingPasswordChange
            const staffEmail = window._forcePwChangeEmail;
            if (staffEmail) {
                const { data: cfgRows } = await supabase.from('staff_config')
                    .select('pendingPasswordChange').eq('id', 'staff_config').limit(1);
                const current  = cfgRows?.[0]?.pendingPasswordChange || [];
                const updated  = current.filter(e => e.toLowerCase() !== staffEmail.toLowerCase());
                await supabase.from('staff_config')
                    .update({ pendingPasswordChange: updated }).eq('id', 'staff_config');
                delete window._forcePwChangeEmail;
            }

            // Reset modal state and close
            document.getElementById('force-password-change-panel')?.classList.add('hidden');
            document.getElementById('force-new-password').value = '';
            document.getElementById('force-confirm-password').value = '';
            document.getElementById('email-auth-form')?.classList.remove('hidden');
            document.getElementById('auth-tabs-container')?.classList.remove('hidden');
            document.getElementById('auth-modal-close-btn')?.classList.remove('hidden');
            document.getElementById('email-auth-modal')?.classList.add('hidden');
            document.getElementById('email-auth-form')?.reset();

            showAlert('Password set successfully! Welcome to the NML System.', 'Password Updated');
        } catch (err) {
            reportError('app:submitForcePasswordChange', err);
            if (errorDiv) { errorDiv.textContent = err.message; errorDiv.classList.remove('hidden'); }
        } finally {
            showSpinner(false);
        }
    };

    const switchToSignIn = () => {
        const registerTab = document.getElementById('tab-register');
        const signinTab   = document.getElementById('tab-signin');
        const isRegisterCheckbox = document.getElementById('auth-is-register');
        if (signinTab)   signinTab.className   = 'flex-1 py-2 text-sm rounded bg-white shadow text-blue-700 font-bold transition-all';
        if (registerTab) registerTab.className  = 'flex-1 py-2 text-sm rounded text-gray-500 font-medium transition-all';
        if (isRegisterCheckbox) isRegisterCheckbox.checked = false;
        if (window.toggleAuthFields) window.toggleAuthFields();
        document.getElementById('auth-password').value = '';
        if (errorMsg) {
            errorMsg.textContent = 'This email is already registered. Sign in below, or use "Forgot Password" if you need to reset your password.';
            errorMsg.classList.remove('hidden');
        }
    };

    try {
        if (intent === 'staff') {
            // SECURITY NOTE: This client-side check is a UX convenience only — it prevents
            // unauthorized users from even attempting a sign-in request against Supabase.
            // The real security gate is checkStaffAuthorization() called in onAuthStateChanged
            // AFTER a successful sign-in. Even if someone bypasses this check via DevTools,
            // they will still be treated as a regular customer by the authorization flow.
            const { data: staffConfig } = await supabase.from('staff_config').select('*').limit(1);
            const staffData = staffConfig && staffConfig.length > 0 ? staffConfig[0] : null;
            const labs = staffData?.labs || {};
            const archivers = staffData?.archivers || [];
            const admins = staffData?.admins || [];
            
            const isAuthorizedStaff = Object.keys(labs).some(e => e.toLowerCase() === email.toLowerCase()) || 
                                      archivers.some(e => e.toLowerCase() === email.toLowerCase()) ||
                                      admins.some(e => e.toLowerCase() === email.toLowerCase());
            
            if (!isAuthorizedStaff) {
                throw new Error("This email is not authorized as Staff. Please ask an administrator to add you first.");
            }

            try {
                await signInWithEmailAndPassword(auth, email, password);
                modal?.classList.add('hidden');
                document.getElementById('email-auth-form')?.reset();
            } catch (err) {
                if (err.message.includes('Invalid login credentials')) {
                    // Try to register them automatically since they are authorized staff
                    const { data: regData, error: regError } = await supabase.auth.signUp({
                        email,
                        password,
                        options: { data: { displayName: 'Staff' } }
                    });
                    if (regError) {
                        if (regError.message.includes('User already registered')) {
                            throw new Error("Invalid password."); // Was just a wrong password
                        }
                        if (regError.status === 500 || (regError.message && regError.message.includes('500'))) {
                            throw new Error('Our email service is temporarily unavailable. Please try again in a few minutes.');
                        }
                        throw regError;
                    }
                    if (regData.user && !regData.session) {
                        showAlert("First time setup: A confirmation email has been sent to your inbox. Please verify your email before logging in.", "Verification Required");
                    } else {
                        modal?.classList.add('hidden');
                        document.getElementById('email-auth-form')?.reset();
                    }
                } else {
                    throw err;
                }
            }
        } else {
            if (isRegister) {
                try {
                    const { data, error } = await supabase.auth.signUp({
                        email,
                        password,
                        options: { data: { displayName: name || '' } }
                    });
                    if (error) throw error;
                    if (data.user && !data.session) {
                        // Supabase silently returns user+no-session with empty identities when the
                        // email already exists (anti-enumeration behavior — no error is thrown).
                        if (!data.user.identities || data.user.identities.length === 0) {
                            switchToSignIn();
                        } else {
                            modal?.classList.add('hidden');
                            document.getElementById('email-auth-form')?.reset();
                            showAlert("Registration successful! Please check your email to verify your account before logging in.", "Verification Required");
                        }
                    } else {
                        modal?.classList.add('hidden');
                        document.getElementById('email-auth-form')?.reset();
                    }
                } catch (regError) {
                    // Fallback: older Supabase versions throw "User already registered"
                    if (regError.message && regError.message.toLowerCase().includes('user already registered')) {
                        switchToSignIn();
                    } else if (regError.status === 500 || (regError.message && regError.message.includes('500'))) {
                        // Supabase 500 = email provider failure (SMTP/Resend misconfigured or rate-limited)
                        throw new Error('Our email service is temporarily unavailable. Please try again in a few minutes, or contact us at metrology@itdi.dost.gov.ph if the problem persists.');
                    } else {
                        throw regError;
                    }
                }
            } else {
                await signInWithEmailAndPassword(auth, email, password);
                modal?.classList.add('hidden');
                document.getElementById('email-auth-form')?.reset();
            }
        }
    } catch (error) {
        reportError('app:signInOrSignUp', error);
        if (errorMsg) {
            errorMsg.textContent = error.message.replace('Firebase: ', '');
            errorMsg.classList.remove('hidden');
        }
    } finally {
        showSpinner(false);
    }
};

window.resendVerificationEmail = async () => {
    if (!state.currentUser) return;
    showSpinner(true, 'Sending email...');
    try {
        await sendEmailVerification(state.currentUser);
        showAlert(`Verification email sent to ${state.currentUser.email}. Please check your inbox and spam folder.`, 'Email Sent');
    } catch (error) {
        reportError('app:resendVerificationEmail', error);
        if (error.code === 'auth/too-many-requests') {
            showAlert("Too many requests. Please wait a while before trying again.");
        } else {
            showAlert("Failed to send verification email. Please try again.");
        }
    } finally {
        showSpinner(false);
    }
};

window.handlePasswordChange = async (event) => {
    event.preventDefault();
    const newPass = document.getElementById('new-password')?.value;
    const confirmPass = document.getElementById('confirm-new-password')?.value;

    if (newPass !== confirmPass) {
        showAlert("Passwords do not match.", "Validation Error");
        return;
    }

    const hasUpperCase = /[A-Z]/.test(newPass);
    const hasNumber = /[0-9]/.test(newPass);
    const isLongEnough = newPass.length >= 8;

    if (!isLongEnough || !hasUpperCase || !hasNumber) {
        showAlert("Password must be at least 8 characters long and contain at least one uppercase letter and one number.", "Weak Password");
        return;
    }

    showSpinner(true, 'Updating password...');
    try {
        await updatePassword(state.currentUser, newPass);
        showAlert("Password updated successfully!", "Success");
        document.getElementById('change-password-form')?.reset();
    } catch (error) {
        reportError('app:handlePasswordChange', error);
        if (error.code === 'auth/requires-recent-login') {
            showAlert("For security, please sign out and sign back in before changing your password.", "Re-authentication Required");
        } else {
            showAlert("Failed to update password. Please try again.");
        }
    } finally {
        showSpinner(false);
    }
};

window.signOutUser = async () => {
    try {
        sessionStorage.removeItem('userRole');
        state.isStaffCapable = false;
        state.staffAuthDetails = null;
        await signOut(auth);
    } catch (error) {
        reportError('app:signOutUser', error);
    }
};

window.handleStaffPortalClick = () => {
    window.openEmailAuthModal('staff');
};

window.toggleUserMenu = (which) => {
    const menuId = which === 'staff' ? 'staff-user-menu' : 'customer-user-menu';
    const otherMenuId = which === 'staff' ? 'customer-user-menu' : 'staff-user-menu';
    document.getElementById(otherMenuId)?.classList.add('hidden');
    document.getElementById(menuId)?.classList.toggle('hidden');
};

window.closeUserMenu = () => {
    document.getElementById('staff-user-menu')?.classList.add('hidden');
    document.getElementById('customer-user-menu')?.classList.add('hidden');
};

window.chooseRole = (role) => {
    document.getElementById('role-choice-modal')?.classList.add('hidden');
    const authDetails = state.staffAuthDetails;
    if (role === 'staff') {
        state.isStaffUser = true;
        state.isCustomerUser = false;
        state.staffLabName = authDetails.labName;
        state.isArchiver = authDetails.isArchiver;
        state.isAdmin = authDetails.isAdmin;
        sessionStorage.setItem('userRole', 'staff');
    } else {
        state.isStaffUser = false;
        state.isCustomerUser = true;
        sessionStorage.setItem('userRole', 'client-staff');
        loadCustomerQuotes();
    }
    finishLoginFlow();
};

window.switchToStaffView = () => {
    const authDetails = state.staffAuthDetails;
    if (!authDetails) return;
    state.isStaffUser = true;
    state.isCustomerUser = false;
    state.staffLabName = authDetails.labName;
    state.isArchiver = authDetails.isArchiver;
    state.isAdmin = authDetails.isAdmin;
    sessionStorage.setItem('userRole', 'staff');
    updateNavUI();
    router.navigate('/admin');
};

// =============================================================================
// 5. PROFILE SETTINGS LOADER
// =============================================================================
function loadProfileSettings() {
    if (!state.currentUser) {
        router.navigate('/');
        return;
    }

    const verificationSection = document.getElementById('email-verification-section');
    if (verificationSection) {
        if (state.currentUser.emailVerified) {
            verificationSection.innerHTML = `
                <div class="bg-green-50 border-l-4 border-green-500 p-4 rounded-md flex items-center">
                    <svg class="h-6 w-6 text-green-500 mr-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" /></svg>
                    <div>
                        <p class="font-bold text-green-700">Email Verified</p>
                        <p class="text-sm text-green-600">Your email address (${state.currentUser.email}) is verified.</p>
                    </div>
                </div>`;
        } else {
            verificationSection.innerHTML = `
                <div class="bg-yellow-50 border-l-4 border-yellow-500 p-4 rounded-md">
                    <div class="flex items-start">
                        <svg class="h-6 w-6 text-yellow-500 mr-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                        <div>
                            <p class="font-bold text-yellow-700">Email Not Verified</p>
                            <p class="text-sm text-yellow-600 mb-3">Please verify your email address (${state.currentUser.email}).</p>
                            <button onclick="window.resendVerificationEmail()" class="bg-yellow-100 text-yellow-800 text-xs font-bold py-2 px-4 rounded border border-yellow-300 hover:bg-yellow-200 transition-colors">
                                Resend Verification Email
                            </button>
                        </div>
                    </div>
                </div>`;
        }
    }

    const form = document.getElementById('change-password-form');
    if (form) form.reset();
}
window.loadProfileSettings = loadProfileSettings;

// =============================================================================
// 6. INACTIVITY LOGOUT
// =============================================================================
let inactivityTimer;
const INACTIVITY_TIMEOUT = 5 * 60 * 1000; // 5 minutes

function logoutDueToInactivity() {
    if (state.currentUser) {
        window.signOutUser();
        showAlert("You have been automatically logged out due to inactivity.", "Session Timeout");
    }
}

function resetInactivityTimer() {
    clearTimeout(inactivityTimer);
    if (state.currentUser) {
        inactivityTimer = setTimeout(logoutDueToInactivity, INACTIVITY_TIMEOUT);
    }
}

// =============================================================================
// 7. IMAGE PREVIEW MODAL
// =============================================================================
let currentZoom = 1;
let currentTranslateX = 0;
let currentTranslateY = 0;
let isDragging = false;
let startX = 0;
let startY = 0;

function updateImageTransform() {
    const img = document.getElementById('preview-modal-image');
    if (img) {
        img.style.transform = `translate(${currentTranslateX}px, ${currentTranslateY}px) scale(${currentZoom})`;
        img.style.cursor = currentZoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default';
    }
}

window.adjustZoom = (delta) => {
    currentZoom = Math.min(5, Math.max(0.5, currentZoom + delta));
    updateImageTransform();
};

window.resetZoom = () => {
    currentZoom = 1;
    currentTranslateX = 0;
    currentTranslateY = 0;
    updateImageTransform();
};

window.openImagePreviewModal = (src) => {
    const modal = document.getElementById('image-preview-modal');
    const img = document.getElementById('preview-modal-image');
    if (modal && img) {
        img.src = src;
        modal.classList.remove('hidden');
        window.resetZoom();
    }
};

window.closeImagePreviewModal = () => {
    document.getElementById('image-preview-modal')?.classList.add('hidden');
};

window.downloadPreviewImage = async () => {
    const img = document.getElementById('preview-modal-image');
    if (!img || !img.src) return;
    try {
        const response = await fetch(img.src);
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = url;
        a.download = 'nml-image-preview.jpg';
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
    } catch (e) {
        window.open(img.src, '_blank');
    }
};

// =============================================================================
// 8. TAB SWITCHER
// =============================================================================
window.switchQuoteTab = (labName) => {
    window.currentActiveQuoteTab = labName;
    document.querySelectorAll('.quote-tab-btn').forEach(btn => {
        const btnLab = btn.dataset.lab;
        const colors = window.getLabColor ? window.getLabColor(btnLab) : {};
        if (btn.dataset.lab === labName) {
            btn.className = `quote-tab-btn whitespace-nowrap py-2 px-4 rounded-full font-bold text-sm focus:outline-none transition-all duration-200 shadow-md transform scale-105 ${colors.bg || ''} ${colors.text || ''} border-2 ${colors.border || ''}`;
        } else {
            btn.className = `quote-tab-btn whitespace-nowrap py-2 px-4 rounded-full font-medium text-sm focus:outline-none transition-all duration-200 bg-white text-gray-500 border border-gray-200 hover:bg-gray-50`;
        }
    });
    document.querySelectorAll('.quote-tab-content').forEach(content => {
        content.classList.toggle('hidden', content.dataset.lab !== labName);
    });
};

// =============================================================================
// 9. MODAL CLOSE LISTENERS (initialized after DOM ready)
// =============================================================================
function openGuideModal() {
    document.getElementById('instructions-modal')?.classList.remove('hidden');
    document.getElementById('guide-edge-tab')?.classList.add('hidden');
}

function minimizeGuideModal() {
    document.getElementById('instructions-modal')?.classList.add('hidden');
    document.getElementById('guide-edge-tab')?.classList.remove('hidden');
}

function minimizeAlertModal() {
    document.getElementById('custom-alert-modal')?.classList.add('hidden');
    document.getElementById('alert-edge-tab')?.classList.remove('hidden');
}

function restoreAlertModal() {
    document.getElementById('custom-alert-modal')?.classList.remove('hidden');
    document.getElementById('alert-edge-tab')?.classList.add('hidden');
}

function closeAlertModal() {
    document.getElementById('custom-alert-modal')?.classList.add('hidden');
    document.getElementById('alert-edge-tab')?.classList.add('hidden');
}

function initModalListeners() {
    // Close user dropdown menus when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('#staff-info .relative') && !e.target.closest('#customer-info .relative')) {
            window.closeUserMenu?.();
        }
    });

    // Find My Quote form
    const findQuoteForm = document.getElementById('find-quote-form');
    if (findQuoteForm) {
        findQuoteForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const quoteId = document.getElementById('find-quote-id')?.value.trim();
            if (!quoteId) return;
            if (!state.currentUser) {
                sessionStorage.setItem('postLoginRedirect', `/quote/${quoteId}`);
                window.openEmailAuthModal?.('customer');
                return;
            }
            router.navigate(`/quote/${quoteId}`);
        });
    }

    // Alert modal
    const alertCloseBtn = document.getElementById('custom-alert-close-btn');
    const alertMinimizeBtn = document.getElementById('custom-alert-minimize-btn');
    if (alertCloseBtn) {
        alertCloseBtn.addEventListener('click', closeAlertModal);
    }
    if (alertMinimizeBtn) {
        alertMinimizeBtn.addEventListener('click', minimizeAlertModal);
    }

    // Terms modal
    const termsModal = document.getElementById('terms-modal');
    const termsCloseBtn = document.getElementById('terms-close-btn');
    const termsOkBtn = document.getElementById('terms-ok-btn');
    const closeTerms = () => termsModal?.classList.add('hidden');
    if (termsCloseBtn) termsCloseBtn.addEventListener('click', closeTerms);
    if (termsOkBtn) termsOkBtn.addEventListener('click', closeTerms);

    // Instructions modal
    const instructionsModal = document.getElementById('instructions-modal');
    const instructionsCloseBtn = document.getElementById('instructions-close-btn');
    if (instructionsCloseBtn) {
        instructionsCloseBtn.addEventListener('click', minimizeGuideModal);
    }
    if (instructionsModal?.classList.contains('hidden')) {
        document.getElementById('guide-edge-tab')?.classList.remove('hidden');
    }

    // Edit item modal
    const editItemModal = document.getElementById('edit-item-modal');
    const cancelEditItemBtn = document.getElementById('cancel-edit-item-btn');
    if (cancelEditItemBtn) {
        cancelEditItemBtn.addEventListener('click', () => editItemModal?.classList.add('hidden'));
    }
    const editItemForm = document.getElementById('edit-item-form');
    if (editItemForm) {
        editItemForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const quoteId = document.getElementById('edit-quote-id').value;
            const itemId = document.getElementById('edit-item-id').value;
            if (!quoteId || !itemId) return;
            showSpinner(true, 'Saving...');
            try {
                const docRef = doc(db, `artifacts/${state.appId}/public/data/quotations`, quoteId);
                const docSnap = await getDoc(docRef);
                if (!docSnap.exists()) throw new Error('Quote not found.');
                const data = docSnap.data();
                if (['Completed', 'Canceled'].includes(data.status)) throw new Error('This quotation can no longer be edited.');
                if (!state.isStaffUser && data.creatorId !== state.currentUser?.uid) throw new Error('You cannot edit this quotation.');
                const selectedItem = (data.equipment || []).find(item => item.id === itemId);
                if (!selectedItem) throw new Error('Equipment item not found.');
                if (!state.isStaffUser && isItemReady(selectedItem)) throw new Error('This item is already marked ready.');

                const files = [...(document.getElementById('edit-item-images')?.files || [])];
                if (files.length > 3) throw new Error('Attach no more than 3 images.');
                if (files.some(file => !file.type.startsWith('image/'))) throw new Error('Please attach image files only.');
                const uploadedUrls = [];
                for (const file of files) {
                    const compressed = await compressImage(file);
                    const renamed = new File([compressed], `${window.uuid.v4()}.jpg`, { type: compressed.type });
                    uploadedUrls.push(await uploadFileToDrive(renamed, `quote_attachments/${quoteId}`));
                }
                const equipment = (data.equipment || []).map(item => {
                    if (item.id !== itemId) return item;
                    return {
                        ...item,
                        name: document.getElementById('edit-item-name').value,
                        make: document.getElementById('edit-item-make').value,
                        model: document.getElementById('edit-item-model').value,
                        sn: document.getElementById('edit-item-serialNumber').value,
                        id_no: document.getElementById('edit-item-idNumber').value,
                        notes: document.getElementById('edit-item-notes').value,
                        remarks: document.getElementById('edit-item-remarks').value,
                        quantity: parseInt(document.getElementById('edit-item-quantity').value) || 1,
                        ...(uploadedUrls.length ? { imageUrls: uploadedUrls, imageUrl: uploadedUrls[0] } : {}),
                    };
                });
                await updateDoc(docRef, { equipment, updatedAt: serverTimestamp() });
                editItemModal?.classList.add('hidden');
            } catch (error) {
                reportError('app:editItemForm', error);
                showAlert('Failed to save changes: ' + error.message);
            } finally {
                showSpinner(false);
            }
        });
    }

    // Image preview mouse/touch events
    const previewImageElement = document.getElementById('preview-modal-image');
    if (previewImageElement) {
        previewImageElement.addEventListener('wheel', (e) => {
            e.preventDefault();
            window.adjustZoom(e.deltaY > 0 ? -0.2 : 0.2);
        });

        previewImageElement.addEventListener('mousedown', (e) => {
            if (currentZoom > 1) {
                isDragging = true;
                startX = e.clientX - currentTranslateX;
                startY = e.clientY - currentTranslateY;
                updateImageTransform();
                e.preventDefault();
            }
        });

        window.addEventListener('mousemove', (e) => {
            if (isDragging) {
                e.preventDefault();
                currentTranslateX = e.clientX - startX;
                currentTranslateY = e.clientY - startY;
                updateImageTransform();
            }
        });

        window.addEventListener('mouseup', () => {
            if (isDragging) {
                isDragging = false;
                updateImageTransform();
            }
        });

        previewImageElement.addEventListener('touchstart', (e) => {
            if (currentZoom > 1 && e.touches.length === 1) {
                isDragging = true;
                startX = e.touches[0].clientX - currentTranslateX;
                startY = e.touches[0].clientY - currentTranslateY;
                updateImageTransform();
            }
        });

        window.addEventListener('touchmove', (e) => {
            if (isDragging && e.touches.length === 1) {
                e.preventDefault();
                currentTranslateX = e.touches[0].clientX - startX;
                currentTranslateY = e.touches[0].clientY - startY;
                updateImageTransform();
            }
        }, { passive: false });

        window.addEventListener('touchend', () => {
            isDragging = false;
            updateImageTransform();
        });
    }
}

// =============================================================================
// 10. MAIN AUTH STATE LISTENER (Application Bootstrap)
// =============================================================================
onAuthStateChanged(auth, async (user) => {
    if (document.readyState === 'loading') {
        await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve));
    }

    // --- PASSWORD RECOVERY GUARD ---
    if (window._isPasswordRecovery) {
        state.currentUser = user;
        updateNavUI();
        if (!state.authInitialized) { state.authInitialized = true; router.handleLocation(); }
        const modal = document.getElementById('reset-password-modal');
        if (modal) {
            modal.classList.remove('hidden');
        } else {
            setTimeout(() => {
                document.getElementById('reset-password-modal')?.classList.remove('hidden');
            }, 300);
        }
        return;
    }

    // Token refresh for the same user — don't re-run the auth flow or reset the page
    if (state.authInitialized && user && state.currentUser && user.uid === state.currentUser.uid) {
        state.currentUser = user;
        return;
    }

    state.currentUser = user;
    state.isStaffUser = false;
    state.isCustomerUser = false;
    state.isArchiver = false;
    state.isAdmin = false;
    state.staffLabName = '';
    state.isStaffCapable = false;
    state.staffAuthDetails = null;

    if (!user) {
        sessionStorage.removeItem('userRole');
        updateNavUI();
        if (!state.authInitialized) state.authInitialized = true;
        router.navigate('/');
        return;
    }

    // User is signed in — run authorization check
    showSpinner(true, 'Authenticating...');
    let pendingRoleModal = false;
    try {
        state.calibrationDataPromise = null;
        calibrationDataPromise = null;
        const [, authDetails] = await Promise.all([
            ensureCalibrationDataIsLoaded(),
            checkStaffAuthorization(user)
        ]);
        const loginIntent = sessionStorage.getItem('loginIntent');
        sessionStorage.removeItem('loginIntent');

        if (authDetails) {
            // Store staff details so the user can switch views without re-authenticating
            state.staffAuthDetails = authDetails;
            state.isStaffCapable = true;

            // Always record last login for staff regardless of chosen role
            const staffConfigRef = doc(db, "config", "staff_config");
            const safeEmailKey = user.email.replace(/\./g, '_');
            const updateLastLoginDirectly = () => updateDoc(staffConfigRef, {
                [`lastLogins.${safeEmailKey}`]: serverTimestamp()
            });
            const lastLoginUpdate = ENABLE_STAFF_RPC_FUNCTIONS
                ? supabase.rpc('record_staff_login').then(({ error }) => {
                    if (error) return updateLastLoginDirectly();
                })
                : updateLastLoginDirectly();
            lastLoginUpdate.catch(e => reportError('app:recordStaffLogin', e));

            const savedRole = sessionStorage.getItem('userRole');

            if (savedRole === 'staff') {
                // Session restore — go straight to staff view
                state.isStaffUser = true;
                state.staffLabName = authDetails.labName;
                state.isArchiver = authDetails.isArchiver;
                state.isAdmin = authDetails.isAdmin;
                finishLoginFlow();
            } else if (savedRole === 'client-staff') {
                // Session restore — go straight to client view (staff-capable)
                state.isCustomerUser = true;
                finishLoginFlow();
                loadCustomerQuotes();
            } else if (loginIntent === 'staff') {
                // Staff clicked Staff Portal — skip role choice, go straight to staff view
                state.isStaffUser = true;
                state.staffLabName = authDetails.labName;
                state.isArchiver = authDetails.isArchiver;
                state.isAdmin = authDetails.isAdmin;
                sessionStorage.setItem('userRole', 'staff');
                finishLoginFlow();
            } else {
                // Customer login with a staff-capable account — let them choose their role
                if (!state.authInitialized) state.authInitialized = true;
                pendingRoleModal = true;
            }
        } else {
            if (loginIntent === 'staff') {
                showAlert("Access Denied. You are not registered as a staff member.", "Authorization Failed");
                await window.signOutUser();
                return;
            } else {
                state.isCustomerUser = true;
                sessionStorage.setItem('userRole', 'customer');
                finishLoginFlow();
                loadCustomerQuotes();
            }
        }

    } catch (error) {
        reportError('app:onAuthStateChanged', error);
        showAlert("An error occurred during authentication. Please try again.");
        await window.signOutUser();
    } finally {
        showSpinner(false);
        if (!state.authInitialized) {
            state.authInitialized = true;
            if (!pendingRoleModal) router.handleLocation();
        }
        if (pendingRoleModal) {
            document.getElementById('role-choice-modal')?.classList.remove('hidden');
        }
    }

    // Set up inactivity timer — pauses while window is hidden so alt-tabbing doesn't count
    window.addEventListener('mousemove', resetInactivityTimer);
    window.addEventListener('keypress', resetInactivityTimer);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            clearTimeout(inactivityTimer);
        } else {
            resetInactivityTimer();
        }
    });
    resetInactivityTimer();
});

// =============================================================================
// 11. INITIALIZE ALL MODULES (Register window globals + listeners)
// =============================================================================
initGlobalState();
initAuthGlobals();
initRouterGlobals();
initUiGlobals();
initChatbotGlobals();
initDriveGlobals();
initQuoteFormGlobals();
initAdminDashboardGlobals();
initCustomerGlobals();
initStaffManagementGlobals();
initPrintingGlobals();
initBrochureGlobals();
initEquipmentGlobals();
initQuoteDetailsGlobals();
initServicesCRUDGlobals();

// Register calibration helpers globally
window.ensureCalibrationDataIsLoaded = ensureCalibrationDataIsLoaded;
window.openGuideModal = openGuideModal;
window.minimizeGuideModal = minimizeGuideModal;
window.minimizeAlertModal = minimizeAlertModal;
window.restoreAlertModal = restoreAlertModal;
window.closeAlertModal = closeAlertModal;

// Run once on startup
initModalListeners();
initQuoteFormListeners();
loadPricesForAI();
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
