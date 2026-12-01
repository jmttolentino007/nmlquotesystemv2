// --- GLOBAL STATE MODULE ---
import { appId as configAppId } from './config.js';

export const appId = configAppId;

export const state = {
    currentUser: null,
    isStaffUser: false,
    isCustomerUser: false,
    isArchiver: false,
    isAdmin: false,
    isStaffCapable: false,
    staffAuthDetails: null,
    calibrationData: {},
    staffLabName: '',
    staffList: {},
    currentQuoteListener: null,
    allQuotesListener: null,
    dashboardQuotes: [],
    allQuotesDataCache: null,
    authInitialized: false,
    isRendering: false,
    aiPriceKnowledge: "Price list is loading...",
    dashboardCurrentPage: 1,
    dashboardItemsPerPage: 30,
    calibrationDataPromise: null,
    currentActiveQuoteTab: null,
    appId: configAppId,
    // Fingerprint of the last successfully rendered quote — used to skip DOM rebuilds
    // when the polling loop fires but the underlying data hasn't changed (prevents image flicker)
    lastRenderedQuoteFingerprint: null
};

// Keep old globals for compatibility where necessary
export function initGlobalState() {
    window.appId = appId;
    
    // We bind properties of state to window getters/setters so legacy code can still read/write them transparently
    const keys = Object.keys(state);
    keys.forEach(key => {
        Object.defineProperty(window, key, {
            get() { return state[key]; },
            set(val) { state[key] = val; },
            configurable: true,
            enumerable: true
        });
    });
}
