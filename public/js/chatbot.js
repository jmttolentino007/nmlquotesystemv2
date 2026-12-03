// --- CHATBOT CONTROLLER MODULE ---
import { state } from './state.js';
import { compressImage, escapeHtml, isSafeImageUrl } from './ui-helpers.js';
import { reportError } from './error-log.js';

export const chatbotHistory = [];

export function toggleChatbot() {
    const windowEl = document.getElementById('chatbot-window');
    if (windowEl) {
        windowEl.classList.toggle('hidden');
        if (!windowEl.classList.contains('hidden')) {
            const input = document.getElementById('chatbot-input');
            if (input) input.focus();
        }
    }
}

export function handleChatbotFileSelect(input) {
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
}

export function clearChatbotImage() {
    const input = document.getElementById('chatbot-file-input');
    const container = document.getElementById('chatbot-image-preview');
    if (input) input.value = '';
    if (container) container.classList.add('hidden');
}

export function addChatbotMessage(text, sender, imageUrl = null) {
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

    let contentHtml = text ? escapeHtml(text).replace(/\n/g, '<br>') : '';
    if (imageUrl && isSafeImageUrl(imageUrl)) {
        contentHtml += `<div class="mt-2"><img src="${escapeHtml(imageUrl)}" referrerpolicy="no-referrer" class="rounded-lg max-h-40 border border-white/20 cursor-pointer" onclick="window.openImagePreviewModal('${escapeHtml(imageUrl)}')" onerror="window.handleDriveImgError(this)"></div>`;
    }
    bubble.innerHTML = contentHtml;

    div.appendChild(bubble);
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
}

async function callChatApi(messages) {
    const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ messages, price_data: state.aiPriceKnowledge || '' })
    });
    if (response.status === 429) throw new Error('Rate limit reached. Please wait a moment before sending another message.');
    if (!response.ok) throw new Error('AI service request failed');
    return response.json();
}

export async function getBotResponse(input, imageParts = null) {
    const messages = chatbotHistory.slice(-10);

    // Build current user message — Groq vision uses content array, text-only uses string
    let userContent;
    if (imageParts && imageParts.length > 0) {
        userContent = [];
        if (input) userContent.push({ type: 'text', text: input });
        imageParts.forEach(img => {
            if (img.inline_data) {
                userContent.push({
                    type: 'image_url',
                    image_url: { url: `data:${img.inline_data.mime_type};base64,${img.inline_data.data}` }
                });
            }
        });
    } else {
        userContent = input || '';
    }

    messages.push({ role: 'user', content: userContent });

    try {
        const data = await callChatApi(messages);
        const botText = data?.response;

        if (!botText) {
            return "I'm sorry, I couldn't generate a response. Please try again.";
        }

        // Keep image data out of conversation history so it is not resent on every turn.
        chatbotHistory.push({ role: 'user', content: input || (imageParts ? 'The user shared an equipment image.' : '') });
        chatbotHistory.push({ role: 'assistant', content: botText });

        return botText;
    } catch (error) {
        reportError('chatbot:getBotResponse', error);
        if (error.message === 'Rate limit reached. Please wait a moment before sending another message.') {
            return error.message;
        }
        if (error.message === 'AI service request failed') {
            chatbotHistory.length = 0;
            return "The assistant is temporarily unavailable. Please try again later.";
        }
        return "The assistant is temporarily unavailable. Please try again later.";
    }
}

export async function handleChatbotSubmit(e) {
    if (e) e.preventDefault();
    const input = document.getElementById('chatbot-input');
    const fileInput = document.getElementById('chatbot-file-input');
    if (!input) return;
    const message = input.value.trim();

    let imageUrlForDisplay = null;
    let imagePartsForApi = null;

    if (fileInput && fileInput.files.length > 0) {
        const file = fileInput.files[0];
        addChatbotMessage("Processing image...", 'typing');
        try {
            const compressedFile = await compressImage(file);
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

            // Use local base64 for immediate display — no wait for Drive thumbnail generation
            imageUrlForDisplay = `data:${compressedFile.type};base64,${base64}`;

            document.getElementById('chatbot-typing-indicator')?.remove();
        } catch (err) {
            reportError('chatbot:handleChatbotSubmit', err);
            document.getElementById('chatbot-typing-indicator')?.remove();
            addChatbotMessage("Failed to process image. Sending text only...", 'bot');
        }
    }

    if (!message && !imagePartsForApi) return;

    addChatbotMessage(message, 'user', imageUrlForDisplay);
    input.value = '';
    clearChatbotImage();

    addChatbotMessage(null, 'typing');

    try {
        const response = await getBotResponse(message, imagePartsForApi);
        document.getElementById('chatbot-typing-indicator')?.remove();
        addChatbotMessage(response, 'bot');
    } catch (error) {
        reportError('chatbot:handleChatbotSubmit', error);
        document.getElementById('chatbot-typing-indicator')?.remove();
        addChatbotMessage("I'm sorry, I encountered an issue. Please try again.", 'bot');
    }
}

export function initChatbotGlobals() {
    window.toggleChatbot = toggleChatbot;
    window.handleChatbotFileSelect = handleChatbotFileSelect;
    window.clearChatbotImage = clearChatbotImage;
    window.handleChatbotSubmit = handleChatbotSubmit;
}
