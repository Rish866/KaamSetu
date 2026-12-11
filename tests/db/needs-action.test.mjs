// Needs action (migration 202612180001): one founder queue derived live from the existing queues and CRM.
// Synthetic data only. Covers each source, deduplication, retries, pause/resume, access, worker reminders, and that
// resolving an item in its own workflow removes it.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate, makeCompany } from './fixtures.mjs';

let api, admin;
const ACT = (fn) => (p, who = admin) => api.as(who, async (s) => (await s(`select public.${fn}($1::jsonb) r`, [JSON.stringify(p)])).rows[0].r);
const ops = ACT('ops_action'), sourcing = ACT('ops_sourcing_action'), listing = ACT('ops_listing_action'), placement = ACT('ops_placement_action'), closing = ACT('ops_closing_action');
const queue = async (who = admin) => (await api.as(who, (s) => s('select public.ops_needs_action() r'))).rows[0].r.items;
const keys = async () => (await queue()).map((i) => i.key);
const item = async (key) => (await queue()).find((i) => i.key === key);
const svc = async (sql, p) => (await api.asService((s) => s(sql, p))).rows;
const routine = async () => (await svc('select public.ops_routine_run() r'))[0].r;
const ago = (sql, p) => api.q(sql, p);
const today = async () => (await api.q('select private.ops_today()::text d')).rows[0].d;

before(async () => {
  ({ api, admin } = await world());
  await api.q('update private.ops_sourcing_feeds set active = false');
});

test('admin only; the worker routine is service only', async () => {
  const cand = await makeCandidate(api, 'Queue Outsider');
  const co = await makeCompany(api, admin, 'Queue Employer');
  for (const who of [cand, co.owner]) assert.match(await failure(queue(who)) ?? '', /Not authorised/);
  assert.ok(await failure(api.as(null, (s) => s('select public.ops_needs_action()'))));
  assert.ok(await failure(api.as(admin, (s) => s('select public.ops_routine_run()'))), 'admins cannot run the worker routine');
  assert.ok(await failure(api.as(admin, (s) => s('select * from private.ops_needs_items()'))));
  assert.deepEqual(await queue(), [], 'an empty start');
});

test('feed failures: one retry is routine; a missed daily success appears once; a successful scan clears it', async () => {
  await sourcing({ action: 'add-feed', provider: 'lever', slug: 'queue-feed', company: 'Queue Feed Co', careers_url: 'https://queue-feed.example/careers' });
  const feed = (await api.q(`select id from private.ops_sourcing_feeds where slug = 'queue-feed'`)).rows[0].id;
  const claimFinish = async (err, openings = []) => {
    await api.q('update private.ops_sourcing_feeds set next_scan = now() where id = $1', [feed]);
    const [c] = (await svc('select * from public.ops_sourcing_claim()')).filter((x) => x.id === feed);
    await svc('select public.ops_sourcing_finish($1, $2, $3::jsonb, $4)', [c.id, c.lease, JSON.stringify(openings), err]);
  };
  await claimFinish(false);
  await claimFinish(true);
  assert.ok(!(await keys()).includes(`feed:${feed}`), 'a single failure after a recent success retries quietly');
  await ago(`update private.ops_sourcing_feeds set last_success = now() - interval '30 hours' where id = $1`, [feed]);
  await claimFinish(true); await claimFinish(true);
  assert.equal((await keys()).filter((k) => k === `feed:${feed}`).length, 1, 'repeated retries are one item');
  const it = await item(`feed:${feed}`);
  assert.deepEqual([it.kind, it.owner, it.overdue, it.section, it.link], ['feed', 'founder', true, 'sourcing', `/admin/operations?section=sourcing&focus=${feed}`]);
  await claimFinish(false);
  assert.ok(!(await keys()).includes(`feed:${feed}`), 'resolved by a successful scan');
  await sourcing({ action: 'set-feed', id: feed, active: false });
});

let leadEmail = 'hr@queue-co.example';
test('drafts and sends: review → approve → Mark as sent; a reply needs action until the founder acts', async () => {
  await ops({ action: 'lead', email: leadEmail, company: 'Queue Co', role: 'Picker', location: 'Navi Mumbai', source: 'https://queue-co.example/careers', observed: await today() });
  const draft = await ops({ action: 'outreach', email: leadEmail });
  await svc('select public.ops_tick()');
  let it = await item(`task:${draft}`);
  assert.deepEqual([it.kind, it.owner, it.section], ['review', 'founder', 'review']);
  assert.match(it.title, /^Approve introduction: /);
  await ops({ action: 'review', id: draft, state: 'approved' });
  assert.ok(!(await keys()).includes(`task:${draft}`), 'approval clears the review item');
  assert.ok((await keys()).includes(`send:${draft}`), 'now: send from Zoho');
  await ops({ action: 'mark-sent', id: draft });
  assert.ok(!(await keys()).includes(`send:${draft}`), 'Mark as sent clears it');
  await svc('select public.ops_mail_inbound($1::jsonb, now())', [JSON.stringify([{ message_id: 'q-1', from: leadEmail, subject: 'Re', summary: 'Yes, send the form', kind: 'reply' }])]);
  await svc('select public.ops_mail_inbound($1::jsonb, now())', [JSON.stringify([{ message_id: 'q-1', from: leadEmail, subject: 'Re', summary: 'Yes, send the form', kind: 'reply' }])]);
  it = await item(`reply:${leadEmail}`);
  assert.deepEqual([it.kind, it.owner, it.overdue], ['crm', 'founder', false]);
  assert.equal((await keys()).filter((k) => k === `reply:${leadEmail}`).length, 1, 'a duplicate inbound message is one item');
  await ago(`update private.ops_lead_events set at = at - interval '3 days' where email = $1`, [leadEmail]);
  assert.equal((await item(`reply:${leadEmail}`)).overdue, true);
  await ops({ action: 'note', email: leadEmail, note: 'Called back; sending the permission link' });
  assert.ok(!(await keys()).includes(`reply:${leadEmail}`), 'acting on the reply clears it');
});

test('listings: unanswered link, waiting verification, then publish; each resolves in Listings', async () => {
  const link = await listing({ action: 'link', email: leadEmail, proposal: { title: 'Picker', city: 'Navi Mumbai' } });
  assert.ok(!(await keys()).includes(`listing:${link.id}`), 'a fresh link is the employer\'s turn, not shown');
  await ago(`update private.ops_listings set last_link_at = now() - interval '4 days' where id = $1`, [link.id]);
  let it = await item(`listing:${link.id}`);
  assert.deepEqual([it.owner, it.section], ['employer', 'listings']); assert.match(it.title, /has not answered/);
  const again = await listing({ action: 'link', email: leadEmail, proposal: { title: 'Picker', city: 'Navi Mumbai' } });
  assert.ok(!(await keys()).includes(`listing:${link.id}`), 'a reminder link clears it');
  const fill = (await api.q('select (current_date + 30)::text d')).rows[0].d;
  await svc('select public.ops_listing_submit($1, $2::jsonb)', [new URL(again.url).searchParams.get('t'), JSON.stringify({ decision: 'confirm', permission: 'true',
    name: 'Ira Shah', designation: 'HR Lead', work_email: 'ira@queue-co.example', details: { company: 'Queue Co', legal_name: 'Queue Co Pvt Ltd', title: 'Picker',
      city: 'Navi Mumbai', salary_min: 15000, salary_max: 18000, salary_period: 'monthly', shift: 'Day shift', fill_by: fill,
      description: 'Pick and pack orders, keep the aisles tidy and help with stock counts at the Navi Mumbai warehouse.' } })]);
  assert.ok(!(await keys()).includes(`listing:${link.id}`), 'waiting for verification is not the founder\'s action yet');
  const ira = await api.signUp('employer', 'Ira Shah', { email: 'ira@queue-co.example' });
  await api.as(ira, (s) => s('select public.verify_listing_email($1)', [link.id]));
  it = await item(`listing:${link.id}`);
  assert.deepEqual([it.owner, it.kind], ['founder', 'listing']); assert.match(it.title, /^Check authority and publish: Picker/);
  await listing({ action: 'publish', id: link.id, authority: true, authority_note: 'Called the office number on the website.' });
  assert.ok(!(await keys()).includes(`listing:${link.id}`), 'publishing clears it');
});

test('candidate consent: the worker reminds once; a week later it is surfaced; allowing then sharing clears it', async () => {
  const cand = await makeCandidate(api, 'Quiet Candidate', { discovery: true, skills: ['CRM'], headline: 'Quiet headline' });
  const req = await placement({ action: 'requirement', email: leadEmail, title: 'Picker', city: 'Navi Mumbai', skills: ['CRM'] });
  await placement({ action: 'suggest', id: req });
  const pl = (await api.q('select id from private.ops_placements where candidate_id = $1', [cand.id])).rows[0].id;
  await placement({ action: 'ask', id: pl });
  await ago(`update private.ops_placements set asked_at = now() - interval '4 days' where id = $1`, [pl]);
  const outboxCount = async () => (await api.q(`select count(*)::int n from private.email_outbox where recipient_id = $1 and kind = 'placement.permission'`, [cand.id])).rows[0].n;
  const beforeReminder = await outboxCount();
  assert.ok(beforeReminder > 0, 'the original request uses the existing notification helper');
  assert.equal((await routine()).consent_reminders, 1);
  assert.equal((await routine()).consent_reminders, 0, 'only once');
  assert.equal(await outboxCount(), beforeReminder, 'the reminder adds no email');
  assert.equal((await api.q(`select count(*)::int n from public.notifications where recipient_id = $1 and kind = 'placement.permission'`, [cand.id])).rows[0].n, 2, 'ask + one reminder');
  assert.ok(!(await keys()).includes(`placement:${pl}`), 'within a week the worker handles it');
  await ago(`update private.ops_placements set asked_at = now() - interval '8 days' where id = $1`, [pl]);
  assert.equal((await item(`placement:${pl}`)).owner, 'candidate');
  await api.as(cand, (s) => s('select public.respond_placement($1, true)', [pl]));
  const it = await item(`placement:${pl}`);
  assert.deepEqual([it.owner, it.section], ['founder', 'closing']); assert.match(it.title, /allowed sharing/);
  await placement({ action: 'share', id: pl });
  assert.ok(!(await keys()).includes(`placement:${pl}`), 'sharing clears it');
});

test('content: one item per video task even though its campaign is also in review; approval clears it', async () => {
  const li = (await api.q(`select id from private.ops_listings where email = $1 and status = 'published'`, [leadEmail])).rows[0].id;
  await ACT('ops_content_action')({ action: 'prepare', listing_id: li, languages: ['en', 'hi'], channel: 'instagram' });
  for (const t of await svc('select * from public.ops_video_claim(10)')) await svc(`select public.ops_video_finish($1, true, '{"files":[]}'::jsonb)`, [t.id]);
  const vids = (await queue()).filter((i) => i.kind === 'content');
  assert.equal(vids.length, 2); assert.ok(vids.every((v) => v.section === 'content'));
  const ids = (await api.q(`select id from private.ops_campaigns where listing_id = $1`, [li])).rows.map((r) => r.id);
  await ACT('ops_content_action')({ action: 'approve', ids });
  assert.equal((await queue()).filter((i) => i.kind === 'content').length, 0);
});

test('pause/resume: paused shows first and the worker does nothing; resume clears it', async () => {
  await ops({ action: 'pause', mode: 'pause' });
  const q = await queue();
  assert.equal(q[0].key, 'paused');
  assert.deepEqual(await routine(), { paused: true });
  await ops({ action: 'pause', mode: 'resume' });
  assert.ok(!(await keys()).includes('paused'));
});

test('daily digest: one notification per day to admins when founder items exist; Zoho sync errors appear and clear', async () => {
  await svc(`select public.ops_mail_inbound('[]'::jsonb, now(), 'Zoho sign-in failed (invalid_client)')`);
  const it = await item('mail-sync');
  assert.deepEqual([it.owner, it.section], ['founder', 'email']);
  const r1 = await routine(); const r2 = await routine();
  assert.equal(r1.digest_sent, true); assert.equal(r2.digest_sent, false, 'once per IST day');
  assert.ok(r1.founder_items >= 1);
  assert.equal((await api.q(`select count(*)::int n from public.notifications where recipient_id = $1 and kind = 'ops.needs_action'`, [admin.id])).rows[0].n, 1);
  assert.equal((await api.q(`select count(*)::int n from private.email_outbox where kind = 'ops.needs_action'`)).rows[0].n, 0, 'the digest adds no email');
  await svc(`select public.ops_mail_inbound('[]'::jsonb, now())`);
  assert.ok(!(await keys()).includes('mail-sync'), 'a successful sync clears it');
});

test('hiring and billing exceptions: silence-confirmed joining, ready to invoice, and a draft that became ineligible', async () => {
  const jobId = (await api.q(`select job_id from private.ops_listings where email = $1 and status = 'published'`, [leadEmail])).rows[0].job_id;
  const owner = (await api.q(`select id from public.profiles where email = 'ira@queue-co.example'`)).rows[0];
  const inv = (await api.as(owner, (s) => s('select public.my_listing_requests() r'))).rows[0].r.ownership[0];
  await api.as(owner, (s) => s('select public.accept_listing_ownership($1)', [inv.id]));
  const c = await makeCandidate(api, 'Queue Hire');
  await api.as(c, (s) => s(`select public.set_consent('joining_verification', true, '2026-11-26')`));
  const app = (await api.as(c, (s) => s('select public.apply_to_job($1) id', [jobId]))).rows[0].id;
  const asO = (sql, p) => api.as(owner, (s) => s(sql, p));
  await asO(`select public.transition_application($1, 'shortlisted')`, [app]);
  const iv = (await asO(`select public.propose_interview($1, now() + interval '1 day', 'video', 'Meet') id`, [app])).rows[0].id;
  await api.as(c, (s) => s(`select public.respond_to_interview($1, 'confirm')`, [iv]));
  await asO(`select public.transition_application($1, 'offer')`, [app]);
  await asO('select public.set_offer_ctc($1, 240000)', [app]);
  await api.as(c, (s) => s('select public.respond_to_offer($1, true)', [app]));
  const joined = (await asO(`select public.report_hiring_milestone($1, 'joined_day_1', current_date - 45) id`, [app])).rows[0].id;
  await ago(`update public.hiring_milestones set reported_at = now() - interval '8 days' where id = $1`, [joined]);
  await svc('select public.hiring_milestones_auto_confirm()');
  assert.match((await item(`milestone:${joined}`)).title, /Confirmed only by silence: Joined/);
  assert.ok((await keys()).includes(`day30:${app}`), 'day 30 is a week late');
  await closing({ action: 'decide', milestone_id: joined, reason: 'Saw the joining letter and attendance sheet.' });
  assert.ok(!(await keys()).includes(`milestone:${joined}`), 'a KaamSetu decision clears it');
  const d30 = (await asO(`select public.report_hiring_milestone($1, 'retained_day_30') id`, [app])).rows[0].id;
  assert.ok(!(await keys()).includes(`day30:${app}`), 'reporting day 30 clears the late item');
  await api.as(c, (s) => s('select public.dispute_hiring_milestone($1, $2)', [d30, 'The attendance record needs review.']));
  assert.equal((await item(`milestone:${d30}`)).link, `/admin?tab=hiring&milestone=${d30}`);
  await api.as(admin, (s) => s("select public.admin_resolve_hiring_milestone($1, 'confirm', 'Reviewed the attendance record.')", [d30]));
  assert.ok(!(await keys()).includes(`milestone:${d30}`), 'resolving the dispute clears it');
  assert.ok(!(await keys()).includes(`invoice:${app}`), 'not ready without written terms');
  await placement({ action: 'terms', email: leadEmail, fee_percent: 8.33, agreed_on: await today(), note: 'Terms by email' });
  assert.match((await item(`invoice:${app}`)).title, /^Ready to prepare invoice draft/);
  await closing({ action: 'invoice', application_id: app });
  assert.ok(!(await keys()).includes(`invoice:${app}`), 'preparing the draft clears it');
  await placement({ action: 'terms', email: leadEmail, fee_percent: 8.33, agreed_on: await today() });
  const bad = await item(`invoice:${app}`);
  assert.match(bad.title, /is no longer eligible/); assert.match(bad.detail, /in writing/);
  await placement({ action: 'terms', email: leadEmail, fee_percent: 8.33, agreed_on: await today(), note: 'Terms by email' });
  assert.ok(!(await keys()).includes(`invoice:${app}`));
  // Ordering: overdue first, then founder-owned, then due date.
  const q = await queue();
  const firstNotOverdue = q.findIndex((i) => !i.overdue);
  assert.ok(firstNotOverdue === -1 || q.slice(firstNotOverdue).every((i) => !i.overdue));
  assert.equal(new Set(q.map((i) => i.key)).size, q.length, 'no duplicate keys');
});
