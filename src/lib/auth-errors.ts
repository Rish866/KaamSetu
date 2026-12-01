// User-facing messages for Supabase Auth errors, decided by error.code and error.status (stable API fields),
// not by message text. Messages never confirm whether an email or phone number is registered.
// Codes: https://supabase.com/docs/guides/auth/debugging/error-codes

export type AuthErrorLike = { code?: string | null; status?: number | null; message?: string | null; name?: string | null };
export type AuthContext = 'sign-in' | 'sign-up' | 'reset-request' | 'reset-update';

export const AUTH_MESSAGES = {
  invalidCredentials: 'The email/mobile number or password is incorrect.',
  cannotCreate: 'We could not create an account with these details. If you already have an account, sign in or reset your password.',
  rateLimited: 'Too many attempts. Please wait a few minutes and try again.',
  weakPassword: 'Choose a stronger password: at least 10 characters with upper case, lower case and a number.',
  samePassword: 'Choose a password you have not used for this account before.',
  notConfirmed: 'Please confirm your email address using the link we sent, then sign in.',
  captcha: 'Please complete the security check and try again.',
  offline: 'You appear to be offline. Check your connection and try again.',
  resetLinkInvalid: 'This reset link is invalid or expired. Request a new link from the sign-in page.',
  generic: 'Something went wrong. Please try again.',
} as const;

const RATE_LIMIT = new Set(['over_request_rate_limit', 'over_email_send_rate_limit', 'over_sms_send_rate_limit']);
// Sign-up for an address that exists is reported neutrally (same text as any other refusal).
const EXISTS = new Set(['user_already_exists', 'email_exists', 'phone_exists', 'identity_already_exists']);
const BAD_SESSION = new Set(['session_not_found', 'session_expired', 'bad_jwt', 'no_authorization', 'otp_expired', 'flow_state_expired', 'flow_state_not_found', 'refresh_token_not_found']);

export function authErrorMessage(error: AuthErrorLike | null | undefined, context: AuthContext): string {
  if (!error) return AUTH_MESSAGES.generic;
  const code = error.code ?? '';
  // Network failures from supabase-js carry status 0 (AuthRetryableFetchError) and no code.
  if (!code && (error.status === 0 || error.name === 'AuthRetryableFetchError')) return AUTH_MESSAGES.offline;
  if (RATE_LIMIT.has(code) || error.status === 429) return AUTH_MESSAGES.rateLimited;
  if (code === 'captcha_failed') return AUTH_MESSAGES.captcha;
  if (code === 'weak_password') return AUTH_MESSAGES.weakPassword;
  if (code === 'same_password') return AUTH_MESSAGES.samePassword;
  if (context === 'reset-update') return AUTH_MESSAGES.resetLinkInvalid; // any other failure while setting a new password
  if (code === 'invalid_credentials') return AUTH_MESSAGES.invalidCredentials;
  if (code === 'email_not_confirmed' || code === 'phone_not_confirmed') return AUTH_MESSAGES.notConfirmed;
  if (EXISTS.has(code) || code === 'signup_disabled' || code === 'email_address_not_authorized') return AUTH_MESSAGES.cannotCreate;
  if (BAD_SESSION.has(code)) return AUTH_MESSAGES.generic;
  if (context === 'sign-in' && error.status === 400) return AUTH_MESSAGES.invalidCredentials;
  if (context === 'sign-up' && (error.status === 400 || error.status === 422)) return AUTH_MESSAGES.cannotCreate;
  return AUTH_MESSAGES.generic;
}
