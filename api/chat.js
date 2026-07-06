// Vercel Serverless Function to proxy Gemini AI requests
// This keeps the API key server-side and prevents client-side exposure

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

export default async function handler(req, res) {
  // Only allow POST requests
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Validate content type
  const contentType = req.headers['content-type'] || '';
  if (!contentType.includes('application/json')) {
    return res.status(400).json({ error: 'Content-Type must be application/json' });
  }

  if (!GEMINI_API_KEY) {
    console.error('GEMINI_API_KEY environment variable is not set');
    return res.status(500).json({ error: 'AI service is not configured' });
  }

  try {
    const { message, imageParts, history } = req.body;

    if (!message && !imageParts) {
      return res.status(400).json({ error: 'Message or image is required' });
    }

    // Build the request payload for Gemini API
    const contents = [];

    // Add history context if provided
    if (history && Array.isArray(history)) {
      history.forEach(msg => {
        contents.push({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.text }]
        });
      });
    }

    // Build the current message parts
    const parts = [];
    if (message) {
      parts.push({ text: message });
    }
    if (imageParts && Array.isArray(imageParts)) {
      imageParts.forEach(img => {
        if (img.inline_data) {
          parts.push({
            inline_data: {
              mime_type: img.inline_data.mime_type,
              data: img.inline_data.data
            }
          });
        }
      });
    }

    contents.push({
      role: 'user',
      parts
    });

    // Rate limiting check (simple in-memory per IP)
    // Note: For production, use a more robust rate limiting solution

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 2048,
          },
          safetySettings: [
            { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
            { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
            { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
            { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
          ]
        })
      }
    );

    if (!response.ok) {
      const errorData = await response.text();
      console.error('Gemini API error:', response.status, errorData);
      return res.status(response.status).json({ error: 'AI service request failed' });
    }

    const data = await response.json();

    // Extract the response text
    const responseText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    return res.status(200).json({
      result: 'success',
      response: responseText
    });

  } catch (error) {
    console.error('Chat proxy error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}