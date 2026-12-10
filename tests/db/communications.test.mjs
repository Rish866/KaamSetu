// Employer communications (202612100001, reply-only since 202612130001): CRM history, approved drafts sent by the
// founder and recorded with Mark as sent, follow-up scheduling, and replies / bounces / opt-outs stopping every sequence.
// Automated Zoho sending cannot be switched on.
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
const settings = (o = {}) => act({ action: 'mail-settings', sending_enabled: false, auto_followups: false, daily_limit: 20, followup_days: 4, max_followups: 2, ...o });
const claim = () => svc('select * from public.ops_mail_claim()');
const markSent = (id) => act({ action: 'mark-sent', id });

async function approvedIntro(email, company = 'Comms Co') {
  await act({ action: 'lead', email, company, role: 'Warehouse Associate', location: 'Taloja, Navi Mumbai', source: 'https://comms.example/careers', observed: '2026-12-08' });
  const id = await act({ action: 'outreach', email });
  await tick();
  await act({ action: 'review', id, state: 'approved' });
  return id;
}

before(async () => { ({ api, admin } = await world()); });

test('settings and history are admin-only; mail functions are service-only', async () => {
  const cand = await makeCandidate(api, 'Comms Outsider');
  assert.ok(await failure(api.as(cand, (s) => s('select public.ops_mail_state()'))));
  assert.ok(await failure(api.as(cand, (s) => s("select public.ops_lead_history('x@y.in')"))));
  assert.ok(await failure(act({ action: 'mail-settings', sending_enabled: false, auto_followups: false, daily_limit: 5, followup_days: 4, max_followups: 1 }, cand)));
  for (const fn of ['ops_mail_claim()', "ops_mail_sent('x', true)", "ops_mail_inbound('[]', now())", 'ops_mail_watchlist()'])
    assert.ok(await failure(api.as(admin, (s) => s(`select public.${fn}`))), fn);
  const st = (await api.as(admin, (s) => s('select public.ops_mail_state() s'))).rows[0].s;
  assert.deepEqual([st.sending_enabled, st.auto_followups, st.automated_sending, st.mode], [false, false, false, 'reply-tracking']);
  assert.match(await failure(settings({ daily_limit: 500 })) ?? '', /Daily limit/);
});

test('automated sending cannot be switched on, even after connecting a mailbox; no worker can claim or send', async () => {
  const id = await approvedIntro('hr@off.example');
  await api.as(admin, (s) => s("select public.ops_mail_connect('1000.CLIENTID12345','client-secret-123','1000.refresh-token-abc','123456789','owner@getkaamsetu.in','in')"));
  assert.match(await failure(settings({ sending_enabled: true })) ?? '', /Automated sending through Zoho Mail is turned off/);
  assert.match(await failure(settings({ auto_followups: true })) ?? '', /turned off/);
  assert.ok(await failure(api.q('update private.ops_mail_settings set sending_enabled = true where id = 1')), 'blocked even for direct SQL');
  assert.deepEqual(await claim(), [], 'the claim returns nothing');
  assert.match(await failure(svc("select public.ops_mail_sent($1, true, 'm', null, false)", [id])) ?? '', /Automated sending is disabled/);
  assert.equal((await task(id)).state, 'approved', 'the draft waits for a manual send');
  assert.equal((await api.as(admin, (s) => s('select public.ops_mail_state() s'))).rows[0].s.sending_enabled, false);
  await api.as(admin, (s) => s('select public.ops_mail_disconnect()'));
});

test('a manual send is recorded, schedules the follow-up and puts the contact on the reply watch list', async () => {
  const a = await approvedIntro('hr@alpha.example', 'Alpha');
  const r = (await task(a)).result;
  assert.match(r.subject, /^Free KaamSetu listing for /); assert.match(r.text, /If you prefer no further messages/);
  await markSent(a);
  assert.match(await failure(markSent(a)) ?? '', /Only an approved draft/, 'no double send record');
  const l = await lead('hr@alpha.example');
  assert.equal(l.status, 'contacted'); assert.ok(l.next_followup, 'follow-up scheduled');
  assert.equal((await task(a)).state, 'sent');
  const kinds = (await history('hr@alpha.example')).map((e) => e.kind);
  for (const k of ['created', 'drafted', 'approved', 'sent', 'status']) assert.ok(kinds.includes(k), k);
  const watch = (await svc('select public.ops_mail_watchlist() w'))[0].w;
  assert.ok(watch.emails.includes('hr@alpha.example')); assert.ok(!watch.emails.includes('hr@off.example'), 'only contacts we emailed');
});

test('follow-ups are drafted when due, always wait for review, and stop at the limit', async () => {
  await settings({ max_followups: 1 });
  const intro = await approvedIntro('hr@follow.example', 'Follow');
  await markSent(intro);
  await api.q(`update private.ops_leads set next_followup = private.ops_today() where email = 'hr@follow.example'`);
  await tick();
  const fu = (await api.q(`select * from private.ops_tasks where kind = 'outreach' and payload->>'email' = 'hr@follow.example' and payload ? 'follow'`)).rows;
  assert.equal(fu.length, 1); assert.equal(fu[0].state, 'review', 'follow-ups need approval');
  await tick();
  assert.equal((await api.q(`select count(*)::int n from private.ops_tasks where kind = 'outreach' and payload->>'email' = 'hr@follow.example' and payload ? 'follow'`)).rows[0].n, 1, 'no duplicate follow-up');
  await act({ action: 'review', id: fu[0].id, state: 'approved' });
  await markSent(fu[0].id);
  const l = await lead('hr@follow.example');
  assert.equal(l.status, 'contacted'); assert.equal(l.next_followup, null, 'max_followups reached: no more');
  await settings({ max_followups: 2 });
});

test('a reply, bounce or opt-out stops the sequence and blocks the right things; duplicates are ignored', async () => {
  for (const e of ['hr@reply.example', 'hr@bounce.example', 'hr@stop.example']) await markSent(await approvedIntro(e, e));
  for (const e of ['hr@reply.example', 'hr@bounce.example', 'hr@stop.example'])
    await api.q('update private.ops_leads set next_followup = private.ops_today() where email = $1', [e]);
  await tick(); // follow-up drafts now waiting for review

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
  await tick();
  assert.equal((await api.q(`select count(*)::int n from private.ops_tasks where kind = 'outreach' and payload ? 'follow' and state <> 'withheld'
                               and payload->>'email' in ('hr@reply.example', 'hr@bounce.example', 'hr@stop.example')`)).rows[0].n, 0, 'no new follow-ups after the tick');
  assert.match(await failure(act({ action: 'outreach', email: 'hr@bounce.example' })) ?? '', /bounced or opted out/);
  assert.match(await failure(act({ action: 'outreach', email: 'hr@stop.example' })) ?? '', /bounced or opted out/);
  assert.ok((await history('hr@reply.example')).some((e) => e.kind === 'reply' && /Yes, please call me/.test(e.detail)));
  const st = (await api.as(admin, (q) => q('select public.ops_mail_state() s'))).rows[0].s;
  assert.ok(st.last_sync); assert.equal(st.watching >= 1, true);
  const w = (await svc('select public.ops_mail_watchlist() w'))[0].w;
  assert.ok(!w.emails.includes('hr@bounce.example') && !w.emails.includes('hr@stop.example'), 'bounced and opted-out contacts are not watched');
});

test('manual path: log a reply and a note; an opt-out from the dashboard also blocks outreach', async () => {
  const id = await approvedIntro('hr@manual.example', 'Manual');
  await markSent(id);
  await act({ action: 'note', email: 'hr@manual.example', note: 'Called the HR desk; send JD on Monday' });
  await act({ action: 'log-reply', email: 'hr@manual.example', summary: 'Interested, 5 openings' });
  const h = await history('hr@manual.example');
  assert.ok(h.some((e) => e.kind === 'note')); assert.ok(h.some((e) => e.kind === 'reply'));
  assert.equal((await lead('hr@manual.example')).status, 'replied');
  const o = await approvedIntro('hr@manual-stop.example', 'Manual Stop');
  await markSent(o);
  await act({ action: 'log-reply', email: 'hr@manual-stop.example', kind: 'opt-out', summary: 'Asked us to stop' });
  assert.equal((await lead('hr@manual-stop.example')).status, 'opted-out');
  assert.match(await failure(act({ action: 'outreach', email: 'hr@manual-stop.example' })) ?? '', /bounced or opted out/);
});
