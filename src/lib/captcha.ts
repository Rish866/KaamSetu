import { Platform } from 'react-native';

// Cloudflare Turnstile site key (public). When unset (local development, unit and browser tests) no widget is shown
// and no token is sent. Supabase Auth enforces CAPTCHA only when [auth.captcha] is enabled on the server.
export const TURNSTILE_SITE_KEY = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY ?? '';
// The widget exists on the web only. Native apps send no token, so production CAPTCHA would block them (docs/SECURITY.md).
export const captchaRequired = Platform.OS === 'web' && TURNSTILE_SITE_KEY.length > 0;
