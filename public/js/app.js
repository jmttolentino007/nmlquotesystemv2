/* d:\NMLQuotationSytem\nmlquotesystem\public\js\app.js */
import { rawData } from "../initial-services-data.js";

/* d:\NMLQuotationSytem\nmlquotesystem\public\js\app.js */

// ... keep your existing imports ...

// 1. DEFINE THE KNOWLEDGE BASE CONTENT
const itdiKnowledgeBase = `
**OFFICIAL SOURCE:** ITDI Citizen's Charter & itdi.dost.gov.ph

**AGENCY PROFILE:**
- **Name:** Industrial Technology Development Institute (ITDI)
- **Parent Agency:** DOST
- **Address:** DOST Compound, General Santos Avenue, Bicutan, Taguig City.

**CONTACT DIRECTORY (Official Numbers):**
- **Trunklines:** (02) 8683-7750 to 69
- **Receiving & Releasing Unit (RRU):**
  - *Purpose:* General inquiries, sample submission, claiming reports.
  - *Local:* 2238
  
- **National Metrology Laboratory (NML):**
  - *Purpose:* Calibration services, Metrology inquiries.
  - *Local:* 2272 (Division Chief)
  - *Email:* nmlphil@itdi.dost.gov.ph or metrology@itdi.dost.gov.ph


**KEY SERVICES:**
1. **Calibration (NML):** Mass, Pressure, Temperature, Electricity, Length, Volume.


**PROCESS FLOW (Walk-in):**
1. **Inquiry:** Go to RRU (DOST Compound).
2. **Assessment:** Tech staff calculates fees.
3. **Payment:** Cashier (One-stop shop).
4. **Service:** Lab performs work.
5. **Release:** Claim at RRU with Official Receipt.
`;

// 2. UPDATE THE SYSTEM PROMPT
const systemPrompt = `
You are the "NMLPhil Online Quotation System Assistant", the official AI expert for the National Metrology Laboratory (NML).

**KNOWLEDGE BASE:**
${itdiKnowledgeBase}

**CORE CAPABILITIES:**
- **Contact Info:** If a user asks for a number, determine if they need "General Inquiries" (give RRU Local 2238). ALWAYS provide the Trunkline first: "(02) 8683-7750 to 69".
- **Process Guidance:** Explain the 5-step flow for walk-in clients.

**RESPONSE GUIDELINES:**
- Use the **CONTACT DIRECTORY** to provide specific local numbers.
- If the user asks for a service not listed, refer them to the RRU email: metrology@itdi.dost.gov.ph.
- Be concise and professional.
- If asked for 'status', refer them to login


**Your Rules:**
- If a user uploads an image, identify the equipment and suggest which Laboratory Section it belongs to.
- Be professional, concise, and helpful.
- **NEVER** ask for equipment details (like make, model, serial number) to create a quote.
- If a user wants a quote for an item NOT in the price list, tell them to "Log In and Request a Quote" using the system forms.
- Use the provided price list below to answer pricing questions.


**Price List Data:**
{{PRICE_DATA_HERE}}

`;

// ... rest of your code ...


// --- SUPABASE CONFIGURATION & COMPATIBILITY LAYER ---
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// !!! IMPORTANT: USER MUST REPLACE THESE WITH THEIR ACTUAL SUPABASE KEYS !!!
const SUPABASE_URL = 'https://smtumetybpcxwlqzkwcg.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNtdHVtZXR5YnBjeHdscXprd2NnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2ODcxNzcsImV4cCI6MjA5NTI2MzE3N30.SqlDDFYiUPVNItTgDPyixtS-ClB1a25dcODhBnLQBAs';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// We keep the auth object to maintain compatibility with existing code
const auth = { currentUser: null, _listeners: [] };

// --- DB COMPATIBILITY LAYER ---
function doc(db, path, id) {
    if (arguments.length === 3) return { path, id, isDoc: true };
    const parts = path.split('/');
    return { path: parts.slice(0, -1).join('/'), id: parts[parts.length - 1], isDoc: true };
}

function collection(db, path) {
    return { path, isCollection: true };
}

// Helper to map complex paths to Supabase tables
function getTableName(path) {
    if (path.includes('quotations')) return 'quotations';
    if (path.includes('counters')) return 'daily_counters';
    if (path.includes('staff') || path === 'config') return 'staff_config';
    if (path.includes('calibrationServices')) return 'calibration_services';
    return path.split('/').pop();
}

// Helper: wraps ISO timestamp strings in objects with a .toDate() method
// so existing Firebase-style code like quote.createdAt.toDate() still works.
function wrapTimestamps(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(wrapTimestamps);
    const result = {};
    for (const key of Object.keys(obj)) {
        const val = obj[key];
        if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val)) {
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

async function setDoc(docRef, data) {
    const table = getTableName(docRef.path);
    const { error } = await supabase.from(table).upsert({ id: docRef.id, ...data });
    if (error) throw error;
}

async function addDoc(colRef, data) {
    const table = getTableName(colRef.path);
    const id = Date.now().toString(); // Fallback ID if not provided
    const { error } = await supabase.from(table).insert({ id, ...data });
    if (error) throw error;
    return { id };
}

async function getDoc(docRef) {
    const table = getTableName(docRef.path);
    const { data, error } = await supabase.from(table).select('*').eq('id', docRef.id).single();
    if (error && error.code !== 'PGRST116') { // PGRST116 is "No rows found"
        console.error('getDoc error:', error);
    }
    const wrapped = data ? wrapTimestamps(data) : null;
    return {
        exists: () => !!wrapped,
        data: () => wrapped,
        id: docRef.id
    };
}

async function updateDoc(docRef, updates) {
    const table = getTableName(docRef.path);
    // Fetch current to handle deep merges if necessary, or just rely on simple updates
    // Supabase update is shallow, but the existing codebase uses dot notation sometimes
    // For a robust implementation, we fetch, merge, and upsert
    const { data: current, error: fetchErr } = await supabase.from(table).select('*').eq('id', docRef.id).single();
    if (fetchErr && fetchErr.code !== 'PGRST116') throw fetchErr;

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

    const { error } = await supabase.from(table).update(obj).eq('id', docRef.id);
    if (error) throw error;
}

function query(colRef, ...constraints) {
    return { colRef, constraints };
}

function where(field, op, value) {
    return { field, op, value, isWhere: true };
}

async function getDocs(q) {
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

    return {
        empty: !data || data.length === 0,
        docs: (data || []).map(row => {
            const wrapped = wrapTimestamps(row);
            return {
                id: row.id,
                data: () => wrapped
            };
        })
    };
}

function onSnapshot(ref, callback) {
    // Basic polling fallback, Supabase Realtime requires different setup
    const interval = setInterval(() => {
        if (ref.isDoc) {
            getDoc(ref).then(callback).catch(console.error);
        } else {
            getDocs(ref.constraints ? ref : { colRef: ref, constraints: [] }).then(callback).catch(console.error);
        }
    }, 5000); // Polling every 5s for simplicity
    return () => clearInterval(interval);
}

function runTransaction(db, callback) {
    // Supabase has RPC for transactions, but we can mock it sequentially
    const transaction = {
        get: (ref) => getDoc(ref),
        set: (ref, data) => setDoc(ref, data),
        update: (ref, data) => updateDoc(ref, data)
    };
    return callback(transaction);
}

function serverTimestamp() {
    return new Date().toISOString();
}

function arrayUnion(val) {
    return { _isArrayUnion: true, val };
}

function deleteField() {
    return { _isDelete: true };
}

// --- AUTH COMPATIBILITY LAYER ---
function _updateAuth(sessionUser) {
    if (sessionUser) {
        auth.currentUser = {
            uid: sessionUser.id,
            email: sessionUser.email,
            displayName: sessionUser.user_metadata?.displayName || sessionUser.email.split('@')[0],
            emailVerified: true
        };
    } else {
        auth.currentUser = null;
    }
    auth._listeners.forEach(cb => cb(auth.currentUser));
}

function onAuthStateChanged(authObj, cb) {
    authObj._listeners.push(cb);

    // Initial fetch
    supabase.auth.getSession().then(({ data: { session } }) => {
        _updateAuth(session?.user);
    });

    // Listen for changes
    supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
            // Set flag BEFORE _updateAuth so the main auth callback can detect
            // this mode and skip navigation / staff checks.
            window._isPasswordRecovery = true;
        }
        _updateAuth(session?.user);
    });
}

async function signInWithEmailAndPassword(authObj, email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return { user: data.user };
}

async function createUserWithEmailAndPassword(authObj, email, password) {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    return { user: data.user };
}

async function updateProfile(user, updates) {
    const { error } = await supabase.auth.updateUser({
        data: { displayName: updates.displayName }
    });
    if (error) throw error;
    user.displayName = updates.displayName;
}

async function signOut(authObj) {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
}

async function sendPasswordResetEmail(authObj, email, actionCodeSettings) {
    const options = {};
    if (actionCodeSettings && actionCodeSettings.url) {
        options.redirectTo = actionCodeSettings.url;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email, options);
    if (error) throw error;
}

async function updatePassword(user, newPass) {
    const { error } = await supabase.auth.updateUser({ password: newPass });
    if (error) throw error;
}

function sendEmailVerification() { return Promise.resolve(); }
function setPersistence() { return Promise.resolve(); }
const browserSessionPersistence = 'session';
const browserLocalPersistence = 'local';
const GoogleAuthProvider = function () { };
function signInWithPopup() { return Promise.reject(new Error('Google Auth not available. Please use Email.')); }
function signInWithRedirect() { return Promise.reject(new Error('Google Auth not available. Please use Email.')); }

// MOCK DB to define the global db var
const db = {};

const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-quote-system';

// --- UI ELEMENTS (Moved to top to prevent TDZ errors) ---
const searchBar = document.getElementById('search-bar');
const dashboardLabFilter = document.getElementById('dashboard-lab-filter');
const monthFilter = document.getElementById('month-filter');
const sectionFilter = document.getElementById('section-filter');
const exportCsvBtn = document.getElementById('export-csv-btn');
const dashboardAssignedMe = document.getElementById('dashboard-assigned-me');
const dashboardDateFilter = document.getElementById('dashboard-date-filter');
const dashboardPerPage = document.getElementById('dashboard-per-page');
const prevPageBtn = document.getElementById('prev-page-btn');
const nextPageBtn = document.getElementById('next-page-btn');

let currentUser = null;
let isStaffUser = false;
let isCustomerUser = false;
let isArchiver = false;
let isAdmin = false;
let calibrationData = {}; // Will be loaded from Firestore
let staffLabName = '';
let staffList = {}; // To hold staff emails and labs for assignment
let currentQuoteListener = null;
let allQuotesListener = null;
let dashboardQuotes = [];
let allQuotesDataCache = null; // Cache for reports
let authInitialized = false; // Flag to check if initial auth state is known
let isRendering = false; // Flag to prevent recursive rendering loops
let aiPriceKnowledge = "Price list is loading...";
let dashboardCurrentPage = 1;
let dashboardItemsPerPage = 10;

// --- Data Parsing Helper ---
function parseServiceData(rawData) {
    const lines = rawData.trim().split('\n').filter(line => line.trim() !== '');
    const result = {};
    lines.forEach((line) => {
        const parts = line.split('\t');
        if (parts.length < 4) return;
        const [calibType, sampleType, sampleName, range, method, feeStr] = parts.map(p => p.trim());
        if (!calibType || !sampleType || !sampleName) return;
        const fee = parseFloat(feeStr || '0');
        if (!result[calibType]) result[calibType] = {};
        if (!result[calibType][sampleType]) result[calibType][sampleType] = {};
        if (!result[calibType][sampleType][sampleName]) result[calibType][sampleType][sampleName] = [];
        result[calibType][sampleType][sampleName].push({ range, method: method || '', fee: isNaN(fee) ? 0 : fee });
    });
    return result;
}

// --- CHATBOT GLOBALS & UI HANDLERS (Moved to top) ---
const chatbotHistory = [];
// IMPORTANT: For production, this key should be handled by a secure backend
const GEMINI_API_KEY = "AIzaSyChVHLwo8BBUGSHzPXzdb4DiafQEVdurmo";

window.toggleChatbot = () => {
    const windowEl = document.getElementById('chatbot-window');
    if (windowEl) {
        windowEl.classList.toggle('hidden');
        if (!windowEl.classList.contains('hidden')) {
            const input = document.getElementById('chatbot-input');
            if (input) input.focus();
        }
    }
};

window.handleChatbotFileSelect = (input) => {
    const file = input.files[0];
    if (file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            const preview = document.getElementById('chatbot-preview-img');
            const container = document.getElementById('chatbot-image-preview');
            if (preview && container) {
                preview.src = e.target.result;
                container.classList.remove('hidden');
            }
        };
        reader.readAsDataURL(file);
    }
};

window.clearChatbotImage = () => {
    const input = document.getElementById('chatbot-file-input');
    const container = document.getElementById('chatbot-image-preview');
    if (input) input.value = '';
    if (container) container.classList.add('hidden');
};

window.handleChatbotSubmit = async (e) => {
    e.preventDefault();
    const input = document.getElementById('chatbot-input');
    const fileInput = document.getElementById('chatbot-file-input');
    const message = input.value.trim();

    let imageUrlForDisplay = null;
    let imagePartsForApi = null;

    // Handle Image Upload if present
    if (fileInput && fileInput.files.length > 0) {
        const file = fileInput.files[0];
        addChatbotMessage("Processing image...", 'typing');
        try {
            const compressedFile = await compressImage(file);

            // 1. Get base64 for Gemini API
            const base64 = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result.split(',')[1]);
                reader.onerror = reject;
                reader.readAsDataURL(compressedFile);
            });
            imagePartsForApi = [{
                inline_data: {
                    mime_type: compressedFile.type,
                    data: base64
                }
            }];

            // 2. Upload to Drive for display URL in chat
            const fileExtension = compressedFile.name.split('.').pop() || 'jpg';
            const uniqueFileName = `${uuid.v4()}.${fileExtension}`;
            const renamedFile = new File([compressedFile], uniqueFileName, { type: compressedFile.type });
            imageUrlForDisplay = await uploadFileToDrive(renamedFile, 'chatbot_uploads');

            document.getElementById('chatbot-typing-indicator')?.remove();
        } catch (err) {
            console.error("Chatbot image processing error:", err);
            document.getElementById('chatbot-typing-indicator')?.remove();
            addChatbotMessage("Failed to process image. Sending text only...", 'bot');
        }
    }

    if (!message && !imagePartsForApi) return;

    // Add user message to UI
    addChatbotMessage(message, 'user', imageUrlForDisplay);
    input.value = '';
    window.clearChatbotImage();

    addChatbotMessage(null, 'typing'); // Show typing indicator

    try {
        // Pass the processed image parts to the API function
        const response = await getBotResponse(message, imagePartsForApi);
        document.getElementById('chatbot-typing-indicator')?.remove(); // Remove indicator
        addChatbotMessage(response, 'bot');
    } catch (error) {
        console.error("Chatbot AI error:", error);
        document.getElementById('chatbot-typing-indicator')?.remove();
        addChatbotMessage("I'm sorry, I encountered an issue. Please try again.", 'bot');
    }
};

// --- GLOBAL HELPERS (Moved to top level) ---
if (!window.labColorsMap) {
    window.labColorsMap = {};
    window.availableColors = [
        { bg: 'bg-blue-100', text: 'text-blue-800', border: 'border-blue-300' },
        { bg: 'bg-green-100', text: 'text-green-800', border: 'border-green-300' },
        { bg: 'bg-purple-100', text: 'text-purple-800', border: 'border-purple-300' },
        { bg: 'bg-orange-100', text: 'text-orange-800', border: 'border-orange-300' },
        { bg: 'bg-teal-100', text: 'text-teal-800', border: 'border-teal-300' },
        { bg: 'bg-pink-100', text: 'text-pink-800', border: 'border-pink-300' },
        { bg: 'bg-indigo-100', text: 'text-indigo-800', border: 'border-indigo-300' },
    ];
    window.colorIndex = 0;
}

window.getLabColor = (labName) => {
    if (!window.labColorsMap[labName]) {
        window.labColorsMap[labName] = window.availableColors[window.colorIndex % window.availableColors.length];
        window.colorIndex++;
    }
    return window.labColorsMap[labName];
};

function getAssignedStaffArray(item) {
    if (Array.isArray(item.assignedStaff)) return item.assignedStaff;
    if (item.assignedStaff) return [item.assignedStaff];
    return [];
}

window.switchQuoteTab = (labName) => {
    window.currentActiveQuoteTab = labName;
    document.querySelectorAll('.quote-tab-btn').forEach(btn => {
        const btnLab = btn.dataset.lab;
        const colors = window.getLabColor(btnLab);
        if (btn.dataset.lab === labName) {
            // Active State
            btn.className = `quote-tab-btn whitespace-nowrap py-2 px-4 rounded-full font-bold text-sm focus:outline-none transition-all duration-200 shadow-md transform scale-105 ${colors.bg} ${colors.text} border-2 ${colors.border}`;
        } else {
            // Inactive State
            btn.className = `quote-tab-btn whitespace-nowrap py-2 px-4 rounded-full font-medium text-sm focus:outline-none transition-all duration-200 bg-white text-gray-500 border border-gray-200 hover:bg-gray-50`;
        }
    });
    document.querySelectorAll('.quote-tab-content').forEach(content => {
        if (content.dataset.lab === labName) {
            content.classList.remove('hidden');
        } else {
            content.classList.add('hidden');
        }
    });
};

// --- Inactivity Logout Logic ---
let inactivityTimer;
const INACTIVITY_TIMEOUT = 5 * 60 * 1000; // 5 minutes

function logoutDueToInactivity() {
    if (currentUser) { // Only proceed if a user is logged in
        signOutUser();
        showAlert("You have been automatically logged out due to inactivity.", "Session Timeout");
    }
}

function resetInactivityTimer() {
    clearTimeout(inactivityTimer);
    if (currentUser) { // Only set a timer if a user is logged in
        inactivityTimer = setTimeout(logoutDueToInactivity, INACTIVITY_TIMEOUT);
    }
}

const customAlertModal = document.getElementById('custom-alert-modal');
const customAlertTitle = document.getElementById('custom-alert-title');
const customAlertMessage = document.getElementById('custom-alert-message');
const customAlertCloseBtn = document.getElementById('custom-alert-close-btn');

const customConfirmModal = document.getElementById('custom-confirm-modal');
const customConfirmTitle = document.getElementById('custom-confirm-title');
const customConfirmMessage = document.getElementById('custom-confirm-message');
const customConfirmCancelBtn = document.getElementById('custom-confirm-cancel-btn');
const customConfirmOkBtn = document.getElementById('custom-confirm-ok-btn');

const roleSelectionModal = document.getElementById('role-selection-modal');
const selectRoleStaffBtn = document.getElementById('select-role-staff-btn');
const selectRoleCustomerBtn = document.getElementById('select-role-customer-btn');

const onsiteFeeModal = document.getElementById('onsite-fee-modal');
const onsiteFeeForm = document.getElementById('onsite-fee-form');
const cancelOnsiteFeeBtn = document.getElementById('cancel-onsite-fee-btn');
const onsiteQuoteIdInput = document.getElementById('onsite-quote-id');
const onsiteItemIdInput = document.getElementById('onsite-item-id'); // This will now be the main item ID
const onsiteDaysInput = document.getElementById('onsite-days-input');

const cancelReasonModal = document.getElementById('cancel-reason-modal');
const cancelReasonForm = document.getElementById('cancel-reason-form');
const cancelReasonCloseBtn = document.getElementById('cancel-reason-close-btn');
const cancelQuoteIdInput = document.getElementById('cancel-quote-id');
const cancelReasonInput = document.getElementById('cancel-reason-input');

const instructionsModal = document.getElementById('instructions-modal');
const instructionsCloseBtn = document.getElementById('instructions-close-btn');

const editItemModal = document.getElementById('edit-item-modal');
const editItemForm = document.getElementById('edit-item-form');
const cancelEditItemBtn = document.getElementById('cancel-edit-item-btn');

const addItemModal = document.getElementById('add-item-modal');
const addItemForm = document.getElementById('add-item-form');

const addServiceModal = document.getElementById('add-service-modal');
const addServiceForm = document.getElementById('add-service-form');


// --- NEW: Services Brochure Data and Functions ---
const servicesData = [
    {
        section: "Electricity Standards",
        services: [
            { name: "Conductivity Meter Calibration" },
            { name: "Centrifuge Calibration" },
            { name: "DC Voltage Standard Calibration" },
            { name: "Decade Resistance Box Calibration" },
            { name: "Double Bridge Calibration" },
            { name: "Earth Tester Calibration" },
            { name: "Frequency Calibrator Calibration" },
            { name: "Frequency Counter Calibration" },
            { name: "GPS Receiver Calibration" },
            { name: "Ground Strap Tester / Checker Calibration" },
            { name: "Illuminance / Lux / Light Meter Calibration" },
            { name: "Insulation Tester Calibration" },
            { name: "Kelvin Bridge Calibration" },
            { name: "mA Calibrator Calibration" },
            { name: "Megohmmeter / Megger Tester Calibration" },
            { name: "Digital Multimeter Calibration", details: "4 ½ and 6 ½ digits" },
            { name: "PH Meter Calibration" },
            { name: "PH Simulator Calibration" },
            { name: "Process Calibrator (input/output) Calibration" },
            { name: "Puncture Tester Calibration" },
            { name: "Resistance Bridge / Wheatstone Bridge Calibration" },
            { name: "Stopwatch / Timer Calibration" },
            { name: "Standard Resistor (by Ratio) Calibration" },
            { name: "Stroboscope Calibration" },
            { name: "Tachometer (non-contact type) Calibration" },
            { name: "Time Mark Generator Calibration" },
        ]
    },
    {
        section: "Pressure & Force Standards",
        services: [
            { name: "Absolute Pressure Calibrator Calibration", details: "Pressure Service" },
            { name: "Absolute Pressure Industrial Gauge Calibration", details: "Pressure Service" },
            { name: "Absolute Pressure Test Gauge Calibration", details: "Pressure Service" },
            { name: "Hydraulic Pressure Balance / Deadweight Tester Calibration", details: "Pressure Service" },
            { name: "Hydraulic Pressure Calibrator Calibration", details: "Pressure Service" },
            { name: "Hydraulic Pressure Gauge Calibration", details: "Pressure Service" },
            { name: "Hydraulic Pressure Test Gauge Calibration", details: "Pressure Service" },
            { name: "Pneumatic Pressure Balance Calibration", details: "Pressure Service" },
            { name: "Deadweight Pressure Tester Calibration", details: "Pressure Service" },
            { name: "Pneumatic Pressure Calibrator Calibration", details: "Pressure Service" },
            { name: "Pneumatic Pressure Gauge Calibration", details: "Pressure Service" },
            { name: "Pneumatic Pressure Test Gauge Calibration", details: "Pressure Service" },
            { name: "Testing of Sphygmomanometer", details: "Pressure Service" },
            { name: "Vacuum Calibrator Calibration", details: "Pressure Service" },
            { name: "Vacuum Gauge Calibration", details: "Pressure Service" },
            { name: "Vacuum Test Gauge Calibration", details: "Pressure Service" },
            { name: "Testing Machines Calibration", details: "Force Service" },
            { name: "Durometer A Calibration", details: "Force Service" },
            { name: "Durometer D Calibration", details: "Force Service" },
        ]
    },
    {
        section: "Length Standards",
        services: [
            { name: "Gauge Block Calibration", details: "Grade 0, 1, and 2 Steel" },
        ]
    },
    {
        section: "Thermometry & Hygrometry Standards",
        services: [
            { name: "Digital Thermometer Calibration", details: "Contact Thermometry" },
            { name: "Industrial Platinum Resistance Thermometer Calibration", details: "Contact Thermometry" },
            { name: "Liquid-in-Glass Thermometer Calibration", details: "Contact Thermometry" },
            { name: "(Wall / Refrigerator / Bimetallic) Thermometer Calibration", details: "Contact Thermometry" },
            { name: "Thermocouple with Indicator Calibration", details: "Contact Thermometry" },
            { name: "Infrared Thermometer Calibration", details: "Non-Contact Thermometry (Low-range, High-range, and Body Temperature-range)" },
            { name: "Furnace Calibration", details: "Enclosures" },
            { name: "Calibration for Oven, Freezer, Incubator, Cold Storage, Walk-in Enclosures, Water Bath, Refrigerator, etc.", details: "Enclosures" },
            { name: "Thermo-hygrometer Calibration", details: "Hygrometry" },
            { name: "Thermo-hygrograph Calibration", details: "Hygrometry" },
            { name: "Wood Moisture Meter Calibration", details: "Moisture" },
            { name: "Rice / Grain Moisture Meter Calibration", details: "Moisture" },
        ]
    },
    {
        section: "Volume & Flow Standards",
        services: [
            { name: "Burette Calibration", details: "Volume Service" },
            { name: "Volumetric Flask Calibration", details: "Volume Service" },
            { name: "Multiple Delivery Dispenser Calibration", details: "Volume Service" },
            { name: "Piston Pipette Calibration", details: "Volume Service" },
            { name: "Pipette Calibration", details: "Volume Service" },
            { name: "Proving Tanks Calibration", details: "Volume Service (Gravimetric and Volumetric)" },
            { name: "Road Tankers", details: "Volume Service (Volume capacity determination)" },
            { name: "Test Measure Calibration", details: "Volume Service (Gravimetric and Volumetric)" },
            { name: "Flowmeter Calibration", details: "Fluid Flow Service (for Water and Air)" },
            { name: "Hydrometers Calibration", details: "Density Service" },
        ]
    },
    {
        section: "Mass Standards",
        services: [
            { name: "Calibration of Weights", details: "For various OIML Classes (E2, F1/F2, M1/M2/M3) and Free Nominal weights" },
            { name: "Calibration / Testing of Non-Automatic Weighing Instruments (NAWI)", details: "For electronic and mechanical types, including on-site calibration" },
        ]
    },
    {
        section: "Other Services",
        services: [
            { name: "On-Site Calibration", details: "Surcharge fees for services conducted within and beyond a 50 km radius" }
        ]
    }
];

window.copyServiceToEquipment = (serviceName) => {
    const equipmentInputs = document.querySelectorAll('#equipment-list input[data-field="name"]');
    let firstEmptyInput = null;

    for (let input of equipmentInputs) {
        if (!input.value.trim()) {
            firstEmptyInput = input;
            break;
        }
    }

    if (firstEmptyInput) {
        firstEmptyInput.value = serviceName;
    } else {
        addEquipmentItem();
        const newEquipmentInputs = document.querySelectorAll('#equipment-list input[data-field="name"]');
        const lastInput = newEquipmentInputs[newEquipmentInputs.length - 1];
        if (lastInput) {
            lastInput.value = serviceName;
        }
    }

    servicesListModal.classList.add('hidden');
    showAlert(`'${serviceName}' was copied to your equipment list.`, 'Service Copied');
};

function renderServicesList(data, searchTerm = '') {
    const servicesListContent = document.getElementById('services-list-content');
    servicesListContent.innerHTML = '';

    const lowercasedSearchTerm = searchTerm.toLowerCase().trim();

    let html = '';
    data.forEach(section => {
        const filteredServices = section.services.filter(service =>
            service.name.toLowerCase().includes(lowercasedSearchTerm) ||
            (service.details && service.details.toLowerCase().includes(lowercasedSearchTerm))
        );

        if (filteredServices.length > 0) {
            html += `<h3 class="text-xl font-semibold text-gray-800 mt-4 mb-2 sticky top-0 bg-white py-2">${section.section}</h3>`;
            html += '<ul class="divide-y divide-gray-200">';
            filteredServices.forEach(service => {
                html += `
                    <li class="py-3 flex justify-between items-center">
                        <div>
                            <p class="font-medium text-gray-900">${service.name}</p>
                            ${service.details ? `<p class="text-sm text-gray-500">${service.details}</p>` : ''}
                        </div>
                        <button onclick="copyServiceToEquipment('${service.name.replace(/'/g, "\\'")}')" class="bg-blue-100 text-blue-700 text-xs font-semibold py-1 px-3 rounded-full hover:bg-blue-200 ml-4 flex-shrink-0">Copy to Form</button>
                    </li>
                `;
            });
            html += '</ul>';
        }
    });

    if (!html) {
        html = '<p class="text-gray-500 text-center py-4">No services found matching your search.</p>';
    }

    servicesListContent.innerHTML = html;
}
// --- End of Services Brochure Code ---


const showAlert = (message, title = 'Alert') => {
    customAlertTitle.textContent = title;
    customAlertMessage.textContent = message;
    customAlertModal.classList.remove('hidden');
};

const showConfirm = (message, title = 'Confirm') => {
    return new Promise((resolve) => {
        customConfirmTitle.textContent = title;
        customConfirmMessage.textContent = message;
        customConfirmModal.classList.remove('hidden');

        customConfirmOkBtn.onclick = () => {
            customConfirmModal.classList.add('hidden');
            resolve(true);
        };
        customConfirmCancelBtn.onclick = () => {
            customConfirmModal.classList.add('hidden');
            resolve(false);
        };
    });
};


customAlertCloseBtn.addEventListener('click', () => {
    customAlertModal.classList.add('hidden');
});

// --- Terms and Conditions Modal Logic ---
const termsModal = document.getElementById('terms-modal');
const termsCloseBtn = document.getElementById('terms-close-btn');
const termsOkBtn = document.getElementById('terms-ok-btn');

const closeTermsModal = () => termsModal.classList.add('hidden');

if (termsCloseBtn) termsCloseBtn.addEventListener('click', closeTermsModal);
if (termsOkBtn) termsOkBtn.addEventListener('click', closeTermsModal);


if (instructionsCloseBtn) instructionsCloseBtn.addEventListener('click', () => {
    if (instructionsModal) instructionsModal.classList.add('hidden');
});

if (cancelEditItemBtn) cancelEditItemBtn.addEventListener('click', () => {
    if (editItemModal) editItemModal.classList.add('hidden');
});

// --- Image Preview Modal Logic ---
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
    currentZoom += delta;
    if (currentZoom < 0.5) currentZoom = 0.5;
    if (currentZoom > 5) currentZoom = 5;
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
    const modal = document.getElementById('image-preview-modal');
    if (modal) modal.classList.add('hidden');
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
        console.error("Download failed", e);
        window.open(img.src, '_blank');
    }
};

// Initialize Image Preview Event Listeners
const previewImageElement = document.getElementById('preview-modal-image');
if (previewImageElement) {
    previewImageElement.addEventListener('wheel', (e) => {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -0.2 : 0.2;
        window.adjustZoom(delta);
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

    // Touch support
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

editItemForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const quoteId = document.getElementById('edit-quote-id').value;
    const itemId = document.getElementById('edit-item-id').value;

    if (!quoteId || !itemId) return;

    showSpinner(true, 'Saving changes...');

    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);

        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) {
                throw new Error("Quote document not found.");
            }

            const quoteData = docSnap.data();

            if (quoteData.status === 'Completed' || quoteData.status === 'Canceled') {
                throw new Error("Cannot save changes. The quote status is now locked.");
            }

            const equipment = [...quoteData.equipment];
            const itemIndex = equipment.findIndex(i => i.id === itemId);

            if (itemIndex === -1) {
                throw new Error("Item not found in quote. Customer cannot edit this item.");
            }

            const originalItemName = equipment[itemIndex].name;

            equipment[itemIndex] = {
                ...equipment[itemIndex],
                name: document.getElementById('edit-item-name').value,
                quantity: parseInt(document.getElementById('edit-item-quantity').value, 10),
                make: document.getElementById('edit-item-make').value,
                model: document.getElementById('edit-item-model').value,
                id_no: document.getElementById('edit-item-idNumber').value,
                sn: document.getElementById('edit-item-serialNumber').value,
                imageUrl: document.getElementById('edit-item-imageUrl').value,
                notes: document.getElementById('edit-item-notes').value,
                remarks: document.getElementById('edit-item-remarks').value,
            };

            const updatedLogs = [
                ...quoteData.logs,
                {
                    action: `Edited details for item "${originalItemName}".`,
                    user: isStaffUser ? currentUser.displayName : 'Customer',
                    timestamp: new Date()
                }
            ];

            transaction.update(docRef, {
                equipment: equipment,
                logs: updatedLogs,
                updatedAt: serverTimestamp()
            });
        });

        editItemModal.classList.add('hidden');
        showAlert('Item details updated successfully!', 'Success');

    } catch (error) {
        console.error("Error saving item changes:", error);
        showAlert(`Could not save changes. ${error.message}`);
    } finally {
        showSpinner(false);
    }
});


const showSpinner = (show, text = 'Loading...') => {
    const spinner = document.getElementById('loading-spinner');
    const spinnerText = document.getElementById('loading-text');
    if (spinner) spinner.classList.toggle('hidden', !show);
    if (spinnerText) spinnerText.textContent = text;
};

const updateNavUI = () => {
    const headerNav = document.getElementById('header-nav');
    const clientPortalBtn = document.getElementById('client-portal-btn');
    const staffInfo = document.getElementById('staff-info');
    const customerInfo = document.getElementById('customer-info');
    const staffNameEl = document.getElementById('staff-name');
    const customerWelcomeNameEl = document.getElementById('customer-welcome-name');
    const sidebarManageGroup = document.getElementById('sidebar-manage-group');
    const footerVersionInfo = document.getElementById('footer-version-info');

    // Hide all conditional UI elements first
    staffInfo?.classList.add('hidden');
    customerInfo?.classList.add('hidden');
    footerVersionInfo?.classList.add('hidden');
    clientPortalBtn?.classList.remove('hidden'); // Show portal button by default

    // Then, show the correct one based on state.
    if (isStaffUser && currentUser) {
        if (staffInfo) {
            staffInfo.classList.remove('hidden');
            staffInfo.classList.add('flex');
            if (staffNameEl) staffNameEl.textContent = `Welcome, ${currentUser.displayName || 'Staff'}`;
            sidebarManageGroup?.classList.toggle('hidden', !isAdmin);
            footerVersionInfo?.classList.remove('hidden');
            clientPortalBtn?.classList.add('hidden'); // Hide portal button when logged in
        }
    } else if (isCustomerUser && currentUser) {
        if (customerInfo) {
            customerInfo.classList.remove('hidden');
            customerInfo.classList.add('flex');
            if (customerWelcomeNameEl) customerWelcomeNameEl.textContent = `Welcome, ${currentUser.displayName || 'Customer'}`;
            clientPortalBtn?.classList.add('hidden'); // Hide portal button when logged in
        }
    }
};

// --- ROUTER ---
const views = document.querySelectorAll('.view');
const router = {
    routes: {
        '/': 'main-view',
        '/portal': 'portal-view',
        '/customer-dashboard': 'customer-dashboard-view',
        '/new-quote': 'new-quote-view',
        '/admin-login': 'admin-login-view',
        '/admin': 'staff-portal-view',
        '/admin-archived': 'staff-portal-view',
        '/reports': 'staff-portal-view',
        '/manage-staff': 'staff-portal-view',
        '/manage-labs': 'staff-portal-view',
        '/manage-services': 'staff-portal-view',
        '/manage-storage': 'staff-portal-view',
        '/admin-not-offered': 'staff-portal-view',
        '/admin-backup': 'staff-portal-view',
        '/profile': 'profile-settings-view',
        '/changelog': 'changelog-view',
        '/quote/:id': 'quote-details-view'
    },
    navigate: (path) => {
        window.location.hash = path;
    },
    handleLocation() {
        // Add a guard to prevent routing before authentication is initialized.
        if (!authInitialized) {
            return;
        }

        const path = window.location.hash.replace('#', '') || '/';
        let viewId = null;
        let params = null;

        document.getElementById('page-footer').classList.remove('hidden');

        // Protect admin/reports routes
        const staffRoutes = ['/admin', '/admin-archived', '/reports', '/manage-staff', '/manage-services', '/manage-labs', '/manage-storage', '/admin-not-offered', '/admin-backup'];
        if (staffRoutes.includes(path) && !isStaffUser) {
            sessionStorage.setItem('loginIntent', 'staff');
            this.navigate('/admin-login');
            return;
        }

        if ((path === '/manage-staff' || path === '/manage-services' || path === '/manage-labs') && !isAdmin) {
            showAlert("You do not have permission to access this page.");
            this.navigate('/admin');
            return;
        }

        const quoteRouteMatch = path.match(/^\/quote\/([a-zA-Z0-9-]+)$/);
        if (quoteRouteMatch) {
            viewId = this.routes['/quote/:id'];
            params = { id: quoteRouteMatch[1] };
        } else {
            viewId = this.routes[path];
        }

        // Hide all views first
        views.forEach(v => {
            v.classList.remove('active');
            v.classList.add('hidden');
        });

        if (viewId) {
            const targetView = document.getElementById(viewId);
            if (targetView) {
                targetView.classList.add('active');
                targetView.classList.remove('hidden');
                this.loadViewContent(viewId, params);
            }
        } else {
            const mainView = document.getElementById('main-view');
            mainView.classList.add('active');
            mainView.classList.remove('hidden');
            this.loadViewContent('main-view');
        }
    },
    loadViewContent(viewId, params) {
        if (currentQuoteListener) currentQuoteListener();
        if (allQuotesListener) allQuotesListener();

        switch (viewId) {
            case 'main-view':
                if (isCustomerUser) {
                    loadCustomerQuotes();
                } else {
                    document.getElementById('customer-quotes-container').classList.add('hidden');
                }
                break;
            case 'portal-view':
                if (isCustomerUser) {
                    loadCustomerQuotes();
                } else {
                    document.getElementById('customer-quotes-container').classList.add('hidden');
                }
                break;
            case 'customer-dashboard-view':
                loadCustomerDashboard();
                break;
            case 'staff-portal-view':
                const hash = window.location.hash.replace('#', '') || '/admin';
                this.loadStaffView(hash);
                break;
            case 'new-quote-view':
                resetQuoteForm();
                ensureCalibrationDataIsLoaded().then(() => addEquipmentItem(null, false)); // Add the first item block automatically without focus
                const showInstructionsBtn = document.getElementById('show-instructions-btn');
                if (showInstructionsBtn) showInstructionsBtn.addEventListener('click', () => {
                    if (instructionsModal) instructionsModal.classList.remove('hidden');
                });

                document.getElementById('show-terms-btn').addEventListener('click', (e) => {
                    e.preventDefault();
                    document.getElementById('terms-modal').classList.remove('hidden');
                });



                const emailInput = document.getElementById('customerEmail');

                if (currentUser) {
                    document.getElementById('customerName').value = currentUser.displayName || '';
                    emailInput.value = currentUser.email;
                    emailInput.readOnly = true;
                }
                break;
            case 'profile-settings-view':
                loadProfileSettings();
                break;
            case 'quote-details-view':
                loadQuoteDetails(params.id);
                break;
        }
    },
    loadStaffView(path) {
        // Hide all sub-views
        document.querySelectorAll('.staff-sub-view').forEach(el => el.classList.add('hidden'));

        // Explicitly hide containers as requested
        if (document.getElementById('staff-manage-labs-content')) document.getElementById('staff-manage-labs-content').classList.add('hidden');
        if (document.getElementById('staff-not-offered-content')) document.getElementById('staff-not-offered-content').classList.add('hidden');
        if (document.getElementById('staff-backup-content')) document.getElementById('staff-backup-content').classList.add('hidden');

        // Reset sidebar buttons
        const sidebarButtons = document.querySelectorAll('aside nav button');
        sidebarButtons.forEach(btn => {
            btn.classList.remove('bg-blue-50', 'text-blue-700');
            btn.classList.add('text-gray-600', 'hover:bg-gray-50');
        });

        // Force visibility of admin menus if user is admin
        const manageGroup = document.getElementById('sidebar-manage-group');
        if (manageGroup) {
            manageGroup.classList.toggle('hidden', !isAdmin);
        }

        const setActiveSidebar = (id) => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.classList.add('bg-blue-50', 'text-blue-700');
                btn.classList.remove('text-gray-600', 'hover:bg-gray-50');

                // Expand submenu if active button is inside it
                const submenu = document.getElementById('manage-submenu');
                if (submenu && submenu.contains(btn)) {
                    submenu.classList.remove('hidden');
                    document.getElementById('manage-chevron')?.classList.add('rotate-180');
                }
            }
        };

        if (path === '/admin') {
            document.getElementById('staff-dashboard-content').classList.remove('hidden');
            setActiveSidebar('sidebar-active-btn');
            loadAdminDashboard(false);
        } else if (path === '/admin-archived') {
            document.getElementById('staff-dashboard-content').classList.remove('hidden');
            setActiveSidebar('sidebar-archived-btn');
            loadAdminDashboard(true);
        } else if (path === '/reports') {
            document.getElementById('staff-reports-content').classList.remove('hidden');
            setActiveSidebar('sidebar-reports-btn');
            initializeReportsPage();
        } else if (path === '/manage-staff') {
            document.getElementById('staff-manage-staff-content').classList.remove('hidden');
            setActiveSidebar('sidebar-manage-staff-btn');
            loadStaffManagementPage();
        } else if (path === '/manage-labs') {
            document.getElementById('staff-manage-labs-content').classList.remove('hidden');
            setActiveSidebar('sidebar-manage-labs-btn');
            loadLabsManagementPage();
        } else if (path === '/manage-services') {
            document.getElementById('staff-manage-services-content').classList.remove('hidden');
            setActiveSidebar('sidebar-manage-services-btn');
            ensureCalibrationDataIsLoaded().then(loadServicesManagementPage);
        } else if (path === '/manage-storage') {
            document.getElementById('staff-storage-content').classList.remove('hidden');
            setActiveSidebar('sidebar-manage-storage-btn');
            loadStorageManagementPage();
        } else if (path === '/admin-not-offered') {
            document.getElementById('staff-not-offered-content').classList.remove('hidden');
            setActiveSidebar('sidebar-not-offered-btn');
            loadNotOfferedItemsPage();
        } else if (path === '/admin-backup') {
            document.getElementById('staff-backup-content').classList.remove('hidden');
            setActiveSidebar('sidebar-backup-btn');
            // Initialize dates to current month
            const today = new Date();
            const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
            document.getElementById('backup-start-date').valueAsDate = firstDay;
            document.getElementById('backup-end-date').valueAsDate = today;
        }
    }
};
window.addEventListener('hashchange', router.handleLocation.bind(router));
window.router = router;

let calibrationDataPromise = null;
async function loadCalibrationData() {
    console.log("Starting to load calibration data...");
    try {
        // Supabase Migration: Skip DB fetch for services as it lacks a defined schema
        // and throws 404s. We strictly use the local rawData fallback.
        console.log("Using local calibration fallback data.");
        calibrationData = parseServiceData(rawData);
    } catch (error) {
        console.warn("Error loading calibration data. Using local fallback data.");
        calibrationData = parseServiceData(rawData);
    } finally {
        return calibrationData; // Resolve the promise with the data
    }
}

// This function ensures we only try to load the data once and lets other functions wait for it.
function ensureCalibrationDataIsLoaded() {
    if (!calibrationDataPromise) {
        calibrationDataPromise = loadCalibrationData();
    }
    return calibrationDataPromise;
}

async function loadPricesForAI() {
    try {
        await ensureCalibrationDataIsLoaded(); // Reuse existing data loading
    } catch (e) {
        console.warn("AI Pricing: Failed to load calibration data (likely auth issue). Using fallback.");
    }

    if (!calibrationData || Object.keys(calibrationData).length === 0) {
        aiPriceKnowledge = "Please log in for specific pricing.";
        console.warn("AI Pricing: calibrationData is empty.");
        return;
    }

    let priceList = "Here is a summary of available services and their fees (in PHP). Note that prices can vary based on range and other factors:\n";
    const servicePrices = new Map();

    for (const calibType in calibrationData) {
        for (const sampleType in calibrationData[calibType]) {
            for (const sampleName in calibrationData[calibType][sampleType]) {
                const services = calibrationData[calibType][sampleType][sampleName];
                if (services && services.length > 0) {
                    // Use the lowest fee as the starting price
                    const minFee = Math.min(...services.map(s => s.fee).filter(f => !isNaN(f)));
                    if (!servicePrices.has(sampleName) && isFinite(minFee)) {
                        servicePrices.set(sampleName, minFee);
                    }
                }
            }
        }
    }

    // Sort and format the list
    const sortedServices = Array.from(servicePrices.entries()).sort((a, b) => a[0].localeCompare(b[0]));

    sortedServices.forEach(([name, price]) => {
        priceList += `- ${name}: Starts from Php ${price}\n`;
    });

    aiPriceKnowledge = priceList;
    console.log("AI pricing knowledge generated from calibrationData.");
}

// Call it immediately
loadPricesForAI();

// --- AUTHENTICATION ---
async function checkStaffAuthorization(user) {
    console.log("DEBUG: Checking staff authorization for:", user.email);
    if (!user || !user.email) return null; // Guard against null user or email

    try {
        const staffConfigRef = doc(db, "config", "staff_config");
        const docSnap = await getDoc(staffConfigRef);

        if (docSnap.exists()) {
            const configData = docSnap.data();
            const staffLabs = configData.labs || {};
            staffList = staffLabs; // Cache the staff list
            const archiverEmails = configData.archivers || [];
            const adminEmails = configData.admins || [];
            const userEmail = user.email.toLowerCase();
            const isAdminUser = adminEmails.includes(userEmail);

            const labName = staffLabs[userEmail];
            if (labName || isAdminUser) {
                console.log("DEBUG: User is authorized staff:", userEmail);
                return {
                    labName: labName || 'Administration',
                    isArchiver: archiverEmails.includes(userEmail),
                    isAdmin: isAdminUser
                };
            }
        }
        console.log("DEBUG: User email not found in staff list or config document does not exist.");
        return null;
    } catch (error) {
        console.error("CRITICAL ERROR in checkStaffAuthorization:", error);
        return null;
    }
}

window.openEmailAuthModal = (intent) => {
    sessionStorage.setItem('loginIntent', intent);
    const modal = document.getElementById('email-auth-modal');
    if (modal) {
        modal.classList.remove('hidden');
        document.getElementById('email-auth-form').reset();
        if (window.toggleAuthFields) window.toggleAuthFields();
        const emailInput = document.getElementById('auth-email');
        if (emailInput) emailInput.focus();
    }
};

window.handleForgotPassword = async () => {
    const email = document.getElementById('auth-email').value;
    if (!email) {
        alert("Please enter your email address in the field above to reset your password.");
        return;
    }
    if (confirm(`Send password reset email to ${email}?`)) {
        try {
            const actionCodeSettings = {
                url: window.location.origin, // Redirect user back to website after resetting password
                handleCodeInApp: false
            };
            await sendPasswordResetEmail(auth, email, actionCodeSettings);
            alert("Password reset email sent! Please check your inbox and spam/junk folder.");
            document.getElementById('email-auth-modal').classList.add('hidden');
        } catch (error) {
            console.error("Reset error:", error);
            alert(error.message);
        }
    }
};

window.toggleAuthFields = () => {
    const isRegister = document.getElementById('auth-is-register').checked;
    const nameContainer = document.getElementById('auth-name-container');
    const nameInput = document.getElementById('auth-name');
    const termsContainer = document.getElementById('auth-terms-container');
    const termsInput = document.getElementById('auth-terms');
    const rememberContainer = document.getElementById('auth-remember-container');

    if (nameContainer && nameInput) {
        if (isRegister) {
            nameContainer.classList.remove('hidden');
            nameInput.setAttribute('required', 'true');
            if (termsContainer) termsContainer.classList.remove('hidden');
            if (termsInput) termsInput.setAttribute('required', 'true');
            if (rememberContainer) rememberContainer.classList.add('hidden');
        } else {
            nameContainer.classList.add('hidden');
            nameInput.removeAttribute('required');
            if (termsContainer) termsContainer.classList.add('hidden');
            if (termsInput) termsInput.removeAttribute('required');
            if (rememberContainer) rememberContainer.classList.remove('hidden');
        }
    }
};

window.handleEmailAuthSubmit = async (event) => {
    event.preventDefault();
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const name = document.getElementById('auth-name').value.trim();
    const isRegister = document.getElementById('auth-is-register').checked;
    const rememberMe = document.getElementById('auth-remember').checked;
    const modal = document.getElementById('email-auth-modal');
    const errorMsg = document.getElementById('auth-error-message');

    errorMsg.classList.add('hidden');
    showSpinner(true, isRegister ? 'Registering...' : 'Signing in...');

    try {
        if (isRegister) {
            const { data, error } = await supabase.auth.signUp({
                email,
                password,
                options: {
                    data: {
                        displayName: name || ''
                    }
                }
            });
            if (error) throw error;
            if (data.user && !data.session) {
                showAlert("Registration successful! Please check your email to verify your account before logging in.", "Verification Required");
            }
        } else {
            const persistence = rememberMe ? browserLocalPersistence : browserSessionPersistence;
            await setPersistence(auth, persistence);
            await signInWithEmailAndPassword(auth, email, password);
        }
        modal.classList.add('hidden');
        document.getElementById('email-auth-form').reset();
    } catch (error) {
        console.error("Auth error:", error);
        errorMsg.textContent = error.message.replace('Firebase: ', '');
        errorMsg.classList.remove('hidden');
    } finally {
        showSpinner(false);
    }
};

window.resendVerificationEmail = async () => {
    if (!currentUser) return;
    showSpinner(true, 'Sending email...');
    try {
        await sendEmailVerification(currentUser);
        showAlert(`Verification email sent to ${currentUser.email}. Please check your inbox and spam folder.`, 'Email Sent');
    } catch (error) {
        console.error("Error sending verification:", error);
        if (error.code === 'auth/too-many-requests') {
            showAlert("Too many requests. Please wait a while before trying again.");
        } else {
            showAlert("Failed to send verification email: " + error.message);
        }
    } finally {
        showSpinner(false);
    }
};

window.handlePasswordChange = async (event) => {
    event.preventDefault();
    const newPass = document.getElementById('new-password').value;
    const confirmPass = document.getElementById('confirm-new-password').value;

    if (newPass !== confirmPass) {
        showAlert("Passwords do not match.", "Validation Error");
        return;
    }

    // Complexity check
    const hasUpperCase = /[A-Z]/.test(newPass);
    const hasNumber = /[0-9]/.test(newPass);
    const isLongEnough = newPass.length >= 8;

    if (!isLongEnough || !hasUpperCase || !hasNumber) {
        showAlert("Password must be at least 8 characters long and contain at least one uppercase letter and one number.", "Weak Password");
        return;
    }

    showSpinner(true, 'Updating password...');
    try {
        await updatePassword(currentUser, newPass);
        showAlert("Password updated successfully!", "Success");
        document.getElementById('change-password-form').reset();
    } catch (error) {
        console.error("Password update error:", error);
        if (error.code === 'auth/requires-recent-login') {
            showAlert("For security, please sign out and sign back in before changing your password.", "Re-authentication Required");
        } else {
            showAlert("Failed to update password: " + error.message);
        }
    } finally {
        showSpinner(false);
    }
};

async function loadProfileSettings() {
    if (!currentUser) {
        router.navigate('/');
        return;
    }

    // Update UI based on user state
    const verificationSection = document.getElementById('email-verification-section');
    if (verificationSection) {
        if (currentUser.emailVerified) {
            verificationSection.innerHTML = `
                <div class="bg-green-50 border-l-4 border-green-500 p-4 rounded-md flex items-center">
                    <svg class="h-6 w-6 text-green-500 mr-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" /></svg>
                    <div>
                        <p class="font-bold text-green-700">Email Verified</p>
                        <p class="text-sm text-green-600">Your email address (${currentUser.email}) is verified.</p>
                    </div>
                </div>`;
        } else {
            verificationSection.innerHTML = `
                <div class="bg-yellow-50 border-l-4 border-yellow-500 p-4 rounded-md">
                    <div class="flex items-start">
                        <svg class="h-6 w-6 text-yellow-500 mr-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                        <div>
                            <p class="font-bold text-yellow-700">Email Not Verified</p>
                            <p class="text-sm text-yellow-600 mb-3">Please verify your email address (${currentUser.email}) to ensure account security.</p>
                            <button onclick="window.resendVerificationEmail()" class="bg-yellow-100 text-yellow-800 text-xs font-bold py-2 px-4 rounded border border-yellow-300 hover:bg-yellow-200 transition-colors">
                                Resend Verification Email
                            </button>
                        </div>
                    </div>
                </div>`;
        }
    }

    // Reset form
    const form = document.getElementById('change-password-form');
    if (form) form.reset();
}



window.signOutUser = async () => {
    try {
        sessionStorage.removeItem('userRole'); // Clear the role on sign out
        await signOut(auth);
        // The onAuthStateChanged listener will handle UI updates and navigation
    } catch (error) {
        console.error("Sign out failed:", error);
    }
};

// Helper to avoid repeating UI update and navigation code
function finishLoginFlow() {
    updateNavUI();

    const redirectPath = sessionStorage.getItem('postLoginRedirect');
    if (redirectPath) {
        sessionStorage.removeItem('postLoginRedirect');
        router.navigate(redirectPath.replace('#', ''));
        // After navigating, explicitly re-handle the location to load the view content.
        router.handleLocation();
    } else if (isStaffUser) {
        router.navigate('/admin');
    } else {
        // If on Home or Portal page, redirect Customer to Dashboard
        const currentHash = window.location.hash;
        if (!currentHash || currentHash === '#/' || currentHash === '#/portal' || currentHash === '') {
            router.navigate('/customer-dashboard');
        } else {
            router.handleLocation();
        }
    }
}

onAuthStateChanged(auth, async (user) => {
    // Add a guard to ensure the DOM is fully loaded before proceeding.
    // This prevents race conditions where auth state changes before elements are available.
    if (document.readyState === 'loading') {
        await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve));
    }

    console.log("DEBUG: onAuthStateChanged triggered for user:", user ? user.email : 'null');

    // --- PASSWORD RECOVERY GUARD ---
    // When a user clicks a password reset link, Supabase fires PASSWORD_RECOVERY.
    // We must NOT run the normal auth/navigation flow in this case.
    // Instead, just show the reset modal and stop.
    if (window._isPasswordRecovery) {
        currentUser = user;
        updateNavUI(); // keep nav consistent
        if (!authInitialized) { authInitialized = true; router.handleLocation(); }
        // Wait for DOM to be ready, then show the modal
        const modal = document.getElementById('reset-password-modal');
        if (modal) {
            modal.classList.remove('hidden');
        } else {
            // DOM might not be ready yet; try once more after a tick
            setTimeout(() => {
                const m = document.getElementById('reset-password-modal');
                if (m) m.classList.remove('hidden');
            }, 300);
        }
        return; // *** Skip normal auth/navigation flow ***
    }

    currentUser = user;
    // Reset all role flags to ensure a clean state on every auth change
    isStaffUser = false;
    isCustomerUser = false;
    isArchiver = false;
    isAdmin = false;
    staffLabName = '';

    if (!user) {
        // User is signed out, clear roles and navigate home
        sessionStorage.removeItem('userRole');
        updateNavUI();
        if (!authInitialized) authInitialized = true;
        router.navigate('/');
        return;
    }

    // User is signed IN, begin authorization check
    showSpinner(true, 'Authenticating...');
    try {
        calibrationDataPromise = null;
        await ensureCalibrationDataIsLoaded(); // Load services data after user is confirmed
        const authDetails = await checkStaffAuthorization(user);
        const loginIntent = sessionStorage.getItem('loginIntent');
        sessionStorage.removeItem('loginIntent'); // Intent is for one-time use

        // --- FIXED: More robust role determination logic ---
        if (authDetails) { // User is authorized staff in ANY scenario
            isStaffUser = true;
            staffLabName = authDetails.labName;
            isArchiver = authDetails.isArchiver;
            isAdmin = authDetails.isAdmin;

            // Update last login timestamp
            const staffConfigRef = doc(db, "config", "staff_config");
            const safeEmailKey = user.email.replace(/\./g, '_');
            updateDoc(staffConfigRef, {
                [`lastLogins.${safeEmailKey}`]: serverTimestamp()
            }).catch(err => console.warn("Could not update last login time:", err));

            sessionStorage.setItem('userRole', 'staff');
            finishLoginFlow();
        } else { // User is not staff, so they must be a customer
            if (loginIntent === 'staff') { // If they TRIED to be staff and failed
                showAlert("Access Denied. You are not registered as a staff member.", "Authorization Failed");
                await signOutUser(); // Automatically sign out the user
                return; // Stop further execution in this flow
            } else { // This is a regular customer login
                isCustomerUser = true;
                sessionStorage.setItem('userRole', 'customer');
                finishLoginFlow();
                loadCustomerQuotes(); // Load quotes immediately upon login
            }
        }

    } catch (error) {
        console.error("Authentication check failed:", error);
        showAlert("An error occurred during authentication. Please try again.");
        await signOutUser();
    } finally {
        showSpinner(false);
        if (!authInitialized) {
            authInitialized = true;
            router.handleLocation();
        }
    }

    // Reset inactivity timer on any user activity
    window.addEventListener('mousemove', resetInactivityTimer);
    window.addEventListener('keypress', resetInactivityTimer);
    resetInactivityTimer(); // Initial reset on auth change
});


window.handleStaffPortalClick = () => {
    // This function's only job is to trigger sign-in with the 'staff' intent.
    // The onAuthStateChanged handler will perform the actual authorization check.
    window.openEmailAuthModal('staff');
};

window.handleNewQuoteRequest = async () => {
    if (currentUser && isStaffUser) {
        const changeRole = await showConfirm("You are currently in Staff mode. To request a quote, you need to switch to Customer mode. This requires signing out and signing back in. Would you like to proceed?", "Switch Role");
        if (changeRole) {
            signOutUser();
        }
        return;
    }

    if (currentUser) { // If logged in as customer or anything else, proceed
        router.navigate('/new-quote');
    } else {
        // Not logged in, so sign in with customer intent.
        sessionStorage.setItem('postLoginRedirect', '#/new-quote');
        window.openEmailAuthModal('customer');
    }
};

window.handleNewQuoteWithEmail = async () => {
    if (currentUser && isStaffUser) {
        const changeRole = await showConfirm("You are currently in Staff mode. To request a quote, you need to switch to Customer mode. This requires signing out and signing back in. Would you like to proceed?", "Switch Role");
        if (changeRole) {
            signOutUser();
        }
        return;
    }

    if (currentUser) {
        router.navigate('/new-quote');
    } else {
        sessionStorage.setItem('postLoginRedirect', '#/new-quote');
        window.openEmailAuthModal('customer');
    }
};

// --- EMAIL NOTIFICATIONS (VIA GOOGLE APPS SCRIPT) ---
// Totally free, supports attachments, uses your Gmail quota.

async function sendEmailViaGAS(to, subject, htmlBody, attachments = []) {
    const GAS_URL = 'https://script.google.com/macros/s/AKfycbzGuVp7KF0sl89ZS834vfjqTFnSLknL11Q04nusqKnntAEJSvEM1ipAGspHIQ3bRgOt/exec';
    console.log("Attempting to send email via GAS to URL:", GAS_URL);

    if (!GAS_URL || GAS_URL.includes('INSERT')) {
        console.error("FATAL: Google Apps Script URL is a placeholder and has not been configured.");
        throw new Error("Email service is not configured.");
    }

    try {
        // We send as text/plain (default for fetch string body) to avoid CORS preflight (OPTIONS) requests
        // which Google Apps Script does not handle natively.
        const response = await fetch(GAS_URL, {
            method: 'POST',
            redirect: 'follow',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify({
                action: 'email',
                to: to,
                subject: subject,
                htmlBody: htmlBody,
                attachments: attachments
            })
        });

        console.log("GAS Response Status:", response.status, "OK:", response.ok);

        // The Apps Script will always return a 200 OK status, even on failure.
        // We must inspect the JSON body to confirm success.
        const result = await response.json();

        if (result.result !== 'success') {
            // Handle logical errors returned from the script (e.g., GmailApp failure, UrlFetch failure)
            console.error("GAS script returned an error:", result.error, result.stack);
            throw new Error(`Email service failed: ${result.error || 'Unknown script error'}`);
        }

        console.log(`Email successfully dispatched to ${to} via GAS.`);
    } catch (error) {
        console.error("Failed to send email via GAS:", error);
        throw error; // Re-throw so the caller knows it failed
    }
}

async function sendNewQuoteNotificationEmail(quoteId, quoteData) {
    const subject = `NMLPhil Online Quotation System: New Quotation Request Received (${quoteId})`;
    const htmlBody = `
        <p>Dear ${quoteData.customerName},</p>
        <p>Thank you for your request. We have received your quotation request for <strong>${quoteData.companyName}</strong>.</p>
        <p><strong>Transaction ID:</strong> ${quoteId}</p>
        <p>You can view the status of your quote and communicate with our staff here:</p>
        <p><a href="${window.location.origin}${window.location.pathname}#/quote/${quoteId}">View My Quote</a></p>
        <br>
        <p>Best regards,<br>NMLPhil Online Quotation System</p>
    `;

    await sendEmailViaGAS(quoteData.customerEmail, subject, htmlBody);
}

async function sendChatMessageNotification(quoteId, quoteData, message) {
    const subject = `NMLPhil Online Quotation System: New Message from ${message.sender}`;
    const htmlBody = `
        <p>Dear ${quoteData.customerName},</p>
        <p>You have received a new message regarding your quote <strong>${quoteId}</strong>.</p>
        <div style="border-left: 4px solid #3b82f6; padding-left: 10px; margin: 10px 0; background-color: #f3f4f6; padding: 10px;">
            <strong>${message.sender}:</strong><br>
            ${message.text}
        </div>
        <p><a href="${window.location.origin}${window.location.pathname}#/quote/${quoteId}">Reply to Message</a></p>
    `;

    await sendEmailViaGAS(quoteData.customerEmail, subject, htmlBody);
}

async function sendQuoteReadyNotificationEmail(quoteId, quoteData) {
    const subject = `NMLPhil Online Quotation System: Your Quote is Ready (${quoteId})`;
    const htmlBody = `
        <p>Dear ${quoteData.customerName},</p>
        <p>Good news! All items in your quotation request <strong>${quoteId}</strong> have been reviewed and priced.</p>
        <p>Please review the details and proceed with the next steps.</p>
        <p><a href="${window.location.origin}${window.location.pathname}#/quote/${quoteId}">View Quote</a></p>
        <br>
        <p>Best regards,<br>NMLPhil Online Quotation System</p>
    `;

    await sendEmailViaGAS(quoteData.customerEmail, subject, htmlBody);
}

// --- GOOGLE DRIVE UPLOAD HELPER ---
// IMPORTANT: This requires a Google Apps Script web app to be deployed.
// The script should accept a POST request with a JSON body:
// { fileName: "...", mimeType: "...", file: "data:...", folderPath: "..." }
// It should create folders if they don't exist (e.g., "quote_attachments/QUOTE_ID")
// and return a JSON response: { result: "success", url: "..." }
// The URL should be a publicly accessible viewer URL for the file.
const DRIVE_UPLOAD_URL = 'https://script.google.com/macros/s/AKfycbx1kZYWQ2moiIb5G2BJSa0AMYShXyaH8623aayTpM-zwTdQ4SuV6_bUJ8e3aH7kSmZ3/exec';


async function uploadFileToDrive(file, folderPath) {
    if (!DRIVE_UPLOAD_URL || DRIVE_UPLOAD_URL.includes('INSERT_YOUR_WEB_APP_URL')) {
        console.error("Google Drive upload URL is not configured. This function will not work.");
        showAlert("File upload service is not configured. Please contact the administrator.");
        throw new Error("Google Drive upload service not configured.");
    }

    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = async () => {
            const fileContent = reader.result;
            try {
                const response = await fetch(DRIVE_UPLOAD_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({
                        action: 'upload',
                        fileName: file.name,
                        mimeType: file.type,
                        file: fileContent,
                        folderPath: folderPath
                    })
                });

                const result = await response.json();

                if (result.result === 'success' && (result.url || result.id)) {
                    // Prioritize the direct ID if the script provides it
                    let fileId = result.id;
                    if (!fileId && result.url) {
                        const match = result.url.match(/d\/(.+?)\//);
                        if (match) fileId = match[1];
                    }

                    if (fileId) {
                        // Use the direct content URL format which works for <img> tags (with referrerpolicy)
                        // and can also be fetched by Google Apps Script's UrlFetchApp for attachments.
                        const directUrl = `https://drive.google.com/thumbnail?id=${fileId}&sz=w1024`;
                        resolve(directUrl);
                    } else {
                        // Fallback if we can't get an ID, though this might not display correctly.
                        console.warn("Could not extract file ID from Drive URL, using raw URL:", result.url);
                        resolve(result.url);
                    }
                } else {
                    reject(new Error(result.error || 'Unknown upload error from Apps Script'));
                }
            } catch (error) {
                reject(error);
            }
        };
        reader.onerror = error => reject(error);
    });
}

async function generateQuotePDF(element) {
    if (!window.jspdf || !window.html2canvas) {
        console.error("PDF libraries not loaded");
        return null;
    }
    console.log("PDF Gen: Starting PDF generation process.");
    const { jsPDF } = window.jspdf;

    const clone = element.cloneNode(true);
    Object.assign(clone.style, {
        display: 'block',
        position: 'absolute',
        top: '0',
        left: '0',
        width: '794px',
        backgroundColor: 'white',
        padding: '20px',
        zIndex: '-9999'
    });
    document.body.appendChild(clone);
    console.log("PDF Gen: Cloned element for printing.");

    // --- NEW ROBUST IMAGE HANDLING ---
    // Fetch all cross-origin images and replace their src with blob URLs to prevent canvas tainting.
    const images = clone.querySelectorAll('img');
    const objectUrls = []; // To revoke later

    console.log(`PDF Gen: Found ${images.length} images to process for CORS.`);
    const imagePromises = Array.from(images).map(async (img) => {
        if (img.src && (img.src.startsWith('http') && !img.src.startsWith(window.location.origin))) {
            try {
                const response = await fetch(img.src);
                if (!response.ok) {
                    console.warn(`PDF Gen: Failed to fetch image ${img.src}. Status: ${response.status}`);
                    img.style.display = 'none';
                    return;
                }
                const blob = await response.blob();
                const objectUrl = URL.createObjectURL(blob);
                objectUrls.push(objectUrl);

                await new Promise((resolve) => {
                    img.onload = resolve;
                    img.onerror = () => { console.warn(`PDF Gen: Failed to load blob URL for image ${img.src}`); resolve(); };
                    img.src = objectUrl;
                });
            } catch (e) {
                console.warn(`PDF Gen: CORS or network error for image ${img.src}. It may not appear in the PDF.`, e);
                img.style.display = 'none';
            }
        }
    });
    await Promise.all(imagePromises);
    console.log("PDF Gen: Finished processing images.");

    try {
        await new Promise(resolve => setTimeout(resolve, 500));
        console.log("PDF Gen: Starting html2canvas...");
        const canvas = await html2canvas(clone, {
            scale: 2,
            useCORS: true,
            logging: true,
            windowWidth: 794,
            scrollY: 0,
            scrollX: 0
        });
        console.log("PDF Gen: html2canvas completed.");

        const imgData = canvas.toDataURL('image/jpeg', 0.9);
        const pdf = new jsPDF('p', 'mm', 'a4');
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = pdf.internal.pageSize.getHeight();
        const imgWidth = pdfWidth;
        const imgHeight = (canvas.height * imgWidth) / canvas.width;

        let heightLeft = imgHeight;
        let position = 0;

        pdf.addImage(imgData, 'JPEG', 0, position, imgWidth, imgHeight);
        heightLeft -= pdfHeight;

        while (heightLeft > 0) {
            position -= pdfHeight;
            pdf.addPage();
            pdf.addImage(imgData, 'JPEG', 0, position, imgWidth, imgHeight);
            heightLeft -= pdfHeight;
        }

        console.log("PDF Gen: PDF blob created successfully.");
        return pdf.output('blob');
    } catch (e) {
        console.error("PDF Generation Error:", e);
        return null;
    } finally {
        if (document.body.contains(clone)) {
            document.body.removeChild(clone);
        }
        // Revoke the blob URLs to free up memory
        objectUrls.forEach(url => {
            if (url) URL.revokeObjectURL(url);
        });
    }
}

window.handleDownloadPDF = async (quoteId) => {
    showSpinner(true, 'Generating PDF...');
    try {
        const printElement = document.querySelector('#full-quote-print-container .print-only');
        if (!printElement) {
            throw new Error("Printable content not found.");
        }

        const pdfBlob = await generateQuotePDF(printElement);
        if (!pdfBlob) {
            throw new Error("Failed to generate PDF blob.");
        }

        const url = URL.createObjectURL(pdfBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `NML_Quotation_${quoteId}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

    } catch (error) {
        console.error('Failed to download PDF:', error);
        showAlert(`Could not download the PDF. Error: ${error.message}`, 'Error');
    } finally {
        showSpinner(false);
    }
}

window.handleSendCompletionEmail = async (quoteId) => {
    const emailBtn = document.getElementById('email-customer-btn');

    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        const docSnap = await getDoc(docRef);

        if (!docSnap.exists()) {
            throw new Error("Quote document not found.");
        }
        const quoteData = docSnap.data();

        const emailSentLog = quoteData.logs?.find(log => log.action === 'Email sent to customer successfully.');
        if (emailSentLog) {
            const proceed = await showConfirm('An email has already been sent for this completed quote. Are you sure you want to send it again?', 'Confirm Resend');
            if (!proceed) {
                return;
            }
        }

        emailBtn.disabled = true;
        emailBtn.textContent = 'Sending...';
        showSpinner(true, 'Generating PDF...');

        let pdfBlob = null;
        const printElement = document.querySelector('#full-quote-print-container .print-only');
        if (printElement) {
            pdfBlob = await generateQuotePDF(printElement);
        }

        showSpinner(true, 'Uploading PDF & Sending Email...');

        let attachmentUrl = null;
        if (pdfBlob) {
            const pdfFileName = `NML_Quotation_${quoteId}.pdf`;
            const pdfFile = new File([pdfBlob], pdfFileName, { type: 'application/pdf' });
            // Use the existing Google Drive upload helper
            attachmentUrl = await uploadFileToDrive(pdfFile, `quote_pdfs/${quoteId}`);
        }

        const hasOnsite = quoteData.equipment.some(item => item.services.some(s => s.isOnsite) || item.isOnsite);
        const onsiteHtml = hasOnsite
            ? `<p><strong>Note:</strong> Since your quote includes on-site services, please fill out the <a href="https://tinyurl.com/NMLOnsiteForm">On-site Service Request Form</a>.</p>`
            : '';

        const subject = `NMLPhil Online Quotation System: Quotation Completed (${quoteId})`;
        const htmlBody = `
            <p>Dear ${quoteData.customerName},</p>
            <p>Your quotation <strong>${quoteId}</strong> has been finalized.</p>
            <p>You may now view and print your official quotation from the system.</p>
            ${onsiteHtml}
            <p><a href="${window.location.origin}${window.location.pathname}#/quote/${quoteId}">View & Print Quotation</a></p>
            <br>
            <p>Best regards,<br>NMLPhil Online Quotation System</p>
        `;

        const attachmentsPayload = [];
        if (attachmentUrl) {
            const fileIdMatch = attachmentUrl.match(/id=([^&]+)/);
            if (fileIdMatch && fileIdMatch[1]) {
                attachmentsPayload.push({
                    id: fileIdMatch[1], // Pass the file ID instead of the URL
                    mimeType: 'application/pdf',
                    fileName: `NML_Quotation_${quoteId}.pdf`
                });
            }
        }
        await sendEmailViaGAS(quoteData.customerEmail, subject, htmlBody, attachmentsPayload);
        await addLogEntry(quoteId, 'Email sent to customer successfully.');
        showAlert('Email sent to the customer successfully!', 'Success');

    } catch (error) {
        console.error('Failed to send completion email:', error);
        showAlert(`Could not send the email. Error: ${error.message}`, 'Error');
    } finally {
        showSpinner(false);
        if (emailBtn) {
            emailBtn.disabled = false;
            emailBtn.textContent = 'Email to Customer';
        }
    }
}

// --- Equipment Item Management ---
function renumberEquipmentItems() {
    const list = document.getElementById('equipment-list');
    const items = list.getElementsByClassName('equipment-item');
    Array.from(items).forEach((item) => {
        const nameInput = item.querySelector('[data-field="name"]');
        if (nameInput) window.updateItemHeader(nameInput);
    });
}

window.toggleItemCollapse = (header) => {
    const content = header.nextElementSibling;
    const icon = header.querySelector('svg');
    content.classList.toggle('hidden');
    if (content.classList.contains('hidden')) {
        icon.style.transform = 'rotate(-90deg)';
    } else {
        icon.style.transform = 'rotate(0deg)';
    }
};

window.toggleAllItems = (btn) => {
    const list = document.getElementById('equipment-list');
    const items = list.querySelectorAll('.equipment-item');
    const isExpanding = btn.textContent.trim() === 'Expand All';

    items.forEach(item => {
        const header = item.querySelector('[onclick^="window.toggleItemCollapse"]');
        if (header) {
            const content = header.nextElementSibling;
            const icon = header.querySelector('svg');
            if (isExpanding) {
                if (content) content.classList.remove('hidden');
                if (icon) icon.style.transform = 'rotate(0deg)';
            } else {
                if (content) content.classList.add('hidden');
                if (icon) icon.style.transform = 'rotate(-90deg)';
            }
        }
    });

    btn.textContent = isExpanding ? 'Collapse All' : 'Expand All';
};

window.clearAllItems = async () => {
    const list = document.getElementById('equipment-list');
    if (list.children.length === 0) return;

    const confirmed = await showConfirm("Are you sure you want to remove all equipment items? This action cannot be undone.", "Clear All Items");
    if (confirmed) {
        list.innerHTML = '';
    }
};

window.duplicateEquipmentItem = (button) => {
    const item = button.closest('.equipment-item');
    const data = {
        name: item.querySelector('[data-field="name"]').value,
        make: item.querySelector('[data-field="make"]').value,
        model: item.querySelector('[data-field="model"]').value,
        sn: item.querySelector('[data-field="sn"]').value,
        id_no: item.querySelector('[data-field="id_no"]').value,
        notes: item.querySelector('[data-field="notes"]').value,
        calibType: item.querySelector('[data-field="calib-type"]').value,
        sampleType: item.querySelector('[data-field="calib-sample-type"]').value,
        sampleName: item.querySelector('[data-field="calib-sample-name"]').value
    };
    addEquipmentItem(data);
    showAlert("Item duplicated successfully.", "Success");
};

window.updateItemHeader = (input) => {
    const item = input.closest('.equipment-item');
    if (!item) return;
    const index = Array.from(document.getElementById('equipment-list').children).indexOf(item) + 1;
    const name = item.querySelector('[data-field="name"]').value.trim();
    const make = item.querySelector('[data-field="make"]').value.trim();
    const model = item.querySelector('[data-field="model"]').value.trim();

    const titleEl = item.querySelector('.item-header-title');
    let titleText = `Item #${index}`;

    const details = [name, make, model].filter(Boolean).join(' / ');
    if (details) {
        titleText += ` - ${details}`;
    }

    titleEl.textContent = titleText;
};

window.removeEquipmentItem = (button) => {
    button.closest('.equipment-item').remove();
    renumberEquipmentItems();
};

window.handleEquipmentNameInput = (input) => {
    window.updateItemHeader(input);

    const value = input.value.toLowerCase().trim();
    const suggestionsList = input.nextElementSibling;

    if (!suggestionsList || !suggestionsList.classList.contains('suggestions-list')) return;

    suggestionsList.innerHTML = '';
    suggestionsList.classList.add('hidden');

    if (value.length < 2) return;

    const matches = [];
    if (calibrationData) {
        for (const calibType in calibrationData) {
            for (const sampleType in calibrationData[calibType]) {
                for (const sampleName in calibrationData[calibType][sampleType]) {
                    if (sampleName.toLowerCase().includes(value) || sampleType.toLowerCase().includes(value)) {
                        matches.push({
                            name: sampleName,
                            calibType,
                            sampleType
                        });
                    }
                }
            }
        }
    }

    if (matches.length > 0) {
        suggestionsList.classList.remove('hidden');
        // Sort matches: exact match first, then starts with, then alphabetical
        matches.sort((a, b) => {
            const aName = a.name.toLowerCase();
            const bName = b.name.toLowerCase();
            if (aName === value) return -1;
            if (bName === value) return 1;
            if (aName.startsWith(value) && !bName.startsWith(value)) return -1;
            if (!aName.startsWith(value) && bName.startsWith(value)) return 1;
            return aName.localeCompare(bName);
        });

        matches.slice(0, 10).forEach(match => {
            const div = document.createElement('div');
            div.className = 'p-2 hover:bg-blue-50 cursor-pointer text-sm border-b last:border-b-0 text-gray-700';
            div.innerHTML = `<strong>${match.name}</strong> <span class="text-xs text-gray-500 block md:inline">(${match.calibType} &rsaquo; ${match.sampleType})</span>`;
            div.onclick = () => {
                input.value = match.name;
                window.updateItemHeader(input);
                suggestionsList.classList.add('hidden');

                const itemBlock = input.closest('.equipment-item');
                const calibTypeSelect = itemBlock.querySelector('[data-field="calib-type"]');
                const sampleTypeSelect = itemBlock.querySelector('[data-field="calib-sample-type"]');
                const sampleNameSelect = itemBlock.querySelector('[data-field="calib-sample-name"]');

                calibTypeSelect.value = match.calibType;
                populateDependentDropdowns(calibTypeSelect, 'calib-sample-type');

                sampleTypeSelect.value = match.sampleType;
                populateDependentDropdowns(sampleTypeSelect, 'calib-sample-name');

                sampleNameSelect.value = match.name;
                showServicesForSample(sampleNameSelect);
            };
            suggestionsList.appendChild(div);
        });
    }
};

// Close suggestions when clicking outside
document.addEventListener('click', (e) => {
    if (!e.target.closest('.suggestions-list') && !e.target.matches('input[data-field="name"]')) {
        document.querySelectorAll('.suggestions-list').forEach(el => el.classList.add('hidden'));
    }
});

window.handleImagePreview = (input) => {
    const container = input.nextElementSibling;
    container.innerHTML = '';
    if (input.files.length > 3) {
        showAlert("You can only upload a maximum of 3 images per item.");
        input.value = '';
        return;
    }
    Array.from(input.files).forEach(file => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = document.createElement('img');
            img.src = e.target.result;
            img.className = 'h-16 w-16 object-cover rounded-md border shadow-sm cursor-pointer hover:opacity-80 transition-opacity';
            img.title = "Click to preview";
            img.onclick = () => window.openImagePreviewModal(e.target.result);
            container.appendChild(img);
        };
        reader.readAsDataURL(file);
    });
};

function populateDependentDropdowns(sourceElement, targetField) { // This is correct
    if (isRendering) return;
    const itemBlock = sourceElement.closest('.equipment-item');

    // Clear services if the main type changes to ensure the lab matches the services
    if (sourceElement.dataset.field === 'calib-type') {
        const tableBody = itemBlock.querySelector('[data-table="services"]');
        if (tableBody) tableBody.innerHTML = '';
    }

    const targetDropdown = itemBlock.querySelector(`[data-field="${targetField}"]`);
    const typeDropdown = itemBlock.querySelector('[data-field="calib-type"]');
    const sampleTypeDropdown = itemBlock.querySelector('[data-field="calib-sample-type"]');

    targetDropdown.innerHTML = `<option value="">-- Select ${targetField.replace('calib-', '').replace('-', ' ')} --</option>`;

    let options = [];
    if (targetField === 'calib-sample-type') {
        const selectedType = typeDropdown.value;
        if (selectedType && calibrationData[selectedType]) {
            options = Object.keys(calibrationData[selectedType]);
        }
        // Also reset the sample name dropdown
        itemBlock.querySelector('[data-field="calib-sample-name"]').innerHTML = '<option value="">-- Select Sample Name --</option>';
    } else if (targetField === 'calib-sample-name') {
        const selectedType = typeDropdown.value;
        const selectedSampleType = sampleTypeDropdown.value;
        if (selectedType && selectedSampleType && calibrationData[selectedType][selectedSampleType]) {
            options = Object.keys(calibrationData[selectedType][selectedSampleType]);
        }
    }

    targetDropdown.innerHTML += options.sort().map(opt => `<option value="${opt.replace(/"/g, '&quot;')}">${opt}</option>`).join('');
};

function showServicesForSample(selectElement) { // This is correct
    if (isRendering) return;
    const itemBlock = selectElement.closest('.equipment-item');
    const type = itemBlock.querySelector('[data-field="calib-type"]').value;
    const sampleType = itemBlock.querySelector('[data-field="calib-sample-type"]').value;
    const sampleName = selectElement.value;
    const tableBody = itemBlock.querySelector('[data-table="services"]');

    // Clear existing rows
    tableBody.innerHTML = '';

    if (!type || !sampleType || !sampleName) {
        return; // Do nothing if selection is incomplete
    }

    const services = calibrationData[type][sampleType][sampleName];

    services.forEach(service => {
        const newRow = document.createElement('tr');
        newRow.className = 'service-row';
        newRow.dataset.sampleName = sampleName;
        newRow.dataset.range = service.range;
        newRow.dataset.method = service.method;
        newRow.dataset.fee = service.fee;

        newRow.innerHTML = `
            <td class="p-2 border">${sampleName}</td>
            <td class="p-2 border">${service.range || '-'}</td>
            <td class="p-2 border">${service.method || '-'}</td>
            <td class="p-2 border fee-cell hidden">${parseFloat(service.fee).toFixed(2)}</td>
            <td class="p-2 border">
                <input type="number" value="1" min="1" data-field="quantity" oninput="updateServiceTotal(this)" class="w-full p-1 border rounded-md">
            </td>
            <td class="p-2 border total-fee-cell hidden">${parseFloat(service.fee).toFixed(2)}</td>
            <td class="p-2 border text-center">
                <button type="button" onclick="window.removeServiceRow(this)" class="text-red-500 hover:text-red-700 font-bold">✖</button>
            </td>
        `;
        tableBody.appendChild(newRow);
    });
};

function updateServiceTotal(quantityInput) {
    if (isRendering) return;
    const row = quantityInput.closest('tr');
    const fee = parseFloat(row.dataset.fee) || 0;
    const quantity = parseInt(quantityInput.value, 10) || 0;
    const totalFeeCell = row.querySelector('.total-fee-cell');
    totalFeeCell.textContent = (fee * quantity).toFixed(2);
};

function updateServiceTotalInDetails(inputElement) {
    if (isRendering) return;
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

function removeServiceRow(button) {
    button.closest('tr').remove();
};

function addEquipmentItem(data = null, shouldFocus = true) {
    console.log("addEquipmentItem called. Current calibrationData:", calibrationData);
    const list = document.getElementById('equipment-list');

    // Collapse existing items
    const existingItems = list.querySelectorAll('.equipment-item');
    existingItems.forEach(item => {
        const header = item.querySelector('[onclick^="window.toggleItemCollapse"]');
        if (header) {
            const content = header.nextElementSibling;
            const icon = header.querySelector('svg');
            if (content && !content.classList.contains('hidden')) {
                content.classList.add('hidden');
                if (icon) icon.style.transform = 'rotate(-90deg)';
            }
        }
    });

    const itemCount = list.querySelectorAll('.equipment-item').length;
    const item = document.createElement('div');
    item.className = 'equipment-item mb-4 border rounded-lg shadow-sm bg-white overflow-hidden';

    const safeVal = (val) => val ? String(val).replace(/"/g, '&quot;') : '';

    let headerText = `Item #${itemCount + 1}`;
    if (data) {
        const details = [data.name, data.make, data.model].filter(Boolean).join(' / ');
        if (details) headerText += ` - ${details}`;
    }

    item.innerHTML = `
        <div class="flex justify-between items-center p-4 bg-gray-100 cursor-pointer hover:bg-gray-200 transition-colors" onclick="window.toggleItemCollapse(this)">
            <div class="flex items-center gap-2 overflow-hidden">
                 <svg class="w-4 h-4 transform transition-transform duration-200 text-gray-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
                 <h4 class="font-bold text-lg text-gray-700 item-header-title truncate">${headerText}</h4>
            </div>
            <div class="flex items-center gap-2">
                <button type="button" onclick="event.stopPropagation(); duplicateEquipmentItem(this)" class="bg-blue-500 text-white rounded-full w-6 h-6 flex items-center justify-center hover:bg-blue-600 transition-colors" title="Duplicate Item">
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                </button>
                <button type="button" onclick="event.stopPropagation(); removeEquipmentItem(this)" class="bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center font-bold hover:bg-red-600 flex-shrink-0" title="Remove Item">-</button>
            </div>
        </div>
        <div class="p-4 space-y-4 bg-white border-t">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 pb-4 border-b">
                <div class="md:col-span-2 relative">
                    <input type="text" placeholder="Equipment Name *" class="w-full p-2 border rounded-md" data-field="name" value="${safeVal(data?.name)}" required oninput="window.handleEquipmentNameInput(this)" autocomplete="off">
                    <div class="suggestions-list absolute z-20 bg-white border border-gray-300 w-full rounded-md shadow-lg max-h-60 overflow-y-auto hidden mt-1"></div>
                </div>
                <input type="text" placeholder="Make *" class="p-2 border rounded-md" data-field="make" value="${safeVal(data?.make)}" oninput="window.updateItemHeader(this)" required>
                <input type="text" placeholder="Model *" class="p-2 border rounded-md" data-field="model" value="${safeVal(data?.model)}" oninput="window.updateItemHeader(this)" required>
                <input type="text" placeholder="SN" class="p-2 border rounded-md" data-field="sn" value="${safeVal(data?.sn)}">
                <input type="text" placeholder="ID No." class="p-2 border rounded-md" data-field="id_no" value="${safeVal(data?.id_no)}">
                <div class="md:col-span-2">
                    <label class="block text-xs font-medium text-gray-500 mb-1">Attach Images (Max 3)</label>
                    <input type="file" accept="image/*" multiple class="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100" data-field="images" onchange="window.handleImagePreview(this)">
                    <div class="image-preview-container flex gap-2 mt-2 overflow-x-auto"></div>
                </div>
                <textarea placeholder="Test or Calibration Points/Denomination" class="p-2 border rounded-md md:col-span-2" data-field="notes" rows="2">${safeVal(data?.notes)}</textarea>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2">
                <select data-field="calib-type" class="p-2 border rounded-md" onchange="populateDependentDropdowns(this, 'calib-sample-type')">
                    <option value="">-- Select Calibration Type --</option>
                </select>
                <select data-field="calib-sample-type" class="p-2 border rounded-md" onchange="populateDependentDropdowns(this, 'calib-sample-name')">
                    <option value="">-- Select Sample Type --</option> 
                </select>
                <select data-field="calib-sample-name" class="p-2 border rounded-md md:col-span-2" onchange="showServicesForSample(this)">
                    <option value="">-- Select Sample Name --</option>
                </select>
            </div>
            <div class="overflow-x-auto">
                <table class="w-full text-sm text-left border-collapse">
                    <thead class="bg-gray-200">
                        <tr>
                            <th class="p-2 border">Service Name</th>
                            <th class="p-2 border">Range/Capacity</th>
                            <th class="p-2 border">Method</th>
                            <th class="p-2 border hidden">Fee (PHP)</th>
                            <th class="p-2 border w-24">Quantity</th>
                            <th class="p-2 border hidden">Total Fee (PHP)</th>
                            <th class="p-2 border w-12"></th>
                        </tr>
                    </thead>
                    <tbody data-table="services">
                        <!-- Service rows will be added here -->
                    </tbody>
                </table>
            </div>
        </div>
    `;
    list.appendChild(item);

    // Now populate the first dropdown
    const calibTypeDropdown = item.querySelector('[data-field="calib-type"]');
    const calibTypeOptions = Object.keys(calibrationData).sort().map(type => `<option value="${type.replace(/"/g, '&quot;')}">${type}</option>`).join('');
    calibTypeDropdown.innerHTML += calibTypeOptions;

    // Auto-populate dropdowns if data is provided (for Bulk Upload)
    if (data && data.calibType && calibrationData[data.calibType]) {
        calibTypeDropdown.value = data.calibType;
        populateDependentDropdowns(calibTypeDropdown, 'calib-sample-type');

        const sampleTypeDropdown = item.querySelector('[data-field="calib-sample-type"]');
        if (data.sampleType && calibrationData[data.calibType][data.sampleType]) {
            sampleTypeDropdown.value = data.sampleType;
            populateDependentDropdowns(sampleTypeDropdown, 'calib-sample-name');

            const sampleNameDropdown = item.querySelector('[data-field="calib-sample-name"]');
            if (data.sampleName && calibrationData[data.calibType][data.sampleType][data.sampleName]) {
                sampleNameDropdown.value = data.sampleName;
                showServicesForSample(sampleNameDropdown);
            }
        }
    }

    if (shouldFocus) {
        setTimeout(() => {
            item.scrollIntoView({ behavior: 'smooth', block: 'center' });
            const nameInput = item.querySelector('[data-field="name"]');
            if (nameInput) nameInput.focus();
        }, 100);
    }
};

window.addEquipmentItem = addEquipmentItem;

window.downloadCSVTemplate = () => {
    const headers = ["Equipment Name", "Make", "Model", "Serial Number", "ID Number", "Calibration Type", "Sample Type", "Sample Name", "Notes"];
    const csvContent = "data:text/csv;charset=utf-8," + headers.join(",");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "nml_equipment_template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};

window.handleBulkUpload = (input) => {
    const file = input.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
        const text = e.target.result;
        const rows = text.split('\n').map(row => row.trim()).filter(row => row);
        const dataRows = rows.slice(1); // Skip header

        if (dataRows.length === 0) {
            showAlert("CSV file is empty or invalid.");
            return;
        }

        let addedCount = 0;
        let unmappedCount = 0;

        dataRows.forEach(row => {
            // Split by comma, handling quotes roughly
            const cols = row.split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/).map(col => col.replace(/^"|"$/g, '').trim());
            if (cols.length >= 1) {
                const itemData = {
                    name: cols[0], make: cols[1], model: cols[2], sn: cols[3], id_no: cols[4],
                    calibType: cols[5], sampleType: cols[6], sampleName: cols[7], notes: cols[8]
                };
                addEquipmentItem(itemData, false);
                addedCount++;

                // Check if the calibration type exists in our data
                if (itemData.calibType && (!calibrationData || !calibrationData[itemData.calibType])) {
                    unmappedCount++;
                }
            }
        });

        let message = `Successfully added ${addedCount} items from CSV.`;
        if (unmappedCount > 0) {
            message += `\n\nNote: ${unmappedCount} items have Calibration Types that are not in our list. Please manually select the correct Laboratory/Type for these items.`;
        }
        showAlert(message, "Bulk Upload Complete");
        input.value = '';
    };
    reader.readAsText(file);
};

// --- UI LOGIC: NEW QUOTE FORM ---
async function generateNewQuoteId() {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const dateString = `${yyyy}${mm}${dd}`;

    const counterRef = doc(db, `artifacts/${appId}/public/data/counters`, 'dailyQuoteCounter');

    try {
        const newId = await runTransaction(db, async (transaction) => {
            const counterDoc = await transaction.get(counterRef);

            let newCount = 1;
            if (counterDoc.exists()) {
                const data = counterDoc.data();
                if (data.date === dateString) {
                    newCount = data.count + 1;
                }
            }

            transaction.set(counterRef, { date: dateString, count: newCount });

            const series = String(newCount).padStart(4, '0');
            return `NMLQ${dateString}${series}`;
        });
        return newId;
    } catch (error) {
        console.error("Transaction for new quote ID failed: ", error);
        return null;
    }
}

function resetQuoteForm() {
    document.getElementById('quote-form').reset();
    document.getElementById('equipment-list').innerHTML = '';
}

document.getElementById('quote-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentUser) {
        showAlert("Please sign in to submit a quote.", "Authentication Required");
        handleNewQuoteRequest();
        return;
    }

    showSpinner(true, 'Generating Transaction ID...');
    const quoteId = await generateNewQuoteId();
    if (!quoteId) {
        showAlert("Could not generate a Transaction ID. Please try again.");
        showSpinner(false);
        return;
    }

    showSpinner(true, 'Saving quote...');

    try {
        const equipmentItems = [];
        const itemNodes = document.querySelectorAll('#equipment-list > .equipment-item');

        for (const itemNode of itemNodes) {
            const name = itemNode.querySelector('[data-field="name"]').value;
            const laboratory = itemNode.querySelector('[data-field="calib-type"]').value;
            if (name) {
                const services = [];
                itemNode.querySelectorAll('.service-row').forEach(serviceRow => {
                    const quantity = parseInt(serviceRow.querySelector('[data-field="quantity"]').value, 10) || 1;
                    const price = parseFloat(serviceRow.dataset.fee) || 0;
                    services.push({
                        id: uuid.v4(),
                        serviceName: serviceRow.dataset.sampleName,
                        range: serviceRow.dataset.range || '',
                        method: serviceRow.dataset.method || '',
                        price: price,
                        quantity: quantity,
                        staffNotes: '',
                        isReady: false,
                        readyBy: '',
                        readyAt: null,
                        assignedStaff: '',
                        isOnsite: false,
                        onsiteFee: 0,
                        serviceOffered: true
                    });
                });

                // Handle Image Uploads
                const imageInput = itemNode.querySelector('[data-field="images"]');
                const imageUrls = [];
                if (imageInput && imageInput.files.length > 0) {
                    for (let i = 0; i < imageInput.files.length; i++) {
                        const file = imageInput.files[i];
                        // Compress before upload
                        const compressedFile = await compressImage(file);

                        // Use a UUID for the filename to guarantee uniqueness and avoid issues with special characters in original filenames.
                        const fileExtension = compressedFile.name.split('.').pop() || 'jpg';
                        const uniqueFileName = `${uuid.v4()}.${fileExtension}`;

                        const renamedFile = new File([compressedFile], uniqueFileName, { type: compressedFile.type });
                        const url = await uploadFileToDrive(renamedFile, `quote_attachments/${quoteId}`);
                        imageUrls.push(url);
                    }
                }

                equipmentItems.push({
                    id: uuid.v4(),
                    name: name, // This is correct
                    laboratory: laboratory,
                    make: itemNode.querySelector('[data-field="make"]').value,
                    model: itemNode.querySelector('[data-field="model"]').value,
                    sn: itemNode.querySelector('[data-field="sn"]').value,
                    id_no: itemNode.querySelector('[data-field="id_no"]').value,
                    notes: itemNode.querySelector('[data-field="notes"]').value, // Test Points
                    imageUrls: imageUrls, // New Array field
                    imageUrl: imageUrls.length > 0 ? imageUrls[0] : '', // Fallback for legacy
                    services: services,
                });
            }
        }

        if (equipmentItems.length === 0) {
            throw new Error("Please add at least one piece of equipment.");
        }

        const quoteData = {
            creatorId: currentUser.uid,
            salutation: document.getElementById('salutation').value,
            customerName: document.getElementById('customerName').value,
            customerPosition: document.getElementById('customerPosition').value,
            companyName: document.getElementById('companyName').value,
            customerAddress: document.getElementById('customerAddress').value,
            customerEmail: document.getElementById('customerEmail').value,
            equipment: equipmentItems,
            status: 'New Request',
            cancellationReason: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            isArchived: false,
            logs: [
                { action: 'Quote Created', user: 'Customer', timestamp: new Date() }
            ],
            messages: [],
            totalPrice: 0,
        };

        await setDoc(doc(db, `artifacts/${appId}/public/data/quotations`, quoteId), quoteData);

        // Send email notification to customer
        await sendNewQuoteNotificationEmail(quoteId, quoteData);

        sessionStorage.setItem('showSuccessMessage', 'true');
        router.navigate(`/quote/${quoteId}`);
    } catch (error) {
        console.error("Error creating quote: ", error);
        showAlert(error.message || "Could not submit your quote. Please try again.");
    } finally {
        showSpinner(false);
    }
});

// --- CUSTOMER QUOTE HISTORY ---
async function loadCustomerQuotes() {
    if (!currentUser) return;
    const container = document.getElementById('customer-quotes-list');
    const wrapper = document.getElementById('customer-quotes-container');
    if (!container || !wrapper) return;

    container.innerHTML = '<div class="p-8 text-center text-gray-500">Loading your quotes...</div>';
    wrapper.classList.remove('hidden');

    const q = query(
        collection(db, `artifacts/${appId}/public/data/quotations`),
        where("creatorId", "==", currentUser.uid)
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
                        <th class="py-3 px-4">Items</th>
                        <th class="py-3 px-4">Status</th>
                        <th class="py-3 px-4 text-right">Action</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-gray-100">
        `;

        const quotes = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        quotes.sort((a, b) => (b.createdAt?.toDate() || 0) - (a.createdAt?.toDate() || 0));

        const statusColors = {
            'Completed': 'bg-green-100 text-green-800',
            'Canceled': 'bg-red-100 text-red-800',
            'New Request': 'bg-blue-100 text-blue-800',
            'default': 'bg-yellow-100 text-yellow-800'
        };

        quotes.forEach(quote => {
            const statusClass = statusColors[quote.status] || statusColors['default'];
            const itemCount = (quote.equipment || []).length;
            html += `
                <tr class="hover:bg-gray-50 transition-colors">
                    <td class="py-3 px-4">${quote.createdAt ? quote.createdAt.toDate().toLocaleDateString() : 'N/A'}</td>
                    <td class="py-3 px-4 font-mono text-gray-600">${quote.id}</td>
                    <td class="py-3 px-4 text-gray-600">${itemCount}</td>
                    <td class="py-3 px-4"><span class="px-2 py-1 rounded-full text-xs font-semibold ${statusClass}">${quote.status}</span></td>
                    <td class="py-3 px-4 text-right">
                        <button onclick="router.navigate('/quote/${quote.id}')" class="text-blue-600 hover:text-blue-800 font-medium">View Details</button>
                    </td>
                </tr>
            `;
        });

        html += `</tbody></table>`;
        container.innerHTML = html;

    } catch (error) {
        console.error("Error loading customer quotes:", error);
        container.innerHTML = '<div class="p-8 text-center text-red-500">Failed to load quotes. Please try refreshing the page.</div>';
    }
}

// --- CUSTOMER DASHBOARD ---
async function loadCustomerDashboard() {
    if (!currentUser) return;
    const container = document.getElementById('customer-dashboard-list');
    if (!container) return;

    container.innerHTML = '<div class="p-8 text-center text-gray-500">Loading your quotes...</div>';

    const q = query(
        collection(db, `artifacts/${appId}/public/data/quotations`),
        where("creatorId", "==", currentUser.uid)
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
                        <th class="py-3 px-4">Items</th>
                        <th class="py-3 px-4">Status</th>
                        <th class="py-3 px-4 text-right">Action</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-gray-100">
        `;

        const quotes = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        quotes.sort((a, b) => (b.createdAt?.toDate() || 0) - (a.createdAt?.toDate() || 0));

        const statusColors = {
            'Completed': 'bg-green-100 text-green-800',
            'Canceled': 'bg-red-100 text-red-800',
            'New Request': 'bg-blue-100 text-blue-800',
            'default': 'bg-yellow-100 text-yellow-800'
        };

        quotes.forEach(quote => {
            const statusClass = statusColors[quote.status] || statusColors['default'];
            const itemCount = (quote.equipment || []).length;
            html += `
                <tr class="hover:bg-gray-50 transition-colors">
                    <td class="py-3 px-4">${quote.createdAt ? quote.createdAt.toDate().toLocaleDateString() : 'N/A'}</td>
                    <td class="py-3 px-4 font-mono text-gray-600">${quote.id}</td>
                    <td class="py-3 px-4 text-gray-600">${itemCount}</td>
                    <td class="py-3 px-4"><span class="px-2 py-1 rounded-full text-xs font-semibold ${statusClass}">${quote.status}</span></td>
                    <td class="py-3 px-4 text-right">
                        <button onclick="router.navigate('/quote/${quote.id}')" class="text-blue-600 hover:text-blue-800 font-medium">View Details</button>
                    </td>
                </tr>
            `;
        });

        html += `</tbody></table>`;
        container.innerHTML = html;

    } catch (error) {
        console.error("Error loading customer dashboard:", error);
        container.innerHTML = '<div class="p-8 text-center text-red-500">Failed to load quotes. Please try refreshing the page.</div>';
    }
}

// --- UI LOGIC: FIND QUOTE ---
document.getElementById('find-quote-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const quoteId = document.getElementById('find-quote-id').value.trim();
    if (!quoteId) {
        showAlert("Please enter a Transaction ID.");
        return;
    }
    // Just navigate. The router's hashchange listener will handle the rest.
    router.navigate(`/quote/${quoteId}`);
});

// --- UI LOGIC: ADMIN DASHBOARD & REPORTS ---
if (searchBar) searchBar.addEventListener('input', () => filterAndRenderQuotes());
if (dashboardLabFilter) dashboardLabFilter.addEventListener('change', () => filterAndRenderQuotes());
if (dashboardAssignedMe) dashboardAssignedMe.addEventListener('change', () => filterAndRenderQuotes());
if (dashboardDateFilter) dashboardDateFilter.addEventListener('change', () => filterAndRenderQuotes());
if (dashboardPerPage) dashboardPerPage.addEventListener('change', () => {
    dashboardItemsPerPage = parseInt(dashboardPerPage.value);
    dashboardCurrentPage = 1;
    filterAndRenderQuotes();
});
if (prevPageBtn) prevPageBtn.addEventListener('click', () => { if (dashboardCurrentPage > 1) { dashboardCurrentPage--; filterAndRenderQuotes(); } });
if (nextPageBtn) nextPageBtn.addEventListener('click', () => { dashboardCurrentPage++; filterAndRenderQuotes(); });

const handleFilterChange = () => {
    const monthValue = monthFilter.value;
    const sectionValue = sectionFilter.value;
    let monthFilterValue = null;
    if (monthValue !== 'all') {
        const [year, month] = monthValue.split('-').map(Number);
        monthFilterValue = { year, month };
    }
    loadReports(monthFilterValue, sectionValue);
};

monthFilter.addEventListener('change', handleFilterChange);
sectionFilter.addEventListener('change', handleFilterChange);
exportCsvBtn.addEventListener('click', () => {
    const monthValue = monthFilter.value;
    const sectionValue = sectionFilter.value;
    let filteredForExport = allQuotesDataCache;

    if (monthValue !== 'all') {
        const [year, month] = monthValue.split('-').map(Number);
        filteredForExport = filteredForExport.filter(quote => {
            if (!quote.createdAt) return false;
            const quoteDate = quote.createdAt.toDate();
            return quoteDate.getFullYear() === year && (quoteDate.getMonth() + 1) === month;
        });
    }
    if (sectionValue !== 'all') {
        filteredForExport = filteredForExport.filter(quote =>
            quote.equipment.some(item => item.assignedStaff && staffList[item.assignedStaff] === sectionValue)
        );
    }

    exportReportsToCSV(filteredForExport);
});

function exportReportsToCSV(quotes) {
    if (quotes.length === 0) {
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

                // Calculate item fee (sum of services + onsite)
                const itemFee = (item.services || []).reduce((sum, s) => sum + ((s.price || 0) * (s.quantity || 1)), 0) + (item.onsiteFee || 0);

                const row = [
                    `"${quote.id}"`,
                    quote.status,
                    `"${quote.customerName}"`,
                    `"${quote.companyName}"`,
                    `"${item.name.replace(/"/g, '""')}"`,
                    itemFee.toFixed(2),
                    `"${assignedStaffName}"`,
                    quote.totalPrice || 0,
                    quote.createdAt ? quote.createdAt.toDate().toLocaleDateString() : ''
                ];
                csvContent += row.join(",") + "\r\n";
            });
        } else {
            // Handle empty equipment case if necessary, or just skip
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

async function initializeReportsPage() {
    showSpinner(true, 'Initializing Reports...');
    try {
        const quotesRef = collection(db, `artifacts/${appId}/public/data/quotations`);
        const querySnapshot = await getDocs(quotesRef);
        allQuotesDataCache = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        populateMonthFilter(allQuotesDataCache);
        populateSectionFilter();

        const now = new Date();
        const currentMonthValue = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

        if (Array.from(monthFilter.options).some(opt => opt.value === currentMonthValue)) {
            monthFilter.value = currentMonthValue;
            loadReports({ year: now.getFullYear(), month: now.getMonth() + 1 }, 'all');
        } else {
            monthFilter.value = 'all';
            loadReports(null, 'all');
        }

    } catch (error) {
        console.error("Failed to initialize reports:", error);
        document.getElementById('reports-content').innerHTML = '<p class="text-red-500">Could not initialize report data.</p>';
    } finally {
        showSpinner(false);
    }
}

function populateMonthFilter(quotes) {
    const filterSelect = document.getElementById('month-filter');
    filterSelect.innerHTML = ''; // Clear existing options

    const monthOptions = new Set();
    quotes.forEach(quote => {
        if (quote.createdAt) {
            const date = quote.createdAt.toDate();
            const year = date.getFullYear();
            const month = date.getMonth() + 1;
            monthOptions.add(`${year}-${String(month).padStart(2, '0')}`);
        }
    });

    const sortedMonths = Array.from(monthOptions).sort().reverse();

    let optionsHtml = '<option value="all">All Time</option>';
    const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

    sortedMonths.forEach(monthStr => {
        const [year, month] = monthStr.split('-');
        optionsHtml += `<option value="${monthStr}">${monthNames[parseInt(month) - 1]} ${year}</option>`;
    });

    filterSelect.innerHTML = optionsHtml;
}

function populateSectionFilter() {
    const filterSelect = document.getElementById('section-filter');
    const sections = new Set(Object.values(staffList));
    let optionsHtml = '<option value="all">All Sections</option>';
    sections.forEach(section => {
        optionsHtml += `<option value="${section}">${section}</option>`;
    });
    filterSelect.innerHTML = optionsHtml;
}

function renderMonthlyQuotesChart(quotes) {
    const ctx = document.getElementById('monthly-quotes-chart').getContext('2d');

    const counts = {};
    quotes.forEach(quote => {
        if (quote.createdAt) {
            const date = quote.createdAt.toDate();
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

    // Destroy previous chart instance if it exists to prevent flickering
    if (window.myMonthlyChart) {
        window.myMonthlyChart.destroy();
    }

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
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        stepSize: 1
                    }
                }
            },
            plugins: {
                legend: {
                    display: false
                }
            }
        }
    });
}

function loadReports(monthFilter = null, sectionFilter = 'all') {
    const reportsContent = document.getElementById('reports-content');
    reportsContent.innerHTML = '<p>Loading report data...</p>';

    if (!allQuotesDataCache) {
        reportsContent.innerHTML = '<p class="text-red-500">Report data not loaded. Please refresh.</p>';
        return;
    }

    let filteredQuotes = allQuotesDataCache;
    let dateSubtext = 'All-time';

    // Top 10 Items Logic
    const itemCounts = {};
    filteredQuotes.forEach(quote => {
        if (quote.equipment) {
            quote.equipment.forEach(item => {
                const name = item.name || 'Unknown';
                itemCounts[name] = (itemCounts[name] || 0) + 1;
            });
        }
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

    if (monthFilter) {
        filteredQuotes = filteredQuotes.filter(quote => {
            if (!quote.createdAt) return false;
            const quoteDate = quote.createdAt.toDate();
            return quoteDate.getFullYear() === monthFilter.year && (quoteDate.getMonth() + 1) === monthFilter.month;
        });
        const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        dateSubtext = `For ${monthNames[monthFilter.month - 1]} ${monthFilter.year}`;
    }

    if (sectionFilter !== 'all') {
        filteredQuotes = filteredQuotes.filter(quote =>
            quote.equipment.some(item => item.assignedStaff && staffList[item.assignedStaff] === sectionValue)
        );
    }

    let totalQuotes = 0;
    const statusCounts = {};
    let totalRevenue = 0;
    const completionTimes = [];

    filteredQuotes.forEach(quote => {
        totalQuotes++;
        statusCounts[quote.status] = (statusCounts[quote.status] || 0) + 1;

        if (quote.status === 'Completed') {
            totalRevenue += quote.totalPrice || 0;
            if (quote.createdAt && quote.updatedAt) {
                const startTime = quote.createdAt.toDate();
                const endTime = quote.updatedAt.toDate();
                const timeDiff = endTime.getTime() - startTime.getTime();
                completionTimes.push(timeDiff);
            }
        }
    });

    let avgCompletionTime = 'N/A';
    if (completionTimes.length > 0) {
        const totalMillis = completionTimes.reduce((sum, time) => sum + time, 0);
        const avgMillis = totalMillis / completionTimes.length;
        const avgDays = avgMillis / (1000 * 60 * 60 * 24);
        avgCompletionTime = `${avgDays.toFixed(1)} days`;
    }

    const renderCard = (title, value, subtext) => `
        <div class="bg-gray-50 p-6 rounded-lg border">
            <h3 class="text-gray-500 text-sm font-medium uppercase">${title}</h3>
            <p class="text-3xl font-bold text-gray-800 mt-2">${value}</p>
            <p class="text-gray-500 text-sm mt-1">${subtext}</p>
        </div>
    `;

    reportsContent.innerHTML = `
        ${renderCard('Total Quotes', totalQuotes, `${dateSubtext} quote requests`)}
        ${renderCard('Completed Revenue', `Php ${totalRevenue.toFixed(2)}`, `From completed quotes ${dateSubtext}`)}
        ${renderCard('Avg. Completion Time', avgCompletionTime, `From request to completion ${dateSubtext}`)}
        <div class="bg-gray-50 p-6 rounded-lg border md:col-span-2 lg:col-span-1">
                <h3 class="text-gray-500 text-sm font-medium uppercase mb-3">Quotes by Status (${dateSubtext})</h3>
                <div class="space-y-2">
                    ${Object.keys(statusCounts).length > 0 ? Object.entries(statusCounts).map(([status, count]) => `
                        <div class="flex justify-between items-center text-sm">
                            <span class="font-medium text-gray-700">${status}</span>
                            <span class="font-bold text-blue-600 px-2 py-1 bg-blue-100 rounded-full">${count}</span>
                        </div>
                    `).join('') : '<p class="text-sm text-gray-500">No data for this period.</p>'}
                </div>
        </div>
    `;

    renderMonthlyQuotesChart(filteredQuotes);
}

function filterAndRenderQuotes() {
    const filterEl = document.getElementById('dashboard-lab-filter');
    const searchTerm = searchBar.value.toLowerCase();
    const selectedLab = filterEl ? filterEl.value : 'all';
    const assignedMe = dashboardAssignedMe ? dashboardAssignedMe.checked : false;
    const dateFilter = dashboardDateFilter ? dashboardDateFilter.value : null;
    const pendingStatuses = ['New Request', 'Pending Customer Info', 'Pending Pricing'];

    // Helper to determine item lab (simplified version of renderQuoteDetails logic)
    const getItemLab = (item) => {
        // Note: With multiple staff, this inference is less precise, but we check if ANY assigned staff belongs to the selected lab
        const assigned = getAssignedStaffArray(item);
        if (assigned.length > 0) {
            const found = assigned.find(email => staffList[email] === selectedLab);
            if (found) return staffList[found];
            // If selectedLab is 'all', just return the lab of the first staff
            if (selectedLab === 'all' && staffList[assigned[0]]) return staffList[assigned[0]];
        }

        if (item.laboratory) return item.laboratory;
        // Simple inference fallback
        if (item.services && item.services.length > 0 && calibrationData) {
            for (const [lab, subTypes] of Object.entries(calibrationData)) {
                if (!subTypes) continue;
                for (const [subType, samples] of Object.entries(subTypes)) {
                    if (samples && Object.prototype.hasOwnProperty.call(samples, item.services[0].serviceName)) return lab;
                }
            }
        }
        return "General / Unassigned";
    };

    let filteredQuotes = dashboardQuotes.filter(q => {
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

        if (assignedMe && currentUser) {
            const isAssigned = (quote.equipment || []).some(item => getAssignedStaffArray(item).includes(currentUser.email));
            if (!isAssigned) return false;
        }

        if (dateFilter) {
            if (!quote.createdAt) return false;
            const qDate = quote.createdAt.toDate().toISOString().split('T')[0];
            if (qDate !== dateFilter) return false;
        }

        return true;
    });

    // --- Advanced Sorting Logic ---
    filteredQuotes.sort((a, b) => {
        const quoteA = a.data;
        const quoteB = b.data;

        // Priority 1: Overdue status
        const isAOverdue = quoteA.createdAt && pendingStatuses.includes(quoteA.status) && (new Date() - quoteA.createdAt.toDate()) > (2 * 24 * 60 * 60 * 1000);
        const isBOverdue = quoteB.createdAt && pendingStatuses.includes(quoteB.status) && (new Date() - quoteB.createdAt.toDate()) > (2 * 24 * 60 * 60 * 1000);

        if (isAOverdue && !isBOverdue) return -1;
        if (!isAOverdue && isBOverdue) return 1;

        // Priority 2: Assigned to current user and not ready
        const isAAssigned = isStaffUser && currentUser && quoteA.equipment?.some(item => getAssignedStaffArray(item).includes(currentUser.email) && !item.isReady);
        const isBAssigned = isStaffUser && currentUser && quoteB.equipment?.some(item => getAssignedStaffArray(item).includes(currentUser.email) && !item.isReady);

        if (isAAssigned && !isBAssigned) return -1;
        if (!isAAssigned && isBAssigned) return 1;

        // Priority 3: Default chronological order (newest first)
        const dateA = quoteA.createdAt ? quoteA.createdAt.toDate() : new Date(0);
        const dateB = quoteB.createdAt ? quoteB.createdAt.toDate() : new Date(0);
        return dateB - dateA;
    });

    // Pagination Logic
    const totalItems = filteredQuotes.length;
    const totalPages = Math.ceil(totalItems / dashboardItemsPerPage);

    if (dashboardCurrentPage > totalPages) dashboardCurrentPage = totalPages || 1;
    if (dashboardCurrentPage < 1) dashboardCurrentPage = 1;

    const startIdx = (dashboardCurrentPage - 1) * dashboardItemsPerPage;
    const endIdx = startIdx + dashboardItemsPerPage;
    const pagedQuotes = filteredQuotes.slice(startIdx, endIdx);

    // Update Pagination UI
    document.getElementById('pagination-info').textContent = `Showing ${totalItems > 0 ? startIdx + 1 : 0}-${Math.min(endIdx, totalItems)} of ${totalItems}`;
    document.getElementById('prev-page-btn').disabled = dashboardCurrentPage <= 1;
    document.getElementById('next-page-btn').disabled = dashboardCurrentPage >= totalPages;

    // Update Table
    renderQuotesTable(pagedQuotes);
}

function renderQuotesTable(quotes) {
    const tableBody = document.getElementById('quote-table-body');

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

        // --- Assignment Notification Logic ---
        let assignedNotificationHtml = '';
        if (isStaffUser && currentUser && quote.equipment && quote.equipment.length > 0) {
            const isAssignedAndNotReady = quote.equipment.some(item =>
                getAssignedStaffArray(item).includes(currentUser.email) && !item.isReady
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

        // --- Status Color Coding ---
        const statusClass = statusStyles[quote.status] || statusStyles.default;

        // --- Overdue Warning Logic ---
        // --- Unread Message Notification Logic ---
        let unreadMessageHtml = '';
        if (quote.messages && quote.messages.length > 0) {
            const lastMessage = quote.messages[quote.messages.length - 1];
            const lastSeen = parseInt(localStorage.getItem(`lastSeenMessage_${q.id}`), 10) || 0;

            // Determine if the last message is "incoming" based on current user role
            const isIncoming = isStaffUser ? (lastMessage.sender === 'Customer') : (lastMessage.sender !== 'Customer');

            if (isIncoming && lastMessage.timestamp.toDate().getTime() > lastSeen) {
                unreadMessageHtml = `<span class="ml-2 inline-block w-3 h-3 bg-red-500 rounded-full animate-pulse" title="New Message"></span>`;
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
        if (isArchiver) {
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

        const itemCount = (quote.equipment || []).length;

        // Analysts Column
        const analysts = new Set();
        (quote.equipment || []).forEach(item => {
            getAssignedStaffArray(item).forEach(email => analysts.add(email.split('@')[0]));
        });
        const analystsStr = analysts.size > 0 ? Array.from(analysts).join(', ') : '<span class="text-gray-400 italic">Unassigned</span>';

        const row = document.createElement('tr');
        row.innerHTML = `
            <td class="py-3 px-4 flex items-center">${q.id} ${assignedNotificationHtml} ${unreadMessageHtml}</td>
            <td class="py-3 px-4">${quote.customerName || ''}</td>
            <td class="py-3 px-4"><div class="truncate max-w-[150px]" title="${quote.companyName || ''}">${quote.companyName || ''}</div></td>
            <td class="py-3 px-4 text-sm text-gray-600">${analystsStr}</td>
            <td class="py-3 px-4 text-gray-600">${itemCount}</td>
            <td class="py-3 px-4"><span class="px-2 py-1 font-semibold leading-tight rounded-full ${statusClass}">${quote.status}</span></td>
            <td class="py-3 px-4 flex items-center">${quote.createdAt ? quote.createdAt.toDate().toLocaleDateString() : 'N/A'} ${overdueWarningHtml}</td>
            <td class="py-3 px-4">
                <div class="flex items-center justify-start gap-1">
                    <button onclick="router.navigate('/quote/${q.id}')" title="View Details" class="p-2 text-blue-600 rounded-full hover:bg-blue-100 transition-colors">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path d="M10 12a2 2 0 100-4 2 2 0 000 4z" /><path fill-rule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.022 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clip-rule="evenodd" /></svg>
                    </button>
                    ${archiveButtonHtml}
                </div>
            </td>
        `;
        tableBody.appendChild(row);
    });
}

window.backupQuotesToPDF = async () => {
    if (!window.jspdf) {
        showAlert("PDF library not loaded.");
        return;
    }

    const startDateInput = document.getElementById('backup-start-date');
    const endDateInput = document.getElementById('backup-end-date');

    if (startDateInput && (!startDateInput.value || !endDateInput.value)) {
        showAlert("Please select both start and end dates.");
        return;
    }

    showSpinner(true, "Generating Backup PDF...");
    try {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        let y = 20;
        let quotesToBackup = [];

        if (startDateInput && startDateInput.value && endDateInput && endDateInput.value) {
            const start = new Date(startDateInput.value);
            start.setHours(0, 0, 0, 0);
            const end = new Date(endDateInput.value);
            end.setHours(23, 59, 59, 999);

            const q = query(
                collection(db, `artifacts/${appId}/public/data/quotations`),
                where("createdAt", ">=", start),
                where("createdAt", "<=", end)
            );
            const snapshot = await getDocs(q);
            quotesToBackup = snapshot.docs.map(d => ({ id: d.id, data: d.data() }));
        } else {
            // Fallback if no date inputs found (e.g. legacy call)
            quotesToBackup = dashboardQuotes || [];
        }

        doc.setFontSize(16);
        doc.text("Quotations Backup", 14, 15);
        doc.setFontSize(10);
        doc.text(`Generated on: ${new Date().toLocaleString()}`, 14, 22);
        y = 30;

        quotesToBackup.forEach((q, index) => {
            if (y > 270) { doc.addPage(); y = 20; }
            const data = q.data;
            doc.setFont(undefined, 'bold');
            doc.text(`ID: ${q.id} | Status: ${data.status}`, 14, y);
            doc.setFont(undefined, 'normal');
            y += 5;
            doc.text(`Customer: ${data.customerName} (${data.companyName})`, 14, y);
            y += 5;
            doc.text(`Date: ${data.createdAt ? data.createdAt.toDate().toLocaleDateString() : 'N/A'} | Total: Php ${data.totalPrice}`, 14, y);
            y += 5;
            doc.text(`Items: ${(data.equipment || []).map(i => i.name).join(', ')}`, 14, y, { maxWidth: 180 });
            const dim = doc.getTextDimensions(`Items: ${(data.equipment || []).map(i => i.name).join(', ')}`, { maxWidth: 180 });
            y += dim.h + 5;
            doc.line(14, y, 196, y); // separator
            y += 5;
        });

        doc.save(`NML_Quotes_Backup_${new Date().toISOString().split('T')[0]}.pdf`);
    } catch (e) {
        console.error(e);
        showAlert("Failed to generate PDF backup.");
    } finally {
        showSpinner(false);
    }
};

async function loadNotOfferedItemsPage() {
    const tableBody = document.getElementById('not-offered-table-body');
    tableBody.innerHTML = '<tr><td colspan="6" class="p-4 text-center text-gray-500">Loading data...</td></tr>';

    try {
        // Fetch all quotes to scan for not offered items
        const q = query(collection(db, `artifacts/${appId}/public/data/quotations`));
        const querySnapshot = await getDocs(q);

        let notOfferedItems = [];

        querySnapshot.forEach(doc => {
            const quote = doc.data();
            if (quote.equipment) {
                quote.equipment.forEach(item => {
                    // Check main item
                    if (item.isNotOffered) {
                        notOfferedItems.push({
                            quoteId: doc.id,
                            customerName: quote.customerName,
                            itemName: item.name,
                            notes: item.staffNotes || 'Marked as Not Offered',
                            date: quote.createdAt ? quote.createdAt.toDate() : new Date(),
                            type: 'Item'
                        });
                    }
                    // Check services
                    if (item.services) {
                        item.services.forEach(service => {
                            if (service.serviceOffered === false) {
                                notOfferedItems.push({
                                    quoteId: doc.id,
                                    customerName: quote.customerName,
                                    itemName: `${item.name} - ${service.serviceName}`,
                                    notes: service.staffNotes || 'Service Not Offered',
                                    date: quote.createdAt ? quote.createdAt.toDate() : new Date(),
                                    type: 'Service'
                                });
                            }
                        });
                    }
                });
            }
        });

        // Sort by date descending
        notOfferedItems.sort((a, b) => b.date - a.date);

        if (notOfferedItems.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="6" class="p-4 text-center text-gray-500">No items marked as "Not Offered" found.</td></tr>';
            return;
        }

        tableBody.innerHTML = '';
        notOfferedItems.forEach(item => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td class="py-3 px-4 font-mono text-sm">${item.quoteId}</td>
                <td class="py-3 px-4 text-sm">${item.customerName}</td>
                <td class="py-3 px-4 text-sm">
                    <span class="font-semibold">${item.itemName}</span>
                    <span class="text-xs text-gray-500 block">(${item.type})</span>
                </td>
                <td class="py-3 px-4 text-sm italic text-gray-600">${item.notes}</td>
                <td class="py-3 px-4 text-sm">${item.date.toLocaleDateString()}</td>
                <td class="py-3 px-4">
                    <button onclick="router.navigate('/quote/${item.quoteId}')" class="text-blue-600 hover:underline text-sm font-bold">View Quote</button>
                </td>
            `;
            tableBody.appendChild(row);
        });

    } catch (error) {
        console.error("Error loading not offered items:", error);
        tableBody.innerHTML = '<tr><td colspan="6" class="p-4 text-center text-red-500">Error loading data.</td></tr>';
    }
}

async function loadAdminDashboard(showArchived) {
    const tableBody = document.getElementById('quote-table-body');
    tableBody.innerHTML = '<tr><td colspan="7" class="p-4 text-center text-gray-500">Loading quotes...</td></tr>';

    const titleEl = document.getElementById('dashboard-title');
    if (titleEl) titleEl.textContent = showArchived ? 'Archived Quotes' : 'Active Quotes';

    // Ensure calibration data and staff list are ready for the filter
    await ensureCalibrationDataIsLoaded();
    if (Object.keys(staffList).length === 0) {
        try {
            const staffConfigRef = doc(db, "config", "staff_config");
            const docSnap = await getDoc(staffConfigRef);
            if (docSnap.exists()) staffList = docSnap.data().labs || {};
        } catch (e) { console.error("Error fetching staff list for dashboard:", e); }
    }

    // Populate Lab Filter
    const filterEl = document.getElementById('dashboard-lab-filter');
    if (filterEl) {
        const currentVal = filterEl.value;
        const labs = new Set(Object.values(staffList || {}));
        // Also add labs from calibrationData keys if available
        if (calibrationData) Object.keys(calibrationData).forEach(k => labs.add(k));

        let options = '<option value="all">All Laboratories</option>';
        Array.from(labs).sort().forEach(lab => options += `<option value="${lab}">${lab}</option>`);
        options += '<option value="General / Unassigned">General / Unassigned</option>';
        filterEl.innerHTML = options;
        filterEl.value = currentVal;
    }

    const q = query(collection(db, `artifacts/${appId}/public/data/quotations`), where("isArchived", "==", showArchived));

    if (allQuotesListener) allQuotesListener(); // Unsubscribe from previous listener

    allQuotesListener = onSnapshot(q, (querySnapshot) => {
        dashboardQuotes = querySnapshot.docs.map(doc => ({ id: doc.id, data: doc.data() }));
        filterAndRenderQuotes();
    }, (error) => {
        console.error("Error fetching quotes: ", error);
        tableBody.innerHTML = '<tr><td colspan="7" class="p-4 text-center text-red-500">Error loading quotes. Check Firestore indexes.</td></tr>';
    });
}

// --- UI LOGIC: QUOTE DETAILS & ROLE MODAL ---
async function loadQuoteDetails(quoteId) {
    const container = document.getElementById('full-quote-print-container');
    container.innerHTML = '';

    if (!currentUser) {
        sessionStorage.setItem('postLoginRedirect', `#/quote/${quoteId}`);
        // Instead of triggering popup, show a login prompt.
        container.innerHTML = `
            <div class="bg-white p-8 rounded-lg shadow-md text-center max-w-lg mx-auto">
                <h2 class="text-2xl font-bold text-blue-600">Authentication Required</h2>
                
                <p class="text-gray-600 mt-4">
                    Please sign in to view this quotation.<br>
                    If the quotation doesn’t appear after signing in, 
                    <a href="#" onclick="location.reload(); return false;" class="text-blue-600 font-medium hover:underline">refresh</a> 
                    the page.
                </p>
                
                <button 
                    onclick="window.openEmailAuthModal('customer')" 
                    class="mt-6 bg-blue-600 text-white font-semibold py-2 px-6 rounded-lg shadow hover:bg-blue-700 hover:shadow-md transition">
                    Sign in with Email
                </button>
            </div>
        `;
        return;
    }

    showSpinner(true, 'Loading quote...');
    const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);

    // Safety check: Ensure staffList is populated for Admins/Staff to ensure proper grouping
    if (isStaffUser && currentUser) {
        if (Object.keys(staffList).length === 0 || !staffLabName) {
            const authDetails = await checkStaffAuthorization(currentUser);
            if (authDetails) {
                staffLabName = authDetails.labName;
                isArchiver = authDetails.isArchiver;
                isAdmin = authDetails.isAdmin;
            }
        }
        await ensureCalibrationDataIsLoaded();
    }

    try {
        const docSnap = await getDoc(docRef);

        if (!docSnap.exists()) {
            showSpinner(false);
            container.innerHTML = '<p class="text-center text-red-500 font-bold">Quote not found.</p>';
            return;
        }

        const quoteData = docSnap.data();
        const isOwner = currentUser.uid === quoteData.creatorId;

        // Authorization Logic
        if (isStaffUser) {
            // Staff can view any quote, always in staff view.
            renderQuoteDetails(quoteId, quoteData, true);
        } else if (isCustomerUser && isOwner) {
            // Customer can view their own quote, in customer view.
            renderQuoteDetails(quoteId, quoteData, false);
        } else {
            // All other cases are denied (e.g., customer viewing another customer's quote).
            showSpinner(false);
            container.innerHTML = `
                <div class="bg-white p-8 rounded-lg shadow-md text-center max-w-lg mx-auto">
                    <h2 class="text-2xl font-bold text-red-600">Access Denied</h2>
                    <p class="text-gray-600 mt-4">You do not have permission to view this quotation.</p>
                    <button onclick="router.navigate('/')" class="mt-6 bg-blue-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-blue-700">Return to Home</button>
                </div>
            `;
            return; // Stop execution
        }

        // If access was granted, set up the real-time listener
        let isInitialRender = true; // Flag to prevent re-render on first load
        if (currentQuoteListener) currentQuoteListener();
        currentQuoteListener = onSnapshot(docRef, (docSnap) => {
            if (isInitialRender) {
                isInitialRender = false; // Set flag to false and skip the first automatic re-render
                return;
            }
            if (docSnap.exists()) {
                // Re-render with the same view mode as initially determined
                renderQuoteDetails(quoteId, docSnap.data(), isStaffUser);
            } else {
                if (currentQuoteListener) currentQuoteListener(); // Stop listening if doc is deleted
                container.innerHTML = '<p class="text-center text-red-500 font-bold">This quote has been removed.</p>';
            }
        }, (error) => {
            console.error("Error with quote listener:", error);
            showAlert("Connection to quote updates was lost.");
        });

    } catch (e) {
        console.error("[CRITICAL] Error in loadQuoteDetails:", e);
        showSpinner(false);
        container.innerHTML = '<p class="text-center text-red-500 font-bold">A critical error occurred while loading the quote. Please check the console.</p>';
    } finally {
        showSpinner(false);
    }
}

function renderQuoteDetails(quoteId, data, isStaffView) {
    if (isRendering) return;
    isRendering = true;
    try {
        const lastSeenTimestamp = parseInt(localStorage.getItem(`lastSeenMessage_${quoteId}`), 10) || 0;
        localStorage.setItem(`lastSeenMessage_${quoteId}`, new Date().getTime().toString());

        const fullQuoteContainer = document.getElementById('full-quote-print-container');
        const totalPrice = (data.equipment || []).reduce((sum, item) => { // This calculation is correct
            const itemServiceTotal = (item.services || []).reduce((serviceSum, s) => {
                return serviceSum + ((s.price || 0) * (s.quantity || 1)) + (s.onsiteFee || 0);
            }, 0) + (item.onsiteFee || 0);
            return sum + itemServiceTotal;
        }, 0);

        if (data.totalPrice !== totalPrice) {
            updateDoc(doc(db, `artifacts/${appId}/public/data/quotations`, quoteId), { totalPrice: totalPrice, updatedAt: serverTimestamp() });
        }

        const isLocked = data.status === 'Completed' || data.status === 'Canceled';
        const allItemsReady = data.equipment.every(item => !!item.isReady || !!item.isNotOffered || ((item.services || []).length > 0 && (item.services || []).every(s => s.serviceOffered === false)));
        const completedOptionState = !allItemsReady ? `disabled title="All items must be marked 'Ready' to complete the quote."` : '';
        const archiverOnlyState = !isArchiver ? `disabled title="Only Archivers can set this status."` : '';

        const currentUserRole = isStaffUser ? staffLabName : 'Customer';
        const showPrice = isStaffView || ['Quote Ready', 'Completed', 'Canceled'].includes(data.status);

        // Find the last successful email log entry
        const emailLog = (data.logs || []).slice().reverse().find(log => log.action === 'Email sent to customer successfully.');
        let emailSentInfoHtml = '';
        if (emailLog) {
            emailSentInfoHtml = `
            <div class="mt-2 text-xs text-green-600 flex items-center gap-1">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
                <span>Email sent to ${data.customerEmail} on ${emailLog.timestamp.toDate().toLocaleDateString()}.</span>
            </div>
        `;
        }
        // --- Message Notification Logic ---
        let messageNotificationHtml = '';
        if (data.messages && data.messages.length > 0) {
            const lastMessage = data.messages[data.messages.length - 1];
            const lastMessageTimestamp = lastMessage.timestamp.toDate().getTime();

            if (lastMessage.sender !== currentUserRole && lastMessageTimestamp > lastSeenTimestamp) {
                messageNotificationHtml = `
                <div class="bg-blue-100 border-l-4 border-blue-500 text-blue-700 p-4 mb-6 rounded-md no-print" role="alert">
                    <p class="font-bold">New Message</p>
                    <p>You have a new message from ${lastMessage.sender}.</p>
                </div>
            `;
            }
        }


        let archiveButtonHtml = '';
        if (isArchiver) {
            if (data.isArchived) {
                archiveButtonHtml = `<button onclick="toggleArchiveStatus('${quoteId}', false)" class="bg-yellow-500 text-white font-bold py-2 px-4 rounded-lg hover:bg-yellow-600">Unarchive</button>`;
            } else if (data.status === 'Completed' || data.status === 'Canceled') {
                archiveButtonHtml = `<button onclick="toggleArchiveStatus('${quoteId}', true)" class="bg-gray-500 text-white font-bold py-2 px-4 rounded-lg hover:bg-gray-600">Archive</button>`;
            }
        }

        let successMessage = '';
        if (sessionStorage.getItem('showSuccessMessage') === 'true') {
            successMessage = `<div id="success-alert" class="bg-green-100 border-l-4 border-green-500 text-green-700 p-4 mb-6 rounded-md no-print" role="alert"><p class="font-bold">Quote Submitted Successfully!</p><p>Your Transaction ID is <strong class="font-mono">${quoteId}</strong>. You can use this ID to find your quote later. Please bookmark this page for future reference.</p></div>`;
            sessionStorage.removeItem('showSuccessMessage');
        }

        let expirationWarning = '';
        if (!isStaffView && data.status === 'Completed' && data.updatedAt) {
            const completedDate = data.updatedAt.toDate();
            const now = new Date();
            const daysPassed = (now.getTime() - completedDate.getTime()) / (1000 * 60 * 60 * 24);
            const daysRemaining = Math.ceil(30 - daysPassed);

            if (daysRemaining > 0 && daysRemaining <= 30) {
                expirationWarning = `
                <div class="bg-yellow-100 border-l-4 border-yellow-500 text-yellow-700 p-4 mb-6 rounded-md no-print" role="alert">
                    <p class="font-bold">Important Notice</p>
                    <p>This completed quote is available for ${daysRemaining} more day(s). Please print your documents for your records.</p>
                </div>
            `;
            }
        }

        let cancellationRetentionNotice = '';
        if (!isStaffView && data.status === 'Canceled' && data.updatedAt) {
            const canceledDate = data.updatedAt.toDate();
            const now = new Date();
            const daysPassed = (now.getTime() - canceledDate.getTime()) / (1000 * 60 * 60 * 24);
            const daysRemaining = Math.ceil(5 - daysPassed);

            if (daysRemaining > 0 && daysRemaining <= 5) {
                cancellationRetentionNotice = `
                <div class="bg-yellow-100 border-l-4 border-yellow-500 text-yellow-700 p-4 mb-6 rounded-md no-print" role="alert">
                    <p class="font-bold">Important Notice</p>
                    <p>This canceled quote will be accessible for ${daysRemaining} more day(s) for your records.</p>
                </div>
            `;
            }
        }

        let cancellationNotice = '';
        if (data.status === 'Canceled' && data.cancellationReason) {
            cancellationNotice = `
            <div class="bg-red-100 border-l-4 border-red-500 text-red-700 p-4 mb-6 rounded-md" role="alert">
                <p class="font-bold">Quote Canceled</p>
                <p><strong>Reason:</strong> ${data.cancellationReason}</p>
            </div>
        `;
        }

        // --- GROUPING LOGIC ---
        const itemsByLab = {};
        const unassignedLabel = "General / Unassigned";

        // Helper to find lab from service name using calibrationData
        const getLabFromService = (serviceName) => {
            if (!calibrationData) return null;
            for (const [lab, subTypes] of Object.entries(calibrationData)) {
                if (!subTypes) continue;
                for (const [subType, samples] of Object.entries(subTypes)) {
                    if (samples && Object.prototype.hasOwnProperty.call(samples, serviceName)) return lab;
                }
            }
            return null;
        };

        // Normalize Lab Name to prevent duplicates (e.g., "Mass" vs "Mass Standards Section")
        const normalizeLabName = (name) => {
            if (!name || name === unassignedLabel) return unassignedLabel;
            if (!calibrationData) return name;

            // 1. Exact match in calibrationData keys
            if (calibrationData[name]) return name;

            // 2. Fuzzy match against calibrationData keys
            const keys = Object.keys(calibrationData);
            for (const key of keys) {
                if (name.includes(key)) return key; // e.g. "Mass Standards" -> "Mass"
                if (key.includes(name) && name.length > 3) return key; // e.g. "Pressure" -> "Pressure and Force"
            }
            return name;
        };

        (data.equipment || []).forEach((item) => {
            let lab = unassignedLabel;
            const assignedStaff = getAssignedStaffArray(item);

            // If assigned, try to group by the lab of the first assigned staff member
            if (assignedStaff.length > 0 && staffList && staffList[assignedStaff[0]]) {
                lab = staffList[assignedStaff[0]];
            }
            else if (item.laboratory && item.laboratory.trim() !== "") {
                lab = item.laboratory;
            } else if (item.services && item.services.length > 0) {
                // Try to infer lab from the first service if not assigned
                const inferredLab = getLabFromService(item.services[0].serviceName);
                if (inferredLab) lab = inferredLab;
            }

            lab = normalizeLabName(lab);

            if (!itemsByLab[lab]) {
                itemsByLab[lab] = [];
            }
            itemsByLab[lab].push(item);
        });

        const sortedLabs = Object.keys(itemsByLab).sort((a, b) => {
            if (a === unassignedLabel) return 1;
            if (b === unassignedLabel) return -1;
            return a.localeCompare(b);
        });

        // Initialize active tab
        if (!window.currentActiveQuoteTab || !itemsByLab[window.currentActiveQuoteTab]) {
            window.currentActiveQuoteTab = sortedLabs[0] || unassignedLabel;
        }

        // --- PROGRESS BAR ---
        const totalItems = (data.equipment || []).length;
        const readyItemsCount = (data.equipment || []).filter(item => !!item.isReady || !!item.isNotOffered || ((item.services || []).length > 0 && (item.services || []).every(s => s.serviceOffered === false))).length;
        const progressPercentage = totalItems > 0 ? Math.round((readyItemsCount / totalItems) * 100) : 0;

        const progressBarHtml = `
        <div class="mb-6 no-print">
            <div class="flex justify-between mb-1">
                <span class="text-sm font-medium text-blue-700">Quote Completion</span>
                <span class="text-sm font-medium text-blue-700">${progressPercentage}%</span>
            </div>
            <div class="w-full bg-gray-200 rounded-full h-2.5">
                <div class="bg-blue-600 h-2.5 rounded-full transition-all duration-500" style="width: ${progressPercentage}%"></div>
            </div>
        </div>
    `;

        // --- ADD ITEM BUTTON (TOP) ---
        let addItemButtonHtml = '';
        if (isStaffView && !isLocked) {
            addItemButtonHtml = `
            <div class="mb-4 flex justify-end no-print">
                <button onclick="window.openAddItemModal('${quoteId}', window.currentActiveQuoteTab)" class="bg-green-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-green-700 flex items-center gap-2 shadow-sm">
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" /></svg>
                    Add Equipment Item
                </button>
            </div>
        `;
        }

        // --- WEB VIEW TABS & PRINT ROWS ---
        let tabsHeaderHtml = '<div class="flex flex-wrap gap-2 border-b border-gray-200 pb-4 mb-4 no-print">';
        let tabsContentHtml = '';
        let equipmentRowsPrint = '';

        let globalItemIndex = 0;

        sortedLabs.forEach(labName => {
            const items = itemsByLab[labName];
            const safeLabId = labName.replace(/[^a-zA-Z0-9]/g, '_');

            // Calculate Subtotal for this Lab
            const labSubtotal = items.reduce((sum, item) => {
                const itemServiceTotal = (item.services || []).reduce((sSum, s) => sSum + ((s.price || 0) * (s.quantity || 1)), 0);
                return sum + itemServiceTotal + (item.onsiteFee || 0);
            }, 0);

            // --- PRINT VIEW HEADER REMOVED PER REQUEST ---

            // Check if all items in this lab are ready
            const allLabItemsReady = items.length > 0 && items.every(item => !!item.isReady || !!item.isNotOffered);
            const checkmarkHtml = allLabItemsReady ? '<span class="flex items-center justify-center w-5 h-5 bg-green-500 text-white rounded-full text-xs font-bold shadow-sm" title="All items ready">✓</span>' : '';

            // --- FILTER MESSAGES FOR THIS LAB ---
            const labMessages = (data.messages || []).filter(msg => {
                if (msg.relatedLab === labName) return true;
                if (msg.relatedLab) return false;
                if (msg.lab === labName) return true; // Explicit match (legacy)
                if (msg.lab) return false;

                // Legacy inference
                if (msg.sender === labName) return true;
                if (msg.sender === 'Customer') {
                    if (msg.subject && msg.subject !== 'general') {
                        // Check if subject (service ID) belongs to an item in this lab
                        return items.some(i => (i.services || []).some(s => s.id === msg.subject));
                    }
                    // If general/no subject, assign to "General / Unassigned" if it exists, or if this is the only lab
                    if (labName === "General / Unassigned") return true;
                    if (sortedLabs.length === 1) return true;
                }
                return false;
            });

            const hasUnread = labMessages.some(m => m.timestamp.toDate().getTime() > lastSeenTimestamp && m.sender !== currentUserRole);
            const unreadIndicator = hasUnread ? '<span class="ml-2 w-2 h-2 bg-red-500 rounded-full animate-pulse" title="New message"></span>' : '';

            // --- WEB VIEW TAB BUTTON ---
            const isActive = labName === window.currentActiveQuoteTab;
            const colors = window.getLabColor(labName);
            const btnClass = isActive ? `quote-tab-btn whitespace-nowrap py-2 px-4 rounded-full font-bold text-sm focus:outline-none transition-all duration-200 shadow-md transform scale-105 ${colors.bg} ${colors.text} border-2 ${colors.border}` : `quote-tab-btn whitespace-nowrap py-2 px-4 rounded-full font-medium text-sm focus:outline-none transition-all duration-200 bg-white text-gray-500 border border-gray-200 hover:bg-gray-50`;
            tabsHeaderHtml += `
            <button onclick="window.switchQuoteTab('${labName.replace(/'/g, "\\'")}')" data-lab="${labName.replace(/"/g, '&quot;')}" class="${btnClass}">
                <div class="flex items-center gap-2">
                    <span>${labName}</span>
                    <span class="bg-gray-100 text-gray-600 py-0.5 px-2 rounded-full text-xs border border-gray-200">${items.length}</span>
                    ${checkmarkHtml}
                    ${unreadIndicator}
                </div>
            </button>
        `;

            // --- WEB VIEW TAB CONTENT START ---
            let labWebRows = '';

            items.forEach((item) => {
                globalItemIndex++;
                const itemIndex = globalItemIndex - 1; // 0-based index for logic if needed, but display uses globalItemIndex

                // Main Item Row
                let imageCell = '-';
                if (item.imageUrls && item.imageUrls.length > 0) {
                    imageCell = `<div class="flex gap-2 overflow-x-auto py-2 custom-scrollbar" style="max-width: 150px;">`;
                    item.imageUrls.forEach(url => {
                        imageCell += `<img src="${url}" referrerpolicy="no-referrer" onclick="window.openImagePreviewModal('${url}')" class="inline-block h-10 w-10 rounded-md object-cover hover:scale-110 transition-transform cursor-pointer flex-shrink-0 border border-gray-200" title="View image" onerror="this.style.display='none'">`;
                    });
                    imageCell += `</div>`;
                } else if (item.imageUrl && item.imageUrl.trim()) {
                    imageCell = `<img src="${item.imageUrl}" referrerpolicy="no-referrer" onclick="window.openImagePreviewModal('${item.imageUrl}')" class="h-12 w-12 object-cover rounded-md hover:scale-110 transition-transform cursor-pointer" title="View full image" onerror="this.src='https://placehold.co/48x48/EEE/31343C?text=Img'; this.onerror=null;">`;
                }

                const serviceOffered = item.serviceOffered !== false;
                const canEditMainItem = !isLocked && (isStaffView || !item.isReady);

                let assignedNotification = '';
                if (isStaffView && getAssignedStaffArray(item).includes(currentUser.email) && !item.isReady) {
                    assignedNotification = `<span class="ml-2 h-3 w-3 flex-shrink-0" title="Assigned to you">
                                        <span class="relative flex h-3 w-3">
                                            <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                                            <span class="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
                                        </span>
                                    </span>`;
                }

                const mainItemDescription = `
            <div class="font-semibold flex items-center">${item.name || ''} ${assignedNotification}</div>
            <div class="text-xs text-gray-600">
                ${item.make ? `<strong>Make:</strong> ${item.make}<br>` : ''}
                ${item.model ? `<strong>Model:</strong> ${item.model}<br>` : ''}
                ${item.sn || item.id_no ? `<strong>SN/ID:</strong> ${item.sn || ''} / ${item.id_no || ''}<br>` : ''}
            </div>
        `;

                let actionCell = '';
                if (isStaffView) {
                    const assignedStaff = getAssignedStaffArray(item);
                    const assignedLabel = assignedStaff.length > 0
                        ? (assignedStaff.length === 1 ? assignedStaff[0].split('@')[0] : `${assignedStaff.length} Staff Assigned`)
                        : 'Unassigned';

                    const assignButton = isArchiver
                        ? `<button onclick="window.openStaffAssignmentModal('${quoteId}', '${item.id}')" class="text-blue-600 hover:underline text-xs font-semibold border border-blue-200 bg-blue-50 px-2 py-1 rounded w-full mb-2 ${isLocked ? 'hidden' : ''}">${assignedLabel}</button>`
                        : `<div class="text-xs text-gray-600 font-medium mb-2 border border-gray-200 bg-gray-50 px-2 py-1 rounded">${assignedLabel}</div>`;

                    const isAssignedToCurrentUser = assignedStaff.includes(currentUser.email);
                    const canEditItemActions = !isLocked && (assignedStaff.length === 0 || isAssignedToCurrentUser || isArchiver);

                    const itemActionsHtml = `
                <div class="mt-2 border-t pt-2 space-y-2">
                    <div class="flex items-center justify-center">
                        <input type="checkbox" id="onsite-checkbox-${item.id}" onchange="window.toggleOnsiteFee('${quoteId}', '${item.id}')" ${item.isOnsite ? 'checked' : ''} class="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500" ${canEditItemActions && !item.isNotOffered && !item.isReady ? '' : 'disabled'}>
                        <label for="onsite-checkbox-${item.id}" class="ml-2 text-xs">On-site</label>
                    </div>
                    <div class="flex items-center justify-center">
                        <input type="checkbox" id="not-offered-checkbox-${item.id}" onchange="window.handleItemNotOffered('${quoteId}', '${item.id}', this.checked)" ${item.isNotOffered ? 'checked' : ''} class="h-4 w-4 text-red-600 border-gray-300 rounded focus:ring-red-500" ${canEditItemActions && !item.isReady ? '' : 'disabled'}>
                        <label for="not-offered-checkbox-${item.id}" class="ml-2 text-xs">Not Offered</label>
                    </div>
                </div>`;

                    const isAssignedToOther = assignedStaff.length > 0 && !isAssignedToCurrentUser;
                    const markReadyButtonState = isAssignedToOther ? `disabled title="This item is assigned to others."` : '';
                    const markReadyButtonHtml = `<button onclick="markItemAsReady('${quoteId}', '${item.id}')" class="w-full bg-green-500 text-white text-xs font-bold py-1 px-2 rounded hover:bg-green-600 disabled:bg-gray-400" ${markReadyButtonState} ${isLocked || item.isNotOffered ? 'disabled' : ''}>Mark Ready</button>`;

                    const addServiceButtonHtml = `<button onclick="window.openAddServiceModal('${quoteId}', '${item.id}')" class="w-full bg-indigo-500 text-white text-xs font-bold py-1 px-2 rounded hover:bg-indigo-600 mt-2" ${isLocked ? 'disabled' : ''}>+ Add Service</button>`;

                    const canUndo = !isAssignedToOther || isArchiver;
                    const undoButtonTitle = isAssignedToOther && !isArchiver ? `title="Assigned to others"` : '';
                    const undoButtonHtml = `<div class="text-xs text-green-600"><strong>Ready</strong> by ${item.readyBy || 'N/A'}<br><button onclick="unmarkItemAsReady('${quoteId}', '${item.id}')" class="text-blue-600 hover:underline disabled:text-gray-400 disabled:no-underline text-xs" ${!canUndo || isLocked ? 'disabled' : ''} ${undoButtonTitle}>(Undo)</button></div>`;

                    actionCell = `<td class="py-2 px-3 align-top text-center no-print space-y-2">
                            ${assignButton}
                            <div class="flex items-center justify-around mt-2">
                                <input type="checkbox" id="onsite-checkbox-${item.id}" onchange="window.toggleOnsiteFee('${quoteId}', '${item.id}')" ${item.isOnsite ? 'checked' : ''} class="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500" ${canEditItemActions && !item.isNotOffered && !item.isReady ? '' : 'disabled'}>
                                <label for="onsite-checkbox-${item.id}" class="ml-1 text-xs">On-site</label>
                                <input type="checkbox" id="not-offered-checkbox-${item.id}" onchange="window.handleItemNotOffered('${quoteId}', '${item.id}', this.checked)" ${item.isNotOffered ? 'checked' : ''} class="h-4 w-4 text-red-600 border-gray-300 rounded focus:ring-red-500" ${canEditItemActions && !item.isReady ? '' : 'disabled'}>
                                <label for="not-offered-checkbox-${item.id}" class="ml-1 text-xs">Not Offered</label>
                            </div>
                            ${item.isReady ? undoButtonHtml : markReadyButtonHtml}
                            ${addServiceButtonHtml}
                            </td>`;
                } else { // Customer view
                    const editButtonHtml = !item.isReady && !isLocked
                        ? `<button onclick="window.openEditItemModal('${quoteId}', '${item.id}')" class="bg-yellow-500 text-white text-xs font-bold py-1 px-2 rounded hover:bg-yellow-600">Edit</button>`
                        : '';

                    actionCell = `<td class="py-2 px-3 align-top text-center no-print">
                            ${editButtonHtml}
                          </td>`;
                }

                // --- BUILD WEB ROWS ---
                const services = item.services || [];
                if (services.length === 0) {
                    labWebRows += `<tr class="border-b hover:bg-gray-50">
                <td class="py-2 px-3 align-top text-gray-500">#${globalItemIndex}</td>
                <td class="py-2 px-3 align-top no-print">${imageCell}</td>
                <td class="py-2 px-3 align-top" colspan="2">${mainItemDescription} <div class="text-red-500 text-xs italic">No services added</div></td>
                <td class="py-2 px-3 align-top">-</td>
                <td class="py-2 px-3 align-top">-</td>
                <td class="py-2 px-3 align-top">-</td>
                ${actionCell}
             </tr>`;
                } else {
                    services.forEach((service, sIndex) => {
                        const isFirst = sIndex === 0;
                        const rowSpan = services.length;

                        const itemCells = isFirst ? `
                    <td class="py-2 px-3 align-top text-gray-500" rowspan="${rowSpan}">#${globalItemIndex}</td>
                    <td class="py-2 px-3 align-top no-print" rowspan="${rowSpan}">${imageCell}</td>
                    <td class="py-2 px-3 align-top" rowspan="${rowSpan}">${mainItemDescription}</td>
                ` : '';

                        let serviceActions = '';
                        if (isStaffView && !isLocked) {
                            const suspendedChecked = service.isSuspended ? 'checked' : '';
                            const notOfferedChecked = !service.serviceOffered ? 'checked' : '';

                            let deleteButtonHtml = '';
                            if (services.length === 1) {
                                deleteButtonHtml = `<button onclick="window.deleteItemFromQuote('${quoteId}', '${item.id}')" class="text-red-600 hover:text-red-800 text-xs text-left mt-1 font-bold border border-red-200 bg-red-50 px-2 py-1 rounded">Delete Item</button>`;
                            } else {
                                deleteButtonHtml = `<button onclick="window.deleteServiceFromItem('${quoteId}', '${item.id}', '${service.id}')" class="text-red-500 hover:text-red-700 text-xs text-left mt-1 font-medium">Delete Svc</button>`;
                            }

                            serviceActions = `
                        <div class="flex flex-col gap-1 mt-2 no-print border-t pt-1 border-gray-100">
                            <label class="inline-flex items-center text-xs cursor-pointer">
                                <input type="checkbox" id="suspended-${service.id}" class="form-checkbox h-3 w-3 text-red-600 rounded" ${suspendedChecked} onchange="window.handleServiceSuspended('${quoteId}', '${item.id}', '${service.id}', this.checked)">
                                <span class="ml-1 text-gray-600">Suspend</span>
                            </label>
                            <label class="inline-flex items-center text-xs cursor-pointer">
                                <input type="checkbox" id="not-offered-${service.id}" class="form-checkbox h-3 w-3 text-gray-600 rounded" ${notOfferedChecked} onchange="window.handleServiceNotOffered('${quoteId}', '${item.id}', '${service.id}', this.checked)">
                                <span class="ml-1 text-gray-600">Not Offered</span>
                            </label>
                            ${deleteButtonHtml}
                        </div>
                     `;
                        }

                        const serviceDesc = `
                    <div class="font-medium text-gray-800">${service.serviceName}</div>
                    <div class="text-xs text-gray-500">
                        ${service.range ? `Range: ${service.range}<br>` : ''}
                        ${service.method ? `Method: ${service.method}` : ''}
                    </div>
                    ${service.isSuspended ? '<span class="text-xs font-bold text-red-600 bg-red-100 px-1 rounded block w-max mt-1">Suspended</span>' : ''}
                    ${!service.serviceOffered ? '<span class="text-xs font-bold text-gray-600 bg-gray-200 px-1 rounded block w-max mt-1">Not Offered</span>' : ''}
                    ${serviceActions}
                `;

                        const canEditPrice = isStaffView && !isLocked;
                        let priceInput;
                        if (canEditPrice) {
                            priceInput = `<div class="flex items-center justify-end gap-1"><span class="text-gray-500 text-sm">₱</span><input type="number" step="0.01" value="${service.price || 0}" data-quote-id="${quoteId}" data-item-id="${item.id}" data-service-id="${service.id}" data-field="price" class="w-20 p-1 border rounded text-right text-sm" oninput="window.updateServiceTotalInDetails(this)" onchange="window.saveServiceChanges(this)"></div>`;
                        } else if (showPrice) {
                            priceInput = `<span class="font-medium text-sm">₱ ${(service.price || 0).toFixed(2)}</span>`;
                        } else {
                            priceInput = `<span class="text-xs text-gray-400 italic">Pending</span>`;
                        }

                        const qtyDisplay = canEditPrice
                            ? `<div class="flex items-center justify-end gap-1"><span class="text-gray-500 text-sm">#</span><input type="number" min="1" value="${service.quantity || 1}" data-quote-id="${quoteId}" data-item-id="${item.id}" data-service-id="${service.id}" data-field="quantity" class="w-16 p-1 border rounded text-right text-sm" oninput="window.updateServiceTotalInDetails(this)" onchange="window.saveServiceChanges(this)"></div>`
                            : `<span class="text-xs text-gray-500">x${service.quantity || 1}</span>`;

                        const totalDisplay = showPrice
                            ? `<strong data-field="service-total">₱ ${((service.price || 0) * (service.quantity || 1)).toFixed(2)}</strong>`
                            : `<span class="text-xs text-gray-400 italic">--</span>`;

                        let staffNotesHtml = '';
                        if (isFirst) {
                            if (isStaffView) {
                                staffNotesHtml += `<textarea class="w-full text-xs p-1 border rounded mb-2" rows="2" placeholder="Item notes..." onchange="window.updateItemStaffNotes(event, '${quoteId}', '${item.id}')">${item.staffNotes || ''}</textarea>`;
                            } else {
                                staffNotesHtml += item.staffNotes ? `<div class="text-xs text-blue-600 mb-1 bg-blue-50 p-1 rounded"><strong>Item:</strong> ${item.staffNotes}</div>` : '';
                            }
                        }
                        if (service.staffNotes) {
                            staffNotesHtml += `<div class="text-xs text-gray-500 mt-1"><em>${service.serviceName}:</em> ${service.staffNotes}</div>`;
                        }

                        const customerRemarks = isFirst ? `<div class="text-xs">${item.notes || '-'}</div>` : '';
                        const actionCellHtml = isFirst ? `<td class="py-2 px-3 align-top no-print" rowspan="${rowSpan}">${actionCell}</td>` : '';

                        labWebRows += `<tr class="border-b hover:bg-gray-50">
                    ${itemCells}
                    <td class="py-2 px-3 align-top">
                        ${serviceDesc}
                    </td>
                    <td class="py-2 px-3 align-top">
                        ${customerRemarks}
                    </td>
                    <td class="py-2 px-3 align-top text-right">
                        <div class="flex flex-col items-end gap-1">
                            ${priceInput}
                            ${canEditPrice ? qtyDisplay : `<span class="text-xs text-gray-500">${qtyDisplay}</span>`}
                            <div class="text-xs border-t pt-1 mt-1">${totalDisplay}</div>
                        </div>
                    </td>
                    <td class="py-2 px-3 align-top">
                        ${staffNotesHtml}
                    </td>
                    ${actionCellHtml}
                </tr>`;
                    });
                }

                // --- PRINT VIEW ROWS (Inside Loop) ---
                const detailsParts = [];
                if (item.make) detailsParts.push(`<strong>Make:</strong> ${item.make}`);
                if (item.model) detailsParts.push(`<strong>Model:</strong> ${item.model}`);
                if (item.sn || item.id_no) detailsParts.push(`<strong>SN/ID:</strong> ${item.sn || ''}${item.sn && item.id_no ? ' / ' : ''}${item.id_no || ''}`);

                let serviceDetails = `
            <div class="font-semibold">${item.name || ''}</div>
            <div class="text-xs">
                ${detailsParts.join(', ')}
            </div>
        `;

                equipmentRowsPrint += `<tr class="border-b border-black bg-gray-100 font-bold">
            <td colspan="5" class="py-2 px-3 align-top border-l border-r border-black">${serviceDetails}</td>
        </tr>`;

                // Service Sub-Rows for Print
                (item.services || []).forEach((service, serviceIndex) => {
                    const serviceTotal = (parseFloat(service.price) || 0) * (service.quantity || 1); // Service total only
                    const serviceOnsiteFee = serviceIndex === 0 ? (parseFloat(item.onsiteFee) || 0) : 0; // Onsite fee applied once per item
                    const serviceTotalAmount = serviceTotal + serviceOnsiteFee;

                    const servicePrintDetails = `
                <div class="pl-4">
                    <div class="font-semibold">${service.serviceName}</div>
                    <div class="text-xs">
                        ${service.range ? `<strong>Range:</strong> ${service.range}<br>` : ''}
                        ${service.method ? `<strong>Method:</strong> ${service.method}` : ''}
                    </div>
                </div>`;

                    let printRemarks = [];
                    // For the print view, we only want to show the main item's staff notes.
                    // We will show it only once for the first service of that item.
                    if (serviceIndex === 0 && item.staffNotes && item.staffNotes.trim()) {
                        printRemarks.push(item.staffNotes.trim());
                    }

                    if (serviceIndex === 0 && item.isOnsite) {
                        const onsiteDetails = `On-site service: Php ${(item.onsiteFee || 0).toFixed(2)} (${item.onsiteDays || 1} day${(item.onsiteDays || 1) > 1 ? 's' : ''}, ${item.within50km ? 'within 50km' : 'beyond 50km'})`;
                        printRemarks.push(`<em>${onsiteDetails}</em>`);
                    }

                    if (service.staffNotes && service.staffNotes.trim()) {
                        printRemarks.push(service.staffNotes.trim());
                    }

                    equipmentRowsPrint += `<tr class="border-b border-black service-print-row">
                <td class="py-2 px-3 align-top border-l border-r border-black">${servicePrintDetails}</td>
                <td class="py-2 px-3 align-top text-center border-r border-black">${service.quantity || 1}</td>
                <td class="py-2 px-3 align-top text-right border-r border-black">${showPrice ? (service.price || 0).toFixed(2) : '-'}</td>
                <td class="py-2 px-3 align-top text-right border-r border-black">${showPrice ? serviceTotalAmount.toFixed(2) : '-'}</td>
                <td class="py-2 px-3 align-top border-r border-black">${printRemarks.join('<br>') || '-'}</td>
            </tr>`;
                });
            }); // End items loop

            // --- CHAT UI FOR THIS LAB ---
            let messagesHtml = '<p class="text-sm text-gray-500 italic">No messages for this laboratory yet.</p>';
            if (labMessages.length > 0) {
                messagesHtml = labMessages.map(msg => {
                    const imageHtml = msg.imageUrl ? `<img src="${msg.imageUrl}" referrerpolicy="no-referrer" onclick="window.openImagePreviewModal('${msg.imageUrl}')" class="mt-2 rounded-lg max-w-xs cursor-pointer hover:opacity-90 transition-opacity" onerror="this.style.display='none'">` : '';

                    let msgColorClass = 'bg-gray-100 text-gray-800'; // default for Customer
                    if (msg.sender !== 'Customer') {
                        const colors = window.getLabColor(msg.sender);
                        msgColorClass = `${colors.bg} ${colors.text}`;
                    }

                    let subjectHtml = '';
                    if (msg.subject && msg.subject !== 'general') {
                        const subjectItem = items.find(e => (e.services || []).some(s => s.id === msg.subject));
                        if (subjectItem) {
                            const subjectService = subjectItem.services.find(s => s.id === msg.subject);
                            subjectHtml = `<p class="text-xs font-bold border-b border-gray-400 pb-1 mb-1">Subject: ${subjectItem.name} - ${subjectService.serviceName}</p>`;
                        }
                    }

                    return `<div class="p-3 rounded-lg ${msgColorClass} mb-2"><p class="font-bold text-xs">${msg.sender}</p>${subjectHtml}<p class="text-sm whitespace-pre-wrap">${msg.text}</p>${imageHtml}<p class="text-xs text-right opacity-75 mt-1">${msg.timestamp ? msg.timestamp.toDate().toLocaleString() : ''}</p></div>`
                }).join('');
            }

            let communicationFormHtml = '';
            if (isLocked) {
                communicationFormHtml = `<div class="p-3 bg-gray-50 border rounded text-center text-sm text-gray-500 italic">Communication closed.</div>`;
            } else {
                let subjectOptions = '';
                items.forEach((item, itemIndex) => {
                    subjectOptions += `<optgroup label="${item.name}">`;
                    subjectOptions += (item.services || []).map((service, serviceIndex) => `<option value="${service.id}">${service.serviceName}</option>`).join('');
                    subjectOptions += `</optgroup>`;
                });

                const staffSubjectSelect = isStaffView ? `
                <div class="mt-2">
                    <select id="message-subject-${safeLabId}" class="w-full p-2 border rounded-md text-sm bg-gray-50">
                        <option value="general">General Inquiry</option>
                        ${subjectOptions}
                    </select>
                </div>
            ` : '';

                const fileInputHtml = `
                <div class="flex items-center gap-2 mt-2">
                    <label for="chat-file-${safeLabId}" class="cursor-pointer flex items-center gap-1 text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 px-3 py-2 rounded-lg border transition-colors">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" /></svg>
                        Attach Image
                    </label>
                    <input type="file" id="chat-file-${safeLabId}" accept="image/*" class="hidden" onchange="document.getElementById('file-name-${safeLabId}').textContent = this.files[0] ? this.files[0].name : ''">
                    <span id="file-name-${safeLabId}" class="text-xs text-gray-500 truncate max-w-[150px]"></span>
                </div>
            `;

                communicationFormHtml = `
                <div class="mt-4 border-t pt-4">
                    <h4 class="text-sm font-bold text-gray-700 mb-2">Send Message to ${labName}</h4>
                    <textarea id="message-text-${safeLabId}" onkeydown="if(event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage('${quoteId}', '${labName.replace(/'/g, "\\'")}'); }" class="w-full p-2 border rounded-md text-sm" placeholder="Type your message..."></textarea>
                    ${fileInputHtml}
                    ${staffSubjectSelect}
                    <div class="flex justify-end gap-2 mt-2">
                        <button id="send-btn-${safeLabId}" onclick="sendMessage('${quoteId}', '${labName.replace(/'/g, "\\'")}')" class="bg-blue-600 text-white text-sm font-semibold py-2 px-4 rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-1">
                            <span>Send</span>
                            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" /></svg>
                        </button>
                    </div>
                </div>
            `;
            }

            const chatHtml = `
            <div class="mt-8 bg-white border rounded-lg p-4 shadow-sm">
                <h3 class="font-bold text-gray-700 mb-4 flex items-center gap-2">
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 text-blue-500" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M18 10c0 3.866-3.582 7-8 7a8.841 8.841 0 01-4.083-.98L2 17l1.338-3.123C2.493 12.767 2 11.434 2 10c0-3.866 3.582-7 8-7s8 3.134 8 7zM7 9H5v2h2V9zm8 0h-2v2h2V9zM9 9h2v2H9V9z" clip-rule="evenodd" /></svg>
                    Communication Log (${labName})
                </h3>
                <div class="space-y-2 max-h-60 overflow-y-auto pr-2 mb-2 custom-scrollbar">
                    ${messagesHtml}
                </div>
                ${communicationFormHtml}
            </div>
        `;

            // --- WEB VIEW TAB CONTENT END ---
            const hiddenClass = isActive ? '' : 'hidden';

            // Check for Follow Up conditions: At least one item assigned AND not ready
            const anyAssignedAndNotReady = items.some(item => getAssignedStaffArray(item).length > 0 && !item.isReady);

            // Check conditions for disabling buttons
            const allAssigned = items.every(item => getAssignedStaffArray(item).length > 0);
            const allReady = items.every(item => !!item.isReady || !!item.isNotOffered);

            const disableBulkAssign = allAssigned && allReady;
            const disableMarkAllReady = allReady;

            const bulkActionHtml = isStaffView && !isLocked ? `
            <div class="flex justify-end mb-2 gap-2">
                ${items.length > 1 ? `<button onclick="window.openBulkStaffAssignmentModal('${quoteId}', '${labName.replace(/'/g, "\\'")}')" class="bg-blue-100 text-blue-700 hover:bg-blue-200 text-xs font-bold py-1 px-3 rounded border border-blue-300 flex items-center gap-1 ${disableBulkAssign ? 'opacity-50 cursor-not-allowed' : ''}" ${disableBulkAssign ? 'disabled' : ''}>
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
                    Bulk Assign
                </button>` : ''}
                
                ${anyAssignedAndNotReady ? `<button onclick="window.sendFollowUpEmail('${quoteId}', '${labName.replace(/'/g, "\\'")}')" class="bg-yellow-100 text-yellow-700 hover:bg-yellow-200 text-xs font-bold py-1 px-3 rounded border border-yellow-300 flex items-center gap-1">
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                    Follow Up
                </button>` : ''}

                <button onclick="window.markAllLabItemsReady('${quoteId}', '${labName.replace(/'/g, "\\'")}')" class="bg-green-100 text-green-700 hover:bg-green-200 text-xs font-bold py-1 px-3 rounded border border-green-300 flex items-center gap-1 ${disableMarkAllReady ? 'opacity-50 cursor-not-allowed' : ''}" ${disableMarkAllReady ? 'disabled' : ''}>
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" /></svg>
                    Mark All Ready
                </button>
            </div>` : '';

            const labSubtotalHtml = showPrice ? `
            <div class="flex justify-end items-center mt-4 pt-4 border-t border-gray-200">
                <span class="text-sm font-bold text-gray-600 mr-2">Subtotal (${labName}):</span>
                <span class="text-lg font-bold text-gray-800">Php ${labSubtotal.toFixed(2)}</span>
            </div>` : '';

            tabsContentHtml += `
            <div data-lab="${labName}" class="quote-tab-content ${hiddenClass}">
                ${bulkActionHtml}
                <div class="overflow-x-auto mb-8">
                    <table class="w-full text-sm text-left">
                        <thead class="bg-gray-50">
                            <tr>
                                <th class="py-2 px-3 w-12">#</th>
                                <th class="py-2 px-3 w-16 no-print">Image</th>
                                <th class="py-2 px-3" colspan="2">Description</th>
                                <th class="py-2 px-3">Customer Remarks</th>
                                <th class="py-2 px-3">Price/Unit</th>
                                <th class="py-2 px-3">Staff Notes</th>
                                <th class="py-2 px-3 no-print">Actions</th>
                            </tr>
                        </thead>
                        <tbody>${labWebRows}</tbody>
                    </table>
                </div>
                ${labSubtotalHtml}
                ${chatHtml}
            </div>
        `;
        });
        tabsHeaderHtml += '</div>';

        let logsHtml = '<p class="text-sm text-gray-500">No history yet.</p>';
        if (data.logs && data.logs.length > 0) {
            logsHtml = data.logs.slice().reverse().map(log => `<div class="p-3 rounded-lg bg-gray-50 text-gray-600 border"><p class="text-sm"><span class="font-bold">${log.user}</span> ${log.action}</p><p class="text-xs text-right text-gray-500 mt-1">${log.timestamp ? log.timestamp.toDate().toLocaleString() : ''}</p></div>`).join('');
        }

        const paymentTermsText = `Please be reminded that full payment is required prior to rendering of services. This includes service fees as well as surcharge and mobilization fee in case of on-site services.

Payments can be made in the form of cash or check. Please make check payment payable to: ITDI or INDUSTRIAL TECHNOLOGY DEVELOPMENT INSTITUTE. For Government Offices/Agencies, please make payment directly thru National Treasury for deposit to ITDI-BTR Account No. 3402-2844-20, and request for immediate issuance of Official Receipt by presenting a validated LDDAP-ADA. As National Government Agency, ITDI is not subject to Expanded Withholding Tax pursuant to section 2.57.5 of BIR Revenue Regulation No. 2-98.

If a Statement of Account is required prior to payment, proceed to Accounting Section of the Financial Management Division (FMD) - ITDI to secure it, otherwise proceed to the ITDI Cashier for full payment of fees.

Refund of fees is not allowed. Legal basis is Article VI, Sec 29 of the 1987 Constitution: "No money shall be paid out of the treasury except in pursuance of an appropriation made by law."

For more information, you may reach us at +632 8683 7750 to 69 extensions 2238 / 2272 or email us at metrology@itdi.dost.gov.ph or visit our Facebook page ITDI – National Metrology Division (http://facebook.com/PhilippineMetrology) from time to time for further announcement / updates.`;

        const citizensCharterText = `For detailed pricing information, please refer to the ITDI Citizen's Charter which can also be accessed and downloaded at https://itdi.dost.gov.ph/images/CitizenCharter/ITDICC03262025.pdf, specifically pages 57 to 113 or scan QR code:`;

        const paymentTermsHtml = paymentTermsText.split('\n\n').map(p => `<p class="mb-2">${p.replace(/\n/g, ' ').trim()}</p>`).join('');

        let printButton = '';
        let downloadButton = '';
        const isCompleted = data.status === 'Completed';

        if (isStaffView) {
            const disabledAttr = !isCompleted ? 'disabled title="The quote must be in Completed status to print or download."' : '';
            const disabledClass = !isCompleted ? 'bg-gray-400 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700';
            printButton = `<button onclick="if(!this.disabled) printFullQuote()" title="Print Quotation" class="text-white font-bold p-2 rounded-lg transition duration-300 ${disabledClass}" ${disabledAttr}>
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
        </button>`;
            downloadButton = `<button onclick="if(!this.disabled) handleDownloadPDF('${quoteId}')" title="Download PDF" class="bg-green-600 text-white font-bold p-2 rounded-lg transition duration-300 ${!isCompleted ? 'bg-gray-400 cursor-not-allowed' : 'hover:bg-green-700'}" ${disabledAttr}>
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
        </button>`;
        } else if (isCompleted) { // Customer view
            printButton = `<button onclick="printFullQuote()" title="Print Quotation" class="bg-blue-600 text-white font-bold p-2 rounded-lg hover:bg-blue-700 transition duration-300">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
        </button>`;
            downloadButton = `<button onclick="handleDownloadPDF('${quoteId}')" title="Download PDF" class="bg-green-600 text-white font-bold p-2 rounded-lg hover:bg-green-700 transition duration-300">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
        </button>`;
        }


        let emailButtonHtml = '';
        if (isStaffView && data.status === 'Completed') {
            emailButtonHtml = `<button id="email-customer-btn" onclick="handleSendCompletionEmail('${quoteId}')" title="Email to Customer" class="bg-green-600 text-white font-bold p-2 rounded-lg hover:bg-green-700 transition duration-300">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
        </button>`;
        }


        fullQuoteContainer.innerHTML = `
        <!-- This is the interactive UI for the web -->
        <div class="no-print">
            <div class="bg-white p-8 rounded-lg shadow-md">
                ${isStaffView
                ? `<button onclick="router.navigate('/admin')" class="mb-6 bg-gray-100 text-gray-700 font-semibold py-2 px-4 rounded-lg hover:bg-gray-200 transition duration-300 flex items-center gap-2">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                        Back to Dashboard
                       </button>`
                : `<button onclick="router.navigate('/customer-dashboard')" class="mb-6 bg-gray-100 text-gray-700 font-semibold py-2 px-4 rounded-lg hover:bg-gray-200 transition duration-300 flex items-center gap-2">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                        Back to My Quotes
                       </button>`
            }
                ${messageNotificationHtml}
                ${successMessage}
                ${expirationWarning}
                ${cancellationRetentionNotice}
                ${cancellationNotice}
                <div class="flex justify-between items-start mb-6 border-b pb-4">
                    <div>
                        <h2 class="text-2xl font-bold">Quote Details</h2>
                        <p class="text-gray-500">Transaction ID: ${quoteId}</p>
                            <div class="mt-4" id="qrcode-container"></div>
                    </div>
                    <div id="quote-actions" class="flex flex-col items-end gap-2">
                            <span class="px-3 py-1 text-sm font-semibold leading-tight text-blue-800 bg-blue-100 rounded-full">${data.status}</span>
                            <div class="flex gap-2">
                                ${downloadButton}
                                ${printButton}
                                ${emailButtonHtml}
                            </div>
                            ${emailSentInfoHtml}
                    </div>
                </div>

                <div class="mb-6">
                    <h3 class="font-semibold text-lg mb-2">To:</h3>
                    <address class="not-italic">
                        ${data.salutation || ''} ${data.customerName || ''}<br>
                        ${data.customerPosition ? `${data.customerPosition}<br>` : ''}
                        ${data.companyName || ''}<br>
                        ${(data.customerAddress || '').replace(/\n/g, '<br>')}
                    </address>
                </div>

                <h3 class="font-semibold text-lg mb-2">Equipment for Calibration</h3>
                ${progressBarHtml}
                ${addItemButtonHtml}
                
                ${tabsHeaderHtml}
                ${tabsContentHtml}

                <div class="flex justify-end items-center bg-gray-50 p-4 rounded-lg border mb-8">
                    <span class="text-right font-bold mr-4 text-gray-700">Grand Total:</span>
                    <span class="font-bold text-xl text-blue-800">${showPrice ? '₱ ' + totalPrice.toFixed(2) : 'Pending'}</span>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div class="${!isStaffView ? 'hidden' : 'md:col-span-2'}">
                            <h3 class="font-semibold text-lg mb-4">Staff Actions</h3>
                            ${isLocked ? `
                            <div class="bg-yellow-100 border-l-4 border-yellow-500 text-yellow-700 p-4 mb-4 rounded-md" role="alert">
                                <p class="font-bold">Editing Disabled</p>
                                <p>This quote is ${data.status}. To make changes, an Archiver must first change the status.</p>
                            </div>
                        ` : ''}
                            <div class="space-y-3">
                            <div class="flex items-center gap-2">
                                <select id="quoteStatus" class="block w-full pl-3 pr-10 py-2 text-base border-gray-300 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm rounded-md" ${isLocked && !isArchiver ? 'disabled' : ''}>
                                    <option ${data.status === 'New Request' ? 'selected' : ''}>New Request</option>
                                    <option ${data.status === 'Pending Customer Info' ? 'selected' : ''}>Pending Customer Info</option>
                                    <option ${data.status === 'Pending Pricing' ? 'selected' : ''}>Pending Pricing</option>
                                    <option ${data.status === 'Quote Ready' ? 'selected' : ''}>Quote Ready</option>
                                    <option ${data.status === 'Completed' ? 'selected' : ''} ${completedOptionState} ${archiverOnlyState}>Completed</option>
                                    <option ${data.status === 'Canceled' ? 'selected' : ''} ${archiverOnlyState}>Canceled</option>
                                </select>
                                <button onclick="updateStatus('${quoteId}')" class="bg-blue-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-blue-700 disabled:bg-gray-400" ${isLocked && !isArchiver ? 'disabled' : ''}>Save Status</button>
                            </div>
                            ${archiveButtonHtml}
                        </div>
                            <h3 class="font-semibold text-lg mb-4 mt-8">Transaction History</h3>
                            <div class="space-y-2 max-h-48 overflow-y-auto pr-2 border rounded-lg p-2 bg-gray-50">${logsHtml}</div>
                    </div>
                </div>
            </div>
        </div>

        <!-- This is the printable layout -->
        <div class="print-only">
            <div id="print-header-container">
                <img src="./letterheadheader.png" alt="Letterhead Header" onerror="this.style.display='none'">
            </div>
            <div class="print-content-area">
                <!-- Date and Quote Number -->
                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 2rem;">
                        <div>
                        <p>${new Date(data.createdAt?.toDate() || Date.now()).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
                    </div>
                    <div style="text-align: right;">
                        <p style="font-weight: bold;">Quotation Number: ${quoteId}</p>
                        <div id="qrcode-container-print" style="margin-top: 0.5rem; display: flex; justify-content: flex-end;"></div>
                    </div>
                </div>

                <!-- Customer Info -->
                <div class="mb-8">
                    <address class="not-italic">
                        <strong>${(data.salutation || '')} ${data.customerName || ''}</strong><br>
                        ${data.customerPosition ? `${data.customerPosition}<br>` : ''}
                        ${data.companyName || ''}<br>
                        ${(data.customerAddress || '').replace(/\n/g, '<br>')}
                    </address>
                </div>
                
                <h1 class="text-center font-bold text-2xl mb-6">QUOTATION</h1>
                
                <!-- Greeting -->
                <div class="mb-6">
                    <p>Dear ${(data.salutation || '')} ${data.customerName || ''},</p>
                    <p class="mt-4">Good day. Thank you for your inquiry. Please see below your requested quotation:</p>
                </div>

                <!-- Equipment Table -->
                <div class="overflow-x-auto mb-4">
                    <table class="w-full text-sm text-left border-collapse border border-black">
                        <thead class="bg-gray-200">
                            <tr>
                                <th class="py-2 px-3 border border-black">Service</th>
                                <th class="py-2 px-3 border border-black text-center">Quantity</th>
                                <th class="py-2 px-3 border border-black text-center">Fee per Unit (₱)*</th>
                                <th class="py-2 px-3 border border-black text-center">Total Amount (₱)</th>
                                <th class="py-2 px-3 border border-black">Remarks</th>
                            </tr>
                        </thead>
                        <tbody class="border border-black">
                            ${equipmentRowsPrint}
                            <tr>
                                <td colspan="3" class="py-2 px-3 text-right border-l border-r border-black">GRAND TOTAL</td>
                                <td class="py-2 px-3 text-right border-r border-black">${showPrice ? '₱ ' + totalPrice.toFixed(2) : '-'}</td>
                                <td class="border-r border-black"></td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                
                <!-- Footnotes and Terms -->
                <div class="text-xs mt-4">
                    <p class="mb-4"><em>*The quotation provided in the table is based on customer-declared information and is subject to change after sample validation by NML staff.</em></p>
                    <div id="payment-terms-text-template">
                        ${paymentTermsHtml}
                        <p class="mt-4">${citizensCharterText}</p>
                        <img src="./qrcodecc.png" alt="Citizen's Charter QR Code" class="w-24 h-24 my-2" onerror="this.onerror=null; this.src='https://placehold.co/96x96?text=QR'">
                        <p>Citizen's Charter</p>
                    </div>
                </div>
                
                <!-- Signature -->
                <div class="mt-16 signature-block">
                    <p>Sincerely,</p>
                    <!--<img src="./emocsan.png" alt="Signature" class="h-16 mt-2" onerror="this.onerror=null; this.src='https://placehold.co/200x64?text=Signature'">-->
                    <p class="mt-2 font-bold">ELVIE M OCSAN (Sgd.)</p>
                    <p>NML Secretariat<br></p>
                    
                </div>
            </div>
            
            <div id="print-footer-container">
                <img src="./letterheadfooter.png" alt="Letterhead Footer" onerror="this.style.display='none'">
            </div>
        </div>
    `;

        const qrContainer = document.getElementById('qrcode-container');
        qrContainer.innerHTML = '';
        const baseUrl = window.location.href.split('#')[0].split('?')[0];
        const qrUrl = `${baseUrl}#/quote/${quoteId}`;
        new QRCode(qrContainer, { text: qrUrl, width: 128, height: 128 });

        const qrPrintContainer = document.getElementById('qrcode-container-print');
        qrPrintContainer.innerHTML = '';
        new QRCode(qrPrintContainer, { text: qrUrl, width: 80, height: 80 });
    } finally {
        isRendering = false;
    }
}

// --- MODAL & FIRESTORE LISTENERS ---
cancelOnsiteFeeBtn.addEventListener('click', () => {
    const itemId = onsiteItemIdInput.value;
    if (itemId) {
        document.getElementById(`onsite-checkbox-${itemId}`).checked = false;
    }
    onsiteFeeModal.classList.add('hidden');
});

onsiteFeeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const quoteId = onsiteQuoteIdInput.value;
    const itemId = onsiteItemIdInput.value; // This is the main item ID
    const days = parseInt(onsiteDaysInput.value, 10);
    const radius = document.querySelector('input[name="onsite-radius"]:checked').value;
    const within50km = radius === 'within';

    if (isNaN(days) || days <= 0) {
        return;
    }

    const onsiteFee = within50km ? days * 2000 : days * 3000;

    showSpinner(true, 'Updating on-site fee...');
    onsiteFeeModal.classList.add('hidden');

    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found");

            const currentData = docSnap.data();
            const updatedEquipment = [...currentData.equipment];
            const itemIndex = updatedEquipment.findIndex(i => i.id === itemId);

            if (itemIndex === -1) throw new Error("Parent item not found.");

            const item = updatedEquipment[itemIndex];
            item.isOnsite = true;
            item.onsiteDays = days;
            item.within50km = within50km;
            item.onsiteFee = onsiteFee;

            // Recalculate total price within the same transaction
            const newTotalPrice = updatedEquipment.reduce((sum, item) => {
                const itemServiceTotal = (item.services || []).reduce((serviceSum, s) => {
                    return serviceSum + ((s.price || 0) * (s.quantity || 1)) + (s.onsiteFee || 0);
                }, 0) + (item.onsiteFee || 0);
                return sum + itemServiceTotal;
            }, 0);

            transaction.update(docRef, {
                equipment: updatedEquipment,
                totalPrice: newTotalPrice,
                updatedAt: serverTimestamp()
            });
        });
        await addLogEntry(quoteId, `updated on-site fee for item "${document.getElementById(`onsite-checkbox-${itemId}`).closest('tr').querySelector('.font-semibold').textContent.trim()}".`);
    } catch (error) {
        console.error("Error saving on-site fee:", error.message);
        showAlert("Could not save the on-site fee.");
        document.getElementById(`onsite-checkbox-${itemId}`).checked = false;
    } finally {
        showSpinner(false);
    }
});

cancelReasonCloseBtn.addEventListener('click', async () => {
    cancelReasonModal.classList.add('hidden');
    const quoteId = cancelQuoteIdInput.value;
    const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists() && document.getElementById('quoteStatus')) {
        document.getElementById('quoteStatus').value = docSnap.data().status;
    }
});

cancelReasonForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const quoteId = cancelQuoteIdInput.value;
    const cancellationReason = cancelReasonInput.value.trim();

    if (!cancellationReason) {
        showAlert("Cancellation reason is required.");
        return;
    }

    showSpinner(true, 'Canceling Quote...');
    cancelReasonModal.classList.add('hidden');

    const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
    try {
        const updateData = {
            status: 'Canceled',
            updatedAt: serverTimestamp(),
            cancellationReason: cancellationReason,
            logs: arrayUnion({
                action: `Status changed to Canceled with reason: ${cancellationReason}`,
                user: currentUser.displayName,
                timestamp: new Date()
            })
        };
        await updateDoc(docRef, updateData);
    } catch (error) {
        console.error("Error updating status to Canceled:", error);
        showAlert("Could not update status.");
    } finally {
        showSpinner(false);
    }
});


// --- PRINTING & PDF LOGIC ---
window.printFullQuote = () => {
    document.getElementById('transaction-slip-print-container').style.display = 'none';
    document.getElementById('full-quote-print-container').style.display = 'block';
    window.print();
}

// --- FIRESTORE UPDATE FUNCTIONS (STAFF & QUOTES) ---
async function loadStaffManagementPage() {
    const contentContainer = document.getElementById('staff-manage-staff-content');
    const addStaffForm = document.getElementById('add-staff-form');
    const currentStaffList = document.getElementById('current-staff-list');

    if (!isAdmin) {
        contentContainer.innerHTML = '<div class="p-8 text-center text-red-600 font-bold bg-red-50 rounded-lg">Access Denied. You must be an Administrator to view this page.</div>';
        return;
    }

    showSpinner(true, 'Loading staff...');

    const staffConfigRef = doc(db, "config", "staff_config");

    const populateSectionDropdown = (laboratories) => {
        const select = document.getElementById('new-staff-section');
        if (!select) return;

        const currentVal = select.value;
        select.innerHTML = '<option value="">-- Select Laboratory --</option>';
        if (laboratories && laboratories.length > 0) {
            laboratories.sort().forEach(lab => {
                const option = document.createElement('option');
                option.value = lab;
                option.textContent = lab;
                select.appendChild(option);
            });
        } else {
            const option = document.createElement('option');
            option.textContent = "No labs defined (Use 'Manage Laboratories' in menu)";
            option.disabled = true;
            select.appendChild(option);
        }
        if (currentVal) select.value = currentVal;
    };

    const renderStaff = (labs, archivers, admins, lastLogins = {}) => {
        currentStaffList.innerHTML = '';
        if (Object.keys(labs).length === 0) {
            currentStaffList.innerHTML = '<p class="text-sm text-gray-500">No staff members found.</p>';
            return;
        }

        // Sort staff by Lab, then by Email
        const sortedStaff = Object.keys(labs).sort((a, b) => {
            const labCompare = labs[a].localeCompare(labs[b]);
            if (labCompare !== 0) return labCompare;
            return a.localeCompare(b);
        });

        sortedStaff.forEach(email => {
            const section = labs[email];
            const isArchiver = archivers.includes(email);
            const isAdmin = admins.includes(email);

            const safeEmailKey = email.replace(/\./g, '_');
            const lastLoginTimestamp = lastLogins[safeEmailKey];
            let lastLoginHtml = '<p class="text-xs text-gray-400 mt-1">Last login: Never</p>';
            if (lastLoginTimestamp) {
                lastLoginHtml = `<p class="text-xs text-gray-500 mt-1">Last login: ${new Date(lastLoginTimestamp).toLocaleString()}</p>`;
            }

            const staffCard = document.createElement('div');
            staffCard.className = 'bg-white p-3 rounded-md border flex justify-between items-center';
            staffCard.innerHTML = `
                <div>
                    <p class="font-semibold text-sm">${email}</p>
                    <p class="text-xs text-gray-600">${section}</p>
                    ${lastLoginHtml}
                    <div class="flex gap-2 mt-1">
                        ${isAdmin ? '<span class="text-xs font-bold bg-red-100 text-red-700 px-2 py-0.5 rounded-full">Admin</span>' : ''}
                        ${isArchiver ? '<span class="text-xs font-bold bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">Archiver</span>' : ''}
                    </div>
                </div>
                <button data-email="${email}" class="remove-staff-btn bg-red-100 text-red-600 hover:bg-red-200 text-xs font-bold py-1 px-2 rounded-md">Remove</button>
            `;
            currentStaffList.appendChild(staffCard);
        });
    };

    try {
        const docSnap = await getDoc(staffConfigRef);
        if (docSnap.exists()) {
            const { labs = {}, archivers = [], admins = [], laboratories = [], lastLogins = {} } = docSnap.data();
            populateSectionDropdown(laboratories);
            renderStaff(labs, archivers, admins, lastLogins);
        } else {
            populateSectionDropdown([]);
            currentStaffList.innerHTML = '<p class="text-sm text-gray-500">Staff configuration not found.</p>';
        }
    } catch (error) {
        console.error("Error loading staff:", error);
        showAlert("Could not load staff list.");
    } finally {
        showSpinner(false);
    }

    addStaffForm.onsubmit = async (e) => {
        e.preventDefault();
        const newEmail = document.getElementById('new-staff-email').value.toLowerCase().trim();
        const newSection = document.getElementById('new-staff-section').value.trim();
        const isNewArchiver = document.getElementById('new-staff-archiver').checked;
        const isNewAdmin = document.getElementById('new-staff-admin').checked;

        if (!newEmail || !newSection) {
            showAlert("Please fill out all fields.");
            return;
        }

        showSpinner(true, 'Adding user...');

        try {
            await runTransaction(db, async (transaction) => {
                const staffDoc = await transaction.get(staffConfigRef);
                const data = staffDoc.exists() ? staffDoc.data() : { labs: {}, archivers: [], admins: [] };

                if (!data.labs) data.labs = {};
                data.labs[newEmail] = newSection;
                if (isNewArchiver && !data.archivers.includes(newEmail)) {
                    if (!data.archivers) data.archivers = [];
                    data.archivers.push(newEmail);
                }
                if (isNewAdmin && (!data.admins || !data.admins.includes(newEmail))) {
                    if (!data.admins) data.admins = [];
                    data.admins.push(newEmail);
                }
                transaction.set(staffConfigRef, data, { merge: true });
            });
            addStaffForm.reset();
            loadStaffManagementPage(); // Refresh list
        } catch (error) {
            console.error("Error adding staff:", error);
            showAlert("Failed to add new staff member.");
        } finally {
            showSpinner(false);
        }
    };

    currentStaffList.onclick = async (e) => {
        if (e.target.classList.contains('remove-staff-btn')) {
            const emailToRemove = e.target.dataset.email;
            const confirmed = await showConfirm(`Are you sure you want to remove ${emailToRemove}? This action cannot be undone.`);
            if (confirmed) {
                showSpinner(true, 'Removing user...');
                try {
                    // Safety Check: Prevent removing self
                    if (emailToRemove === currentUser.email) {
                        throw new Error("You cannot remove your own account. Ask another admin to remove it if necessary.");
                    }

                    const staffConfigRef = doc(db, "config", "staff_config");
                    await runTransaction(db, async (transaction) => {
                        const staffDoc = await transaction.get(staffConfigRef);
                        if (!staffDoc.exists()) return;

                        const data = staffDoc.data();

                        // Safety Check: Prevent removing the last admin
                        if (data.admins && data.admins.includes(emailToRemove) && data.admins.length <= 1) {
                            throw new Error("Cannot remove the last administrator. Please assign another admin first.");
                        }

                        const newLabs = { ...data.labs };
                        delete newLabs[emailToRemove];

                        const newArchivers = data.archivers.filter(email => email !== emailToRemove);
                        const newAdmins = data.admins.filter(email => email !== emailToRemove);

                        transaction.update(staffConfigRef, {
                            labs: newLabs,
                            archivers: newArchivers,
                            admins: newAdmins
                        });
                    });
                    loadStaffManagementPage(); // Refresh list
                } catch (error) {
                    console.error("Error removing staff:", error);
                    showAlert("Failed to remove staff member.");
                } finally {
                    showSpinner(false);
                }
            }
        }
    };
}

async function loadLabsManagementPage() {
    const labManagementContainer = document.getElementById('lab-management-container');
    if (!labManagementContainer) return;
    if (!isAdmin) {
        labManagementContainer.innerHTML = '<p class="text-red-500">Access Denied.</p>';
        return;
    }

    showSpinner(true, 'Loading laboratories...');
    const staffConfigRef = doc(db, "config", "staff_config");

    const renderLabs = (laboratories) => {
        let html = `
            <div class="flex gap-2 mb-4">
                <input type="text" id="new-lab-name" placeholder="Enter Laboratory Name" class="flex-grow p-2 border rounded-md text-sm">
                <button id="add-lab-btn" class="bg-blue-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-blue-700">Add Lab</button>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-96 overflow-y-auto bg-white p-2 rounded border">
        `;

        if (laboratories && laboratories.length > 0) {
            laboratories.sort().forEach(lab => {
                html += `
                    <div class="flex justify-between items-center bg-white p-3 rounded border shadow-sm">
                        <span class="text-sm font-medium text-gray-700">${lab}</span>
                        <div class="flex gap-2">
                            <button onclick="editLaboratory('${lab.replace(/'/g, "\\'")}')" class="text-blue-500 hover:text-blue-700 font-bold text-xs bg-blue-50 px-2 py-1 rounded">Edit</button>
                            <button onclick="removeLaboratory('${lab.replace(/'/g, "\\'")}')" class="text-red-500 hover:text-red-700 font-bold text-xs bg-red-50 px-2 py-1 rounded">Remove</button>
                        </div>
                    </div>
                `;
            });
        } else {
            html += '<p class="text-sm text-gray-500 col-span-2 text-center py-4">No laboratories defined.</p>';
            html += `<div class="col-span-2 text-center mt-2"><button id="populate-labs-btn" class="text-blue-600 hover:underline text-sm font-medium">Populate from Calibration Services</button></div>`;
        }
        html += '</div>';
        labManagementContainer.innerHTML = html;

        const addLabBtn = document.getElementById('add-lab-btn');
        if (addLabBtn) {
            addLabBtn.onclick = async (e) => {
                e.preventDefault();
                const newLabName = document.getElementById('new-lab-name').value.trim();
                if (!newLabName) return;

                showSpinner(true, 'Adding laboratory...');
                try {
                    await runTransaction(db, async (transaction) => {
                        const docSnap = await transaction.get(staffConfigRef);
                        const data = docSnap.exists() ? docSnap.data() : { labs: {}, archivers: [], admins: [], laboratories: [] };
                        const currentLabs = data.laboratories || [];

                        if (!currentLabs.includes(newLabName)) {
                            currentLabs.push(newLabName);
                            if (!data.labs) data.labs = {};
                            transaction.set(staffConfigRef, { ...data, laboratories: currentLabs }, { merge: true });
                        }
                    });
                    loadLabsManagementPage();
                } catch (e) {
                    console.error("Error adding lab:", e);
                    showAlert("Failed to add laboratory.");
                } finally {
                    showSpinner(false);
                }
            };
        }

        const populateBtn = document.getElementById('populate-labs-btn');
        if (populateBtn) {
            populateBtn.onclick = async (e) => {
                e.preventDefault();
                const serviceLabs = Object.keys(calibrationData || {});
                if (serviceLabs.length === 0) {
                    showAlert("No calibration services data found to populate from.");
                    return;
                }

                const confirmed = await showConfirm(`Found ${serviceLabs.length} laboratories from services data. Add them?`, "Populate Labs");
                if (!confirmed) return;

                showSpinner(true, 'Populating laboratories...');
                try {
                    await runTransaction(db, async (transaction) => {
                        const docSnap = await transaction.get(staffConfigRef);
                        const data = docSnap.exists() ? docSnap.data() : { labs: {}, archivers: [], admins: [], laboratories: [] };
                        const currentLabs = data.laboratories || [];

                        let updatedLabs = [...currentLabs];
                        serviceLabs.forEach(lab => {
                            if (!updatedLabs.includes(lab)) updatedLabs.push(lab);
                        });

                        if (!data.labs) data.labs = {};
                        transaction.set(staffConfigRef, { ...data, laboratories: updatedLabs }, { merge: true });
                    });
                    loadLabsManagementPage();
                } catch (e) {
                    console.error("Error populating labs:", e);
                    showAlert("Failed to populate laboratories.");
                } finally {
                    showSpinner(false);
                }
            };
        }
    };

    window.editLaboratory = async (oldName) => {
        const newName = prompt(`Rename "${oldName}" to:`, oldName);
        if (newName && newName.trim() !== "" && newName !== oldName) {
            showSpinner(true, 'Renaming laboratory...');
            try {
                await runTransaction(db, async (transaction) => {
                    const docSnap = await transaction.get(staffConfigRef);
                    if (!docSnap.exists()) throw new Error("Config not found");
                    const data = docSnap.data();
                    let currentLabs = data.laboratories || [];
                    let staffMap = data.labs || {};

                    if (currentLabs.includes(newName)) {
                        throw new Error("A laboratory with this name already exists.");
                    }

                    // Update list
                    const index = currentLabs.indexOf(oldName);
                    if (index > -1) {
                        currentLabs[index] = newName;
                    }

                    // Update staff assignments
                    for (const email in staffMap) {
                        if (staffMap[email] === oldName) {
                            staffMap[email] = newName;
                        }
                    }

                    transaction.update(staffConfigRef, {
                        laboratories: currentLabs,
                        labs: staffMap
                    });
                });
                loadLabsManagementPage();
            } catch (e) {
                console.error(e);
                showAlert("Error renaming lab: " + e.message);
            } finally {
                showSpinner(false);
            }
        }
    };

    window.removeLaboratory = async (labName) => {
        showSpinner(true, 'Removing laboratory...');
        try {
            await runTransaction(db, async (transaction) => {
                const docSnap = await transaction.get(staffConfigRef);
                if (!docSnap.exists()) return;
                const data = docSnap.data();

                // Check if any staff are assigned to this lab
                const staffMap = data.labs || {};
                const assignedStaff = Object.values(staffMap).filter(l => l === labName);

                if (assignedStaff.length > 0) {
                    throw new Error(`Cannot remove "${labName}". There are ${assignedStaff.length} staff member(s) assigned to this laboratory.`);
                }

                const currentLabs = data.laboratories || [];
                const updatedLabs = currentLabs.filter(l => l !== labName);
                transaction.update(staffConfigRef, { laboratories: updatedLabs });
            });
            loadLabsManagementPage();
        } catch (e) {
            console.error("Error removing lab:", e);
            showAlert(e.message || "Failed to remove laboratory.");
        } finally {
            showSpinner(false);
        }
    };

    try {
        const docSnap = await getDoc(staffConfigRef);
        if (docSnap.exists()) {
            const { laboratories = [] } = docSnap.data();
            renderLabs(laboratories);
        } else {
            renderLabs([]);
        }
    } catch (error) {
        console.error("Error loading labs:", error);
        showAlert("Could not load laboratories.");
    } finally {
        showSpinner(false);
    }
}

async function loadServicesManagementPage() {
    const treeContainer = document.getElementById('services-tree-container');
    const detailsContainer = document.getElementById('service-details-container');
    const saveBtn = document.getElementById('save-services-btn');

    if (!treeContainer || !detailsContainer || !saveBtn) return;
    treeContainer.innerHTML = '<p class="text-gray-500">Loading services...</p>';
    detailsContainer.innerHTML = `<p class="text-gray-500 text-center pt-10">Select an item from the tree to view or edit its details.</p>`;

    // Explicitly load the data when entering the page
    await loadCalibrationData();

    if (Object.keys(calibrationData).length === 0) {
        treeContainer.innerHTML = `
            <div class="text-center text-red-600">
                <p class="font-bold">No Services Found</p>
                <p class="text-sm mt-2 mb-4">The services list is empty. You can populate it by uploading a tab-separated text file (.txt).</p>
                <div class="border-t pt-4 mt-4">
                    <label for="service-file-upload" class="w-full bg-green-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-green-700 cursor-pointer">
                        Upload Service File
                    </label>
                    <input type="file" id="service-file-upload" class="hidden" accept=".txt">
                    <p class="text-xs text-gray-500 mt-2">File must be plain text with columns: Type, Sample Type, Sample Name, Range, Method, Fee.</p>
                </div>
            </div>
        `;
        const fileUploadInput = document.getElementById('service-file-upload');
        if (fileUploadInput) fileUploadInput.onchange = populateInitialServicesData;

    } else {
        // Render the initial tree
        renderServicesTree();
    }

    async function saveChanges() {
        const confirmed = await showConfirm("Are you sure you want to save all changes to the calibration services list? This will affect all future quotes.", "Save Services");
        if (confirmed) {
            showSpinner(true, 'Saving services...');
            try {
                const docRef = doc(db, "services", "calibrationServices");
                await setDoc(docRef, calibrationData);
                showAlert("Calibration services saved successfully!", "Success");
            } catch (error) {
                console.error("Error saving calibration services:", error);
                showAlert("Could not save the services list.");
            } finally {
                showSpinner(false);
            }
        }
    }

    if (saveBtn) saveBtn.onclick = saveChanges;
}

async function populateInitialServicesData(event) {
    if (!isAdmin) {
        showAlert("You do not have the necessary permissions to perform this action.", "Permission Denied");
        return;
    }

    const confirmed = await showConfirm("This will populate the database with the initial list of services. This should only be done once. Are you sure?", "Confirm Data Population");
    if (!confirmed) return;

    showSpinner(true, 'Populating data...');

    const file = event.target.files[0];
    if (!file) {
        showSpinner(false);
        return;
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
        const rawData = e.target.result;
        try {
            const servicesJSON = parseServiceData(rawData);
            const docRef = doc(db, "services", "calibrationServices");
            await setDoc(docRef, servicesJSON);
            showAlert("SUCCESS! The calibration services data has been saved. The page will now reload.", "Data Populated");
            setTimeout(() => window.location.reload(), 2000);
        } catch (error) {
            console.error("FAILED: An error occurred while parsing or writing to Firestore:", error);
            showAlert("An error occurred. Please check the file format and console for details.");
            showSpinner(false);
        }
    };
    reader.onerror = () => {
        showAlert("Failed to read the file.", "File Error");
        showSpinner(false);
    };
    reader.readAsText(file);

}

const escapeJsArg = (str) => {
    return (str || '')
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/"/g, '&quot;')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '');
};

function renderServicesTree() {
    const treeContainer = document.getElementById('services-tree-container');
    if (!treeContainer) return;
    treeContainer.innerHTML = '';

    const addTypeForm = document.createElement('div');
    addTypeForm.className = 'mb-4 pb-4 border-b';
    addTypeForm.innerHTML = `
        <label class="block text-xs font-bold text-gray-700 mb-1">Add New Calibration Type</label>
        <div class="flex gap-2">
            <input type="text" id="new-calib-type-input" placeholder="e.g. Electrical, Mass..." class="flex-grow p-2 border rounded-md text-sm">
            <button id="add-new-calib-type-btn" class="bg-green-600 text-white text-sm font-bold py-2 px-3 rounded-lg hover:bg-green-700 shadow-sm">+</button>
        </div>
    `;
    treeContainer.appendChild(addTypeForm);

    const tree = document.createElement('ul');
    const editIcon = `<svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>`;
    const deleteIcon = `<svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>`;

    for (const type in calibrationData) {
        const typeLi = document.createElement('li');
        typeLi.innerHTML = `<div class="font-bold cursor-pointer p-2 rounded hover:bg-blue-50 flex justify-between items-center group transition-colors" onclick="renderServiceDetails('${escapeJsArg(type)}')"><span>${type}</span><div class="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity"><button class="text-blue-500 hover:text-blue-700 p-1" onclick="renameServiceNode(event, '${escapeJsArg(type)}')" title="Rename">${editIcon}</button><button class="text-red-500 hover:text-red-700 p-1" onclick="deleteServiceNode(event, '${escapeJsArg(type)}')" title="Delete">${deleteIcon}</button></div></div>`;

        const sampleUl = document.createElement('ul');
        sampleUl.className = 'pl-4';

        for (const sampleType in calibrationData[type]) {
            const sampleLi = document.createElement('li');
            sampleLi.innerHTML = `<div class="font-semibold cursor-pointer p-2 rounded hover:bg-blue-50 flex justify-between items-center group transition-colors" onclick="renderServiceDetails('${escapeJsArg(type)}', '${escapeJsArg(sampleType)}')"><span>${sampleType}</span><div class="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity"><button class="text-blue-500 hover:text-blue-700 p-1" onclick="renameServiceNode(event, '${escapeJsArg(type)}', '${escapeJsArg(sampleType)}')" title="Rename">${editIcon}</button><button class="text-red-500 hover:text-red-700 p-1" onclick="deleteServiceNode(event, '${escapeJsArg(type)}', '${escapeJsArg(sampleType)}')" title="Delete">${deleteIcon}</button></div></div>`;

            const nameUl = document.createElement('ul');
            nameUl.className = 'pl-4';

            for (const sampleName in calibrationData[type][sampleType]) {
                const nameLi = document.createElement('li');
                nameLi.innerHTML = `<div class="text-sm cursor-pointer p-2 rounded hover:bg-blue-50 flex justify-between items-center group transition-colors" onclick="renderServiceDetails('${escapeJsArg(type)}', '${escapeJsArg(sampleType)}', '${escapeJsArg(sampleName)}')"><span>${sampleName}</span><div class="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity"><button class="text-blue-500 hover:text-blue-700 p-1" onclick="renameServiceNode(event, '${escapeJsArg(type)}', '${escapeJsArg(sampleType)}', '${escapeJsArg(sampleName)}')" title="Rename">${editIcon}</button><button class="text-red-500 hover:text-red-700 p-1" onclick="deleteServiceNode(event, '${escapeJsArg(type)}', '${escapeJsArg(sampleType)}', '${escapeJsArg(sampleName)}')" title="Delete">${deleteIcon}</button></div></div>`;
                nameUl.appendChild(nameLi);
            }
            sampleLi.appendChild(nameUl);
            sampleUl.appendChild(sampleLi);
        }
        typeLi.appendChild(sampleUl);
        tree.appendChild(typeLi);
    }

    addTypeForm.querySelector('#add-new-calib-type-btn').onclick = () => {
        const input = document.getElementById('new-calib-type-input');
        const newType = input.value.trim();
        if (newType && !calibrationData[newType]) {
            calibrationData[newType] = {};
            renderServicesTree();
            input.value = '';
        } else if (newType) {
            showAlert(`Type "${newType}" already exists.`);
        }
    };

    treeContainer.appendChild(tree);
}

function renderServiceDetails(type, sampleType, sampleName) {
    const detailsContainer = document.getElementById('service-details-container');
    if (!detailsContainer) return;

    if (!type) {
        detailsContainer.innerHTML = `<p class="text-gray-500 text-center pt-10">Select an item from the tree to view or edit its details.</p>`;
        return;
    }

    const editIcon = `<svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 inline-block" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>`;

    if (!sampleType) { // Viewing a Calibration Type
        detailsContainer.innerHTML = `
            <div class="flex justify-between items-center mb-4">
                <h3 class="font-bold text-xl text-gray-800">${type}</h3>
                <button onclick="renameServiceNode(event, '${escapeJsArg(type)}')" class="text-blue-600 hover:text-blue-800 text-sm font-medium flex items-center gap-1 bg-blue-50 px-3 py-1 rounded-full">${editIcon} Rename</button>
            </div>
            <p class="text-xs text-gray-500 mb-4">Calibration Type</p>
            <div class="bg-white p-4 rounded-lg border shadow-sm">
                <label class="block text-sm font-medium text-gray-700 mb-2">Add New Sample Type</label>
                <div class="flex gap-2">
                    <input type="text" id="new-sample-type-input" placeholder="e.g. Thermometer, Gauge..." class="flex-grow p-2 border rounded-md text-sm">
                    <button onclick="addServiceNode('${escapeJsArg(type)}')" class="bg-blue-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-blue-700">Add</button>
                </div>
            </div>
        `;
        return;
    }
    if (!sampleName) { // Viewing a Sample Type
        detailsContainer.innerHTML = `
            <div class="flex justify-between items-center mb-4">
                <h3 class="font-bold text-xl text-gray-800">${sampleType}</h3>
                <button onclick="renameServiceNode(event, '${escapeJsArg(type)}', '${escapeJsArg(sampleType)}')" class="text-blue-600 hover:text-blue-800 text-sm font-medium flex items-center gap-1 bg-blue-50 px-3 py-1 rounded-full">${editIcon} Rename</button>
            </div>
            <p class="text-xs text-gray-500 mb-4">${type}</p>
            <div class="bg-white p-4 rounded-lg border shadow-sm">
                <label class="block text-sm font-medium text-gray-700 mb-2">Add New Sample Name (Service)</label>
                <div class="flex gap-2">
                    <input type="text" id="new-sample-name-input" placeholder="e.g. Digital Thermometer..." class="flex-grow p-2 border rounded-md text-sm">
                    <button onclick="addServiceNode('${escapeJsArg(type)}', '${escapeJsArg(sampleType)}')" class="bg-blue-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-blue-700">Add</button>
                </div>
            </div>
        `;
        return;
    }

    // Viewing a Sample Name (with services)
    const services = calibrationData[type][sampleType][sampleName] || [];

    let servicesHtml = services.map((service, index) => `
        <div class="p-3 border rounded-md bg-white mb-2" data-index="${index}">
            <div class="grid grid-cols-2 gap-2">
                <div class="col-span-2">
                    <label class="text-xs font-medium">Range/Capacity</label>
                    <input type="text" value="${service.range}" data-field="range" class="w-full p-1 border rounded-md text-sm">
                </div>
                <div>
                    <label class="text-xs font-medium">Method</label>
                    <input type="text" value="${service.method || ''}" data-field="method" class="w-full p-1 border rounded-md text-sm">
                </div>
                <div>
                    <label class="text-xs font-medium">Fee (Php)</label>
                    <input type="number" value="${service.fee || 0}" data-field="fee" class="w-full p-1 border rounded-md text-sm">
                </div>
                <div class="flex items-end">
                    <button onclick="window.updateServiceDetail('${escapeJsArg(type)}', '${escapeJsArg(sampleType)}', '${escapeJsArg(sampleName)}', ${index})" class="bg-blue-500 text-white text-xs font-bold py-1 px-2 rounded hover:bg-blue-600">Update</button>
                    <button onclick="window.deleteServiceDetail('${escapeJsArg(type)}', '${escapeJsArg(sampleType)}', '${escapeJsArg(sampleName)}', ${index})" class="bg-red-500 text-white text-xs font-bold py-1 px-2 rounded hover:bg-red-600 ml-2">Delete</button>
                </div>
            </div>
        </div>
    `).join('');

    detailsContainer.innerHTML = `
        <div class="flex justify-between items-center mb-4">
            <h3 class="font-bold text-xl text-gray-800">${sampleName}</h3>
            <button onclick="renameServiceNode(event, '${escapeJsArg(type)}', '${escapeJsArg(sampleType)}', '${escapeJsArg(sampleName)}') " class="text-blue-600 hover:text-blue-800 text-sm font-medium flex items-center gap-1 bg-blue-50 px-3 py-1 rounded-full">${editIcon} Rename</button>
        </div>
        <p class="text-xs text-gray-500 mb-4">${type} > ${sampleType}</p>
        <div class="space-y-2">${servicesHtml}</div>
        <button onclick="addServiceDetail('${escapeJsArg(type)}', '${escapeJsArg(sampleType)}', '${escapeJsArg(sampleName)}')" class="mt-4 w-full bg-green-100 text-green-700 text-sm font-semibold py-1 px-3 rounded-lg hover:bg-green-200">+ Add New Service Variant</button>
    `;
}

window.addServiceNode = (type, sampleType) => {
    if (!sampleType) { // Adding a new Sample Type
        const input = document.getElementById('new-sample-type-input');
        const newSampleType = input.value.trim();
        if (newSampleType && !calibrationData[type][newSampleType]) {
            calibrationData[type][newSampleType] = {};
            renderServicesTree();
            renderServiceDetails(type, newSampleType);
        } else if (newSampleType) {
            showAlert(`Sample Type "${newSampleType}" already exists in this category.`);
        }
    } else { // Adding a new Sample Name
        const input = document.getElementById('new-sample-name-input');
        const newSampleName = input.value.trim();
        if (newSampleName && !calibrationData[type][sampleType][newSampleName]) {
            calibrationData[type][sampleType][newSampleName] = []; // Initialize with empty services array
            renderServicesTree();
            renderServiceDetails(type, sampleType, newSampleName);
        } else if (newSampleName) {
            showAlert(`Sample Name "${newSampleName}" already exists in this category.`);
        }
    }
};

window.renameServiceNode = async (event, type, sampleType, sampleName) => {
    if (event) event.stopPropagation();
    const currentName = sampleName || sampleType || type;
    const level = sampleName ? 'Sample Name' : (sampleType ? 'Sample Type' : 'Calibration Type');

    const newName = prompt(`Rename ${level} "${currentName}" to:`, currentName);

    if (newName && newName.trim() !== "" && newName !== currentName) {
        if (sampleName) {
            // Rename Sample Name
            if (calibrationData[type][sampleType][newName]) {
                showAlert(`"${newName}" already exists in this category.`);
                return;
            }
            calibrationData[type][sampleType][newName] = calibrationData[type][sampleType][sampleName];
            delete calibrationData[type][sampleType][sampleName];
            renderServiceDetails(type, sampleType, newName);
        } else if (sampleType) {
            // Rename Sample Type
            if (calibrationData[type][newName]) {
                showAlert(`"${newName}" already exists in this category.`);
                return;
            }
            calibrationData[type][newName] = calibrationData[type][sampleType];
            delete calibrationData[type][sampleType];
            renderServiceDetails(type, newName);
        } else {
            // Rename Calibration Type
            if (calibrationData[newName]) {
                showAlert(`"${newName}" already exists.`);
                return;
            }
            calibrationData[newName] = calibrationData[type];
            delete calibrationData[type];
            renderServiceDetails(newName);
        }
        renderServicesTree();
    }
};

window.deleteServiceNode = async (event, type, sampleType, sampleName) => {
    event.stopPropagation();
    const nodeName = sampleName || sampleType || type;
    const confirmed = await showConfirm(`Are you sure you want to delete "${nodeName}" and all its contents?`, "Confirm Deletion");
    if (confirmed) {
        if (sampleName) delete calibrationData[type][sampleType][sampleName];
        else if (sampleType) delete calibrationData[type][sampleType];
        else if (type) delete calibrationData[type];
        renderServicesTree();
        renderServiceDetails(); // Reset details view
    }
};

window.addServiceDetail = (type, sampleType, sampleName) => {
    calibrationData[type][sampleType][sampleName].push({ range: '', method: '', fee: 0 });
    renderServiceDetails(type, sampleType, sampleName);
};

window.updateServiceDetail = (type, sampleType, sampleName, index) => {
    const serviceDiv = document.querySelector(`#service-details-container [data-index="${index}"]`);
    const newRange = serviceDiv.querySelector('[data-field="range"]').value;
    const newMethod = serviceDiv.querySelector('[data-field="method"]').value;
    const newFee = parseFloat(serviceDiv.querySelector('[data-field="fee"]').value);

    calibrationData[type][sampleType][sampleName][index] = {
        range: newRange,
        method: newMethod || '',
        fee: isNaN(newFee) ? 0 : newFee
    };
    showAlert('Service updated locally. Remember to save all changes.', 'Updated');
};

window.deleteServiceDetail = async (type, sampleType, sampleName, index) => {
    const confirmed = await showConfirm("Are you sure you want to delete this service entry?", "Confirm Deletion");
    if (confirmed) {
        calibrationData[type][sampleType][sampleName].splice(index, 1);
        renderServiceDetails(type, sampleType, sampleName);
    }
};

async function addLogEntry(quoteId, action) {
    const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
    const logEntry = {
        action: action,
        user: isStaffUser ? currentUser.displayName : 'Customer',
        timestamp: new Date()
    };
    await updateDoc(docRef, { logs: arrayUnion(logEntry) });
}

async function sendStaffAssignmentEmail(staffEmails, quoteId, itemName, customerName) {
    if (!staffEmails || staffEmails.length === 0) return;
    const subject = `NMLPhil Online Quotation System: New Assignment (Quote ${quoteId})`;
    const htmlBody = `
        <p>Dear Staff,</p>
        <p>You have been assigned to the following item in NML-Online Quotation System:</p>
        <p><strong>Quote ID:</strong> ${quoteId}</p>
        <p><strong>Customer:</strong> ${customerName}</p>
        <p><strong>Item:</strong> ${itemName}</p>
        <p>Please log in to the Staff Portal to review and process this item.</p>
        <p><a href="${window.location.origin}${window.location.pathname}#/admin">Go to Dashboard</a></p>
    `;
    // Send to all assigned staff
    await sendEmailViaGAS(staffEmails.join(','), subject, htmlBody);
}

window.openStaffAssignmentModal = async (quoteId, itemId) => {
    document.getElementById('assign-quote-id').value = quoteId;
    document.getElementById('assign-item-id').value = itemId;
    const listContainer = document.getElementById('staff-assignment-list');
    listContainer.innerHTML = '<p class="text-gray-500 text-center">Loading staff...</p>';
    document.getElementById('staff-assignment-modal').classList.remove('hidden');

    try {
        // Get current assignments
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) throw new Error("Quote not found");

        const item = docSnap.data().equipment.find(i => i.id === itemId);
        if (!item) throw new Error("Item not found");

        const currentAssignments = getAssignedStaffArray(item);

        // Group staff by lab
        const staffByLab = {};
        Object.entries(staffList || {}).forEach(([email, lab]) => {
            if (!staffByLab[lab]) staffByLab[lab] = [];
            staffByLab[lab].push(email);
        });

        let html = '';
        const sortedLabs = Object.keys(staffByLab).sort();

        sortedLabs.forEach(lab => {
            const safeLab = lab.replace(/[^a-zA-Z0-9]/g, '_');
            html += `
                <div class="mb-4">
                    <div class="flex items-center bg-gray-200 p-2 rounded mb-2">
                        <input type="checkbox" id="lab-group-${safeLab}" onchange="window.toggleLabGroup(this, '${safeLab}')" class="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500">
                        <label for="lab-group-${safeLab}" class="ml-2 font-bold text-sm text-gray-800 cursor-pointer select-none">
                            ${lab}
                        </label>
                    </div>
                    <div class="ml-6 space-y-2">
            `;

            staffByLab[lab].sort().forEach(email => {
                const isChecked = currentAssignments.includes(email) ? 'checked' : '';
                const name = email.split('@')[0];
                html += `
                    <div class="flex items-center">
                        <input type="checkbox" value="${email}" data-lab-group="${safeLab}" ${isChecked} class="staff-checkbox h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500">
                        <label class="ml-2 text-sm text-gray-700">${name} <span class="text-xs text-gray-400">(${email})</span></label>
                    </div>
                `;
            });

            html += `</div></div>`;
        });

        listContainer.innerHTML = html;

    } catch (e) {
        console.error(e);
        listContainer.innerHTML = '<p class="text-red-500 text-center">Error loading staff list.</p>';
    }
};

window.openBulkStaffAssignmentModal = async (quoteId, labName) => {
    document.getElementById('assign-quote-id').value = quoteId;
    // Use a special prefix to indicate bulk assignment for a lab
    document.getElementById('assign-item-id').value = `BULK_LAB::${labName}`;

    const listContainer = document.getElementById('staff-assignment-list');
    listContainer.innerHTML = '<p class="text-gray-500 text-center">Loading staff...</p>';
    document.getElementById('staff-assignment-modal').classList.remove('hidden');

    try {
        // Group staff by lab
        const staffByLab = {};
        Object.entries(staffList || {}).forEach(([email, lab]) => {
            if (!staffByLab[lab]) staffByLab[lab] = [];
            staffByLab[lab].push(email);
        });

        let html = '';
        const sortedLabs = Object.keys(staffByLab).sort();

        sortedLabs.forEach(lab => {
            const safeLab = lab.replace(/[^a-zA-Z0-9]/g, '_');
            html += `
                <div class="mb-4">
                    <div class="flex items-center bg-gray-200 p-2 rounded mb-2">
                        <input type="checkbox" id="lab-group-${safeLab}" onchange="window.toggleLabGroup(this, '${safeLab}')" class="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500">
                        <label for="lab-group-${safeLab}" class="ml-2 font-bold text-sm text-gray-800 cursor-pointer select-none">
                            ${lab}
                        </label>
                    </div>
                    <div class="ml-6 space-y-2">
            `;

            staffByLab[lab].sort().forEach(email => {
                const name = email.split('@')[0];
                html += `
                    <div class="flex items-center">
                        <input type="checkbox" value="${email}" data-lab-group="${safeLab}" class="staff-checkbox h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500">
                        <label class="ml-2 text-sm text-gray-700">${name} <span class="text-xs text-gray-400">(${email})</span></label>
                    </div>
                `;
            });

            html += `</div></div>`;
        });

        listContainer.innerHTML = html;

    } catch (e) {
        console.error(e);
        listContainer.innerHTML = '<p class="text-red-500 text-center">Error loading staff list.</p>';
    }
};

window.toggleLabGroup = (sourceCheckbox, groupName) => {
    const checkboxes = document.querySelectorAll(`input[data-lab-group="${groupName}"]`);
    checkboxes.forEach(cb => cb.checked = sourceCheckbox.checked);
};

window.saveStaffAssignment = async () => {
    const quoteId = document.getElementById('assign-quote-id').value;
    const itemId = document.getElementById('assign-item-id').value;
    const checkboxes = document.querySelectorAll('.staff-checkbox:checked');
    const selectedStaffEmails = Array.from(checkboxes).map(cb => cb.value);

    const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
    document.getElementById('staff-assignment-modal').classList.add('hidden');
    showSpinner(true, 'Saving assignments...');

    try {
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) throw new Error("Quote not found");

        const currentData = docSnap.data();
        const equipment = [...currentData.equipment];

        // --- BULK ASSIGNMENT LOGIC ---
        if (itemId.startsWith('BULK_LAB::')) {
            const targetLabName = itemId.replace('BULK_LAB::', '');
            let updatedCount = 0;

            // Helper to check lab match (reused logic)
            const isItemInLab = (item) => {
                if (item.assignedStaff && staffList && staffList[item.assignedStaff[0]]) return staffList[item.assignedStaff[0]] === targetLabName;
                if (item.laboratory) return item.laboratory === targetLabName;
                if (item.services && item.services.length > 0 && calibrationData) {
                    for (const [l, subTypes] of Object.entries(calibrationData)) {
                        if (l === targetLabName && subTypes) {
                            for (const [subType, samples] of Object.entries(subTypes)) {
                                if (samples && Object.prototype.hasOwnProperty.call(samples, item.services[0].serviceName)) return true;
                            }
                        }
                    }
                }
                return targetLabName === "General / Unassigned";
            };

            equipment.forEach(item => {
                if (isItemInLab(item)) {
                    item.assignedStaff = selectedStaffEmails;
                    // Update lab to match first assigned staff for consistency
                    if (selectedStaffEmails.length > 0 && staffList) {
                        const firstLab = staffList[selectedStaffEmails[0]];
                        if (firstLab) item.laboratory = firstLab;
                    }
                    item.isReady = false;
                    item.readyBy = '';
                    item.readyAt = null;
                    updatedCount++;
                }
            });

            if (updatedCount > 0) {
                await updateDoc(docRef, { equipment: equipment });
                const assignedText = selectedStaffEmails.length > 0 ? selectedStaffEmails.map(e => e.split('@')[0]).join(', ') : 'Unassigned';
                await addLogEntry(quoteId, `bulk assigned ${updatedCount} items in "${targetLabName}" to: ${assignedText}.`);

                // Send emails
                if (selectedStaffEmails.length > 0) {
                    await sendStaffAssignmentEmail(selectedStaffEmails, quoteId, `${updatedCount} items in ${targetLabName}`, currentData.customerName);
                }
            }
            return;
        }

        const itemIndex = equipment.findIndex(i => i.id === itemId);

        if (itemIndex === -1) return;

        const item = equipment[itemIndex];
        const originalAssignedStaff = getAssignedStaffArray(item);

        // Check for changes
        const isSame = originalAssignedStaff.length === selectedStaffEmails.length &&
            originalAssignedStaff.every(email => selectedStaffEmails.includes(email));

        if (isSame) return;

        if (currentData.status === 'Completed' || currentData.status === 'Canceled') {
            showAlert("Cannot assign staff because this quote is already completed or canceled.");
            return;
        }

        const hasPriceOrOnsite = (item.services || []).some(s => s.price > 0 || s.isOnsite);

        if (hasPriceOrOnsite) {
            const confirmed = await showConfirm("This item has services with prices or on-site fees. Reassigning it will reset the item's 'Ready' status. Are you sure you want to continue?", "Confirm Reassignment");
            if (!confirmed) {
                return;
            }
        }

        const itemName = item.name;
        item.assignedStaff = selectedStaffEmails; // Save as array

        // Update laboratory to match the assigned staff's lab to ensure consistent grouping for customers
        // If multiple staff, try to find a common lab or use the first one
        if (selectedStaffEmails.length > 0 && staffList) {
            const firstLab = staffList[selectedStaffEmails[0]];
            if (firstLab) item.laboratory = firstLab;
        }

        item.isReady = false; // Reset ready status for the whole item
        item.readyBy = '';
        item.readyAt = null;

        await updateDoc(docRef, { equipment: equipment });

        const assignedText = selectedStaffEmails.length > 0 ? selectedStaffEmails.map(e => e.split('@')[0]).join(', ') : 'Unassigned';
        await addLogEntry(quoteId, `updated assignments for item "${itemName}" to: ${assignedText}.`);

        // Send emails to newly assigned staff
        const newAssignments = selectedStaffEmails.filter(email => !originalAssignedStaff.includes(email));
        if (newAssignments.length > 0) {
            await sendStaffAssignmentEmail(newAssignments, quoteId, itemName, currentData.customerName);
        }

    } catch (error) {
        console.error("Error assigning staff to item:", error);
        showAlert("Could not assign staff member to this item.");
    } finally {
        showSpinner(false);
    }
};

window.updateItemStaffNotes = async (event, quoteId, itemId) => {
    const newNotes = event.target.value;
    showSpinner(true, 'Saving note...');
    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found");

            const currentData = docSnap.data();
            const equipment = [...currentData.equipment];
            const itemIndex = equipment.findIndex(i => i.id === itemId);

            if (itemIndex > -1) {
                equipment[itemIndex].staffNotes = newNotes;
            }

            transaction.update(docRef, {
                equipment: equipment,
                updatedAt: serverTimestamp()
            });
        });
        // No alert needed for this simple save.
    } catch (error) {
        console.error("Error saving staff notes:", error);
        showAlert("Could not save staff notes.");
    } finally {
        showSpinner(false);
    }
};

window.markAllLabItemsReady = async (quoteId, labName) => {
    const confirmed = await showConfirm(`Mark all items in "${labName}" as Ready? This will only affect items assigned to you or unassigned items (if you are an archiver).`, "Bulk Action");
    if (!confirmed) return;

    showSpinner(true, 'Updating items...');
    const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);

    let shouldSendReadyEmail = false;
    let quoteDataForEmail = null;

    try {
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found");

            const currentData = docSnap.data();
            const equipment = [...currentData.equipment];
            let updatedCount = 0;

            // Helper to check lab match
            const isItemInLab = (item) => {
                if (item.assignedStaff && staffList[item.assignedStaff]) return staffList[item.assignedStaff] === labName;
                if (item.laboratory) return item.laboratory === labName;
                // Fallback inference
                if (item.services && item.services.length > 0 && calibrationData) {
                    for (const [l, subTypes] of Object.entries(calibrationData)) {
                        if (l === labName && subTypes) {
                            for (const [subType, samples] of Object.entries(subTypes)) {
                                if (samples && Object.prototype.hasOwnProperty.call(samples, item.services[0].serviceName)) return true;
                            }
                        }
                    }
                }
                return labName === "General / Unassigned";
            };

            equipment.forEach(item => {
                if (!item.isReady && isItemInLab(item)) {
                    // Permission check: Must be assigned to current user OR user is archiver
                    const assigned = getAssignedStaffArray(item);
                    if (assigned.includes(currentUser.email) || (assigned.length === 0 && isArchiver)) {
                        item.isReady = true;
                        item.readyBy = currentUser.displayName;
                        item.readyAt = new Date();
                        updatedCount++;
                    }
                }
            });

            if (updatedCount > 0) {
                const updates = { equipment: equipment };

                // Check if ALL items in the quote are now ready
                const allItemsReady = equipment.every(i => !!i.isReady || !!i.isNotOffered || ((i.services || []).length > 0 && (i.services || []).every(s => s.serviceOffered === false)));
                if (allItemsReady && currentData.status !== 'Quote Ready' && currentData.status !== 'Completed' && currentData.status !== 'Canceled') {
                    updates.status = 'Quote Ready';
                    updates.logs = arrayUnion({
                        action: 'Status automatically changed to Quote Ready (All items ready)',
                        user: 'System',
                        timestamp: new Date()
                    });
                    shouldSendReadyEmail = true;
                    quoteDataForEmail = currentData;
                }

                transaction.update(docRef, updates);
            }
        });
        await addLogEntry(quoteId, `bulk marked items in "${labName}" as Ready.`);

        if (shouldSendReadyEmail && quoteDataForEmail) {
            await sendQuoteReadyNotificationEmail(quoteId, quoteDataForEmail);
        }
    } catch (error) {
        console.error("Error in bulk update:", error);
        showAlert("Failed to update items.");
    } finally {
        showSpinner(false);
    }
};

window.sendFollowUpEmail = async (quoteId, labName) => {
    showSpinner(true, 'Sending follow-up...');
    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) throw new Error("Quote not found");

        const data = docSnap.data();
        const equipment = data.equipment || [];

        // Identify items in this lab that are assigned but not ready
        const targetItems = equipment.filter(item => {
            // Check Lab Match
            let itemLab = "General / Unassigned";
            const assigned = getAssignedStaffArray(item);
            if (assigned.length > 0 && staffList && staffList[assigned[0]]) itemLab = staffList[assigned[0]];
            else if (item.laboratory) itemLab = item.laboratory;

            return itemLab === labName && assigned.length > 0 && !item.isReady;
        });

        if (targetItems.length === 0) {
            showAlert("No pending assigned items found for follow-up in this laboratory.");
            return;
        }

        // Collect unique staff emails
        const staffEmails = new Set();
        targetItems.forEach(item => {
            getAssignedStaffArray(item).forEach(email => staffEmails.add(email));
        });

        if (staffEmails.size === 0) return;

        const subject = `NMLPhil Online Quotation System: Follow-up on Quote ${quoteId}`;
        const htmlBody = `
            <p>Dear Analyst,</p>
            <p>This is a follow-up regarding pending items assigned to you in <strong>${labName}</strong> for Quote <strong>${quoteId}</strong>.</p>
            <p><strong>Customer:</strong> ${data.customerName}</p>
            <p>Please review and mark these items as ready as soon as possible.</p>
            <p><a href="${window.location.origin}${window.location.pathname}#/quote/${quoteId}">View Quote</a></p>
        `;

        await sendEmailViaGAS(Array.from(staffEmails).join(','), subject, htmlBody);
        showAlert(`Follow-up email sent to ${staffEmails.size} analyst(s).`, "Email Sent");

    } catch (error) {
        console.error("Error sending follow-up:", error);
        showAlert("Failed to send follow-up email.");
    } finally {
        showSpinner(false);
    }
};

window.saveServiceChanges = async (input) => {
    const quoteId = input.dataset.quoteId;
    const itemId = input.dataset.itemId;
    const serviceId = input.dataset.serviceId;
    const field = input.dataset.field; // 'price' or 'quantity'
    const value = parseFloat(input.value);

    if (!quoteId || !itemId || !serviceId) return;

    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) return;

            const data = docSnap.data();
            const equipment = [...data.equipment];
            const itemIndex = equipment.findIndex(i => i.id === itemId);
            if (itemIndex === -1) return;

            const serviceIndex = equipment[itemIndex].services.findIndex(s => s.id === serviceId);
            if (serviceIndex === -1) return;

            if (field === 'price') {
                equipment[itemIndex].services[serviceIndex].price = value || 0;
            } else if (field === 'quantity') {
                equipment[itemIndex].services[serviceIndex].quantity = parseInt(value) || 1;
            }

            // Recalculate total price
            const newTotalPrice = equipment.reduce((sum, item) => {
                const itemServiceTotal = (item.services || []).reduce((serviceSum, s) => {
                    return serviceSum + ((s.price || 0) * (s.quantity || 1)) + (s.onsiteFee || 0);
                }, 0) + (item.onsiteFee || 0);
                return sum + itemServiceTotal;
            }, 0);

            transaction.update(docRef, {
                equipment: equipment,
                totalPrice: newTotalPrice,
                updatedAt: serverTimestamp()
            });
        });
    } catch (e) {
        console.error("Auto-save failed:", e);
    }
};

window.markItemAsReady = async (quoteId, itemId) => {
    const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
    let shouldSendReadyEmail = false;
    let quoteDataForEmail = null;

    try {
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) throw new Error("Quote not found");

        const currentData = docSnap.data();
        const updatedEquipment = [...currentData.equipment];
        const itemIndex = updatedEquipment.findIndex(i => i.id === itemId);

        if (itemIndex > -1) {
            const item = updatedEquipment[itemIndex];
            if (getAssignedStaffArray(item).length > 0 && !getAssignedStaffArray(item).includes(currentUser.email)) {
                showAlert("You cannot mark this item as ready because it is assigned to another staff member.");
                return;
            }

            // Update all services within the item from the UI before marking as ready
            (item.services || []).forEach(service => {
                const priceInput = document.querySelector(`input[data-service-id="${service.id}"][data-field="price"]`);
                const quantityInput = document.querySelector(`input[data-service-id="${service.id}"][data-field="quantity"]`);

                if (priceInput) service.price = parseFloat(priceInput.value) || 0;
                if (quantityInput) service.quantity = parseInt(quantityInput.value, 10) || 1;
            });

            // --- Zero Price Check ---
            if (!item.isNotOffered) {
                const itemServiceTotal = (item.services || []).reduce((serviceSum, s) => {
                    return serviceSum + ((s.price || 0) * (s.quantity || 1));
                }, 0);
                const itemOnsiteFee = item.onsiteFee || 0;
                const itemTotal = itemServiceTotal + itemOnsiteFee;

                if (itemTotal === 0) {
                    const proceed = await showConfirm(
                        "The total price for this item is zero. Are you sure you want to mark it as ready?",
                        "Confirm Zero Price"
                    );
                    if (!proceed) {
                        return; // Stop the function if user cancels
                    }
                }
            }

            // Now mark the entire item as ready
            showSpinner(true, 'Updating item...');
            updatedEquipment[itemIndex] = {
                ...item,
                isReady: true,
                readyBy: currentUser.displayName,
                readyAt: new Date()
            };

            const updates = { equipment: updatedEquipment };

            // Check if ALL items in the quote are now ready
            const allItemsReady = updatedEquipment.every(i => !!i.isReady || !!i.isNotOffered || ((i.services || []).length > 0 && (i.services || []).every(s => s.serviceOffered === false)));
            if (allItemsReady && currentData.status !== 'Quote Ready' && currentData.status !== 'Completed' && currentData.status !== 'Canceled') {
                updates.status = 'Quote Ready';
                updates.logs = arrayUnion({
                    action: 'Status automatically changed to Quote Ready (All items ready)',
                    user: 'System',
                    timestamp: new Date()
                });
                shouldSendReadyEmail = true;
                quoteDataForEmail = currentData;
            }

            await updateDoc(docRef, updates);
            await addLogEntry(quoteId, `marked item "${item.name}" as Ready.`);

            if (shouldSendReadyEmail && quoteDataForEmail) {
                await sendQuoteReadyNotificationEmail(quoteId, quoteDataForEmail);
            }
        }
    } catch (error) {
        console.error("Error marking item as ready:", error);
        showAlert("Could not update item status.");
    } finally {
        showSpinner(false);
    }
};

window.unmarkItemAsReady = async (quoteId, itemId) => {
    const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
    try {
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) throw new Error("Quote not found");

        const currentData = docSnap.data();
        const updatedEquipment = [...currentData.equipment];
        const itemIndex = updatedEquipment.findIndex(i => i.id === itemId);

        if (itemIndex > -1) {
            const item = updatedEquipment[itemIndex];
            if (getAssignedStaffArray(item).length > 0 && !getAssignedStaffArray(item).includes(currentUser.email) && !isArchiver) {
                showAlert("You cannot unmark this item as it is assigned to another staff member. Only the assigned staff or an archiver can make this change.");
                return;
            }

            showSpinner(true, 'Updating item...');
            const itemName = item.name;
            updatedEquipment[itemIndex] = {
                ...item,
                isReady: false,
                readyBy: '',
                readyAt: null
            };
            await updateDoc(docRef, { equipment: updatedEquipment });
            await addLogEntry(quoteId, `reverted item "${itemName}" to Pending.`);
        }
    } catch (error) {
        console.error("Error un-marking item as ready:", error);
        showAlert("Could not update item status.");
    } finally {
        showSpinner(false);
    }
};

window.handleServiceNotOffered = async (quoteId, itemId, serviceId, isChecked) => {
    if (isRendering) return;
    const checkbox = document.getElementById(`not-offered-${serviceId}`);

    if (isChecked) {
        const suspendedCheckbox = document.getElementById(`suspended-${serviceId}`);
        if (suspendedCheckbox && suspendedCheckbox.checked) suspendedCheckbox.checked = false;
    }

    // Confirm outside the transaction to prevent loops/timeouts
    if (isChecked) {
        const proceed = await showConfirm("Are you sure this service is not offered? This will lock the price at 0 and add a note.", "Confirm Action");
        if (!proceed) {
            checkbox.checked = false;
            return;
        }
    }

    showSpinner(true, 'Updating service status...');
    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found");

            const currentData = docSnap.data();
            const equipment = [...currentData.equipment];
            const itemIndex = equipment.findIndex(i => i.id === itemId);

            if (itemIndex === -1) throw new Error("Parent item not found.");

            const serviceIndex = equipment[itemIndex].services.findIndex(s => s.id === serviceId);
            if (serviceIndex > -1) {
                const service = equipment[itemIndex].services[serviceIndex];
                const notOfferedText = "Service not offered.";
                let logAction = '';

                if (isChecked) {
                    service.originalPrice = service.price;
                    service.serviceOffered = false;
                    service.price = 0;

                    service.isSuspended = false;
                    const suspendedText = "Service temporarily suspended.";
                    service.staffNotes = (service.staffNotes || '').replace(suspendedText, '').replace('\n\n', '\n').trim();

                    if (!service.staffNotes || !service.staffNotes.includes(notOfferedText)) {
                        service.staffNotes = service.staffNotes ? `${notOfferedText}\n${service.staffNotes}` : notOfferedText;
                    }
                    logAction = `marked service "${service.serviceName}" as 'Service not offered'.`;
                } else { // Unchecking
                    service.serviceOffered = true;
                    if (service.originalPrice !== undefined) {
                        service.price = service.originalPrice;
                    }
                    service.staffNotes = (service.staffNotes || '').replace(notOfferedText, '').replace('\n\n', '\n').trim();
                    logAction = `re-enabled service for "${service.serviceName}".`;
                }

                transaction.update(docRef, {
                    equipment: equipment,
                    logs: arrayUnion({
                        action: logAction,
                        user: isStaffUser ? (currentUser.displayName || 'Staff') : 'Customer',
                        timestamp: new Date()
                    }),
                    updatedAt: serverTimestamp()
                });
            }
        });
    } catch (error) {
        console.error("Error handling service not offered:", error);
        showAlert("Could not update the service status.");
        checkbox.checked = !isChecked; // Revert on error
    } finally {
        showSpinner(false);
    }
};

window.handleItemNotOffered = async (quoteId, itemId, isChecked) => {
    if (isRendering) return;
    const checkbox = document.getElementById(`not-offered-checkbox-${itemId}`);
    const notOfferedText = "This equipment/service is not offered by NML.";

    const proceed = await showConfirm(
        isChecked
            ? "Are you sure this entire item is not offered? This will set all service prices to 0 and add a note."
            : "Are you sure you want to re-enable this item? You will need to manually re-enter any prices.",
        'Confirm Action'
    );

    if (!proceed) {
        checkbox.checked = !isChecked;
        return;
    }

    showSpinner(true, 'Updating item status...');
    let shouldSendReadyEmail = false;
    let quoteDataForEmail = null;

    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found");

            const currentData = docSnap.data();
            const equipment = [...currentData.equipment];
            const itemIndex = equipment.findIndex(i => i.id === itemId);
            if (itemIndex === -1) throw new Error("Item not found.");

            const item = equipment[itemIndex];
            item.isNotOffered = isChecked;

            if (isChecked) {
                item.services.forEach(s => { s.price = 0; });
                item.services.forEach(s => {
                    s.originalPrice = s.price;
                    s.price = 0;
                });
                if (!item.staffNotes?.includes(notOfferedText)) {
                    item.staffNotes = item.staffNotes ? `${notOfferedText}\n${item.staffNotes}` : notOfferedText;
                }
            } else {
                item.services.forEach(s => {
                    if (s.originalPrice !== undefined) {
                        s.price = s.originalPrice;
                    }
                });
                item.staffNotes = (item.staffNotes || '').replace(notOfferedText, '').replace('\n\n', '\n').trim();
            }

            const updates = { equipment: equipment };

            // Check if ALL items in the quote are now ready (isNotOffered counts as ready)
            const allItemsReady = equipment.every(i => !!i.isReady || !!i.isNotOffered || ((i.services || []).length > 0 && (i.services || []).every(s => s.serviceOffered === false)));
            if (allItemsReady && currentData.status !== 'Quote Ready' && currentData.status !== 'Completed' && currentData.status !== 'Canceled') {
                updates.status = 'Quote Ready';
                updates.logs = arrayUnion({
                    action: 'Status automatically changed to Quote Ready (All items ready)',
                    user: 'System',
                    timestamp: new Date()
                });
                shouldSendReadyEmail = true;
                quoteDataForEmail = currentData;
            }

            transaction.update(docRef, updates);
        });
        await addLogEntry(quoteId, `marked item "${checkbox.closest('tr').querySelector('.font-semibold').textContent.trim()}" as ${isChecked ? 'Not Offered' : 'Offerable'}.`);

        if (shouldSendReadyEmail && quoteDataForEmail) {
            await sendQuoteReadyNotificationEmail(quoteId, quoteDataForEmail);
        }
    } catch (error) {
        console.error("Error handling item not offered:", error);
        showAlert("Could not update the item status.");
        checkbox.checked = !isChecked; // Revert on error
    } finally {
        showSpinner(false);
    }
};

window.handleServiceSuspended = async (quoteId, itemId, serviceId, isChecked) => {
    if (isRendering) return;
    const checkbox = document.getElementById(`suspended-${serviceId}`);
    const suspendedText = "Service temporarily suspended.";

    if (isChecked) {
        const notOfferedCheckbox = document.getElementById(`not-offered-${serviceId}`);
        if (notOfferedCheckbox && notOfferedCheckbox.checked) notOfferedCheckbox.checked = false;
    }

    if (isChecked) {
        const proceed = await showConfirm("Mark this service as temporarily suspended? This will add a note but keep the price.", "Confirm Suspension");
        if (!proceed) {
            checkbox.checked = false;
            return;
        }
    }

    showSpinner(true, 'Updating service status...');
    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found");

            const currentData = docSnap.data();
            const equipment = [...currentData.equipment];
            const itemIndex = equipment.findIndex(i => i.id === itemId);

            if (itemIndex === -1) throw new Error("Parent item not found.");

            const serviceIndex = equipment[itemIndex].services.findIndex(s => s.id === serviceId);
            if (serviceIndex > -1) {
                const service = equipment[itemIndex].services[serviceIndex];
                let logAction = '';

                if (isChecked) {
                    service.isSuspended = true;

                    service.serviceOffered = true;
                    const notOfferedText = "Service not offered.";
                    service.staffNotes = (service.staffNotes || '').replace(notOfferedText, '').replace('\n\n', '\n').trim();

                    if (!service.staffNotes || !service.staffNotes.includes(suspendedText)) {
                        service.staffNotes = service.staffNotes ? `${suspendedText}\n${service.staffNotes}` : suspendedText;
                    }
                    logAction = `marked service "${service.serviceName}" as 'Temporarily Suspended'.`;
                } else {
                    service.isSuspended = false;
                    service.staffNotes = (service.staffNotes || '').replace(suspendedText, '').replace('\n\n', '\n').trim();
                    logAction = `removed suspension status for service "${service.serviceName}".`;
                }

                transaction.update(docRef, {
                    equipment: equipment,
                    logs: arrayUnion({
                        action: logAction,
                        user: isStaffUser ? (currentUser.displayName || 'Staff') : 'Customer',
                        timestamp: new Date()
                    }),
                    updatedAt: serverTimestamp()
                });
            }
        });
    } catch (error) {
        console.error("Error handling service suspension:", error);
        showAlert("Could not update the service status.");
        checkbox.checked = !isChecked;
    } finally {
        showSpinner(false);
    }
};

window.deleteServiceFromItem = async (quoteId, itemId, serviceId) => {
    const confirmed = await showConfirm("Are you sure you want to delete this service from the item?", "Delete Service");
    if (!confirmed) return;

    showSpinner(true, 'Deleting service...');
    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found");

            const currentData = docSnap.data();
            const equipment = [...currentData.equipment];
            const itemIndex = equipment.findIndex(i => i.id === itemId);

            if (itemIndex === -1) throw new Error("Item not found");

            const item = equipment[itemIndex];
            const serviceIndex = (item.services || []).findIndex(s => s.id === serviceId);

            if (serviceIndex === -1) throw new Error("Service not found");

            item.services.splice(serviceIndex, 1);

            const newTotalPrice = equipment.reduce((sum, item) => {
                const itemServiceTotal = (item.services || []).reduce((serviceSum, s) => {
                    return serviceSum + ((s.price || 0) * (s.quantity || 1)) + (s.onsiteFee || 0);
                }, 0) + (item.onsiteFee || 0);
                return sum + itemServiceTotal;
            }, 0);

            transaction.update(docRef, {
                equipment: equipment,
                totalPrice: newTotalPrice,
                updatedAt: serverTimestamp()
            });
        });
        await addLogEntry(quoteId, `deleted service from item.`);
    } catch (error) {
        console.error("Error deleting service:", error);
        showAlert("Could not delete service.");
    } finally {
        showSpinner(false);
    }
};

window.deleteItemFromQuote = async (quoteId, itemId) => {
    const confirmed = await showConfirm("WARNING: You are about to delete this entire item. If you proceed, you will have to manually add it back using the 'Add Item' button. Are you sure you want to delete it?", "Delete Item Warning");
    if (!confirmed) return;

    showSpinner(true, 'Deleting item...');
    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        await runTransaction(db, async (transaction) => {
            const docSnap = await transaction.get(docRef);
            if (!docSnap.exists()) throw new Error("Quote not found");

            const currentData = docSnap.data();
            const equipment = [...currentData.equipment];
            const itemIndex = equipment.findIndex(i => i.id === itemId);

            if (itemIndex === -1) throw new Error("Item not found");

            const deletedItemName = equipment[itemIndex].name;
            equipment.splice(itemIndex, 1);

            // Recalculate total
            const newTotalPrice = equipment.reduce((sum, item) => {
                const itemServiceTotal = (item.services || []).reduce((sSum, s) => sSum + ((s.price || 0) * (s.quantity || 1)), 0);
                return sum + itemServiceTotal + (item.onsiteFee || 0);
            }, 0);

            transaction.update(docRef, {
                equipment: equipment,
                totalPrice: newTotalPrice,
                updatedAt: serverTimestamp(),
                logs: arrayUnion({
                    action: `Deleted item "${deletedItemName}"`,
                    user: currentUser.displayName,
                    timestamp: new Date()
                })
            });
        });
        showAlert('Item deleted successfully.', 'Success');
    } catch (error) {
        console.error("Error deleting item:", error);
        showAlert("Could not delete item.");
    } finally {
        showSpinner(false);
    }
};

window.toggleOnsiteFee = async (quoteId, itemId) => {
    const checkbox = document.getElementById(`onsite-checkbox-${itemId}`);
    const isChecked = checkbox.checked;

    if (isChecked) {
        onsiteQuoteIdInput.value = quoteId;
        onsiteItemIdInput.value = itemId;

        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            const item = docSnap.data().equipment.find(i => i.id === itemId);
            if (item && item.isOnsite) {
                onsiteDaysInput.value = item.onsiteDays || 1;
                if (item.within50km) {
                    document.getElementById('radius-within').checked = true;
                } else {
                    document.getElementById('radius-beyond').checked = true;
                }
            } else {
                onsiteFeeForm.reset();
            }
        }
        onsiteFeeModal.classList.remove('hidden');
    } else {
        showSpinner(true, 'Removing on-site fee...');
        try {
            const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
            const docSnap = await getDoc(docRef);
            await runTransaction(db, async (transaction) => {
                const docSnap = await transaction.get(docRef);
                if (!docSnap.exists()) throw new Error("Quote not found");

                const currentData = docSnap.data();
                const updatedEquipment = [...currentData.equipment];
                const itemIndex = updatedEquipment.findIndex(i => i.id === itemId);

                if (itemIndex === -1) return;

                const item = updatedEquipment[itemIndex];
                item.isOnsite = false;
                item.onsiteFee = 0;
                item.onsiteDays = 0;
                item.within50km = null;

                const newTotalPrice = updatedEquipment.reduce((sum, item) => {
                    const itemServiceTotal = (item.services || []).reduce((serviceSum, s) => {
                        return serviceSum + ((s.price || 0) * (s.quantity || 1)) + (s.onsiteFee || 0);
                    }, 0) + (item.onsiteFee || 0);
                    return sum + itemServiceTotal;
                }, 0);

                transaction.update(docRef, {
                    equipment: updatedEquipment,
                    totalPrice: newTotalPrice,
                    updatedAt: serverTimestamp()
                });
            });
            await addLogEntry(quoteId, `removed on-site fee for item "${checkbox.closest('tr').querySelector('.font-semibold').textContent.trim()}".`);
        } catch (error) {
            console.error("Error removing on-site fee:", error);
            showAlert("Could not update the on-site fee.");
        } finally {
            showSpinner(false);
        }
    }
};


window.toggleArchiveStatus = async (quoteId, shouldArchive) => {
    showSpinner(true, shouldArchive ? 'Archiving...' : 'Unarchiving...');
    const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
    try {
        await updateDoc(docRef, {
            isArchived: shouldArchive,
            updatedAt: serverTimestamp(),
            archivedAt: shouldArchive ? new Date() : null,
            logs: arrayUnion({
                action: shouldArchive ? 'Archived Quote' : 'Unarchived Quote',
                user: currentUser.displayName,
                timestamp: new Date()
            })
        });
    } catch (error) {
        console.error("Error updating archive status:", error);
        showAlert("Could not update archive status.");
    } finally {
        showSpinner(false);
    }
};

window.updateStatus = async (quoteId) => {
    const newStatus = document.getElementById('quoteStatus').value;

    if ((newStatus === 'Completed' || newStatus === 'Canceled') && !isArchiver) {
        showAlert("You do not have permission to change the status to 'Completed' or 'Canceled'. Only Archivers can perform this action.", "Permission Denied");
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            document.getElementById('quoteStatus').value = docSnap.data().status;
        }
        return;
    }

    if (newStatus === 'Canceled') {
        cancelQuoteIdInput.value = quoteId;
        cancelReasonInput.value = '';
        cancelReasonModal.classList.remove('hidden');
        return;
    }

    showSpinner(true);
    const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
    try {
        if (newStatus === 'Completed') {
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) {
                const quoteData = docSnap.data();
                if (!quoteData.equipment.every(item => !!item.isReady || !!item.isNotOffered || ((item.services || []).length > 0 && (item.services || []).every(s => s.serviceOffered === false)))) {
                    showAlert("Cannot mark as 'Completed'. Please ensure all equipment items are marked as 'Ready' first.");
                    showSpinner(false);
                    renderQuoteDetails(quoteId, quoteData, isStaffUser);
                    return;
                }
            }
        }

        const updateData = {
            status: newStatus,
            updatedAt: serverTimestamp(),
            logs: arrayUnion({
                action: `Status changed to ${newStatus}`,
                user: currentUser.displayName,
                timestamp: new Date()
            })
        };

        await updateDoc(docRef, updateData);

    } catch (error) {
        console.error("Error updating status:", error);
        showAlert("Could not update status.");
    } finally {
        showSpinner(false);
    }
};

// --- IMAGE COMPRESSION HELPER ---
function compressImage(file, maxWidth = 1024, quality = 0.7) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target.result;
            img.onload = () => {
                let width = img.width;
                let height = img.height;

                if (width > maxWidth) {
                    height = Math.round((height * maxWidth) / width);
                    width = maxWidth;
                }

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                canvas.toBlob((blob) => {
                    if (!blob) return reject(new Error('Canvas is empty'));
                    resolve(new File([blob], file.name, { type: 'image/jpeg', lastModified: Date.now() }));
                }, 'image/jpeg', quality);
            };
            img.onerror = (error) => reject(error);
        };
        reader.onerror = (error) => reject(error);
    });
}

window.sendMessage = async (quoteId, labName) => {
    const safeLabId = labName.replace(/[^a-zA-Z0-9]/g, '_');
    const sendButton = document.getElementById(`send-btn-${safeLabId}`);
    const messageTextElement = document.getElementById(`message-text-${safeLabId}`);
    const fileInput = document.getElementById(`chat-file-${safeLabId}`);
    const subjectElement = document.getElementById(`message-subject-${safeLabId}`);
    const progressBarContainer = document.createElement('div'); // For progress bar

    const messageText = messageTextElement.value;
    let imageUrl = '';

    if (!messageText.trim() && (!fileInput || fileInput.files.length === 0)) return;

    if (fileInput && fileInput.files.length > 0) {
        if (sendButton) {
            sendButton.disabled = true;
            sendButton.innerHTML = `
                <svg class="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                <span id="upload-progress-${safeLabId}">0%</span>
            `;
        }

        try {
            let file = fileInput.files[0];

            // Compress image if it is an image type to save storage space
            if (file.type.startsWith('image/')) {
                try {
                    file = await compressImage(file);
                } catch (e) {
                    console.warn("Image compression failed, uploading original.", e);
                }
            }

            const fileExtension = file.name.split('.').pop() || 'jpg';
            const uniqueFileName = `${uuid.v4()}.${fileExtension}`;

            const renamedFile = new File([file], uniqueFileName, { type: file.type });
            const progressSpan = document.getElementById(`upload-progress-${safeLabId}`);
            if (progressSpan) progressSpan.textContent = 'Uploading...';

            imageUrl = await uploadFileToDrive(renamedFile, `chat_images/${quoteId}`);

        } catch (e) {
            console.error("Upload failed", e);
            showAlert("Failed to upload image.");
            if (sendButton) sendButton.textContent = 'Send';
            return;
        }
    }

    if (sendButton) {
        sendButton.disabled = true;
        sendButton.textContent = 'Sending...';
    }

    let sender = isStaffUser ? staffLabName : 'Customer';
    if (isStaffUser && !sender && currentUser) {
        const authDetails = await checkStaffAuthorization(currentUser);
        if (authDetails) {
            sender = authDetails.labName;
        }
    }
    const subject = isStaffUser && subjectElement ? subjectElement.value : 'general';

    const message = {
        sender: sender,
        text: messageText,
        imageUrl: imageUrl,
        timestamp: new Date(),
        subject: subject,
        relatedLab: labName
    };
    const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);

    try {
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            const data = docSnap.data();
            if (data.status === 'Completed' || data.status === 'Canceled') {
                showAlert('Communication is locked for this quote.');
                return;
            }

            await updateDoc(docRef, { messages: arrayUnion(message) });

            if (isStaffUser) {
                await sendChatMessageNotification(quoteId, data, message);
            }

            localStorage.setItem(`lastSeenMessage_${quoteId}`, new Date().getTime().toString());

            messageTextElement.value = '';
            if (fileInput) fileInput.value = '';
            const fileNameSpan = document.getElementById(`file-name-${safeLabId}`);
            if (fileNameSpan) fileNameSpan.textContent = '';
            if (subjectElement) subjectElement.value = 'general';
        }
    } catch (error) {
        console.error("Error sending message:", error);
        showAlert("Could not send message.");
    } finally {
        if (sendButton) {
            sendButton.disabled = false;
            sendButton.textContent = 'Send';
        }
    }
};

window.openEditItemModal = async (quoteId, itemId) => {
    showSpinner(true, 'Loading item data...');
    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        const docSnap = await getDoc(docRef);

        if (!docSnap.exists()) {
            throw new Error("Quote not found.");
        }

        const quoteData = docSnap.data();
        const item = quoteData.equipment.find(i => i.id === itemId);

        if (!item) {
            throw new Error("Item not found in quote.");
        }

        // Populate the form
        document.getElementById('edit-quote-id').value = quoteId;
        document.getElementById('edit-item-id').value = itemId;
        document.getElementById('edit-item-name').value = item.name || '';
        document.getElementById('edit-item-quantity').value = item.quantity || 1;
        document.getElementById('edit-item-make').value = item.make || '';
        document.getElementById('edit-item-model').value = item.model || '';
        document.getElementById('edit-item-idNumber').value = item.id_no || '';
        document.getElementById('edit-item-serialNumber').value = item.sn || '';
        document.getElementById('edit-item-imageUrl').value = item.imageUrl || '';
        document.getElementById('edit-item-notes').value = item.notes || '';
        document.getElementById('edit-item-remarks').value = item.remarks || '';

        editItemModal.classList.remove('hidden');

    } catch (error) {
        console.error("Error opening edit modal:", error);
        showAlert("Could not load item details for editing.");
    } finally {
        showSpinner(false);
    }
};

window.toggleAddItemMode = () => {
    const isManual = document.getElementById('add-item-manual-toggle').checked;
    const dropdowns = document.getElementById('add-item-dropdowns');
    const manualFields = document.getElementById('add-item-manual-fields');

    if (isManual) {
        dropdowns.classList.add('hidden');
        manualFields.classList.remove('hidden');
        document.getElementById('add-item-calib-type').removeAttribute('required');
        document.getElementById('add-item-sample-type').removeAttribute('required');
        document.getElementById('add-item-sample-name').removeAttribute('required');
        document.getElementById('add-item-name').setAttribute('required', 'true');
    } else {
        dropdowns.classList.remove('hidden');
        manualFields.classList.add('hidden');
        document.getElementById('add-item-calib-type').setAttribute('required', 'true');
        document.getElementById('add-item-sample-type').setAttribute('required', 'true');
        document.getElementById('add-item-sample-name').setAttribute('required', 'true');
        document.getElementById('add-item-name').removeAttribute('required');
    }
};

window.populateAddItemDropdowns = (level) => {
    const typeSelect = document.getElementById('add-item-calib-type');
    const sampleTypeSelect = document.getElementById('add-item-sample-type');
    const sampleNameSelect = document.getElementById('add-item-sample-name');

    const selectedType = typeSelect.value;
    const selectedSampleType = sampleTypeSelect.value;

    if (level === 'type') {
        sampleTypeSelect.innerHTML = '<option value="">-- Select --</option>';
        sampleNameSelect.innerHTML = '<option value="">-- Select --</option>';

        if (selectedType && calibrationData[selectedType]) {
            Object.keys(calibrationData[selectedType]).sort().forEach(st => {
                sampleTypeSelect.innerHTML += `<option value="${st.replace(/"/g, '&quot;')}">${st}</option>`;
            });
        }
    } else if (level === 'sampleType') {
        sampleNameSelect.innerHTML = '<option value="">-- Select --</option>';

        if (selectedType && selectedSampleType && calibrationData[selectedType][selectedSampleType]) {
            Object.keys(calibrationData[selectedType][selectedSampleType]).sort().forEach(sn => {
                sampleNameSelect.innerHTML += `<option value="${sn.replace(/"/g, '&quot;')}">${sn}</option>`;
            });
        }
    }
};

window.openAddItemModal = (quoteId, preselectedLab = null) => {
    document.getElementById('add-item-quote-id').value = quoteId;
    document.getElementById('add-item-form').reset();

    // Default to Automatic (dropdowns)
    document.getElementById('add-item-manual-toggle').checked = false;
    window.toggleAddItemMode();

    // Populate Type Dropdown
    const typeSelect = document.getElementById('add-item-calib-type');
    typeSelect.innerHTML = '<option value="">-- Select --</option>';
    if (calibrationData) {
        Object.keys(calibrationData).sort().forEach(type => {
            const selected = (preselectedLab && type === preselectedLab) ? 'selected' : '';
            typeSelect.innerHTML += `<option value="${type.replace(/"/g, '&quot;')}" ${selected}>${type}</option>`;
        });
    }
    // Clear dependents
    document.getElementById('add-item-sample-type').innerHTML = '<option value="">-- Select --</option>';
    document.getElementById('add-item-sample-name').innerHTML = '<option value="">-- Select --</option>';

    // If preselected, trigger population of next dropdown
    if (preselectedLab && calibrationData && calibrationData[preselectedLab]) {
        window.populateAddItemDropdowns('type');
    }

    document.getElementById('add-item-modal').classList.remove('hidden');
};

if (addItemForm) {
    addItemForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const quoteId = document.getElementById('add-item-quote-id').value;
        const isManual = document.getElementById('add-item-manual-toggle').checked;

        let name, laboratory;
        let services = [];

        if (isManual) {
            name = document.getElementById('add-item-name').value;
            laboratory = staffLabName || 'General / Unassigned';
        } else {
            name = document.getElementById('add-item-sample-name').value;
            const calibType = document.getElementById('add-item-calib-type').value;
            const sampleType = document.getElementById('add-item-sample-type').value;
            laboratory = calibType;

            if (calibrationData && calibrationData[calibType] && calibrationData[calibType][sampleType] && calibrationData[calibType][sampleType][name]) {
                services = calibrationData[calibType][sampleType][name].map(s => ({
                    id: uuid.v4(),
                    serviceName: name,
                    range: s.range || '',
                    method: s.method || '',
                    price: parseFloat(s.fee) || 0,
                    quantity: 1,
                    serviceOffered: true,
                    staffNotes: '',
                    isReady: false,
                    readyBy: '',
                    readyAt: null,
                    assignedStaff: '',
                    isOnsite: false,
                    onsiteFee: 0
                }));
            }
        }

        showSpinner(true, 'Adding item...');
        document.getElementById('add-item-modal').classList.add('hidden');

        try {
            const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
            const newItem = {
                id: uuid.v4(),
                name: name,
                make: document.getElementById('add-item-make').value,
                model: document.getElementById('add-item-model').value,
                sn: document.getElementById('add-item-sn').value,
                id_no: document.getElementById('add-item-id').value,
                notes: document.getElementById('add-item-notes').value,
                laboratory: laboratory,
                assignedStaff: (isManual || laboratory === staffLabName) ? currentUser.email : '',
                services: services,
                imageUrls: [],
                isReady: false
            };

            await updateDoc(docRef, {
                equipment: arrayUnion(newItem),
                logs: arrayUnion({
                    action: `Added new item: "${name}"`,
                    user: currentUser.displayName,
                    timestamp: new Date()
                }),
                updatedAt: serverTimestamp()
            });
            showAlert('Item added successfully. You can now add services to it.', 'Success');
        } catch (error) {
            console.error("Error adding item:", error);
            showAlert("Failed to add item.");
        } finally {
            showSpinner(false);
        }
    });
}

window.openAddServiceModal = async (quoteId, itemId) => {
    document.getElementById('add-service-quote-id').value = quoteId;
    document.getElementById('add-service-item-id').value = itemId;

    // Reset form and dropdowns
    document.getElementById('add-service-form').reset();
    document.getElementById('add-service-variants-container').classList.add('hidden');
    document.getElementById('add-service-variants-list').innerHTML = '';
    document.getElementById('add-service-manual-toggle').checked = false;

    const typeSelect = document.getElementById('add-service-calib-type');
    const sampleTypeSelect = document.getElementById('add-service-sample-type');
    const sampleNameSelect = document.getElementById('add-service-sample-name');

    // Enable dropdowns initially
    typeSelect.disabled = false;
    sampleTypeSelect.disabled = false;
    sampleNameSelect.disabled = false;

    window.toggleAddServiceMode(); // Reset to dropdown mode

    // Populate Type Dropdown
    typeSelect.innerHTML = '<option value="">-- Select --</option>';
    if (calibrationData) {
        Object.keys(calibrationData).sort().forEach(type => {
            typeSelect.innerHTML += `<option value="${type.replace(/"/g, '&quot;')}">${type}</option>`;
        });
    }

    // Clear dependent dropdowns
    sampleTypeSelect.innerHTML = '<option value="">-- Select --</option>';
    sampleNameSelect.innerHTML = '<option value="">-- Select --</option>';

    // Attempt to pre-select based on item
    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            const quote = docSnap.data();
            const item = quote.equipment.find(i => i.id === itemId);

            if (item && calibrationData) {
                const itemName = item.name;
                let foundCalibType = null;
                let foundSampleType = null;

                // 1. Try using item.laboratory as hint
                if (item.laboratory && calibrationData[item.laboratory]) {
                    for (const sType in calibrationData[item.laboratory]) {
                        if (calibrationData[item.laboratory][sType][itemName]) {
                            foundCalibType = item.laboratory;
                            foundSampleType = sType;
                            break;
                        }
                    }
                }

                // 2. If not found, search all
                if (!foundCalibType) {
                    for (const cType in calibrationData) {
                        for (const sType in calibrationData[cType]) {
                            if (calibrationData[cType][sType][itemName]) {
                                foundCalibType = cType;
                                foundSampleType = sType;
                                break;
                            }
                        }
                        if (foundCalibType) break;
                    }
                }

                if (foundCalibType && foundSampleType) {
                    typeSelect.value = foundCalibType;
                    window.populateAddServiceDropdowns('type');

                    sampleTypeSelect.value = foundSampleType;
                    window.populateAddServiceDropdowns('sampleType');

                    sampleNameSelect.value = itemName;
                    window.populateAddServiceDropdowns('sampleName');

                    // Lock them to enforce context
                    typeSelect.disabled = true;
                    sampleTypeSelect.disabled = true;
                    sampleNameSelect.disabled = true;
                }
            }
        }
    } catch (e) {
        console.error("Error pre-selecting service context:", e);
    }

    document.getElementById('add-service-modal').classList.remove('hidden');
};

window.toggleAddServiceMode = () => {
    const isManual = document.getElementById('add-service-manual-toggle').checked;
    const dropdowns = document.getElementById('add-service-dropdowns');
    const manualFields = document.getElementById('add-service-manual-fields');

    if (isManual) {
        dropdowns.classList.add('hidden');
        manualFields.classList.remove('hidden');
        // Remove required attributes from dropdowns
        document.getElementById('add-service-calib-type').removeAttribute('required');
        document.getElementById('add-service-sample-type').removeAttribute('required');
        document.getElementById('add-service-sample-name').removeAttribute('required');
        document.getElementById('manual-service-name').setAttribute('required', 'true');
    } else {
        dropdowns.classList.remove('hidden');
        manualFields.classList.add('hidden');
        document.getElementById('add-service-calib-type').setAttribute('required', 'true');
        document.getElementById('add-service-sample-type').setAttribute('required', 'true');
        document.getElementById('add-service-sample-name').setAttribute('required', 'true');
        document.getElementById('manual-service-name').removeAttribute('required');
    }
};

window.populateAddServiceDropdowns = (level) => {
    const typeSelect = document.getElementById('add-service-calib-type');
    const sampleTypeSelect = document.getElementById('add-service-sample-type');
    const sampleNameSelect = document.getElementById('add-service-sample-name');
    const variantsContainer = document.getElementById('add-service-variants-container');
    const variantsList = document.getElementById('add-service-variants-list');

    const selectedType = typeSelect.value;
    const selectedSampleType = sampleTypeSelect.value;
    const selectedSampleName = sampleNameSelect.value;

    if (level === 'type') {
        sampleTypeSelect.innerHTML = '<option value="">-- Select --</option>';
        sampleNameSelect.innerHTML = '<option value="">-- Select --</option>';
        variantsContainer.classList.add('hidden');

        if (selectedType && calibrationData[selectedType]) {
            Object.keys(calibrationData[selectedType]).sort().forEach(st => {
                sampleTypeSelect.innerHTML += `<option value="${st.replace(/"/g, '&quot;')}">${st}</option>`;
            });
        }
    } else if (level === 'sampleType') {
        sampleNameSelect.innerHTML = '<option value="">-- Select --</option>';
        variantsContainer.classList.add('hidden');

        if (selectedType && selectedSampleType && calibrationData[selectedType][selectedSampleType]) {
            Object.keys(calibrationData[selectedType][selectedSampleType]).sort().forEach(sn => {
                sampleNameSelect.innerHTML += `<option value="${sn.replace(/"/g, '&quot;')}">${sn}</option>`;
            });
        }
    } else if (level === 'sampleName') {
        variantsList.innerHTML = '';
        variantsContainer.classList.add('hidden');

        if (selectedType && selectedSampleType && selectedSampleName) {
            const services = calibrationData[selectedType][selectedSampleType][selectedSampleName] || [];
            if (services.length > 0) {
                variantsContainer.classList.remove('hidden');
                services.forEach((svc, index) => {
                    const id = `svc-variant-${index}`;
                    const label = `${svc.range ? `Range: ${svc.range}` : ''} ${svc.method ? `| Method: ${svc.method}` : ''} | Fee: Php ${svc.fee}`;
                    const div = document.createElement('div');
                    div.className = 'flex items-start gap-2';
                    div.innerHTML = `
                        <input type="radio" name="service-variant" id="${id}" value="${index}" class="mt-1" ${index === 0 ? 'checked' : ''}>
                        <label for="${id}" class="text-sm text-gray-700 cursor-pointer">${label}</label>
                    `;
                    variantsList.appendChild(div);
                });
            }
        }
    }
};

if (addServiceForm) {
    addServiceForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const quoteId = document.getElementById('add-service-quote-id').value;
        const itemId = document.getElementById('add-service-item-id').value;

        const isManual = document.getElementById('add-service-manual-toggle').checked;
        const qty = parseInt(document.getElementById('add-service-qty').value) || 1;

        let newServiceData = {};

        if (isManual) {
            newServiceData = {
                serviceName: document.getElementById('manual-service-name').value,
                range: document.getElementById('manual-service-range').value,
                method: document.getElementById('manual-service-method').value,
                fee: parseFloat(document.getElementById('manual-service-fee').value) || 0
            };
        } else {
            const type = document.getElementById('add-service-calib-type').value;
            const sampleType = document.getElementById('add-service-sample-type').value;
            const sampleName = document.getElementById('add-service-sample-name').value;

            const variantRadios = document.getElementsByName('service-variant');
            let selectedIndex = -1;
            for (const radio of variantRadios) {
                if (radio.checked) {
                    selectedIndex = parseInt(radio.value);
                    break;
                }
            }

            if (selectedIndex === -1 || !type || !sampleType || !sampleName) {
                showAlert("Please select a valid service.");
                return;
            }
            const selectedData = calibrationData[type][sampleType][sampleName][selectedIndex];
            newServiceData = { serviceName: sampleName, range: selectedData.range, method: selectedData.method, fee: parseFloat(selectedData.fee) };
        }

        showSpinner(true, 'Adding service...');
        document.getElementById('add-service-modal').classList.add('hidden');

        try {
            const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
            await runTransaction(db, async (transaction) => {
                const docSnap = await transaction.get(docRef);
                if (!docSnap.exists()) throw new Error("Quote not found");

                const data = docSnap.data();
                const equipment = [...data.equipment];
                const itemIndex = equipment.findIndex(i => i.id === itemId);
                if (itemIndex === -1) throw new Error("Item not found");

                // Check if service already exists
                const existingServiceIndex = equipment[itemIndex].services.findIndex(s =>
                    s.serviceName === newServiceData.serviceName &&
                    (s.range || '') === (newServiceData.range || '') &&
                    (s.method || '') === (newServiceData.method || '')
                );

                let logAction = '';

                if (existingServiceIndex > -1) {
                    equipment[itemIndex].services[existingServiceIndex].quantity = (equipment[itemIndex].services[existingServiceIndex].quantity || 0) + qty;
                    logAction = `Updated quantity for service "${newServiceData.serviceName}" on item "${equipment[itemIndex].name}"`;
                } else {
                    const newService = {
                        id: uuid.v4(),
                        serviceName: newServiceData.serviceName,
                        range: newServiceData.range || '',
                        method: newServiceData.method || '',
                        price: newServiceData.fee || 0,
                        quantity: qty,
                        serviceOffered: true,
                        staffNotes: '',
                        isReady: false,
                        readyBy: '',
                        readyAt: null,
                        assignedStaff: '',
                        isOnsite: false,
                        onsiteFee: 0
                    };
                    equipment[itemIndex].services.push(newService);
                    logAction = `Added service "${newService.serviceName}" to item "${equipment[itemIndex].name}"`;
                }

                equipment[itemIndex].isReady = false; // Reset ready status

                // Recalculate total
                const newTotalPrice = equipment.reduce((sum, item) => {
                    const itemServiceTotal = (item.services || []).reduce((sSum, s) => sSum + ((s.price || 0) * (s.quantity || 1)), 0);
                    return sum + itemServiceTotal + (item.onsiteFee || 0);
                }, 0);

                transaction.update(docRef, {
                    equipment: equipment,
                    totalPrice: newTotalPrice,
                    updatedAt: serverTimestamp(),
                    logs: arrayUnion({
                        action: logAction,
                        user: currentUser.displayName,
                        timestamp: new Date()
                    })
                });
            });
            showAlert('Service added successfully.', 'Success');
        } catch (error) {
            console.error("Error adding service:", error);
            showAlert("Failed to add service.");
        } finally {
            showSpinner(false);
        }
    });
}

async function calculateAndDisplayStorageUsage() {
    const calcContainer = document.getElementById('storage-calc-container');
    const displayContainer = document.getElementById('storage-usage-display');
    const usageBar = document.getElementById('storage-usage-bar');
    const usageText = document.getElementById('storage-usage-text');

    if (!calcContainer || !displayContainer) return;

    calcContainer.innerHTML = `<p class="text-indigo-600 font-semibold animate-pulse">Calculating... this may take a moment.</p>`;

    const FREE_TIER_BYTES = 15 * 1024 * 1024 * 1024; // Google Drive free tier is 15GB

    try {
        // Call the Google Apps Script endpoint
        const response = await fetch(DRIVE_UPLOAD_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
                action: 'getUsage'
            })
        });

        if (!response.ok) {
            throw new Error(`Server responded with status: ${response.status}`);
        }

        const result = await response.json();
        if (result.result !== 'success') {
            throw new Error(result.error || 'Failed to get usage data from script.');
        }

        const totalBytes = result.usage.totalBytes;

        const usedGB = totalBytes / (1024 * 1024 * 1024);
        const usedMB = totalBytes / (1024 * 1024);
        const percentage = (totalBytes / FREE_TIER_BYTES) * 100;

        let usageString;
        if (usedGB >= 1) {
            usageString = `${usedGB.toFixed(2)} GB`;
        } else {
            usageString = `${usedMB.toFixed(2)} MB`;
        }

        usageText.textContent = `${usageString} used`;
        usageBar.style.width = `${Math.min(percentage, 100)}%`;

        if (percentage > 90) {
            usageBar.classList.remove('bg-blue-600');
            usageBar.classList.add('bg-red-600');
        } else if (percentage > 75) {
            usageBar.classList.remove('bg-blue-600');
            usageBar.classList.add('bg-yellow-500');
        }

        displayContainer.classList.remove('hidden');
        calcContainer.classList.add('hidden');

    } catch (error) {
        console.error("Error calculating storage usage:", error);
        calcContainer.innerHTML = `<p class="text-red-600">Error calculating usage. ${error.message}</p>`;
    }
}

async function loadStorageManagementPage() {
    const container = document.getElementById('staff-storage-content');
    if (!isAdmin) {
        container.innerHTML = '<div class="p-8 text-center text-red-600 font-bold bg-red-50 rounded-lg">Access Denied.</div>';
        return;
    }

    container.innerHTML = `
        <div class="bg-white p-6 rounded-lg shadow-md border">
            <h2 class="text-2xl font-bold mb-4 text-gray-800">Storage Management (Google Drive)</h2>

            <div class="mb-8 p-4 bg-gray-50 rounded-lg border">
                <h3 class="font-semibold text-lg mb-2">Storage Usage (Account Limit)</h3>
                <div id="storage-usage-display" class="hidden">
                    <div class="flex justify-between mb-1 text-sm font-medium">
                        <span id="storage-usage-text" class="text-blue-700">...</span>
                        <span class="text-gray-500">15.00 GB</span>
                    </div>
                    <div class="w-full bg-gray-200 rounded-full h-4">
                        <div id="storage-usage-bar" class="bg-blue-600 h-4 rounded-full transition-all duration-500" style="width: 0%"></div>
                    </div>
                </div>
                <div id="storage-calc-container">
                    <button id="calculate-usage-btn" class="bg-indigo-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-indigo-700">Calculate Current Usage</button>
                    <p class="text-xs text-gray-500 mt-2">Note: This process scans app-related folders in Google Drive and may take a moment.</p>
                </div>
            </div>

            <h3 class="text-xl font-bold mb-2 text-gray-800">Cleanup Facility</h3>
            <p class="text-gray-600 mb-6">Use this tool to delete images and attachments from old quotations in Google Drive to free up space.</p>
            
            <div class="mb-6">
                <label class="block text-sm font-medium text-gray-700 mb-2">Delete files for quotes created BEFORE:</label>
                <input type="date" id="storage-cleanup-date" class="p-2 border rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500">
            </div>

            <div class="flex gap-4">
                <button id="analyze-storage-btn" class="bg-red-600 text-white font-bold py-2 px-6 rounded-lg hover:bg-red-700 transition duration-300">
                    Analyze & Delete
                </button>
            </div>
            
            <div id="storage-logs" class="mt-6 p-4 bg-gray-100 rounded-md h-64 overflow-y-auto font-mono text-xs hidden"></div>
        </div>
    `;

    document.getElementById('calculate-usage-btn').onclick = calculateAndDisplayStorageUsage;

    document.getElementById('analyze-storage-btn').onclick = async () => {
        const dateInput = document.getElementById('storage-cleanup-date').value;
        if (!dateInput) {
            showAlert("Please select a date.");
            return;
        }

        const cutoffDate = new Date(dateInput);
        const confirmed = await showConfirm(`Are you sure you want to delete ALL images and attachments for quotes created before ${cutoffDate.toLocaleDateString()}? This action cannot be undone.`, "Confirm Deletion");
        if (!confirmed) return;

        const logs = document.getElementById('storage-logs');
        logs.classList.remove('hidden');
        logs.innerHTML = `Starting cleanup for quotes before ${cutoffDate.toLocaleDateString()}...<br>`;

        showSpinner(true, 'Cleaning up storage...');

        try {
            const q = query(collection(db, `artifacts/${appId}/public/data/quotations`), where("createdAt", "<", cutoffDate));
            const snapshot = await getDocs(q);

            if (snapshot.empty) {
                logs.innerHTML += "No quotes found matching the criteria.<br>";
                showSpinner(false);
                return;
            }

            logs.innerHTML += `Found ${snapshot.size} quotes. Scanning for files...<br>`;
            let deletedCount = 0;

            for (const doc of snapshot.docs) {
                const quoteId = doc.id;
                const quoteData = doc.data();

                if (quoteData.status !== 'Completed' && quoteData.status !== 'Canceled') {
                    logs.innerHTML += `Skipped (Active Status): ${quoteId} [${quoteData.status}]<br>`;
                    continue;
                }

                const foldersToDelete = [
                    `chat_images/${quoteId}`,
                    `quote_attachments/${quoteId}`,
                    `quote_pdfs/${quoteId}`
                ];

                for (const folderPath of foldersToDelete) {
                    const response = await fetch(DRIVE_UPLOAD_URL, {
                        method: 'POST',
                        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                        body: JSON.stringify({
                            action: 'deleteFolder',
                            folderPath: folderPath
                        })
                    });
                    const result = await response.json();
                    if (result.message.includes('moved to trash')) {
                        deletedCount++;
                        logs.innerHTML += `Deleted: ${folderPath}<br>`;
                    }
                }
            }

            logs.innerHTML += `<br><strong>Cleanup Complete.</strong> Total files deleted: ${deletedCount}`;

        } catch (error) {
            console.error("Storage cleanup error:", error);
            logs.innerHTML += `<br><span class="text-red-600">Error: ${error.message}</span>`;
        } finally {
            showSpinner(false);
        }
    };
}

window.toggleManageSubmenu = () => {
    const submenu = document.getElementById('manage-submenu');
    const chevron = document.getElementById('manage-chevron');
    if (submenu && chevron) {
        if (submenu.classList.contains('hidden')) {
            submenu.classList.remove('hidden');
            chevron.classList.add('rotate-180');
        } else {
            submenu.classList.add('hidden');
            chevron.classList.remove('rotate-180');
        }
    }
};

function addChatbotMessage(text, sender, imageUrl = null) {
    const container = document.getElementById('chatbot-messages');
    if (!container) return;

    if (sender === 'typing') {
        const div = document.createElement('div');
        div.id = 'chatbot-typing-indicator';
        div.className = 'flex justify-start';
        div.innerHTML = `
            <div class="bg-white border border-gray-200 rounded-lg py-3 px-4 text-sm text-gray-800 shadow-sm flex items-center gap-2 typing-indicator">
                <span class="w-2 h-2 bg-gray-500 rounded-full"></span>
                <span class="w-2 h-2 bg-gray-500 rounded-full"></span>
                <span class="w-2 h-2 bg-gray-500 rounded-full"></span>
            </div>
        `;
        container.appendChild(div);
        container.scrollTop = container.scrollHeight;
        return;
    }

    const div = document.createElement('div');
    div.className = `flex justify-${sender === 'user' ? 'end' : 'start'}`;

    const bubble = document.createElement('div');
    bubble.className = sender === 'user'
        ? 'bg-blue-600 text-white rounded-lg py-2 px-3 text-sm shadow-sm max-w-[85%]'
        : 'bg-white border border-gray-200 rounded-lg py-2 px-3 text-sm text-gray-800 shadow-sm max-w-[85%]';

    let contentHtml = text ? text.replace(/\n/g, '<br>') : '';
    if (imageUrl) {
        contentHtml += `<div class="mt-2"><img src="${imageUrl}" referrerpolicy="no-referrer" class="rounded-lg max-h-40 border border-white/20 cursor-pointer" onclick="window.openImagePreviewModal('${imageUrl}')" onerror="this.style.display='none'"></div>`;
    }
    bubble.innerHTML = contentHtml;

    div.appendChild(bubble);
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
}

async function getBotResponse(input, imageParts = null) {
    if (!GEMINI_API_KEY || GEMINI_API_KEY === "YOUR_GEMINI_API_KEY_HERE") {
        console.error("Gemini API Key is missing.");
        return "The AI chatbot is not configured (Missing Key). Please contact the site administrator.";
    }

    const dynamicSystemPrompt = systemPrompt.replace("{{PRICE_DATA_HERE}}", aiPriceKnowledge);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`;

    const currentParts = [];
    if (input) currentParts.push({ text: input });
    if (imageParts) currentParts.push(...imageParts);

    // Filter history to only include text parts to save tokens and avoid 400 errors
    const recentHistory = chatbotHistory.map(msg => ({
        role: msg.role === 'assistant' ? 'model' : msg.role,
        parts: msg.parts.filter(p => p.text)
    }));

    const contents = [
        { role: "user", parts: [{ text: dynamicSystemPrompt }] },
        { role: "model", parts: [{ text: "Understood. I am the NMLPhil Online Quotation System Assistant and have the price list ready." }] },
        ...recentHistory,
        { role: "user", parts: currentParts }
    ];

    const payload = {
        contents: contents,
        tools: [{
            googleSearch: {}
        }],
        // Removed tools as they were irrelevant and causing issues
        generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 1024
        }
    };

    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            const errorData = await response.json();
            console.error("Gemini API Error:", errorData);
            // Remove the last user message from history on failure
            chatbotHistory.pop();
            throw new Error(`API Error (${response.status}): ${errorData.error?.message || 'Unknown error'}`);
        }

        const data = await response.json();

        if (!data.candidates || data.candidates.length === 0 || !data.candidates[0].content) {
            // Handle cases where the model gives a safety block or empty response
            chatbotHistory.pop(); // Remove user message
            console.warn("Gemini API returned no content. Response:", data);
            const blockReason = data.candidates?.[0]?.finishReason;
            if (blockReason === 'SAFETY') {
                chatbotHistory.push({ role: "model", parts: [{ text: "I am unable to respond to that request due to safety policies." }] });
                return "I am unable to respond to that request due to safety policies.";
            }
            return "I'm sorry, I couldn't generate a response. Please try again.";
        }

        const botText = data.candidates[0].content.parts.map(p => p.text).join("");

        // Update History: Store ONLY text to keep token count low
        if (input) {
            chatbotHistory.push({ role: "user", parts: [{ text: input }] });
        }
        chatbotHistory.push({ role: "model", parts: [{ text: botText }] });

        return botText;
    } catch (error) {
        console.error("Error in getBotResponse:", error);
        return "I'm sorry, I encountered an issue processing your request. Please try again.";
    }
}

// Expose new function to global scope
window.handleDownloadPDF = handleDownloadPDF;
// Expose functions to the global scope for onclick handlers
window.populateDependentDropdowns = populateDependentDropdowns;
window.showServicesForSample = showServicesForSample;
window.updateServiceTotalInDetails = updateServiceTotalInDetails;
window.updateServiceTotal = updateServiceTotal;
window.removeServiceRow = removeServiceRow;
window.loadStaffManagementPage = loadStaffManagementPage;
window.loadLabsManagementPage = loadLabsManagementPage;
window.renderServiceDetails = renderServiceDetails;
window.openStaffAssignmentModal = openStaffAssignmentModal;
window.toggleLabGroup = toggleLabGroup;
window.saveStaffAssignment = saveStaffAssignment;

window.handleUpdatePassword = async (e) => {
    e.preventDefault();
    const newPassword = document.getElementById('reset-new-password').value;
    const errorEl = document.getElementById('reset-password-error');
    errorEl.classList.add('hidden');
    
    try {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) throw error;
        // Clear the recovery flag and sign out so user logs in with new password
        window._isPasswordRecovery = false;
        document.getElementById('reset-password-modal').classList.add('hidden');
        await supabase.auth.signOut();
        alert("Password updated successfully! Please log in with your new password.");
        router.navigate('/');
    } catch (error) {
        console.error("Error updating password:", error);
        errorEl.textContent = error.message;
        errorEl.classList.remove('hidden');
    }
};