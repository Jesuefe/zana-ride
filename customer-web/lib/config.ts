// Browser key is injected at build time from the NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
// GitHub Actions secret. Never commit Google API keys to the repository.
export const GOOGLE_MAPS_EMBED_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';

// Zana's WhatsApp Business number (digits only, with country code, no plus). Replies are handled in respond.io.
// Set NEXT_PUBLIC_SUPPORT_WHATSAPP at build time to change it. It defaults to the support phone number.
export const SUPPORT_WHATSAPP = (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP ?? '250796682924').replace(/\D/g, '');
