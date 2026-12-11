// End-to-end staging rehearsal (synthetic records and accounts only) with the REAL sourcing and mail worker modules:
// public vacancy import → draft approval → manual Zoho send + Mark as sent → reply synced into the CRM, follow-up
// stopped → employer permission → candidate consent → interview, offer, verified joining, day 30 → one invoice draft.
// At every step Needs action must route the item to the right owner, section and record, and clear it once resolved.
// Also: retries, deduplication, pause/resume, and in-app reminders creating no email outbox rows.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world } from './fixtures.mjs';
import { runEmployerSourcing, scanEmployerFeed } from '../../scripts/workers/sourcing.mjs';
import { runMail } from '../../scripts/workers/mail.mjs';

let api, admin;
const sets = new Set(['ops_sourcing_claim', 'ops_mail_claim']);
const serviceDb = { rpc: async (fn, args = {}) => {
  const keys = Object.keys(args);
  const params = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
  const call = `public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}${args[k] !== null && typeof args[k] === 'object' ? '::jsonb' : ''}`).join(', ')})`;
  try {
    const { rows } = await api.asService((s) => s(sets.has(fn) ? `select * from ${call}` : `select ${call} as r`, params));
    return { data: sets.has(fn) ? rows : rows[0]?.r ?? null, error: null };
  } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
} };
const ACT = (fn) => (p, who = admin) => api.as(who, async (s) => (await s(`select public.${fn}($1::jsonb) r`, [JSON.stringify(p)])).rows[0].r);
const ops = ACT('ops_action'), sourcing = ACT('ops_sourcing_action'), listing = ACT('ops_listing_action'), placement = ACT('ops_placement_action'), closing = ACT('ops_closing_action');
const queue = async () => (await api.as(admin, (s) => s('select public.ops_needs_action() r'))).rows[0].r.items;
const item = async (key) => (await queue()).find((i) => i.key === key);
const gone = async (key) => !(await queue()).some((i) => i.key === key);
const routine = async () => (await api.asService((s) => s('select public.ops_routine_run() r'))).rows[0].r;
const outbox = async () => (await api.q('select count(*)::int n from private.email_outbox')).rows[0].n;
const one = async (who, sql, p = []) => (await api.as(who, (s) => s(sql, p))).rows[0];
const days = async (n) => (await api.q('select (private.ops_today() + $1::int)::text d', [n])).rows[0].d;
const counts = () => { const c = {}; return [c, (k, n = 1) => { c[k] = (c[k] ?? 0) + n; }]; };
const CONTACT = 'careers@rehearsal-foods.example';

let board = []; let boardDown = false;
const greenhouse = async () => (boardDown ? new Response('busy', { status: 503 }) : Response.json({ jobs: board, meta: { total: board.length } }));
const scan = (src) => scanEmployerFeed(src, greenhouse);
let inbox = []; const zohoCalls = [];
const zoho = async (url, init = {}) => {
  zohoCalls.push(`${init.method ?? 'GET'} ${String(url).replace(/\?.*/, '')}`);
  if (String(url).endsWith('/oauth/v2/token')) return Response.json({ access_token: 'at' });
  if (String(url).includes('/messages/search')) return Response.json({ data: inbox });
  return new Response('{}', { status: 404 });
};

before(async () => {
  ({ api, admin } = await world());
  await api.q('update private.ops_sourcing_feeds set active = false');
  await sourcing({ action: 'add-feed', provider: 'greenhouse', slug: 'rehearsal-foods', company: 'Rehearsal Foods', careers_url: 'https://rehearsal-foods.example/careers' });
  await api.as(admin, (s) => s("select public.ops_mail_connect('1000.CLIENTID12345','client-secret-123','1000.refresh-token-abc','123456789','founder@getkaamsetu.in','in')"));
});

let opening, draft, linkId, owner, jobId, app, candidate, feedId;
test('1. public vacancy import: a provider failure retries quietly, a missed day surfaces once, the next scan clears it', async () => {
  feedId = (await api.q(`select id from private.ops_sourcing_feeds where slug = 'rehearsal-foods'`)).rows[0].id;
  board = [{ id: 901, title: 'Warehouse Supervisor', first_published: `${await days(0)}T04:00:00Z`, location: { name: 'Taloja, Navi Mumbai' } }];
  boardDown = true;
  const [c1, b1] = counts(); await runEmployerSourcing(serviceDb, b1, scan);
  assert.deepEqual(c1, { sourcing_feeds_due: 1, sourcing_feed_retries: 1 });
  assert.ok(await gone(`feed:${feedId}`), 'a first failure is routine');
  assert.ok(await gone(`feed:${feedId}`), 'a new feed retrying for under 26 hours stays quiet');
  await api.q(`update private.ops_sourcing_feeds set next_scan = now(), created_at = now() - interval '27 hours' where id = $1`, [feedId]);
  const [, b2] = counts(); await runEmployerSourcing(serviceDb, b2, scan);
  await runEmployerSourcing(serviceDb, () => {}, scan);
  const it = await item(`feed:${feedId}`);
  assert.deepEqual([it.owner, it.section, it.link], ['founder', 'sourcing', `/admin/operations?section=sourcing&focus=${feedId}`]);
  boardDown = false; await api.q('update private.ops_sourcing_feeds set next_scan = now() where id = $1', [feedId]);
  const [c3, b3] = counts(); await runEmployerSourcing(serviceDb, b3, scan);
  assert.equal(c3.sourcing_feeds_scanned, 1);
  assert.ok(await gone(`feed:${feedId}`));
  opening = (await api.as(admin, (s) => s('select public.ops_sourcing_state() r'))).rows[0].r.openings.find((o) => o.external_id === '901');
  assert.ok(opening);
});

test('2. draft approval and simulated manual Zoho send: each step moves the item, and the worker never sends', async () => {
  draft = await sourcing({ action: 'prepare', id: opening.id, email: CONTACT, contact_source: 'https://rehearsal-foods.example/contact' });
  assert.equal(await sourcing({ action: 'prepare', id: opening.id, email: CONTACT, contact_source: 'https://rehearsal-foods.example/contact' }), draft, 'deduplicated draft');
  let it = await item(`task:${draft}`);
  assert.deepEqual([it.owner, it.section, it.link], ['founder', 'review', `/admin/operations?section=review&focus=${draft}`]);
  await ops({ action: 'review', id: draft, state: 'approved' });
  assert.ok(await gone(`task:${draft}`));
  it = await item(`send:${draft}`); assert.match(it.title, /^Send from Zoho, then Mark as sent/);
  await runMail(serviceDb, () => {}, { env: {}, fetcher: zoho });
  assert.ok(!zohoCalls.some((c) => c.startsWith('POST https://mail.')), 'no automated send');
  await ops({ action: 'mark-sent', id: draft });     // the founder sent it personally from Zoho
  assert.ok(await gone(`send:${draft}`));
  assert.match(await failure(ops({ action: 'mark-sent', id: draft })) ?? '', /Only an approved draft/, 'Mark as sent once');
});

test('3. reply recorded in the CRM by the mail worker; the follow-up stops; Needs action routes the reply', async () => {
  await api.q(`update private.ops_leads set next_followup = private.ops_today() where email = $1`, [CONTACT]);
  await api.asService((s) => s('select public.ops_tick()'));
  const fu = (await api.q(`select id from private.ops_tasks where kind = 'outreach' and payload->>'email' = $1 and payload ? 'follow'`, [CONTACT])).rows[0].id;
  assert.ok((await item(`task:${fu}`)).title.startsWith('Approve follow-up'));
  inbox = [{ messageId: 'rh-1', fromAddress: CONTACT, subject: 'Re: Recruitment support', summary: 'Yes, please list our supervisor role.' }];
  const [c, b] = counts(); await runMail(serviceDb, b, { env: {}, fetcher: zoho });
  await runMail(serviceDb, () => {}, { env: {}, fetcher: zoho });   // the same message again
  assert.deepEqual([c.mail_watching, c.mail_events_recorded], [1, 1]);
  assert.equal((await api.q(`select count(*)::int n from private.ops_lead_events where email = $1 and kind = 'reply'`, [CONTACT])).rows[0].n, 1);
  assert.equal((await api.q('select state from private.ops_tasks where id = $1', [fu])).rows[0].state, 'withheld', 'follow-up stopped');
  assert.ok(await gone(`task:${fu}`));
  const it = await item(`reply:${CONTACT}`);
  assert.deepEqual([it.owner, it.section], ['founder', 'email']);
});

test('4. employer permission: link, confirm, verify the exact work email, founder authority check and publish', async () => {
  const l = await listing({ action: 'link', email: CONTACT, opening_id: opening.id, proposal: { title: 'Warehouse Supervisor', city: 'Navi Mumbai' } });
  linkId = l.id;
  assert.ok(await gone(`reply:${CONTACT}`), 'sending the permission link answers the reply');
  const fill = await days(60);
  await api.asService((s) => s('select public.ops_listing_submit($1, $2::jsonb)', [new URL(l.url).searchParams.get('t'), JSON.stringify({ decision: 'confirm', permission: 'true',
    name: 'Nisha Rao', designation: 'HR Head', work_email: 'nisha@rehearsal-foods.example', details: { company: 'Rehearsal Foods', legal_name: 'Rehearsal Foods Private Limited',
      title: 'Warehouse Supervisor', city: 'Navi Mumbai', salary_min: 24000, salary_max: 30000, salary_period: 'monthly', shift: 'Day shift, 9:00 to 18:00',
      fill_by: fill, skills: ['CRM'], description: 'Run the inbound and outbound shifts and the daily stock count at the Taloja warehouse.' } })]));
  assert.ok(await gone(`listing:${linkId}`), 'waiting for the employer to verify is not the founder\'s turn');
  owner = await api.signUp('employer', 'Nisha Rao', { email: 'nisha@rehearsal-foods.example' });
  await api.as(owner, (s) => s('select public.verify_listing_email($1)', [linkId]));
  const it = await item(`listing:${linkId}`);
  assert.deepEqual([it.owner, it.section, it.link], ['founder', 'listings', `/admin/operations?section=listings&focus=${linkId}`]);
  jobId = await listing({ action: 'publish', id: linkId, authority: true, authority_note: 'Called the office line on the company website.' });
  assert.ok(await gone(`listing:${linkId}`));
  const inv = (await one(owner, 'select public.my_listing_requests() r')).r.ownership[0];
  await api.as(owner, (s) => s('select public.accept_listing_ownership($1)', [inv.id]));
});

test('5. candidate consent: a verified invitation; accepting shares only the profile', async () => {
  candidate = await api.signUp('candidate', 'Ravi Patil');
  await api.as(candidate, async (s) => {
    await s(`update public.candidate_profiles set headline = 'Warehouse lead', experience_months = 40, salary_min = 300000, salary_period = 'annual',
      current_location_id = (select id from public.locations where city = 'Navi Mumbai' and kind = 'city' limit 1) where user_id = $1`, [candidate.id]);
    await s(`insert into public.candidate_skills (candidate_id, skill_id, confirmed) select $1, id, true from public.skills where name = 'CRM'`, [candidate.id]);
    await s(`select public.set_consent('employer_discovery', true, '2026-11-18')`);
    await s(`select public.set_consent('joining_verification', true, '2026-11-26')`);
  });
  const inv = (await one(owner, `select public.invite_candidate_verified($1, $2, 'Day shift, 9:00 to 18:00', 3, null) id`, [jobId, candidate.id])).id;
  assert.match(await failure(one(owner, `select public.invite_candidate_verified($1, $2, 'Day shift', 3, null)`, [jobId, candidate.id])) ?? '', /already been invited/);
  await api.as(candidate, (s) => s('select public.respond_verified_invitation($1, true, false)', [inv]));
  app = (await api.q('select id from public.applications where job_id = $1 and candidate_id = $2', [jobId, candidate.id])).rows[0].id;
  assert.match(await failure(one(owner, 'select * from public.invitation_contact($1)', [inv])) ?? '', /not agreed to share contact/);
  // The employer is late on its promised response: routed to the employer, cleared by moving the application on.
  await api.q('update private.invitation_details set respond_by = private.ops_today() - 1 where invitation_id = $1', [inv]);
  assert.equal((await item(`invitation:${inv}`)).owner, 'employer');
  await api.as(owner, (s) => s(`select public.transition_application($1, 'shortlisted')`, [app]));
  assert.ok(await gone(`invitation:${inv}`));
});

test('6. interview, offer, joining confirmed, day 30 confirmed, then exactly one invoice draft', async () => {
  const iv = (await one(owner, `select public.propose_interview($1, now() + interval '1 day', 'video', 'Meet') id`, [app])).id;
  await api.as(candidate, (s) => s(`select public.respond_to_interview($1, 'confirm')`, [iv]));
  await api.as(owner, (s) => s(`select public.transition_application($1, 'offer', null, 'Offer letter sent')`, [app]));
  await api.as(owner, (s) => s('select public.set_offer_ctc($1, 360000)', [app]));
  await api.as(candidate, (s) => s('select public.respond_to_offer($1, true)', [app]));
  const j = (await one(owner, `select public.report_hiring_milestone($1, 'joined_day_1', $2::date) id`, [app, await days(-40)])).id;
  await api.as(candidate, (s) => s('select public.confirm_hiring_milestone($1)', [j]));
  assert.equal((await item(`day30:${app}`)).owner, 'employer', 'day 30 a week late is routed to the employer');
  const d = (await one(owner, `select public.report_hiring_milestone($1, 'retained_day_30') id`, [app])).id;
  assert.ok(await gone(`day30:${app}`));
  await api.as(candidate, (s) => s('select public.confirm_hiring_milestone($1)', [d]));
  assert.ok(await gone(`invoice:${app}`), 'no terms yet: not ready');
  await placement({ action: 'terms', email: CONTACT, fee_percent: 8.33, payment_days: 15, agreed_on: await days(-50), note: 'Terms signed by email (synthetic)' });
  const it = await item(`invoice:${app}`);
  assert.deepEqual([it.owner, it.section, it.link], ['founder', 'billing', `/admin/operations?section=billing&focus=${app}`]);
  const tries = api.db.real ? await Promise.all([1, 2, 3].map(() => closing({ action: 'invoice', application_id: app })))
    : [await closing({ action: 'invoice', application_id: app }), await closing({ action: 'invoice', application_id: app })];
  assert.equal(new Set(tries.map((t) => t.number)).size, 1, 'retries give one draft');
  assert.equal((await api.q('select count(*)::int n, max(amount_inr) a from private.ops_invoices where application_id = $1', [app])).rows[0].a, 29988);
  assert.ok(await gone(`invoice:${app}`));
  const tl = (await one(admin, 'select public.ops_hire_timeline($1) r', [app])).r.map((e) => e.what);
  for (const s of ['Vacancy found', 'CRM · sent', 'CRM · reply', 'CRM · published', 'Invitation · accepted', 'Interview · confirmed', 'Joined (day 1)', 'Still working at day 30'])
    assert.ok(tl.includes(s), s);
});

test('7. pause holds the routine; in-app reminders and the digest create no email outbox rows; links lead to the record', async () => {
  await ops({ action: 'pause', mode: 'pause' });
  assert.deepEqual(await routine(), { paused: true });
  assert.equal((await queue())[0].key, 'paused');
  await ops({ action: 'pause', mode: 'resume' });
  // A candidate who has not answered a sharing request: the worker reminds once, in-app only.
  const quiet = await api.signUp('candidate', 'Quiet Person');
  await api.as(quiet, async (s) => {
    await s(`update public.candidate_profiles set headline = 'Quiet headline', current_location_id = (select id from public.locations where city = 'Navi Mumbai' and kind = 'city' limit 1) where user_id = $1`, [quiet.id]);
    await s(`insert into public.candidate_skills (candidate_id, skill_id, confirmed) select $1, id, true from public.skills where name = 'CRM'`, [quiet.id]);
    await s(`select public.set_consent('employer_discovery', true, '2026-11-18')`);
  });
  const req = await placement({ action: 'requirement', email: CONTACT, title: 'Warehouse Supervisor', city: 'Navi Mumbai', skills: ['CRM'] });
  await placement({ action: 'suggest', id: req });
  const pl = (await api.q('select id from private.ops_placements where candidate_id = $1', [quiet.id])).rows[0].id;
  await placement({ action: 'ask', id: pl });
  await api.q(`update private.ops_placements set asked_at = now() - interval '4 days' where id = $1`, [pl]);
  // A founder item so the digest fires: an introduction draft waiting in Review.
  await ops({ action: 'lead', email: 'hr@second.example', company: 'Second Co', role: 'Picker', location: 'Thane', source: 'https://second.example/c', observed: await days(0) });
  const d2 = await ops({ action: 'outreach', email: 'hr@second.example' }); await api.asService((s) => s('select public.ops_tick()'));
  const before = await outbox();
  const r = await routine();
  assert.deepEqual([r.consent_reminders, r.digest_sent], [1, true]);
  assert.equal(await outbox(), before, 'no email outbox entries from the in-app reminder or the digest');
  const again = await routine();
  assert.deepEqual([again.consent_reminders, again.digest_sent], [0, false], 'deduplicated: once per request and once per day');
  const rem = (await api.q(`select link from public.notifications where recipient_id = $1 and kind = 'placement.permission' and link is not null`, [quiet.id])).rows;
  assert.deepEqual(rem.map((x) => x.link), ['/candidate/notifications']);
  const dig = (await api.q(`select title, body, link from public.notifications where recipient_id = $1 and kind = 'ops.needs_action'`, [admin.id])).rows[0];
  assert.match(dig.body, /^First: /);
  const founderItems = (await queue()).filter((i) => i.owner === 'founder');
  assert.equal(dig.link, founderItems.length === 1 ? founderItems[0].link : '/admin/operations?section=needs');
  assert.ok((await queue()).find((i) => i.key === `task:${d2}`).link.endsWith(`focus=${d2}`));
  // The admin reads only their own notifications; others cannot read or forge links.
  assert.equal((await api.as(owner, (s) => s(`select count(*)::int n from public.notifications where kind = 'ops.needs_action'`))).rows[0].n, 0);
  assert.ok(await failure(api.as(admin, (s) => s(`update public.notifications set link = '/x' where recipient_id = $1`, [admin.id]))), 'link is not writable by users');
  assert.ok(await failure(api.q(`insert into public.notifications (recipient_id, kind, title, body, link) values ($1, 'x', 'x', 'x', 'https://evil.example')`, [admin.id])), 'only app paths');
});
