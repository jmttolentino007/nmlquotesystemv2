// --- CHATBOT CONTROLLER MODULE ---
import { state } from './state.js';
import { compressImage, escapeHtml, isSafeImageUrl } from './ui-helpers.js';
import { uploadFileToDrive } from './drive.js';

export const chatbotHistory = [];

export const systemPrompt = `
You are the "NMLPhil Online Quotation System Assistant", the official AI expert for the National Metrology Laboratory (NML).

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

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_TEXT_MODEL = 'llama-3.3-70b-versatile';
const GROQ_VISION_MODEL = 'llama-3.2-11b-vision-preview';
const GROQ_API_KEY = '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';

async function callGroqApi(apiKey, messages, hasImages = false) {
    const response = await fetch(GROQ_API_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model: hasImages ? GROQ_VISION_MODEL : GROQ_TEXT_MODEL,
            messages,
            temperature: 0.7,
            max_tokens: 2048
        })
    });
    if (response.status === 429) throw new Error("Rate limit reached. Please wait a moment before sending another message.");
    if (response.status === 401) throw new Error("Invalid API Key");
    if (response.status === 400) throw new Error("Bad Request");
    if (!response.ok) throw new Error("API Error");
    return response;
}

export async function getBotResponse(input, imageParts = null) {
    const apiKey = localStorage.getItem('GROQ_API_KEY') || GROQ_API_KEY;

    const dynamicSystemPrompt = systemPrompt.replace("{{PRICE_DATA_HERE}}", state.aiPriceKnowledge);

    const messages = [{ role: 'system', content: dynamicSystemPrompt }];

    chatbotHistory.forEach(msg => {
        messages.push({ role: msg.role, content: msg.content });
    });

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
        const response = await callGroqApi(apiKey, messages, !!(imageParts && imageParts.length > 0));
        const data = await response.json();
        const botText = data?.choices?.[0]?.message?.content;

        if (!botText) {
            return "I'm sorry, I couldn't generate a response. Please try again.";
        }

        chatbotHistory.push({ role: 'user', content: userContent });
        chatbotHistory.push({ role: 'assistant', content: botText });

        return botText;
    } catch (error) {
        if (error.message === "Invalid API Key") {
            localStorage.removeItem('GROQ_API_KEY');
            return "The Groq API Key is invalid or expired. Please refresh and try again.";
        }
        if (error.message === "Bad Request") {
            chatbotHistory.length = 0;
            return "The conversation got too long and was reset. Please try sending your message again.";
        }
        if (error.message === "Rate limit reached. Please wait a moment before sending another message.") {
            return error.message;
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

            // Upload to Drive in background for storage only
            const fileExtension = compressedFile.name.split('.').pop() || 'jpg';
            const uniqueFileName = `${window.uuid ? window.uuid.v4() : Date.now().toString()}.${fileExtension}`;
            const renamedFile = new File([compressedFile], uniqueFileName, { type: compressedFile.type });
            uploadFileToDrive(renamedFile, 'chatbot_uploads').catch(() => {});

            document.getElementById('chatbot-typing-indicator')?.remove();
        } catch (err) {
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
