// Employer communications (migration 202612100001): CRM history, approved-only sending with a daily limit,
// follow-up scheduling, and replies / bounces / opt-outs stopping every sequence.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate } from './fixtures.mjs';

let api, admin;
const act = (body, who = admin) => api.as(who, async (s) => (await s('select public.ops_action($1::jsonb) r', [JSON.stringify(body)])).rows[0].r);
const svc = async (sql, p) => (await api.asService((s) => s(sql, p))).rows;
const tick = () => svc('select public.ops_tick()');
const history = async (email) => (await api.as(admin, (s) => s('select public.ops_lead_history($1) h', [email]))).rows[0].h;
const lead = async (email) => (await api.q('select * from private.ops_leads where email = $1', [email])).rows[0];
const task = async (id) => (await api.q('select * from private.ops_tasks where id = $1', [id])).rows[0];
const settings = (o = {}) => act({ action: 'mail-settings', sending_enabled: true, auto_followups: false, daily_limit: 20, followup_days: 4, max_followups: 2, ...o });
const claim = () => svc('select * from public.ops_mail_claim()');
const sent = (id, ok = true, extra = {}) => svc('select public.ops_mail_sent($1, $2, $3, $4, $5)', [id, ok, extra.mid ?? `zoho-${id}`, extra.error ?? null, extra.bounced ?? false]);

async function approvedIntro(email, company = 'Comms Co') {
  await act({ action: 'lead', email, company, role: 'Warehouse Associate', location: 'Taloja, Navi Mumbai', source: 'https://comms.example/careers', observed: '2026-12-08' });
  const id = await act({ action: 'outreach', email });
  await tick();
  await act({ action: 'review', id, state: 'approved' });
  return id;
}

before(async () => { ({ api, admin } = await world()); });

test('settings and history are admin-only; mail functions are service-only; sending starts switched off', async () => {
  const cand = await makeCandidate(api, 'Comms Outsider');
  assert.ok(await failure(api.as(cand, (s) => s('select public.ops_mail_state()'))));
  assert.ok(await failure(api.as(cand, (s) => s("select public.ops_lead_history('x@y.in')"))));
  assert.ok(await failure(act({ action: 'mail-settings', sending_enabled: true, auto_followups: false, daily_limit: 5, followup_days: 4, max_followups: 1 }, cand)));
  for (const fn of ['ops_mail_claim()', "ops_mail_sent('x', true)", "ops_mail_inbound('[]', now())", 'ops_mail_watchlist()'])
    assert.ok(await failure(api.as(admin, (s) => s(`select public.${fn}`))), fn);
  const st = (await api.as(admin, (s) => s('select public.ops_mail_state() s'))).rows[0].s;
  assert.equal(st.sending_enabled, false); assert.equal(st.daily_limit, 20);
  await approvedIntro('hr@off.example');
  assert.deepEqual(await claim(), [], 'nothing is sent while sending is off');
  assert.match(await failure(settings({ daily_limit: 500 })) ?? '', /Daily limit/);
});

test('only approved drafts are sent, within the daily limit; a send schedules the follow-up and is in the history', async () => {
  await settings({ daily_limit: 2 });
  const a = await approvedIntro('hr@alpha.example', 'Alpha');
  const b = await approvedIntro('hr@beta.example', 'Beta');
  const c = await approvedIntro('hr@gamma.example', 'Gamma');
  await act({ action: 'lead', email: 'hr@draft-only.example', company: 'Draft Only', role: 'Picker', location: 'Airoli', source: 'https://d.example/jobs', observed: '2026-12-08' });
  const unapproved = await act({ action: 'outreach', email: 'hr@draft-only.example' }); await tick();

  const off = await api.q(`select count(*)::int n from private.ops_lead_events where kind = 'sent'`);
  const batch = await claim();
  const ids = batch.map((r) => r.id);
  assert.ok(!ids.includes(unapproved), 'review drafts are never sent');
  assert.equal(batch.length, Math.max(0, 2 - off.rows[0].n));
  const first = batch.find((r) => r.id === a) ?? batch[0];
  assert.match(first.subject, /^Free KaamSetu listing for /); assert.match(first.body, /If you prefer no further messages/);
  for (const r of batch) await sent(r.id);
  assert.deepEqual(await claim(), [], 'daily limit reached');
  const l = await lead(first.to_address);
  assert.equal(l.status, 'contacted'); assert.ok(l.next_followup, 'follow-up scheduled');
  assert.equal((await task(first.id)).state, 'sent');
  const kinds = (await history(first.to_address)).map((e) => e.kind);
  for (const k of ['created', 'drafted', 'approved', 'sent', 'status']) assert.ok(kinds.includes(k), k);
  assert.ok([b, c].length);
});

test('follow-ups: drafted when due, approval needed unless automatic, and they stop at the limit', async () => {
  await api.q(`delete from private.ops_lead_events where kind = 'sent'`); // fresh day budget for this test
  await settings({ daily_limit: 20, max_followups: 1, auto_followups: true });
  const intro = await approvedIntro('hr@follow.example', 'Follow');
  for (const r of await claim()) await sent(r.id);
  assert.equal((await task(intro)).state, 'sent');
  await api.q(`update private.ops_leads set next_followup = private.ops_today() where email = 'hr@follow.example'`);
  await tick();
  const fu = (await api.q(`select * from private.ops_tasks where kind = 'outreach' and payload->>'email' = 'hr@follow.example' and payload ? 'follow'`)).rows;
  assert.equal(fu.length, 1); assert.equal(fu[0].state, 'approved', 'automatic follow-ups skip review');
  const batch = await claim(); assert.ok(batch.some((r) => r.id === fu[0].id));
  for (const r of batch) await sent(r.id);
  const l = await lead('hr@follow.example');
  assert.equal(l.status, 'contacted'); assert.equal(l.next_followup, null, 'max_followups reached: no more');
  await settings({ auto_followups: false });
});

test('a reply, bounce or opt-out stops the sequence and blocks the right things; duplicates are ignored', async () => {
  await settings({ daily_limit: 20, max_followups: 2 });
  for (const e of ['hr@reply.example', 'hr@bounce.example', 'hr@stop.example']) await approvedIntro(e, e);
  for (const r of await claim()) await sent(r.id);
  for (const e of ['hr@reply.example', 'hr@bounce.example', 'hr@stop.example'])
    await api.q('update private.ops_leads set next_followup = private.ops_today() where email = $1', [e]);
  await tick(); // follow-up drafts now waiting for review

  const watch = (await svc('select public.ops_mail_watchlist() w'))[0].w;
  assert.ok(watch.emails.includes('hr@reply.example')); assert.ok(!watch.emails.includes('hr@off.example'), 'only contacts we emailed');

  const msgs = [
    { message_id: 'm1', from: 'HR@reply.example', subject: 'Re: Free KaamSetu listing', summary: 'Yes, please call me', kind: 'reply' },
    { message_id: 'm2', from: 'mailer-daemon@zoho.in', subject: 'Undelivered', summary: 'hr@bounce.example failed', kind: 'bounce', bounced_to: 'hr@bounce.example' },
    { message_id: 'm3', from: 'hr@stop.example', subject: 'Re: listing', summary: 'Please remove me', kind: 'opt-out' },
    { message_id: 'm4', from: 'stranger@unknown.example', subject: 'Hello', summary: 'spam', kind: 'reply' },
  ];
  const n = (await svc('select public.ops_mail_inbound($1::jsonb, now()) n', [JSON.stringify(msgs)]))[0].n;
  assert.equal(n, 3, 'unknown senders are not stored');
  assert.equal((await svc('select public.ops_mail_inbound($1::jsonb, now()) n', [JSON.stringify(msgs)]))[0].n, 0, 'idempotent');
  assert.equal((await api.q(`select count(*)::int n from private.ops_lead_events where email = 'stranger@unknown.example'`)).rows[0].n, 0);

  const [r, b, s] = [await lead('hr@reply.example'), await lead('hr@bounce.example'), await lead('hr@stop.example')];
  assert.deepEqual([r.status, b.status, s.status], ['replied', 'bounced', 'opted-out']);
  assert.ok([r, b, s].every((x) => x.next_followup === null));
  const pending = (await api.q(`select payload->>'email' e, state from private.ops_tasks where kind = 'outreach' and payload ? 'follow'
                                 and payload->>'email' in ('hr@reply.example', 'hr@bounce.example', 'hr@stop.example')`)).rows;
  assert.ok(pending.length >= 3 && pending.every((x) => x.state === 'withheld'), JSON.stringify(pending));
  assert.match(await failure(act({ action: 'outreach', email: 'hr@bounce.example' })) ?? '', /bounced or opted out/);
  assert.match(await failure(act({ action: 'outreach', email: 'hr@stop.example' })) ?? '', /bounced or opted out/);
  assert.ok((await history('hr@reply.example')).some((e) => e.kind === 'reply' && /Yes, please call me/.test(e.detail)));
  assert.ok((await api.as(admin, (s) => s('select public.ops_mail_state() s'))).rows[0].s.last_sync);
});

test('manual path: mark an approved draft as sent by hand, log a reply, add a note; failed sends retry', async () => {
  await settings({ sending_enabled: false });
  const id = await approvedIntro('hr@manual.example', 'Manual');
  await act({ action: 'mark-sent', id });
  assert.equal((await task(id)).state, 'sent');
  assert.match(await failure(act({ action: 'mark-sent', id })) ?? '', /Only an approved draft/);
  await act({ action: 'note', email: 'hr@manual.example', note: 'Called the HR desk; send JD on Monday' });
  await act({ action: 'log-reply', email: 'hr@manual.example', summary: 'Interested, 5 openings' });
  const h = await history('hr@manual.example');
  assert.ok(h.some((e) => e.kind === 'note')); assert.ok(h.some((e) => e.kind === 'reply'));
  assert.equal((await lead('hr@manual.example')).status, 'replied');

  await settings({ sending_enabled: true });
  const retry = await approvedIntro('hr@retry.example', 'Retry');
  await api.q(`delete from private.ops_lead_events where kind = 'sent'`);
  let batch = await claim(); assert.ok(batch.some((r) => r.id === retry));
  await sent(retry, false, { error: 'Zoho 500' });
  assert.equal((await task(retry)).state, 'approved', 'back in the queue');
  batch = await claim(); await sent(retry, false, { error: 'No MX record for retry.example', bounced: true });
  assert.equal((await task(retry)).state, 'withheld'); assert.equal((await lead('hr@retry.example')).status, 'bounced');
});
