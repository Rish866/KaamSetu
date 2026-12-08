// Zoho mail worker with a fake Zoho API and a fake database (no network, no real mailbox).
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyInbound, hasMailServer, runMail, zohoConfig } from '../../scripts/workers/mail.mjs';

const env = { ZOHO_CLIENT_ID: 'id', ZOHO_CLIENT_SECRET: 'secret', ZOHO_REFRESH_TOKEN: 'rt', ZOHO_ACCOUNT_ID: '123', ZOHO_FROM: 'rishabh@getkaamsetu.in' };

test('configuration is required, and partial configuration counts as none', () => {
  assert.equal(zohoConfig({}), null); assert.equal(zohoConfig({ ...env, ZOHO_FROM: '' }), null);
  assert.equal(zohoConfig(env).dc, 'in');
});

test('classification keeps only known contacts and bounce notices about them; detects opt-outs', () => {
  const watch = ['hr@a.example', 'hr@b.example', 'hr@c.example'];
  const out = classifyInbound([
    { messageId: '1', fromAddress: 'HR@a.example', subject: 'Re: listing', summary: 'Sounds good, call me' },
    { messageId: '2', fromAddress: 'hr@b.example', subject: 'Re: listing', summary: 'Please remove me from your list' },
    { messageId: '3', fromAddress: 'MAILER-DAEMON@mx.zoho.in', subject: 'Undelivered Mail', summary: 'Delivery to hr@c.example failed' },
    { messageId: '4', fromAddress: 'someone@else.example', subject: 'Hi', summary: 'Private' },
    { messageId: '5', fromAddress: 'rishabh@getkaamsetu.in', subject: 'sent copy', summary: '' },
    { messageId: '6', fromAddress: 'postmaster@x.example', subject: 'Undelivered', summary: 'unrelated@x.example failed' },
  ], watch, 'rishabh@getkaamsetu.in');
  assert.deepEqual(out.map((m) => [m.message_id, m.kind, m.bounced_to ?? m.from]),
    [['1', 'reply', 'hr@a.example'], ['2', 'opt-out', 'hr@b.example'], ['3', 'bounce', 'hr@c.example']]);
});

test('MX check: missing domain or record means undeliverable; other DNS errors are retried', async () => {
  const err = (code) => async () => { const e = new Error(code); e.code = code; throw e; };
  assert.equal(await hasMailServer('a@b.example', async () => [{ exchange: 'mx' }]), true);
  assert.equal(await hasMailServer('a@b.example', err('ENOTFOUND')), false);
  assert.equal(await hasMailServer('a@b.example', err('ENODATA')), false);
  await assert.rejects(hasMailServer('a@b.example', err('ETIMEOUT')));
});

function fakeDb(claims, saved = null) {
  const calls = [];
  return { calls, rpc: async (fn, args) => {
    calls.push([fn, args]);
    if (fn === 'ops_mail_watchlist') return { data: { since: '2026-12-08T00:00:00Z', emails: ['hr@a.example'] }, error: null };
    if (fn === 'ops_mail_claim') return { data: claims, error: null };
    if (fn === 'ops_mail_inbound') return { data: args.p_messages?.length ?? 0, error: null };
    if (fn === 'ops_mail_credentials') return { data: saved ?? null, error: null };
    return { data: null, error: null };
  } };
}

test('a run syncs the inbox first, then sends approved drafts; no-MX addresses are not sent', async () => {
  const requests = [];
  const fetcher = async (url, init = {}) => {
    requests.push([String(url).replace(/\?.*/, ''), init.method ?? 'GET', init.body ? String(init.body) : '']);
    if (String(url).includes('/oauth/v2/token')) return new Response(JSON.stringify({ access_token: 'at' }), { status: 200 });
    if (String(url).includes('/messages/search')) return new Response(JSON.stringify({ data: [{ messageId: '9', fromAddress: 'hr@a.example', subject: 'Re', summary: 'Yes' }] }), { status: 200 });
    if (String(url).endsWith('/messages')) return new Response(JSON.stringify({ data: { messageId: 'z1' } }), { status: 200 });
    return new Response('{}', { status: 404 });
  };
  const db = fakeDb([{ id: 't1', to_address: 'hr@b.example', subject: 'Free KaamSetu listing', body: 'Hi' }, { id: 't2', to_address: 'hr@nomx.example', subject: 's', body: 'b' }]);
  const counts = {}; const bump = (k, n = 1) => { counts[k] = (counts[k] ?? 0) + n; };
  const resolveMx = async (d) => { if (d === 'nomx.example') { const e = new Error('x'); e.code = 'ENODATA'; throw e; } return [{ exchange: 'mx' }]; };
  await runMail(db, bump, { env, fetcher, resolveMx });
  assert.deepEqual(db.calls.map((c) => c[0]), ['ops_mail_credentials', 'ops_mail_watchlist', 'ops_mail_inbound', 'ops_mail_claim', 'ops_mail_sent', 'ops_mail_sent']);
  assert.equal(db.calls[2][1].p_messages[0].kind, 'reply');
  assert.deepEqual(db.calls[4][1], { p_id: 't1', p_ok: true, p_message_id: 'z1' });
  assert.equal(db.calls[5][1].p_bounced, true);
  const send = requests.find((r) => r[0].endsWith('/api/accounts/123/messages'));
  assert.equal(send[1], 'POST'); assert.deepEqual(JSON.parse(send[2]), { fromAddress: env.ZOHO_FROM, toAddress: 'hr@b.example', subject: 'Free KaamSetu listing', content: 'Hi', mailFormat: 'plaintext' });
  assert.ok(requests.every((r) => r[0].startsWith('https://accounts.zoho.in/') || r[0].startsWith('https://mail.zoho.in/')));
  assert.deepEqual(counts, { mail_inbox_checked: 1, mail_events_recorded: 1, mail_sent: 1, mail_no_mail_server: 1 });
});

test('without configuration nothing is called; a Zoho sign-in failure is recorded and raised', async () => {
  const db = fakeDb([]); const counts = {};
  await runMail(db, (k) => { counts[k] = 1; }, { env: {}, fetcher: async () => { throw new Error('no network expected'); } });
  assert.deepEqual(db.calls.map((c) => c[0]), ['ops_mail_credentials']); assert.deepEqual(counts, { mail_not_configured: 1 });
  const db2 = fakeDb([]);
  await assert.rejects(runMail(db2, () => {}, { env, fetcher: async () => new Response(JSON.stringify({ error: 'invalid_code' }), { status: 400 }) }), /zoho_token_failed/);
  assert.match(db2.calls.find((c) => c[0] === 'ops_mail_inbound')[1].p_error, /Zoho sign-in failed \(invalid_code\)/);
});

test('the connection saved in Admin is used before GitHub secrets', async () => {
  const urls = [];
  const db = fakeDb([{ id: 't1', to_address: 'hr@b.example', subject: 's', body: 'b' }],
    { clientId: 'cid', clientSecret: 'cs', refreshToken: 'saved-rt', accountId: '999', from: 'owner@getkaamsetu.in', dc: 'in' });
  await runMail(db, () => {}, { env, resolveMx: async () => [{ exchange: 'mx' }], fetcher: async (url, init = {}) => {
    urls.push([String(url).replace(/\?.*/, ''), init.body ? String(init.body) : '']);
    if (String(url).includes('/oauth/v2/token')) return new Response(JSON.stringify({ access_token: 'at' }), { status: 200 });
    if (String(url).includes('/messages/search')) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    return new Response(JSON.stringify({ data: { messageId: 'z' } }), { status: 200 });
  } });
  assert.match(urls[0][1], /refresh_token=saved-rt/);
  const send = urls.find((u) => u[0].endsWith('/api/accounts/999/messages'));
  assert.equal(JSON.parse(send[1]).fromAddress, 'owner@getkaamsetu.in');
});
