// Employer email through the founder's Zoho Mail account (worker task `mail`, every 15 minutes).
//   1. Inbox sync: reads messages received since the last sync, keeps only those from contacts KaamSetu emailed
//      (or bounce notices about them), and records reply / bounce / opt-out in the CRM. Nothing else is stored.
//   2. Sending: sends drafts the founder approved, within the daily limit set in Admin → Business Operations.
//      Addresses whose domain has no mail server are treated as bounced without sending.
// The connection is made in Admin → Email & CRM → "Connect Zoho Mail" (stored in the database, read here with the
// service-only ops_mail_credentials). GitHub secrets ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN,
// ZOHO_ACCOUNT_ID and ZOHO_FROM are a fallback. Without either it does nothing.
// Logs counts only, never addresses or message text.
import { promises as dns } from 'node:dns';

const OPT_OUT = /\b(unsubscribe|remove me|remove us|stop (emailing|sending|contacting)|no further (emails?|messages?|contact)|do not (contact|email)|don't (contact|email)|not interested)\b/i;
const BOUNCER = /^(mailer-daemon|postmaster|mail-daemon|noreply-bounce)@/i;

export function zohoConfig(env = process.env) {
  const c = { clientId: env.ZOHO_CLIENT_ID, clientSecret: env.ZOHO_CLIENT_SECRET, refreshToken: env.ZOHO_REFRESH_TOKEN,
    accountId: env.ZOHO_ACCOUNT_ID, from: env.ZOHO_FROM, dc: env.ZOHO_DC || 'in' };
  return c.clientId && c.clientSecret && c.refreshToken && c.accountId && c.from ? c : null;
}

/** Classifies inbox messages against the watch list. Pure, unit-tested. */
export function classifyInbound(messages, watch, own) {
  const emails = new Set(watch.map((e) => e.toLowerCase()));
  const out = [];
  for (const m of messages) {
    const from = String(m.fromAddress ?? '').toLowerCase(); const subject = String(m.subject ?? '').slice(0, 200);
    const summary = String(m.summary ?? '').slice(0, 300); const id = String(m.messageId ?? '');
    if (!id || from === own.toLowerCase()) continue;
    if (BOUNCER.test(from)) {
      const text = `${subject} ${summary}`.toLowerCase();
      const hit = [...emails].find((e) => text.includes(e));
      if (hit) out.push({ message_id: id, from, subject, summary, kind: 'bounce', bounced_to: hit });
      continue;
    }
    if (!emails.has(from)) continue;
    out.push({ message_id: id, from, subject, summary, kind: OPT_OUT.test(`${subject} ${summary}`) ? 'opt-out' : 'reply' });
  }
  return out;
}

const zohoDate = (d) => `${String(d.getUTCDate()).padStart(2, '0')}-${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]}-${d.getUTCFullYear()}`;

export async function hasMailServer(email, resolve = dns.resolveMx) {
  const domain = email.split('@')[1];
  try { return (await resolve(domain)).length > 0; }
  // No such domain or no MX record: the address cannot receive mail. Other DNS errors are temporary: retry later.
  catch (e) { if (e.code === 'ENOTFOUND' || e.code === 'ENODATA') return false; throw e; }
}

export async function runMail(db, bump, { env = process.env, fetcher = fetch, resolveMx = dns.resolveMx } = {}) {
  const saved = await db.rpc('ops_mail_credentials');
  const cfg = saved.data?.refreshToken ? { ...saved.data, dc: saved.data.dc || 'in' } : zohoConfig(env);
  if (!cfg) { bump('mail_not_configured'); return; }
  const probe = await db.rpc('ops_mail_watchlist');
  if (probe.error?.code === 'PGRST202') { bump('mail_not_migrated'); return; }
  if (probe.error) throw probe.error;

  const tok = await fetcher(`https://accounts.zoho.${cfg.dc}/oauth/v2/token`, { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ refresh_token: cfg.refreshToken, grant_type: 'refresh_token', client_id: cfg.clientId, client_secret: cfg.clientSecret }) });
  const tj = await tok.json().catch(() => ({}));
  if (!tok.ok || !tj.access_token) {
    await db.rpc('ops_mail_inbound', { p_messages: [], p_synced_until: new Date().toISOString(), p_error: `Zoho sign-in failed (${tj.error ?? tok.status})` });
    throw new Error('zoho_token_failed');
  }
  const api = `https://mail.zoho.${cfg.dc}/api/accounts/${encodeURIComponent(cfg.accountId)}`;
  const headers = { Authorization: `Zoho-oauthtoken ${tj.access_token}`, Accept: 'application/json', 'Content-Type': 'application/json' };

  // 1. Inbox first, so a reply that arrived since the last run stops a follow-up before it is sent.
  const { since, emails } = probe.data ?? { since: null, emails: [] };
  if (emails?.length) {
    const until = Date.now() - 2 * 60_000;
    const fromDay = new Date(new Date(since ?? until - 14 * 86400e3).getTime() - 86400e3);
    const found = [];
    try {
      for (let start = 1; start <= 801; start += 200) {
        const q = new URLSearchParams({ searchKey: `fromDate:${zohoDate(fromDay)}`, receivedTime: String(until), start: String(start), limit: '200' });
        const r = await fetcher(`${api}/messages/search?${q}`, { headers });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(`zoho_search_${r.status}`);
        const page = Array.isArray(j.data) ? j.data : [];
        found.push(...page);
        if (page.length < 200) break;
      }
      const items = classifyInbound(found, emails, cfg.from);
      const saved = await db.rpc('ops_mail_inbound', { p_messages: items, p_synced_until: new Date(until).toISOString() });
      if (saved.error) throw saved.error;
      bump('mail_inbox_checked'); bump('mail_events_recorded', saved.data ?? 0);
    } catch (e) {
      await db.rpc('ops_mail_inbound', { p_messages: [], p_synced_until: new Date().toISOString(), p_error: String(e.message ?? e).slice(0, 200) });
      bump('mail_inbox_errors');
    }
  }

  // 2. Approved drafts, within the daily limit (enforced by ops_mail_claim).
  const claim = await db.rpc('ops_mail_claim');
  if (claim.error) throw claim.error;
  for (const m of claim.data ?? []) {
    try {
      if (!(await hasMailServer(m.to_address, resolveMx))) {
        await db.rpc('ops_mail_sent', { p_id: m.id, p_ok: false, p_error: 'The address domain has no mail server.', p_bounced: true });
        bump('mail_no_mail_server'); continue;
      }
      const r = await fetcher(`${api}/messages`, { method: 'POST', headers,
        body: JSON.stringify({ fromAddress: cfg.from, toAddress: m.to_address, subject: m.subject, content: m.body, mailFormat: 'plaintext' }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`zoho_send_${r.status}`);
      const done = await db.rpc('ops_mail_sent', { p_id: m.id, p_ok: true, p_message_id: String(j.data?.messageId ?? '') });
      if (done.error) throw done.error;
      bump('mail_sent');
    } catch (e) {
      await db.rpc('ops_mail_sent', { p_id: m.id, p_ok: false, p_error: String(e.message ?? e).slice(0, 200) });
      bump('mail_send_errors');
    }
  }
}
