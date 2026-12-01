// --- SPA ROUTER MODULE ---
import { state } from './state.js';
import { showAlert } from './ui-helpers.js';

export const views = document.querySelectorAll('.view');

export const router = {
    routes: {
        '/': 'main-view',
        '/portal': 'portal-view',
        '/customer-dashboard': 'customer-dashboard-view',
        '/new-quote': 'new-quote-view',
        '/admin-login': 'admin-login-view',
        '/admin-dashboard': 'staff-portal-view',
        '/admin': 'staff-portal-view',
        '/admin-archived': 'staff-portal-view',
        '/reports': 'staff-portal-view',
        '/manage-staff': 'staff-portal-view',
        '/manage-labs': 'staff-portal-view',
        '/manage-services': 'staff-portal-view',
        '/manage-storage': 'staff-portal-view',
        '/admin-not-offered': 'staff-portal-view',
        '/admin-backup': 'staff-portal-view',
        '/admin-feedback': 'staff-portal-view',
        '/admin-activity-log': 'staff-portal-view',
        '/profile': 'profile-settings-view',
        '/changelog': 'changelog-view',
        '/guide': 'guide-view',
        '/quote/:id': 'quote-details-view'
    },
    navigate: (path) => {
        window.location.hash = path;
    },
    handleLocation() {
        if (!state.authInitialized) {
            return;
        }

        const path = window.location.hash.replace('#', '') || '/';
        let viewId = null;
        let params = null;

        const pageFooter = document.getElementById('page-footer');
        if (pageFooter) pageFooter.classList.remove('hidden');

        const staffRoutes = ['/admin-dashboard', '/admin', '/admin-archived', '/reports', '/manage-staff', '/manage-services', '/manage-labs', '/manage-storage', '/admin-not-offered', '/admin-backup', '/admin-feedback', '/admin-activity-log'];
        if (staffRoutes.includes(path) && !state.isStaffUser) {
            sessionStorage.setItem('loginIntent', 'staff');
            this.navigate('/admin-login');
            return;
        }

        if ((path === '/manage-staff' || path === '/manage-services' || path === '/manage-labs') && !state.isAdmin) {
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
            if (mainView) {
                mainView.classList.add('active');
                mainView.classList.remove('hidden');
            }
            this.loadViewContent('main-view');
        }
    },
    loadViewContent(viewId, params) {
        if (state.currentQuoteListener) state.currentQuoteListener();
        if (state.allQuotesListener) state.allQuotesListener();

        // Dynamically routing handlers. Since we will modularize the view logic,
        // we'll hook them up globally to the window object.
        switch (viewId) {
            case 'main-view':
            case 'portal-view':
                if (state.isCustomerUser) {
                    if (window.loadCustomerQuotes) window.loadCustomerQuotes();
                } else {
                    const c = document.getElementById('customer-quotes-container');
                    if (c) c.classList.add('hidden');
                }
                break;
            case 'customer-dashboard-view':
                if (window.loadCustomerDashboard) window.loadCustomerDashboard();
                break;
            case 'staff-portal-view':
                const hash = window.location.hash.replace('#', '') || '/admin';
                this.loadStaffView(hash);
                break;
            case 'new-quote-view':
                if (window.resetQuoteForm) window.resetQuoteForm();
                if (window.ensureCalibrationDataIsLoaded && window.prefillRevisionQuoteForm) {
                    const showForm = () => {
                        if (window.location.hash === '#/new-quote') window.prefillRevisionQuoteForm();
                    };
                    window.ensureCalibrationDataIsLoaded().then(
                        showForm,
                        showForm
                    );
                }
                const showInstructionsBtn = document.getElementById('show-instructions-btn');
                if (showInstructionsBtn) {
                    showInstructionsBtn.addEventListener('click', () => {
                        if (window.openGuideModal) window.openGuideModal();
                    });
                }

                const showTermsBtn = document.getElementById('show-terms-btn');
                if (showTermsBtn) {
                    showTermsBtn.addEventListener('click', (e) => {
                        e.preventDefault();
                        const m = document.getElementById('terms-modal');
                        if (m) m.classList.remove('hidden');
                    });
                }

                const emailInput = document.getElementById('customerEmail');
                if (state.currentUser && emailInput) {
                    const customerName = document.getElementById('customerName');
                    if (customerName) customerName.value = state.currentUser.displayName || '';
                    emailInput.value = state.currentUser.email;
                    emailInput.readOnly = true;
                }
                break;
            case 'profile-settings-view':
                if (window.loadProfileSettings) window.loadProfileSettings();
                break;
            case 'guide-view':
                // Static page — no dynamic loading needed; just show the view
                break;
            case 'quote-details-view':
                if (window.loadQuoteDetails) window.loadQuoteDetails(params.id);
                break;
        }
    },
    loadStaffView(path) {
        document.querySelectorAll('.staff-sub-view').forEach(el => el.classList.add('hidden'));

        if (document.getElementById('staff-manage-labs-content')) document.getElementById('staff-manage-labs-content').classList.add('hidden');
        if (document.getElementById('staff-not-offered-content')) document.getElementById('staff-not-offered-content').classList.add('hidden');
        if (document.getElementById('staff-backup-content')) document.getElementById('staff-backup-content').classList.add('hidden');

        const sidebarButtons = document.querySelectorAll('aside nav button');
        sidebarButtons.forEach(btn => {
            btn.classList.remove('bg-blue-50', 'text-blue-700');
            btn.classList.add('text-gray-600', 'hover:bg-gray-50');
        });

        const manageGroup = document.getElementById('sidebar-manage-group');
        if (manageGroup) {
            manageGroup.classList.toggle('hidden', !state.isAdmin);
        }

        const setActiveSidebar = (id) => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.classList.add('bg-blue-50', 'text-blue-700');
                btn.classList.remove('text-gray-600', 'hover:bg-gray-50');

                const submenu = document.getElementById('manage-submenu');
                if (submenu && submenu.contains(btn)) {
                    submenu.classList.remove('hidden');
                    document.getElementById('manage-chevron')?.classList.add('rotate-180');
                }
            }
        };

        if (path === '/admin-dashboard') {
            const el = document.getElementById('staff-insights-content');
            if (el) el.classList.remove('hidden');
            setActiveSidebar('sidebar-dashboard-btn');
            if (window.loadAdminInsights) window.loadAdminInsights();
        } else if (path === '/admin') {
            const el = document.getElementById('staff-dashboard-content');
            if (el) el.classList.remove('hidden');
            setActiveSidebar('sidebar-active-btn');
            if (window.loadAdminDashboard) window.loadAdminDashboard(false);
        } else if (path === '/admin-archived') {
            const el = document.getElementById('staff-dashboard-content');
            if (el) el.classList.remove('hidden');
            setActiveSidebar('sidebar-archived-btn');
            if (window.loadAdminDashboard) window.loadAdminDashboard(true);
        } else if (path === '/reports') {
            const el = document.getElementById('staff-reports-content');
            if (el) el.classList.remove('hidden');
            setActiveSidebar('sidebar-reports-btn');
            if (window.initializeReportsPage) window.initializeReportsPage();
        } else if (path === '/manage-staff') {
            const el = document.getElementById('staff-manage-staff-content');
            if (el) el.classList.remove('hidden');
            setActiveSidebar('sidebar-manage-staff-btn');
            if (window.loadStaffManagementPage) window.loadStaffManagementPage();
        } else if (path === '/manage-labs') {
            const el = document.getElementById('staff-manage-labs-content');
            if (el) el.classList.remove('hidden');
            setActiveSidebar('sidebar-manage-labs-btn');
            if (window.loadLabsManagementPage) window.loadLabsManagementPage();
        } else if (path === '/manage-services') {
            const el = document.getElementById('staff-manage-services-content');
            if (el) el.classList.remove('hidden');
            setActiveSidebar('sidebar-manage-services-btn');
            if (window.ensureCalibrationDataIsLoaded && window.loadServicesManagementPage) {
                window.ensureCalibrationDataIsLoaded().then(window.loadServicesManagementPage);
            }
        } else if (path === '/admin-not-offered') {
            const el = document.getElementById('staff-not-offered-content');
            if (el) el.classList.remove('hidden');
            setActiveSidebar('sidebar-not-offered-btn');
            if (window.loadNotOfferedItemsPage) window.loadNotOfferedItemsPage();
        } else if (path === '/admin-backup') {
            const el = document.getElementById('staff-backup-content');
            if (el) el.classList.remove('hidden');
            setActiveSidebar('sidebar-backup-btn');
            const today = new Date();
            const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
            const start = document.getElementById('backup-start-date');
            const end = document.getElementById('backup-end-date');
            if (start) start.valueAsDate = firstDay;
            if (end) end.valueAsDate = today;
        } else if (path === '/admin-feedback') {
            const el = document.getElementById('staff-feedback-content');
            if (el) el.classList.remove('hidden');
            setActiveSidebar('sidebar-feedback-btn');
            if (window.loadFeedbackPage) window.loadFeedbackPage();
        } else if (path === '/admin-activity-log') {
            const el = document.getElementById('staff-activity-log-content');
            if (el) el.classList.remove('hidden');
            setActiveSidebar('sidebar-activity-log-btn');
            if (window.loadAdminActivityLog) window.loadAdminActivityLog();
        }
    }
};

export function initRouterGlobals() {
    window.router = router;
    window.addEventListener('hashchange', router.handleLocation.bind(router));
}
