// Shared helpers for live specs (deployed site or a local Supabase stack). Never log passwords or tokens.
import { expect, type Page } from '@playwright/test';

export const env = {
  base: process.env.LIVE_BASE_URL ?? '',
  adminEmail: process.env.LIVE_ADMIN_EMAIL ?? '',
  adminPassword: process.env.LIVE_ADMIN_PASSWORD ?? '',
  supabaseUrl: process.env.LIVE_SUPABASE_URL ?? '',
  anonKey: process.env.LIVE_SUPABASE_ANON_KEY ?? '',
  mailpit: process.env.LIVE_MAILPIT_URL ?? '',            // local stack only
  dbUrl: process.env.LIVE_DB_URL ?? '',                   // local stack only, never production
  // Production runs only: the run's secret key (fetched at run time, masked), used solely to confirm QA sign-ups by id.
  serviceKey: process.env.LIVE_SERVICE_KEY ?? '',
  // API-level calls on a stack with CAPTCHA on (local: Cloudflare's always-pass dummy token).
  captchaToken: process.env.LIVE_CAPTCHA_TOKEN ?? '',
  qaDomain: process.env.LIVE_QA_EMAIL_DOMAIN ?? 'getkaamsetu.in',
};
export const configured = Boolean(env.base && env.adminEmail && env.adminPassword);
export const run = Date.now().toString(36);
export const password = `Qa-${run}-Strong9`;
export const qaEmail = (tag: string) => `qa+${run}-${tag}@${env.qaDomain}`;
export const reason = (s: string) => `Automated QA run ${run}: ${s}`;

/** Exact-name button, last in DOM order (dialogs render after the page). */
export const btn = (p: Page, name: string | RegExp) => p.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).last();

/** The innermost element that contains `text` and a button named `button`, i.e. the card for that item. */
export function card(p: Page, text: string, button: string | RegExp) {
  const b = p.getByRole('button', typeof button === 'string' ? { name: button, exact: true } : { name: button });
  return p.locator('div').filter({ has: p.getByText(text, { exact: false }) }).filter({ has: b }).last();
}
export async function inCard(p: Page, text: string, button: string | RegExp) {
  const c = card(p, text, button);
  await c.getByRole('button', typeof button === 'string' ? { name: button, exact: true } : { name: button }).last().click();
}
/** Type into a location type-ahead and pick a suggestion (any place in India). */
export async function choosePlace(p: Page, field: string, query: string, option: string) {
  await p.getByRole('textbox', { name: field }).fill(query);
  await p.getByRole('button', { name: option, exact: true }).first().click();
  await expect(p.getByRole('button', { name: `Remove ${option}`, exact: true })).toBeVisible();
}
export async function confirmDialog(p: Page, label: string, why?: string) {
  if (why) await p.getByRole('textbox', { name: /Reason/ }).last().fill(why);
  await btn(p, label).click();
}

export async function signUp(p: Page, role: 'candidate' | 'employer', who: { name: string; email?: string; phone?: string }, pw = password) {
  await p.goto(`${env.base}/login?role=${role}`);
  await btn(p, 'Create account').click();
  await p.getByRole('textbox', { name: 'Full name' }).fill(who.name);
  if (who.phone) { await btn(p, 'Mobile number').click(); await p.getByRole('textbox', { name: 'Indian mobile number' }).fill(who.phone); }
  else await p.getByRole('textbox', { name: 'Email address' }).fill(who.email!);
  await p.getByRole('textbox', { name: 'Password', exact: true }).fill(pw);
  await p.getByRole('textbox', { name: 'Confirm password' }).fill(pw);
  await p.getByRole('checkbox').click();
  await btn(p, 'Create my account').click();
}
/** Confirms a new email sign-up: from the Mailpit message on the local stack, or by user id with the Admin API on a
 *  production run. Real users always confirm through the emailed link. */
export async function confirmEmail(email: string, userId?: string) {
  if (env.mailpit) {
    for (let i = 0; i < 30; i++) {
      const list = await (await fetch(`${env.mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json() as { messages: { ID: string }[] };
      for (const m of list.messages ?? []) {
        const msg = await (await fetch(`${env.mailpit}/api/v1/message/${m.ID}`)).json() as { HTML: string; Text: string };
        const link = ((msg.HTML || msg.Text).match(/https?:\/\/[^"'\s<>]+verify[^"'\s<>]+type=signup[^"'\s<>]*/) ?? [''])[0].replace(/&amp;/g, '&');
        if (link) { const r = await fetch(link, { redirect: 'manual' }); expect(r.status, 'confirmation link accepted').toBeLessThan(400); return; }
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(`No confirmation email for ${email} in Mailpit`);
  }
  if (env.serviceKey && userId) {
    const r = await fetch(`${env.supabaseUrl}/auth/v1/admin/users/${userId}`, { method: 'PUT',
      headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ email_confirm: true }) });
    expect(r.status, 'QA sign-up confirmed through the Admin API').toBe(200); return;
  }
  throw new Error('Email confirmation is required, but neither Mailpit (local) nor LIVE_SERVICE_KEY (production run) is available');
}

/** Sign-up that ends signed in: confirms the email first when the server requires confirmation. */
export async function register(p: Page, role: 'candidate' | 'employer', who: { name: string; email?: string; phone?: string }, pw = password) {
  const signup = p.waitForResponse((r) => r.url().includes('/auth/v1/signup') && r.request().method() === 'POST', { timeout: 60_000 });
  await signUp(p, role, who, pw);
  const res = await signup; const body = await res.json().catch(() => ({})) as { id?: string; user?: { id?: string }; access_token?: string };
  if (body.access_token || !who.email) return; // signed in straight away (confirmation off, or phone sign-up)
  await expect(p.getByRole('alert')).toContainText('Check your inbox', { timeout: 20_000 });
  await confirmEmail(who.email, body.user?.id ?? body.id);
  await signIn(p, role, { email: who.email }, pw);
}

export async function signIn(p: Page, role: 'candidate' | 'employer' | 'admin', id: { email?: string; phone?: string }, pw = password) {
  await p.goto(`${env.base}/login?role=${role}`);
  if (id.phone) { await btn(p, 'Mobile number').click(); await p.getByRole('textbox', { name: 'Indian mobile number' }).fill(id.phone); }
  else await p.getByRole('textbox', { name: 'Email address' }).fill(id.email!);
  await p.getByRole('textbox', { name: 'Password', exact: true }).fill(pw);
  await btn(p, 'Sign in securely').click();
}
/** Visible app messages (alerts and banners) to explain a failure. App messages never contain secrets. */
export async function visibleMessages(p: Page) {
  const texts = await p.getByRole('alert').allInnerTexts().catch(() => []);
  return texts.map((t) => t.trim()).filter(Boolean).join(' | ') || '(no alert shown)';
}
export async function expectPortal(p: Page, role: 'candidate' | 'employer' | 'admin') {
  try { await expect(p).toHaveURL(new RegExp(`/${role}(/|$|\\?)`), { timeout: 30_000 }); }
  catch { throw new Error(`Did not reach /${role}. URL ${p.url()}. Messages: ${await visibleMessages(p)}`); }
}

/** Reads the supabase-js session from localStorage (to call the API as that user from the test runner). */
export async function sessionOf(p: Page): Promise<{ access_token: string; refresh_token: string; user: { id: string } }> {
  return p.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (/^sb-.*-auth-token$/.test(k)) return JSON.parse(localStorage.getItem(k)!);
    }
    throw new Error('no session');
  });
}

export function minimalPdf(text: string) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${44 + text.length} >>\nstream\nBT /F1 12 Tf 72 720 Td (${text}) Tj ET\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
export async function uploadResume(p: Page, text = 'QA resume CRM Customer support') {
  await p.goto(`${env.base}/candidate/profile`);
  const chooser = p.waitForEvent('filechooser');
  await btn(p, /^(Upload resume|Replace resume)$/).click();
  await (await chooser).setFiles({ name: 'qa-resume.pdf', mimeType: 'application/pdf', buffer: minimalPdf(text) });
  try { await expect(p.getByText('Resume uploaded. It stays private and is checked before use.')).toBeVisible({ timeout: 30_000 }); }
  catch { throw new Error(`Resume upload did not complete. Messages: ${await visibleMessages(p)}`); }
}
