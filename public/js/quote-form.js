// --- NEW QUOTE FORM MODULE ---
import { db, doc, setDoc, runTransaction, serverTimestamp } from './db.js';
import { state, appId } from './state.js';
import { router } from './router.js';
import { showAlert, showSpinner, showConfirm, compressImage } from './ui-helpers.js';
import { uploadFileToDrive } from './drive.js';
import { sendNewQuoteNotificationEmail, sendStaffNewQuoteNotification } from './email.js';

export async function generateNewQuoteId() {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const dateString = `${yyyy}${mm}${dd}`;

    const counterRef = doc(db, `counters`, dateString);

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

            await transaction.set(counterRef, { date: dateString, count: newCount });

            const series = String(newCount).padStart(4, '0');
            return `NMLQ${dateString}${series}`;
        });
        return newId;
    } catch (error) {
        return null;
    }
}

export function resetQuoteForm() {
    const quoteForm = document.getElementById('quote-form');
    if (quoteForm) quoteForm.reset();
    const equipmentList = document.getElementById('equipment-list');
    if (equipmentList) equipmentList.innerHTML = '';
}

export async function handleNewQuoteRequest() {
    if (state.currentUser && state.isStaffUser) {
        const changeRole = await showConfirm("You are currently in Staff mode. To request a quote, you need to switch to Customer mode. This requires signing out and signing back in. Would you like to proceed?", "Switch Role");
        if (changeRole) {
            if (window.signOutUser) window.signOutUser();
        }
        return;
    }

    if (state.currentUser) {
        router.navigate('/new-quote');
    } else {
        sessionStorage.setItem('postLoginRedirect', '#/new-quote');
        if (window.openEmailAuthModal) window.openEmailAuthModal('customer');
    }
}

export async function handleNewQuoteWithEmail() {
    if (state.currentUser && state.isStaffUser) {
        const changeRole = await showConfirm("You are currently in Staff mode. To request a quote, you need to switch to Customer mode. This requires signing out and signing back in. Would you like to proceed?", "Switch Role");
        if (changeRole) {
            if (window.signOutUser) window.signOutUser();
        }
        return;
    }

    if (state.currentUser) {
        router.navigate('/new-quote');
    } else {
        sessionStorage.setItem('postLoginRedirect', '#/new-quote');
        if (window.openEmailAuthModal) window.openEmailAuthModal('customer');
    }
}

export function initQuoteFormListeners() {
    const quoteForm = document.getElementById('quote-form');
    if (quoteForm) {
        quoteForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!state.currentUser) {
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
                                id: window.uuid.v4(),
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
                                const compressedFile = await compressImage(file);

                                const fileExtension = compressedFile.name.split('.').pop() || 'jpg';
                                const uniqueFileName = `${window.uuid.v4()}.${fileExtension}`;

                                const renamedFile = new File([compressedFile], uniqueFileName, { type: compressedFile.type });
                                const url = await uploadFileToDrive(renamedFile, `quote_attachments/${quoteId}`);
                                imageUrls.push(url);
                            }
                        }

                        equipmentItems.push({
                            id: window.uuid.v4(),
                            name: name,
                            laboratory: laboratory,
                            make: itemNode.querySelector('[data-field="make"]').value,
                            model: itemNode.querySelector('[data-field="model"]').value,
                            sn: itemNode.querySelector('[data-field="sn"]').value,
                            id_no: itemNode.querySelector('[data-field="id_no"]').value,
                            notes: itemNode.querySelector('[data-field="notes"]').value,
                            imageUrls: imageUrls,
                            imageUrl: imageUrls.length > 0 ? imageUrls[0] : '',
                            services: services,
                        });
                    }
                }

                if (equipmentItems.length === 0) {
                    throw new Error("Please add at least one piece of equipment.");
                }

                const quoteData = {
                    creatorId: state.currentUser.uid,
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
                // Notify metrology inbox — non-blocking, failure must not affect submission
                sendStaffNewQuoteNotification(quoteId, quoteData).catch(() => {});

                sessionStorage.setItem('showSuccessMessage', 'true');
                router.navigate(`/quote/${quoteId}`);
            } catch (error) {
                showAlert("Error submitting quote. Please try again.", "Submission Failed");
            } finally {
                showSpinner(false);
            }
        });
    }
}

export function initQuoteFormGlobals() {
    window.handleNewQuoteRequest = handleNewQuoteRequest;
    window.handleNewQuoteWithEmail = handleNewQuoteWithEmail;
    window.resetQuoteForm = resetQuoteForm;
    window.generateNewQuoteId = generateNewQuoteId;
}
