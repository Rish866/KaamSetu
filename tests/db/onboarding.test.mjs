// Phase B (migration 202612140001) with the REAL sourcing worker against all migrations and synthetic data:
// fresh vacancy → deduplicated CRM lead → English draft → reply → employer permission link → employer confirms
// salary, location, shift and permission → founder approves → verified company + published job + account invitation.
// Also covers vacancy URL intake, hand-added vacancies, refused job-board sources, expired / replaced / replayed links,
// declines with opt-out, withholding, and access control. The career feed is a fake (no network).
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate } from './fixtures.mjs';
import { runEmployerSourcing, scanEmployerFeed } from '../../scripts/workers/sourcing.mjs';

let api, admin, outsider;
const sets = new Set(['ops_sourcing_claim']);
const serviceDb = { rpc: async (fn, args = {}) => {
  const keys = Object.keys(args);
  const params = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
  const call = `public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}${args[k] !== null && typeof args[k] === 'object' ? '::jsonb' : ''}`).join(', ')})`;
  try {
    const { rows } = await api.asService((s) => s(sets.has(fn) ? `select * from ${call}` : `select ${call} as r`, params));
    return { data: sets.has(fn) ? rows : rows[0]?.r ?? null, error: null };
  } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
} };
const as = (who, fn, p) => api.as(who, async (s) => (await s(`select public.${fn}($1::jsonb) r`, [JSON.stringify(p)])).rows[0].r);
const sourcing = (p, who = admin) => as(who, 'ops_sourcing_action', p);
const listing = (p, who = admin) => as(who, 'ops_listing_action', p);
const ops = (p) => as(admin, 'ops_action', p);
const sourcingState = async () => (await api.as(admin, (s) => s('select public.ops_sourcing_state() r'))).rows[0].r;
const listingState = async () => (await api.as(admin, (s) => s('select public.ops_listing_state() r'))).rows[0].r;
const view = async (token) => (await api.asService((s) => s('select public.ops_listing_view($1) r', [token]))).rows[0].r;
const submit = async (token, p) => (await api.asService((s) => s('select public.ops_listing_submit($1, $2::jsonb) r', [token, JSON.stringify(p)]))).rows[0].r;
const today = async () => (await api.q('select private.ops_today()::text d')).rows[0].d;
const plusDays = async (n) => (await api.q('select (private.ops_today() + $1::int)::text d', [n])).rows[0].d;
const tokenOf = (url) => new URL(url).searchParams.get('t');
const lead = async (email) => (await api.q('select * from private.ops_leads where email = $1', [email])).rows[0];
const kinds = async (email) => (await api.q('select kind from private.ops_lead_events where email = $1 order by id', [email])).rows.map((r) => r.kind);

let board = [];
const fakeGreenhouse = async (url) => {
  assert.match(url, /^https:\/\/boards-api\.greenhouse\.io\/v1\/boards\/[a-z0-9-]+\/jobs$/);
  return Response.json({ jobs: board, meta: { total: board.length } });
};
const runWorker = async () => { const c = {}; await runEmployerSourcing(serviceDb, (k, n = 1) => { c[k] = (c[k] ?? 0) + n; }, (src) => scanEmployerFeed(src, fakeGreenhouse)); return c; };

const confirmation = async (o = {}) => ({ decision: 'confirm', permission: true, name: 'Priya Shah', designation: 'HR Manager', work_email: 'priya.shah@bright-logistics.example',
  details: { company: 'Bright Logistics', legal_name: 'Bright Logistics Private Limited', title: 'Warehouse Supervisor', city: 'Navi Mumbai', locality: 'Taloja MIDC',
    salary_min: 22000, salary_max: 28000, salary_period: 'monthly', shift: 'Day shift, 9:00 to 18:00, Monday to Saturday', work_mode: 'onsite',
    employment_type: 'full_time', vacancies: 3, fill_by: await plusDays(30), skills: ['Inventory management', 'Team leadership'],
    description: 'Supervise inbound and outbound shifts, a team of 12 pickers, daily stock counts and dispatch accuracy at our Taloja warehouse.' }, ...o });

before(async () => {
  ({ api, admin } = await world());
  outsider = await makeCandidate(api, 'Onboarding Outsider');
  await api.q('update private.ops_sourcing_feeds set active = false');
});

test('new permitted feeds are seeded; hand-added vacancies are never scanned and do not count toward the 40-feed limit', async () => {
  const seeded = (await api.q(`select provider || '/' || slug s from private.ops_sourcing_feeds order by 1`)).rows.map((r) => r.s);
  for (const f of ['lever/zeta', 'lever/mindtickle', 'greenhouse/druva', 'greenhouse/rubrik', 'greenhouse/databricks', 'greenhouse/groww']) assert.ok(seeded.includes(f), f);
  assert.ok(await failure(api.as(outsider, (s) => s('select public.ops_listing_state()'))));
  assert.ok(await failure(sourcing({ action: 'intake-manual' }, outsider)));
  for (const fn of ["ops_listing_view('x')", "ops_listing_submit('x', '{}')"]) {
    assert.ok(await failure(api.as(admin, (s) => s(`select public.${fn}`))), `admin cannot call ${fn}`);
    assert.ok(await failure(api.as(null, (s) => s(`select public.${fn}`))), `anon cannot call ${fn}`);
  }
});

test('vacancy URL intake: a Greenhouse link registers the board, the worker confirms the job, and the same link is not imported twice', async () => {
  const posted = `${await today()}T04:00:00Z`;
  board = [
    { id: 501, title: 'Warehouse Supervisor', first_published: posted, location: { name: 'Taloja, Navi Mumbai' } },
    { id: 502, title: 'Inventory Analyst', first_published: posted, location: { name: 'Thane' } },
    { id: 503, title: 'Platform Engineer', first_published: posted, location: { name: 'Bengaluru' } },
  ];
  assert.match(await failure(sourcing({ action: 'intake-url', url: 'https://example.test/jobs/1' })) ?? '', /Greenhouse or Lever/);
  assert.deepEqual(await sourcing({ action: 'intake-url', url: 'https://job-boards.greenhouse.io/bright-logistics/jobs/501?gh_src=x', company: 'Bright Logistics' }), { status: 'queued' });
  await sourcing({ action: 'intake-url', url: 'https://boards.greenhouse.io/bright-logistics/jobs/503' });
  let s = await sourcingState();
  assert.equal(s.feeds.find((f) => f.slug === 'bright-logistics').company, 'Bright Logistics');
  assert.deepEqual(s.intakes.map((i) => i.status).sort(), ['waiting', 'waiting']);

  assert.deepEqual(await runWorker(), { sourcing_feeds_due: 1, sourcing_feeds_scanned: 1, sourcing_openings_seen: 2, sourcing_openings_dated_30d: 2, sourcing_industry_logistics_warehouse: 2 });
  s = await sourcingState();
  const byUrl = Object.fromEntries(s.intakes.map((i) => [i.url.includes('501') ? '501' : '503', i.status]));
  assert.deepEqual(byUrl, { 501: 'imported', 503: 'not-found' }, 'Bengaluru is outside the covered cities');
  const again = await sourcing({ action: 'intake-url', url: 'https://job-boards.greenhouse.io/bright-logistics/jobs/501' });
  assert.equal(again.status, 'imported'); assert.ok(again.opening, 'duplicate link returns the existing opening');
  assert.equal(s.openings.filter((o) => o.external_id === '501').length, 1);

  const feed = s.feeds.find((f) => f.slug === 'bright-logistics');
  await sourcing({ action: 'set-feed', id: feed.id, active: false });
  assert.match(await failure(sourcing({ action: 'intake-url', url: 'https://job-boards.greenhouse.io/bright-logistics/jobs/777' })) ?? '', /paused/);
  await sourcing({ action: 'set-feed', id: feed.id, active: true });
  await api.q(`update private.ops_sourcing_feeds set next_scan = now() + interval '1 day' where id = $1`, [feed.id]);
});

test('hand-added vacancies: job boards and other cities are refused, the same page is one vacancy, and closing withholds its draft', async () => {
  const base = { action: 'intake-manual', company: 'Coastal Foods', title: 'Store Manager', location: 'Vashi, Navi Mumbai', posted_on: await today() };
  for (const url of ['https://www.linkedin.com/jobs/view/123', 'https://www.naukri.com/job-listings-x', 'https://in.indeed.com/viewjob?jk=1'])
    assert.match(await failure(sourcing({ ...base, url })) ?? '', /employer's own careers page/, url);
  assert.match(await failure(sourcing({ ...base, url: 'https://coastal.example/careers/store', location: 'Bengaluru' })) ?? '', /covers Mumbai/);
  assert.match(await failure(sourcing({ ...base, url: 'https://coastal.example/careers/store', posted_on: await plusDays(2) })) ?? '', /future/);
  const a = await sourcing({ ...base, url: 'https://coastal.example/careers/store' });
  const b = await sourcing({ ...base, url: 'https://COASTAL.example/careers/store', title: 'Store Manager (Vashi)' });
  assert.equal(a.opening, b.opening, 'same page, one vacancy');
  assert.deepEqual(await runWorker(), { sourcing_feeds_due: 0 }, 'manual feeds are never claimed');

  const draft = await sourcing({ action: 'prepare', id: a.opening, email: 'jobs@coastal.example', contact_source: 'https://coastal.example/contact' });
  assert.equal((await api.q('select result from private.ops_tasks where id = $1', [draft])).rows[0].result.subject, 'Recruitment support for Store Manager (Vashi) in Vashi, Navi Mumbai');
  await api.q(`update private.ops_sourcing_openings set last_seen = now() - interval '3 days' where id = $1`, [a.opening]);
  await sourcing({ action: 'reconfirm', id: a.opening });
  assert.equal((await sourcingState()).openings.find((o) => o.id === a.opening).recently_checked, true);
  await sourcing({ action: 'close-manual', id: a.opening });
  assert.equal((await api.q('select state from private.ops_tasks where id = $1', [draft])).rows[0].state, 'withheld');
  const feeds = await api.q(`select count(*)::int n from private.ops_sourcing_feeds where provider <> 'manual'`);
  assert.ok(feeds.rows[0].n < 40);
});

let listingId, token;
test('journey: fresh vacancy → one CRM lead for two openings → English draft → reply → permission link (stored only as a hash)', async () => {
  const s = await sourcingState();
  const o501 = s.openings.find((o) => o.external_id === '501');
  const o502 = s.openings.find((o) => o.external_id === '502');
  const contact = { email: 'careers@bright-logistics.example', contact_source: 'https://bright-logistics.example/contact' };
  const d1 = await sourcing({ action: 'prepare', id: o501.id, ...contact });
  const d2 = await sourcing({ action: 'prepare', id: o502.id, ...contact });
  assert.notEqual(d1, d2);
  assert.equal((await api.q('select count(*)::int n from private.ops_leads where email = $1', [contact.email])).rows[0].n, 1, 'one deduplicated lead');
  const t = (await api.q('select result from private.ops_tasks where id = $1', [d1])).rows[0].result;
  assert.equal(t.subject, 'Recruitment support for Warehouse Supervisor in Taloja, Navi Mumbai'); assert.match(t.text, /^Hi Bright Logistics team,/);
  await ops({ action: 'review', id: d1, state: 'approved' });
  await ops({ action: 'mark-sent', id: d1 });
  await api.asService((q) => q('select public.ops_mail_inbound($1::jsonb, now())', [JSON.stringify([{ message_id: 'zb-1', from: contact.email, subject: 'Re: Recruitment support', summary: 'Yes, please list it', kind: 'reply' }])]));
  assert.equal((await lead(contact.email)).status, 'replied');

  assert.match(await failure(listing({ action: 'link', email: contact.email, opening_id: o501.id, proposal: { title: 'Warehouse Supervisor', city: 'Bengaluru' } })) ?? '', /Mumbai, Navi Mumbai, Thane and Pune/);
  const r = await listing({ action: 'link', email: contact.email, opening_id: o501.id,
    proposal: { company: 'Bright Logistics', title: 'Warehouse Supervisor', city: 'Navi Mumbai', locality: 'Taloja', salary_min: 20000, salary_max: 26000, salary_period: 'monthly', shift: 'Day shift' } });
  assert.match(r.url, /^https:\/\/www\.getkaamsetu\.in\/confirm-listing\?t=[0-9a-f]{64}$/);
  assert.match(r.text, /Nothing is published without your confirmation/); assert.match(r.text, /If you prefer no further messages/);
  assert.equal(r.subject, 'Please confirm your Warehouse Supervisor listing on KaamSetu');
  listingId = r.id; token = tokenOf(r.url);
  const stored = (await api.q('select token_hash from private.ops_listings where id = $1', [listingId])).rows[0].token_hash;
  assert.notEqual(stored, token); assert.ok(!JSON.stringify(await listingState()).includes(token), 'the raw token is not kept');
  const v = await view(token);
  assert.deepEqual([v.status, v.company, v.contact, v.details.city], ['awaiting', 'Bright Logistics', contact.email, 'Navi Mumbai']);
  assert.equal(await view('f'.repeat(64)), null); assert.equal(await view('not-a-token'), null);

  // A reminder replaces the link: the old one stops working.
  const again = await listing({ action: 'link', email: contact.email, opening_id: o501.id, proposal: { title: 'Warehouse Supervisor', city: 'Navi Mumbai' } });
  assert.equal(again.id, listingId, 'same listing, no duplicate'); assert.match(again.subject, /^Reminder:/);
  assert.equal(await view(token), null, 'the replaced link is invalid');
  token = tokenOf(again.url);
  assert.ok((await kinds(contact.email)).filter((k) => k === 'listing-link').length === 2);
});

const requests = async (who) => (await api.as(who, (q) => q('select public.my_listing_requests() r'))).rows[0].r;
const verify = (who, id) => api.as(who, (q) => q('select public.verify_listing_email($1)', [id]));
const claimOwner = (who, id) => api.as(who, (q) => q('select public.accept_listing_ownership($1) c', [id]));
const authority = { authority: true, authority_note: 'Called the HR desk number on bright-logistics.example; Priya confirmed she hires for Taloja.' };
let priya;

test('the link proves only access to the link: confirmed details wait until the exact consenting work email is verified', async () => {
  assert.match(await failure(submit(token, await confirmation({ permission: false }))) ?? '', /Tick the permission box/);
  assert.match(await failure(submit(token, await confirmation({ work_email: 'priya@gmail.com' }))) ?? '', /work email at bright-logistics\.example/);
  const c = await confirmation();
  assert.match(await failure(submit(token, { ...c, details: { ...c.details, description: 'Too short' } })) ?? '', /at least 50 characters/);
  assert.match(await failure(submit(token, { ...c, details: { ...c.details, salary_min: 30000, salary_max: 20000 } })) ?? '', /maximum salary/);
  assert.match(await failure(submit(token, { ...c, details: { ...c.details, shift: '' } })) ?? '', /Shift and working hours/);
  assert.match(await failure(submit(token, { ...c, details: { ...c.details, fill_by: await plusDays(400) } })) ?? '', /within the next 6 months/);
  assert.equal(await submit(token, c), 'confirmed');
  assert.match(await failure(submit(token, c)) ?? '', /already been answered/, 'no replay');
  const v = await view(token);
  assert.deepEqual([v.status, v.verify_email], ['confirmed', 'priya.shah@bright-logistics.example']);

  let q = (await listingState()).listings.find((x) => x.id === listingId);
  assert.deepEqual([q.status, q.email_verified, q.permission.work_email], ['confirmed', false, 'priya.shah@bright-logistics.example']);
  assert.match(await failure(listing({ action: 'publish', id: listingId, ...authority })) ?? '', /verifies their work email/);

  // Other accounts cannot verify on her behalf: the business inbox owner, a colleague at the same domain, an unverified sign-up.
  const inbox = await api.signUp('employer', 'Careers Inbox', { email: 'careers@bright-logistics.example' });
  const colleague = await api.signUp('employer', 'Colleague', { email: 'ravi@bright-logistics.example' });
  const unverified = await api.signUp('employer', 'Unverified Priya', { email: 'priya.shah@bright-logistics.example', confirmed: false });
  for (const who of [inbox, colleague]) {
    assert.deepEqual((await requests(who)).verify, [], 'nothing to verify for another address');
    assert.match(await failure(verify(who, listingId)) ?? '', /no permission waiting/);
  }
  assert.match(await failure(verify(unverified, listingId)) ?? '', /verified KaamSetu employer account/);
  assert.match(await failure(verify(outsider, listingId)) ?? '', /verified KaamSetu employer account/, 'candidate accounts cannot verify');
  // She confirms her sign-up email; the same account can now verify.
  await api.q('update auth.users set email_confirmed_at = now() where id = $1', [unverified.id]);
  await api.q('update public.profiles set email_verified_at = coalesce(email_verified_at, now()) where id = $1', [unverified.id]);
  priya = unverified;
  const r = await requests(priya);
  assert.deepEqual(r.verify.map((x) => [x.company, x.title]), [['Bright Logistics', 'Warehouse Supervisor']]);
  await verify(priya, listingId);
  assert.match(await failure(verify(priya, listingId)) ?? '', /no permission waiting/, 'verified once');
  q = (await listingState()).listings.find((x) => x.id === listingId);
  assert.equal(q.email_verified, true); assert.equal(q.permission.verified_user_id, undefined, 'internal id not exposed');
});

test('a forwarded link can confirm, but only the person named can verify, and the founder still checks authority', async () => {
  const o502 = (await sourcingState()).openings.find((o) => o.external_id === '502');
  const r = await listing({ action: 'link', email: 'careers@bright-logistics.example', opening_id: o502.id, proposal: { title: 'Inventory Analyst', city: 'Thane' } });
  const c = await confirmation();
  // The careers inbox forwarded the link; a colleague filled it in with their own address.
  assert.equal(await submit(tokenOf(r.url), { ...c, name: 'Ravi Kumar', designation: 'Shift lead', work_email: 'ravi@bright-logistics.example',
    details: { ...c.details, title: 'Inventory Analyst', city: 'Thane', locality: null } }), 'confirmed');
  assert.deepEqual((await requests(priya)).verify, [], 'Priya is not asked to verify Ravi\'s permission');
  const ravi = (await api.q(`select id from public.profiles where email = 'ravi@bright-logistics.example'`)).rows[0];
  assert.equal((await requests(ravi)).verify.length, 1);
  await verify(ravi, r.id);
  assert.match(await failure(listing({ action: 'publish', id: r.id })) ?? '', /checked this person may hire/);
  assert.match(await failure(listing({ action: 'publish', id: r.id, authority: true, authority_note: 'ok' })) ?? '', /at least 10 characters/);
  await listing({ action: 'withhold', id: r.id, reason: 'Ravi is a shift lead, not authorised to hire' });
  assert.equal((await view(tokenOf(r.url))).status, 'withheld');
});

test('publish: business domain verified, job public, one owner invitation bound to the verified person', async () => {
  assert.ok(await failure(listing({ action: 'publish', id: listingId, ...authority }, outsider)), 'only admins publish');
  const jobId = await listing({ action: 'publish', id: listingId, ...authority });
  assert.match(await failure(listing({ action: 'publish', id: listingId, ...authority })) ?? '', /Only a listing the employer confirmed/, 'no duplicate job');
  const job = (await api.q(`select j.*, c.verification_status, c.display_name, c.legal_name, c.website, l.city from public.jobs j join public.companies c on c.id = j.company_id
                            join public.locations l on l.id = j.location_id where j.id = $1`, [jobId])).rows[0];
  assert.deepEqual([job.status, job.verification_status, job.display_name, job.legal_name, job.website, job.city, job.salary_min, job.salary_max, job.vacancies],
    ['published', 'approved', 'Bright Logistics', 'Bright Logistics Private Limited', 'https://bright-logistics.example', 'Navi Mumbai', 22000, 28000, 3]);
  assert.match(job.description, /Shift: Day shift, 9:00 to 18:00/);
  assert.equal((await api.q('select private.job_is_public($1) p', [jobId])).rows[0].p, true);
  const ver = (await api.q('select identifier_type, identifier_value, decision, reason from private.company_verifications where company_id = $1', [job.company_id])).rows;
  assert.deepEqual(ver.map((v) => [v.identifier_type, v.identifier_value, v.decision]), [['domain', 'bright-logistics.example', 'approved']]);
  assert.match(ver[0].reason, /verified by sign-in\. Authority: Called the HR desk/);
  assert.equal((await lead('careers@bright-logistics.example')).status, 'onboarded');
  const k = await kinds('careers@bright-logistics.example');
  for (const kind of ['created', 'drafted', 'approved', 'sent', 'reply', 'listing-link', 'permission', 'published']) assert.ok(k.includes(kind), kind);
  assert.equal((await api.q(`select count(*)::int n from public.company_invitations where company_id = $1`, [job.company_id])).rows[0].n, 0, 'no generic invitation');
  const inv = (await api.q('select * from private.ops_owner_invitations where company_id = $1', [job.company_id])).rows;
  assert.equal(inv.length, 1); assert.equal(inv[0].user_id, priya.id); assert.equal(inv[0].email, 'priya.shah@bright-logistics.example');
  assert.ok(await failure(api.q(`insert into private.ops_owner_invitations (listing_id, company_id, email, user_id) select id, $1, 'x@bright-logistics.example', $2 from private.ops_listings where id <> $3 limit 1`,
    [job.company_id, priya.id, listingId])), 'at most one pending owner invitation per company');
  this_company = job.company_id; ownerInvitation = inv[0].id;
});
let this_company, ownerInvitation;

test('ownership: only the bound verified person can accept, exactly once, even when accepting concurrently', async () => {
  const colleague = (await api.q(`select id from public.profiles where email = 'ravi@bright-logistics.example'`)).rows[0];
  assert.deepEqual((await requests(colleague)).ownership, []);
  assert.match(await failure(claimOwner(colleague, ownerInvitation)) ?? '', /Invitation not found/, 'a forwarded invitation id is useless to others');
  assert.match(await failure(claimOwner(outsider, ownerInvitation)) ?? '', /verified KaamSetu employer account/);
  assert.equal((await requests(priya)).ownership.length, 1);
  const attempts = api.db.real
    ? await Promise.allSettled([claimOwner(priya, ownerInvitation), claimOwner(priya, ownerInvitation), claimOwner(priya, ownerInvitation)])
    : [await claimOwner(priya, ownerInvitation).then((v) => ({ status: 'fulfilled', value: v }), (e) => ({ status: 'rejected', reason: e })),
       await claimOwner(priya, ownerInvitation).then((v) => ({ status: 'fulfilled', value: v }), (e) => ({ status: 'rejected', reason: e }))];
  assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1, 'exactly one acceptance succeeds');
  const owners = (await api.q(`select user_id from public.company_members where company_id = $1 and role = 'owner' and active`, [this_company])).rows;
  assert.deepEqual(owners.map((o) => o.user_id), [priya.id], 'one owner: the verified person');
  assert.equal((await api.q('select status from private.ops_owner_invitations where id = $1', [ownerInvitation])).rows[0].status, 'accepted');
  // Ordinary invitations never make an owner.
  const second = await api.signUp('employer', 'Second Recruiter', { email: 'ops@bright-logistics.example' });
  await api.as(priya, (q) => q(`select public.invite_company_member($1, 'ops@bright-logistics.example', 'recruiter')`, [this_company]));
  const inv2 = (await api.as(second, (q) => q('select * from public.my_company_invitations()'))).rows[0];
  await api.as(second, (q) => q('select public.accept_company_invitation($1)', [inv2.id]));
  assert.equal((await api.q('select role::text from public.company_members where user_id = $1', [second.id])).rows[0].role, 'recruiter');
  // A later listing from the same domain reuses the company and creates no new owner invitation.
  await ops({ action: 'lead', email: 'jobs@bright-logistics.example', company: 'Bright Logistics', role: 'Picker', location: 'Taloja, Navi Mumbai', source: 'https://bright-logistics.example/careers', observed: await today() });
  const r = await listing({ action: 'link', email: 'jobs@bright-logistics.example', proposal: { title: 'Picker', city: 'Navi Mumbai' } });
  const c = await confirmation();
  await submit(tokenOf(r.url), { ...c, details: { ...c.details, title: 'Picker' } });
  await verify(priya, r.id);
  const job2 = await listing({ action: 'publish', id: r.id, ...authority });
  assert.equal((await api.q('select company_id from public.jobs where id = $1', [job2])).rows[0].company_id, this_company);
  assert.equal((await api.q('select count(*)::int n from private.ops_owner_invitations where company_id = $1', [this_company])).rows[0].n, 1);
});

test('personal mail domains: exact address only, never domain verification, and a GSTIN or CIN is required', async () => {
  await ops({ action: 'lead', email: 'sunrisebakery@gmail.com', company: 'Sunrise Bakery', role: 'Baker', location: 'Pune', source: 'https://sunrise-bakery.example/careers', observed: await today() });
  const r = await listing({ action: 'link', email: 'sunrisebakery@gmail.com', proposal: { title: 'Baker', city: 'Pune' } });
  const c = await confirmation();
  const base = { ...c, details: { ...c.details, company: 'Sunrise Bakery', legal_name: 'Sunrise Bakers LLP', title: 'Baker', city: 'Pune', locality: null } };
  assert.match(await failure(submit(tokenOf(r.url), { ...base, work_email: 'someoneelse@gmail.com' })) ?? '', /Use the address we wrote to \(sunrisebakery@gmail\.com\)/);
  assert.equal(await submit(tokenOf(r.url), { ...base, work_email: 'sunrisebakery@gmail.com' }), 'confirmed');
  const owner = await api.signUp('employer', 'Sunrise Owner', { email: 'sunrisebakery@gmail.com' });
  await verify(owner, r.id);
  assert.equal((await listingState()).listings.find((x) => x.id === r.id).personal_domain, true);
  assert.match(await failure(listing({ action: 'publish', id: r.id, ...authority })) ?? '', /personal mail domain.*GSTIN or CIN/);
  assert.match(await failure(listing({ action: 'publish', id: r.id, ...authority, identifier_type: 'gstin', identifier_value: '27ABCDE1234' })) ?? '', /valid GSTIN/);
  const jobId = await listing({ action: 'publish', id: r.id, ...authority, identifier_type: 'gstin', identifier_value: '27abcde1234f1z5' });
  const co = (await api.q('select c.id, c.website from public.jobs j join public.companies c on c.id = j.company_id where j.id = $1', [jobId])).rows[0];
  assert.equal(co.website, null, 'no website derived from gmail.com');
  const ver = (await api.q('select identifier_type, identifier_value from private.company_verifications where company_id = $1', [co.id])).rows;
  assert.deepEqual(ver, [{ identifier_type: 'gstin', identifier_value: '27ABCDE1234F1Z5' }], 'no domain verification for gmail.com');
  // Another gmail.com employer never reuses this company.
  await ops({ action: 'lead', email: 'otherfirm@gmail.com', company: 'Other Firm', role: 'Clerk', location: 'Pune', source: 'https://other-firm.example/careers', observed: await today() });
  const r2 = await listing({ action: 'link', email: 'otherfirm@gmail.com', proposal: { title: 'Clerk', city: 'Pune' } });
  await submit(tokenOf(r2.url), { ...base, work_email: 'otherfirm@gmail.com', details: { ...base.details, company: 'Other Firm', legal_name: 'Other Firm', title: 'Clerk' } });
  const o2 = await api.signUp('employer', 'Other Owner', { email: 'otherfirm@gmail.com' });
  await verify(o2, r2.id);
  const job2 = await listing({ action: 'publish', id: r2.id, ...authority, identifier_type: 'cin', identifier_value: 'U12345MH2020PTC123456' });
  assert.notEqual((await api.q('select company_id from public.jobs where id = $1', [job2])).rows[0].company_id, co.id);
});

test('withhold works on an unanswered listing', async () => {
  await ops({ action: 'lead', email: 'hr@withheld.example', company: 'Withheld Co', role: 'Driver', location: 'Pune', source: 'https://withheld.example/careers', observed: await today() });
  const w = await listing({ action: 'link', email: 'hr@withheld.example', proposal: { title: 'Driver', city: 'Pune' } });
  assert.match(await failure(listing({ action: 'withhold', id: w.id, reason: '' })) ?? '', /reason|required/);
  await listing({ action: 'withhold', id: w.id, reason: 'Duplicate of an existing listing' });
  assert.equal((await view(tokenOf(w.url))).status, 'withheld');
  assert.match(await failure(submit(tokenOf(w.url), await confirmation())) ?? '', /already been answered/);
});

test('a decline can opt the employer out; expired links refuse; opted-out contacts get no link', async () => {
  await ops({ action: 'lead', email: 'hr@decline.example', company: 'Decline Co', role: 'Cashier', location: 'Mumbai', source: 'https://decline.example/careers', observed: await today() });
  const d = await listing({ action: 'link', email: 'hr@decline.example', proposal: { title: 'Cashier', city: 'Mumbai' } });
  assert.equal(await submit(tokenOf(d.url), { decision: 'decline', reason: 'Position filled', stop: 'true' }), 'declined');
  const l = await lead('hr@decline.example');
  assert.equal(l.status, 'opted-out');
  assert.ok((await kinds('hr@decline.example')).includes('declined'));
  assert.match(await failure(listing({ action: 'link', email: 'hr@decline.example', proposal: { title: 'Cashier', city: 'Mumbai' } })) ?? '', /opted out/);
  assert.match(await failure(ops({ action: 'outreach', email: 'hr@decline.example' })) ?? '', /bounced or opted out/);

  await ops({ action: 'lead', email: 'hr@late.example', company: 'Late Co', role: 'Packer', location: 'Thane', source: 'https://late.example/careers', observed: await today() });
  const e = await listing({ action: 'link', email: 'hr@late.example', proposal: { title: 'Packer', city: 'Thane' } });
  await api.q(`update private.ops_listings set expires_at = now() - interval '1 minute', last_link_at = now() - interval '15 days' where id = $1`, [e.id]);
  assert.equal((await listingState()).listings.find((x) => x.id === e.id).status, 'expired');
  assert.match(await failure(submit(tokenOf(e.url), await confirmation())) ?? '', /expired/);
  assert.equal((await view(tokenOf(e.url))).status, 'expired');

  await ops({ action: 'lead', email: 'hr@slow.example', company: 'Slow Co', role: 'Loader', location: 'Pune', source: 'https://slow.example/careers', observed: await today() });
  const s = await listing({ action: 'link', email: 'hr@slow.example', proposal: { title: 'Loader', city: 'Pune' } });
  await api.q(`update private.ops_listings set last_link_at = now() - interval '4 days' where id = $1`, [s.id]);
  assert.equal((await listingState()).listings.find((x) => x.id === s.id).reminder_due, true, 'reminder flagged after 3 days');
});
