// --- STAFF MANAGEMENT MODULE ---
import { state } from './state.js';
import { showSpinner, showAlert, showConfirm } from './ui-helpers.js';
import { doc, db, getDoc, runTransaction } from './db.js';
import { reportError } from './error-log.js';

export async function loadStaffManagementPage() {
    const contentContainer = document.getElementById('staff-manage-staff-content');
    const addStaffForm = document.getElementById('add-staff-form');
    const currentStaffList = document.getElementById('current-staff-list');

    if (!state.isAdmin) {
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

    const renderStaff = (labs, archivers, admins, lastLogins = {}, pendingPwChange = []) => {
        currentStaffList.innerHTML = '';
        if (Object.keys(labs).length === 0) {
            currentStaffList.innerHTML = '<p class="text-sm text-gray-500">No staff members found.</p>';
            return;
        }

        const sortedStaff = Object.keys(labs).sort((a, b) => {
            const labCompare = labs[a].localeCompare(labs[b]);
            if (labCompare !== 0) return labCompare;
            return a.localeCompare(b);
        });

        sortedStaff.forEach(email => {
            const section = labs[email];
            const isArchiverUser = archivers.includes(email);
            const isAdminUser = admins.includes(email);
            const hasTempPw = pendingPwChange.includes(email);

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
                    <div class="flex gap-2 mt-1 flex-wrap">
                        ${isAdminUser ? '<span class="text-xs font-bold bg-red-100 text-red-700 px-2 py-0.5 rounded-full">Admin</span>' : ''}
                        ${isArchiverUser ? '<span class="text-xs font-bold bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">Archiver</span>' : ''}
                        ${hasTempPw ? '<span class="text-xs font-bold bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded-full border border-yellow-200">Temp Password</span>' : ''}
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
            const data = docSnap.data();
            const labs = data.labs || {};
            const archivers = data.archivers || [];
            const admins = data.admins || [];
            const lastLogins = data.lastLogins || {};
            const pendingPwChange = data.pendingPasswordChange || [];
            // Use authoritative laboratories array if it exists, otherwise fallback to existing assignments
            const savedLabs = data.laboratories || [];
            const derivedLabs = [...new Set(Object.values(labs))].filter(Boolean);
            const laboratories = [...new Set([...savedLabs, ...derivedLabs])];
            populateSectionDropdown(laboratories);
            renderStaff(labs, archivers, admins, lastLogins, pendingPwChange);
        } else {
            populateSectionDropdown([]);
            currentStaffList.innerHTML = '<p class="text-sm text-gray-500">Staff configuration not found.</p>';
        }
    } catch (error) {
        reportError('staff-management:loadStaffManagementPage', error);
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

                const newLabs = { ...(data.labs || {}) };
                newLabs[newEmail] = newSection;
                const newArchivers = [...(data.archivers || [])];
                if (isNewArchiver && !newArchivers.includes(newEmail)) newArchivers.push(newEmail);
                const newAdmins = [...(data.admins || [])];
                if (isNewAdmin && !newAdmins.includes(newEmail)) newAdmins.push(newEmail);
                await transaction.update(staffConfigRef, {
                    labs: newLabs,
                    archivers: newArchivers,
                    admins: newAdmins,
                });
            });
            addStaffForm.reset();
            loadStaffManagementPage();
        } catch (error) {
            reportError('staff-management:addStaff', error);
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
                    if (emailToRemove === state.currentUser.email) {
                        throw new Error("You cannot remove your own account. Ask another admin to remove it if necessary.");
                    }

                    const staffConfigRef = doc(db, "config", "staff_config");
                    await runTransaction(db, async (transaction) => {
                        const staffDoc = await transaction.get(staffConfigRef);
                        if (!staffDoc.exists()) return;

                        const data = staffDoc.data();

                        if (data.admins && data.admins.includes(emailToRemove) && data.admins.length <= 1) {
                            throw new Error("Cannot remove the last administrator. Please assign another admin first.");
                        }

                        const newLabs = { ...data.labs };
                        delete newLabs[emailToRemove];

                        const newArchivers = data.archivers.filter(email => email !== emailToRemove);
                        const newAdmins = data.admins.filter(email => email !== emailToRemove);
                        const newPendingPwChange = (data.pendingPasswordChange || []).filter(email => email !== emailToRemove);

                        await transaction.update(staffConfigRef, {
                            labs: newLabs,
                            archivers: newArchivers,
                            admins: newAdmins,
                            pendingPasswordChange: newPendingPwChange
                        });
                    });
                    loadStaffManagementPage();
                } catch (error) {
                    reportError('staff-management:removeStaff', error);
                    showAlert("Failed to remove staff member.");
                } finally {
                    showSpinner(false);
                }
            }
        }
    };
}

export async function loadLabsManagementPage() {
    const labManagementContainer = document.getElementById('lab-management-container');
    if (!labManagementContainer) return;
    if (!state.isAdmin) {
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
                        const data = docSnap.exists() ? docSnap.data() : {};
                        const existingLabs = data.laboratories || [];
                        if (!existingLabs.includes(newLabName)) {
                            await transaction.update(staffConfigRef, { laboratories: [...existingLabs, newLabName] });
                        }
                    });
                    loadLabsManagementPage();
                } catch (e) {
                    reportError('staff-management:addLaboratory', e);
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
                await window.ensureCalibrationDataIsLoaded();
                const serviceLabs = Object.keys(state.calibrationData || {});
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
                        const data = docSnap.exists() ? docSnap.data() : {};
                        const currentLabs = data.laboratories || [];
                        const updated = [...new Set([...currentLabs, ...serviceLabs])];
                        await transaction.update(staffConfigRef, { laboratories: updated });
                        window._tempUpdatedLength = updated.length; // store for alert
                    });
                    showAlert(`Successfully saved ${window._tempUpdatedLength} laboratories to database!`, 'Success');
                    loadLabsManagementPage();
                } catch (e) {
                    reportError('staff-management:populateLaboratories', e);
                    showAlert("Failed to populate laboratories: " + e.message);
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

                    const index = currentLabs.indexOf(oldName);
                    if (index > -1) currentLabs[index] = newName;

                    for (const email in staffMap) {
                        if (staffMap[email] === oldName) staffMap[email] = newName;
                    }

                    await transaction.update(staffConfigRef, { laboratories: currentLabs, labs: staffMap });
                });
                loadLabsManagementPage();
            } catch (e) {
                reportError('staff-management:editLaboratory', e);
                showAlert("Error renaming lab: " + e.message);
            } finally {
                showSpinner(false);
            }
        }
    };

    window.removeLaboratory = async (labName) => {
        const confirmed = await showConfirm(`Are you sure you want to remove "${labName}"? This will fail if staff are currently assigned to it.`);
        if (!confirmed) return;

        showSpinner(true, 'Removing laboratory...');
        try {
            await runTransaction(db, async (transaction) => {
                const docSnap = await transaction.get(staffConfigRef);
                if (!docSnap.exists()) return;
                const data = docSnap.data();

                const staffMap = data.labs || {};
                const assignedStaff = Object.values(staffMap).filter(l => l === labName);
                if (assignedStaff.length > 0) {
                    throw new Error(`Cannot remove "${labName}". There are ${assignedStaff.length} staff member(s) assigned to this laboratory.`);
                }

                const currentLabs = data.laboratories || [];
                await transaction.update(staffConfigRef, { laboratories: currentLabs.filter(l => l !== labName) });
            });
            loadLabsManagementPage();
        } catch (e) {
            reportError('staff-management:removeLaboratory', e);
            showAlert(e.message || "Failed to remove laboratory.");
        } finally {
            showSpinner(false);
        }
    };

    try {
        const docSnap = await getDoc(staffConfigRef);
        if (docSnap.exists()) {
            const data = docSnap.data();
            renderLabs(data.laboratories || []);
        } else {
            renderLabs([]);
        }
    } catch (error) {
        reportError('staff-management:removeLaboratory', error);
        showAlert("Could not load laboratories.");
    } finally {
        showSpinner(false);
    }
}

export function initStaffManagementGlobals() {
    window.loadStaffManagementPage = loadStaffManagementPage;
    window.loadLabsManagementPage = loadLabsManagementPage;
}