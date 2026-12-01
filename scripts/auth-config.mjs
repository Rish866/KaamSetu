#!/usr/bin/env node
// Production Supabase Auth settings, through the Management API (run by "Production database" → action auth-config).
//   AUTH_MODE=show     print the current values of the settings below (never secrets)
//   AUTH_MODE=plan     print current → target for each setting that would change
//   AUTH_MODE=apply    write the target values; saves the previous values to auth-config-before.json (no secrets)
//   AUTH_MODE=restore  write the values from AUTH_RESTORE_JSON (the saved "before" file) back
// Env: SUPABASE_ACCESS_TOKEN, PROJECT_REF. Only the allowlisted, non-secret keys below are ever printed or written;
// CAPTCHA is not part of the target because it needs a Turnstile secret and would block the native apps (docs/SECURITY.md).
import { writeFileSync } from 'node:fs';

const token = process.env.SUPABASE_ACCESS_TOKEN; const ref = process.env.PROJECT_REF; const mode = process.env.AUTH_MODE ?? 'show';
if (!token || !ref) { console.error('SUPABASE_ACCESS_TOKEN and PROJECT_REF are required'); process.exit(2); }
const api = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

// Matches supabase/config.toml and src/lib/password.ts. Redirects: www only (the apex redirects to www with a 301). The
// native kaamsetu:// link was never allowed in production, so app reset links already fall back to the website.
// Rate limit: Auth email capped at 10/hour (was 30) so abuse cannot use up the Resend free quota (100/day) that password
// resets depend on. Sign-in, verify and token limits are unchanged (equal to config.toml; the live journey needs them).
export const TARGET = {
  site_url: 'https://www.getkaamsetu.in',
  uri_allow_list: 'https://www.getkaamsetu.in/reset-password',
  mailer_secure_email_change_enabled: true,                   // confirm on both old and new address
  security_update_password_require_reauthentication: true,    // "secure password change"
  password_min_length: 10,
  password_required_characters: 'abcdefghijklmnopqrstuvwxyz:ABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789',
  rate_limit_email_sent: 10,
};
// Email confirmation is opt-in (AUTH_ENABLE_EMAIL_CONFIRMATION=yes): with it on, every production live-journey run sends
// confirmation mail to qa+…@getkaamsetu.in, which has no mailbox, so each run would hard-bounce on Resend.
if (process.env.AUTH_ENABLE_EMAIL_CONFIRMATION === 'yes') TARGET.mailer_autoconfirm = false;
// Read and reported (and restorable), but only changed when listed in TARGET.
const WATCH = [...new Set([...Object.keys(TARGET), 'mailer_autoconfirm']), 'password_hibp_enabled', 'security_captcha_enabled', 'security_captcha_provider', 'disable_signup',
  'external_email_enabled', 'external_phone_enabled', 'sms_autoconfirm', 'refresh_token_rotation_enabled', 'security_refresh_token_reuse_interval',
  'jwt_exp', 'sessions_timebox', 'sessions_inactivity_timeout', 'rate_limit_email_sent', 'rate_limit_sms_sent', 'rate_limit_verify',
  'rate_limit_token_refresh', 'rate_limit_otp', 'rate_limit_anonymous_users', 'smtp_host', 'smtp_admin_email', 'smtp_sender_name'];
const pick = (cfg, keys) => Object.fromEntries(keys.map((k) => [k, cfg[k] ?? null]));

async function get() {
  const r = await fetch(api, { headers }); if (!r.ok) throw new Error(`GET auth config: HTTP ${r.status}`);
  return r.json();
}
async function patch(body) {
  const r = await fetch(api, { method: 'PATCH', headers, body: JSON.stringify(body) });
  const text = await r.text();
  // Error bodies are short API messages (no secrets are sent in this body); trim for the log.
  return { ok: r.ok, status: r.status, message: r.ok ? null : text.slice(0, 300) };
}

const current = await get();
if (mode === 'show') { console.log(JSON.stringify(pick(current, WATCH), null, 2)); process.exit(0); }

if (mode === 'plan' || mode === 'apply') {
  const changes = Object.entries(TARGET).filter(([k, v]) => current[k] !== v);
  console.log(JSON.stringify({ changes: changes.map(([k, v]) => ({ key: k, from: current[k] ?? null, to: v })) }, null, 2));
  if (mode === 'plan' || changes.length === 0) process.exit(0);
  const before = pick(current, Object.keys(TARGET));
  writeFileSync('auth-config-before.json', `${JSON.stringify(before, null, 2)}\n`);
  const res = await patch(Object.fromEntries(changes));
  console.log(JSON.stringify({ apply: res.status, ok: res.ok, error: res.message }));
  if (!res.ok) process.exit(1);
  // Leaked-password protection is a paid-plan feature: tried separately so a plan refusal cannot block the rest.
  if (current.password_hibp_enabled !== true) {
    const h = await patch({ password_hibp_enabled: true });
    console.log(JSON.stringify({ leaked_password_protection: h.ok ? 'enabled' : 'not enabled', status: h.status, error: h.message }));
  }
  const after = pick(await get(), WATCH);
  const mismatched = Object.entries(TARGET).filter(([k, v]) => after[k] !== v).map(([k]) => k);
  console.log(JSON.stringify({ after, mismatched }, null, 2));
  process.exit(mismatched.length ? 1 : 0);
}

if (mode === 'restore') {
  const raw = process.env.AUTH_RESTORE_JSON; if (!raw) { console.error('AUTH_RESTORE_JSON is required'); process.exit(2); }
  const values = JSON.parse(raw);
  const allowed = Object.fromEntries(Object.entries(values).filter(([k]) => WATCH.includes(k) && !k.startsWith('smtp_')));
  const res = await patch(allowed);
  console.log(JSON.stringify({ restore: res.status, ok: res.ok, keys: Object.keys(allowed), error: res.message }));
  process.exit(res.ok ? 0 : 1);
}
console.error(`unknown AUTH_MODE ${mode}`); process.exit(2);
