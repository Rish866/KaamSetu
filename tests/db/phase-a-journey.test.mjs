// Phase A journey (docs/KIRO_AUTOMATION_HANDOFF.md) with the REAL worker code against the real migrations:
// scheduled sourcing run → fresh permitted opening → CRM lead → English draft → founder approval → manual send →
// Zoho reply sync → follow-ups stop. Also: deduplication, a provider failure with retry, a stale (closed) opening,
// operations pause, opt-out, and that a connected mailbox never sends. Career feed and Zoho are fakes (no network).
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world } from './fixtures.mjs';
import { runEmployerSourcing, scanEmployerFeed } from '../../scripts/workers/sourcing.mjs';
import { runMail } from '../../scripts/workers/mail.mjs';

let api, admin, feedId;
const sets = new Set(['ops_sourcing_claim', 'ops_mail_claim']);
// supabase-js style rpc over the harness service role, so the worker modules run unchanged.
const serviceDb = { rpc: async (fn, args = {}) => {
  const keys = Object.keys(args);
  const params = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
  const call = `public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}${args[k] !== null && typeof args[k] === 'object' ? '::jsonb' : ''}`).join(', ')})`;
  try {
    const { rows } = await api.asService((s) => s(sets.has(fn) ? `select * from ${call}` : `select ${call} as r`, params));
    return { data: sets.has(fn) ? rows : rows[0]?.r ?? null, error: null };
  } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
} };
const counts = () => { const c = {}; return [c, (k, n = 1) => { c[k] = (c[k] ?? 0) + n; }]; };
const ops = (p) => api.as(admin, async (s) => (await s('select public.ops_action($1::jsonb) r', [JSON.stringify(p)])).rows[0].r);
const sourcing = (p) => api.as(admin, async (s) => (await s('select public.ops_sourcing_action($1::jsonb) r', [JSON.stringify(p)])).rows[0].r);
const sourcingState = async () => (await api.as(admin, (s) => s('select public.ops_sourcing_state() r'))).rows[0].r;
const lead = async (email) => (await api.q('select * from private.ops_leads where email = $1', [email])).rows[0];
const today = async () => (await api.q('select private.ops_today()::text d')).rows[0].d;
const due = () => api.q('update private.ops_sourcing_feeds set next_scan = now() where id = $1', [feedId]);

// A public Greenhouse board as the provider documents it (boards-api.greenhouse.io/v1/boards/{slug}/jobs).
let board = [];
let boardDown = false;
const greenhouse = async (url) => {
  assert.equal(url, 'https://boards-api.greenhouse.io/v1/boards/qa-board/jobs');
  if (boardDown) return new Response('busy', { status: 503 });
  return Response.json({ jobs: board, meta: { total: board.length } });
};
const scan = (source) => scanEmployerFeed(source, greenhouse);

before(async () => {
  ({ api, admin } = await world());
  await api.q('update private.ops_sourcing_feeds set active = false');
  await sourcing({ action: 'add-feed', provider: 'greenhouse', slug: 'qa-board', company: 'QA Board Co', careers_url: 'https://qa-board.example/careers' });
  feedId = (await api.q(`select id from private.ops_sourcing_feeds where slug = 'qa-board'`)).rows[0].id;
});

test('a scheduled run imports a fresh regional opening once; the founder turns it into a CRM lead and an English draft', async () => {
  const posted = `${await today()}T04:00:00Z`;
  board = [
    { id: 101, title: 'Warehouse Supervisor', first_published: posted, location: { name: 'Taloja, Navi Mumbai' } },
    { id: 102, title: 'Data Engineer', first_published: posted, location: { name: 'Bengaluru' } },
  ];
  const [c, bump] = counts();
  await runEmployerSourcing(serviceDb, bump, scan);
  assert.deepEqual(c, { sourcing_feeds_due: 1, sourcing_feeds_scanned: 1, sourcing_openings_seen: 1, sourcing_openings_dated_30d: 1, sourcing_industry_logistics_warehouse: 1 });
  const [c2, bump2] = counts();
  await runEmployerSourcing(serviceDb, bump2, scan);
  assert.deepEqual(c2, { sourcing_feeds_due: 0 }, 'the next run within 24 hours scans nothing');

  const s = await sourcingState();
  const feed = s.feeds.find((f) => f.slug === 'qa-board');
  assert.ok(feed.last_success); assert.equal(feed.last_error, null);
  const opening = s.openings.find((o) => o.external_id === '101');
  assert.equal(opening.title, 'Warehouse Supervisor'); assert.equal(opening.recently_checked, true);
  assert.ok(!s.openings.some((o) => o.external_id === '102'), 'outside Mumbai/Navi Mumbai/Thane/Pune is ignored');

  const draftId = await sourcing({ action: 'prepare', id: opening.id, email: 'careers@qa-board.example', contact_source: 'https://qa-board.example/contact' });
  assert.equal(await sourcing({ action: 'prepare', id: opening.id, email: 'careers@qa-board.example', contact_source: 'https://qa-board.example/contact' }), draftId, 'no duplicate draft');
  const t = (await api.q('select * from private.ops_tasks where id = $1', [draftId])).rows[0];
  assert.equal(t.state, 'review');
  assert.equal(t.result.subject, 'Recruitment support for Warehouse Supervisor in Taloja, Navi Mumbai');
  assert.match(t.result.text, /^Hi QA Board Co team,/); assert.match(t.result.text, /If you prefer no further messages/);
  assert.equal((await lead('careers@qa-board.example')).status, 'new');
  assert.equal((await sourcingState()).openings.find((o) => o.id === opening.id).draft_state, 'review');
});

test('a connected mailbox never sends; the founder sends by hand and the reply sync stops follow-ups', async () => {
  await api.as(admin, (s) => s("select public.ops_mail_connect('1000.CLIENTID12345','client-secret-123','1000.refresh-token-abc','123456789','owner@getkaamsetu.in','in')"));
  const draftId = (await api.q(`select draft_id from private.ops_sourcing_openings where external_id = '101'`)).rows[0].draft_id;
  await ops({ action: 'review', id: draftId, state: 'approved' });

  const zoho = []; let inbox = [];
  const fakeZoho = async (url, init = {}) => {
    zoho.push(`${init.method ?? 'GET'} ${String(url).replace(/\?.*/, '')}`);
    if (String(url).endsWith('/oauth/v2/token')) return Response.json({ access_token: 'at' });
    if (String(url).includes('/messages/search')) return Response.json({ data: inbox });
    return new Response('{}', { status: 404 });
  };
  const [c, bump] = counts();
  await runMail(serviceDb, bump, { env: {}, fetcher: fakeZoho });
  assert.deepEqual(c, { mail_connected: 1, mail_watching: 0, mail_inbox_checked: 1, mail_sending_disabled: 1 });
  assert.ok(!zoho.some((z) => z.startsWith('POST https://mail.')), 'no send request to Zoho');
  assert.equal((await api.q('select state from private.ops_tasks where id = $1', [draftId])).rows[0].state, 'approved', 'still waiting for a manual send');
  assert.ok((await api.as(admin, (s) => s('select public.ops_mail_state() s'))).rows[0].s.last_sync, 'connection check is visible in Admin');

  await ops({ action: 'mark-sent', id: draftId });
  const l = await lead('careers@qa-board.example');
  assert.equal(l.status, 'contacted'); assert.ok(l.next_followup);
  await api.q(`update private.ops_leads set next_followup = private.ops_today() where email = 'careers@qa-board.example'`);
  await api.asService((s) => s('select public.ops_tick()'));
  const followUp = (await api.q(`select id, state from private.ops_tasks where kind = 'outreach' and payload->>'email' = 'careers@qa-board.example' and payload ? 'follow'`)).rows;
  assert.deepEqual(followUp.map((f) => f.state), ['review']);

  inbox = [{ messageId: 'zm-1', fromAddress: 'Careers@qa-board.example', subject: 'Re: Recruitment support', summary: 'Yes, we still need 3 supervisors. Call me.' }];
  const [c2, bump2] = counts();
  await runMail(serviceDb, bump2, { env: {}, fetcher: fakeZoho });
  assert.deepEqual(c2, { mail_connected: 1, mail_watching: 1, mail_inbox_checked: 1, mail_events_recorded: 1, mail_sending_disabled: 1 });
  await runMail(serviceDb, () => {}, { env: {}, fetcher: fakeZoho }); // same message again
  assert.equal((await api.q(`select count(*)::int n from private.ops_lead_events where email = 'careers@qa-board.example' and kind = 'reply'`)).rows[0].n, 1, 'reply recorded once');
  const after = await lead('careers@qa-board.example');
  assert.equal(after.status, 'replied'); assert.equal(after.next_followup, null);
  assert.equal((await api.q('select state from private.ops_tasks where id = $1', [followUp[0].id])).rows[0].state, 'withheld', 'pending follow-up dropped');
  assert.ok(!zoho.some((z) => z.startsWith('POST https://mail.')));
});

test('provider failure keeps earlier results and retries in 2 hours; a closed opening withholds its draft; pause stops scans', async () => {
  // A second opening with a draft, so closing it can be observed.
  board = [...board, { id: 103, title: 'Inventory Executive', first_published: `${await today()}T05:00:00Z`, location: { name: 'Thane' } }];
  await due();
  await runEmployerSourcing(serviceDb, () => {}, scan);
  const o103 = (await sourcingState()).openings.find((o) => o.external_id === '103');
  const d103 = await sourcing({ action: 'prepare', id: o103.id, email: 'hr@qa-board.example', contact_source: 'https://qa-board.example/contact' });

  boardDown = true; await due();
  const [c, bump] = counts();
  await runEmployerSourcing(serviceDb, bump, scan);
  assert.deepEqual(c, { sourcing_feeds_due: 1, sourcing_feed_retries: 1 });
  const f = (await api.q(`select next_scan > now() + interval '110 minutes' and next_scan < now() + interval '130 minutes' ok, last_error from private.ops_sourcing_feeds where id = $1`, [feedId])).rows[0];
  assert.ok(f.ok); assert.ok(f.last_error);
  assert.equal((await sourcingState()).openings.filter((o) => !o.closed_at).length, 2, 'a failed scan closes nothing');

  boardDown = false; board = board.filter((j) => j.id !== 103); await due();
  await runEmployerSourcing(serviceDb, () => {}, scan);
  const s = await sourcingState();
  assert.ok(s.openings.find((o) => o.external_id === '103').closed_at, 'gone from the board: closed');
  assert.equal((await api.q('select state from private.ops_tasks where id = $1', [d103])).rows[0].state, 'withheld');
  assert.match(await failure(sourcing({ action: 'prepare', id: o103.id, email: 'hr2@qa-board.example', contact_source: 'https://qa-board.example/contact' })) ?? '', /fresh, active source check/);

  await ops({ action: 'pause', mode: 'pause' }); await due();
  const [cp, bumpP] = counts();
  await runEmployerSourcing(serviceDb, bumpP, scan);
  assert.deepEqual(cp, { sourcing_feeds_due: 0 }, 'paused: nothing scanned');
  await ops({ action: 'pause', mode: 'resume' });
});

test('an opted-out employer contact cannot get a new draft from a fresh opening', async () => {
  board = [...board, { id: 104, title: 'Dispatch Lead', first_published: `${await today()}T06:00:00Z`, location: { name: 'Pune' } }];
  await due();
  await runEmployerSourcing(serviceDb, () => {}, scan);
  await ops({ action: 'lead-status', email: 'hr@qa-board.example', status: 'opted-out' });
  const o104 = (await sourcingState()).openings.find((o) => o.external_id === '104');
  assert.match(await failure(sourcing({ action: 'prepare', id: o104.id, email: 'hr@qa-board.example', contact_source: 'https://qa-board.example/contact' })) ?? '', /opted out/);
});
