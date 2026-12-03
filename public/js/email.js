// --- EMAIL NOTIFICATION SERVICE ---
import { GAS_ENDPOINT, appId, GAS_AUTH_TOKEN } from './config.js';
import { state } from './state.js'; // Import state for currentUser
import { updateDoc, doc, db, arrayUnion } from './db.js';
import { reportError } from './error-log.js';

export async function sendEmailViaGAS(to, subject, htmlBody, attachments = []) {
    // console.log("Attempting to send email via GAS to URL:", GAS_ENDPOINT);

    if (!GAS_ENDPOINT || GAS_ENDPOINT.includes('INSERT')) {
        throw new Error("Email service is not configured.");
    }

    try {
        const response = await fetch(GAS_ENDPOINT, {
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
                attachments: attachments,
                token: GAS_AUTH_TOKEN
            })
        });

        // console.log("GAS Response Status:", response.status, "OK:", response.ok);
        const result = await response.json();

        if (result.result !== 'success') {
            throw new Error(`Email service failed: ${result.error || 'Unknown script error'}`);
        }
    } catch (error) {
        throw error;
    }
}

export async function sendNewQuoteNotificationEmail(quoteId, quoteData) {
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

export async function sendChatMessageNotification(quoteId, quoteData, message) {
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

export async function sendStaffAssignmentNotification(quoteId, quoteData, staffEmail, itemName) {
    const subject = `NMLPhil Online Quotation System: New Assignment (${quoteId})`;
    const htmlBody = `
        <p>Dear Staff,</p>
        <p>You have been assigned to handle an item in quotation <strong>${quoteId}</strong>.</p>
        <p><strong>Assigned Item:</strong> ${itemName}</p>
        <p><strong>Customer:</strong> ${quoteData.customerName || 'N/A'} (${quoteData.companyName || 'N/A'})</p>
        <p><a href="${window.location.origin}${window.location.pathname}#/quote/${quoteId}">View Quotation Details</a></p>
        <br>
        <p>Best regards,<br>NMLPhil Online Quotation System</p>
    `;

    await sendEmailViaGAS(staffEmail, subject, htmlBody);
}

export async function sendQuoteReadyNotificationEmail(quoteId, quoteData) {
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

export async function sendStaffNewQuoteNotification(quoteId, quoteData) {
    const itemCount = (quoteData.equipment || []).length;
    const requestType = quoteData.requestType || 'Calibration/Testing';
    const subject = `New Quote Request: ${quoteId}`;
    const htmlBody = `
        <p>A new ${requestType} quotation request has been submitted.</p>
        <table cellpadding="6" style="border-collapse:collapse; font-family:sans-serif; font-size:14px;">
            <tr><td><strong>Quote ID:</strong></td><td>${quoteId}</td></tr>
            <tr><td><strong>Request Type:</strong></td><td>${requestType}</td></tr>
            <tr><td><strong>Customer:</strong></td><td>${quoteData.salutation || ''} ${quoteData.customerName || ''}</td></tr>
            <tr><td><strong>Company:</strong></td><td>${quoteData.companyName || '—'}</td></tr>
            <tr><td><strong>Email:</strong></td><td>${quoteData.customerEmail || '—'}</td></tr>
            <tr><td><strong>Items:</strong></td><td>${itemCount}</td></tr>
        </table>
        <br>
        <p><a href="${window.location.origin}${window.location.pathname}#/quote/${quoteId}">Open Quote</a></p>
        <p style="color:#888;font-size:12px;">NMLPhil Online Quotation System</p>
    `;
    await sendEmailViaGAS('metrology@itdi.dost.gov.ph', subject, htmlBody);
}

export async function sendAnalystBatchNotification(quoteId, quoteData, analystEmail, itemNames) {
    const subject = `NMLPhil: Assignment Summary for Quote ${quoteId}`;
    const itemRows = itemNames.map(name => `<li>${name}</li>`).join('');
    const htmlBody = `
        <p>Dear ${analystEmail.split('@')[0]},</p>
        <p>You have been assigned to the following item(s) in calibration quote <strong>${quoteId}</strong>:</p>
        <ul style="margin:8px 0 8px 20px;">${itemRows}</ul>
        <p><strong>Customer:</strong> ${quoteData.salutation || ''} ${quoteData.customerName || ''} — ${quoteData.companyName || ''}</p>
        <p><a href="${window.location.origin}${window.location.pathname}#/quote/${quoteId}" style="display:inline-block;padding:10px 20px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold;">View Quote</a></p>
        <br>
        <p>Best regards,<br>NMLPhil Online Quotation System</p>
    `;
    await sendEmailViaGAS(analystEmail, subject, htmlBody);
}

export async function sendChatReminderEmail(quoteId, quoteData) {
    const subject = `NMLPhil: You Have an Unread Message on Quote ${quoteId}`;
    const htmlBody = `
        <p>Dear ${quoteData.salutation || ''} ${quoteData.customerName || ''},</p>
        <p>Our team has sent you a message regarding your calibration quotation request <strong>${quoteId}</strong> that appears to be unread.</p>
        <p>Please log in to view the message and reply at your earliest convenience so we can continue processing your request.</p>
        <br>
        <p><a href="${window.location.origin}${window.location.pathname}#/quote/${quoteId}" style="display:inline-block;padding:10px 20px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold;">View Quote &amp; Messages</a></p>
        <br>
        <p>Best regards,<br>NMLPhil Online Quotation System</p>
        <p style="color:#888;font-size:12px;">Transaction ID: ${quoteId}</p>
    `;
    await sendEmailViaGAS(quoteData.customerEmail, subject, htmlBody);
}

export async function addLogEntry(quoteId, action) {
    try {
        const docRef = doc(db, `artifacts/${appId}/public/data/quotations`, quoteId);
        await updateDoc(docRef, {
            logs: arrayUnion({
                action,
                user: state.currentUser ? state.currentUser.displayName : 'System', // Use state.currentUser
                timestamp: new Date()
            })
        });
    } catch (e) { reportError('email:activityLog', e); }
}
