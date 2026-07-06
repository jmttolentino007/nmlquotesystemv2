// --- CONFIGURATION MODULE ---
export const SUPABASE_URL = 'https://smtumetybpcxwlqzkwcg.supabase.co';
// SUPABASE_ANON_KEY is safe to be public — it is the anonymous (read-only) key
// protected by Supabase Row-Level Security (RLS) policies on the server.
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNtdHVtZXR5YnBjeHdscXprd2NnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2ODcxNzcsImV4cCI6MjA5NTI2MzE3N30.SqlDDFYiUPVNItTgDPyixtS-ClB1a25dcODhBnLQBAs';
export const appId = 'nmlquotesystemv2';

// ⚠️  SECURITY WARNING: GAS_AUTH_TOKEN is visible to anyone who opens browser DevTools.
// For production, consider moving this to a Vercel serverless function (e.g. /api/upload)
// so the token is never exposed to the browser. Until then, rotate this token if you
// suspect it has been compromised. Keep it out of version control (use .env.local instead).
export const GAS_AUTH_TOKEN = 'NML_Secure_2024_!_7890';
export const ENABLE_STAFF_RPC_FUNCTIONS = false;

// Google Apps Script endpoint (still used for email sending)
export const GAS_ENDPOINT = 'https://script.google.com/macros/s/AKfycbyrXvXXZ7P4BjZctyyRU6HtZwoNno-_4qSuJrXWBxrCXsVg-W1-blBPcvEsTfpQar5g/exec';
export const GAS_UPLOAD_URL = GAS_ENDPOINT;

// Cloudinary — image uploads (replace with your actual values)
export const CLOUDINARY_CLOUD_NAME = 'dakd4fqrg';
export const CLOUDINARY_UPLOAD_PRESET = 'nmlquotationsystemv2';
