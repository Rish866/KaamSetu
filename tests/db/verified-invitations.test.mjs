// Verified employer invitations (migration 202612160001) on top of the existing marketplace invitations.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate, makeCompany, makeJob } from './fixtures.mjs';

let api, admin, acme, beta, job, betaJob, asha, ravi, closedCand, invId;
const one = async (who, sql, p = []) => (await api.as(who, (s) => s(sql, p))).rows[0];
const invite = (who, j, c, o = {}) => one(who, 'select public.invite_candidate_verified($1,$2,$3,$4,$5) id', [j, c.id, o.shift ?? 'Day shift, 9:00 to 18:00', o.days ?? 5, o.msg ?? null]);
const mine = async (c) => (await one(c, 'select public.my_invitations() r')).r;
const respond = (c, id, accept, share = false) => one(c, 'select public.respond_verified_invitation($1,$2,$3)', [id, accept, share]);
const sent = async (who, j) => (await one(who, 'select public.company_job_invitations($1) r', [j])).r;
const events = async (id) => (await api.q('select kind from private.invitation_events where invitation_id = $1 order by id', [id])).rows.map((r) => r.kind);

before(async () => {
  ({ api, admin } = await world());
  acme = await makeCompany(api, admin, 'Acme Logistics');
  beta = await makeCompany(api, admin, 'Beta Retail');
  job = await makeJob(api, admin, acme, { title: 'Customer Success Executive' });
  betaJob = await makeJob(api, admin, beta, { title: 'Store Associate' });
  asha = await makeCandidate(api, 'Asha Open', { discovery: true });
  ravi = await makeCandidate(api, 'Ravi Open', { discovery: true });
  closedCand = await makeCandidate(api, 'Private Person', { discovery: false });
});

test('a verified employer invites an opted-in candidate; the candidate sees salary, location, shift, fit and the response promise', async () => {
  assert.match(await failure(invite(acme.owner, job, closedCand)) ?? '', /not available for invitations/, 'only opted-in candidates');
  assert.match(await failure(invite(acme.owner, job, asha, { shift: '' })) ?? '', /shift/);
  assert.match(await failure(invite(acme.owner, job, asha, { days: 30 })) ?? '', /2 to 14/);
  invId = (await invite(acme.owner, job, asha, { msg: 'Your CRM experience fits our team.' })).id;
  assert.match(await failure(invite(acme.owner, job, asha)) ?? '', /already been invited/, 'no duplicate invitation');
  const [i] = await mine(asha);
  assert.deepEqual([i.title, i.company, i.city, i.shift, i.respond_days, i.verified, i.salary_min, i.salary_max, i.status],
    ['Customer Success Executive', 'Acme Logistics', 'Navi Mumbai', 'Day shift, 9:00 to 18:00', 5, true, 500000, 700000, 'pending']);
  assert.ok(i.fit.length >= 1 && i.fit.length <= 3, JSON.stringify(i.fit));
  assert.ok(i.fit.some((f) => /skills|city|salary/i.test(f)));
  const [row] = await sent(acme.owner, job);
  assert.deepEqual([row.candidate, row.contact_available], [null, false], 'no name before acceptance');
  assert.deepEqual(await events(invId), ['sent']);
});

test('employers cannot see or use each other\'s records; candidates cannot use employer functions', async () => {
  assert.match(await failure(sent(beta.owner, job)) ?? '', /Job not found/);
  assert.match(await failure(one(beta.owner, 'select * from public.invitation_contact($1)', [invId])) ?? '', /Invitation not found/);
  assert.match(await failure(invite(beta.owner, job, ravi)) ?? '', /Job not found/, 'cannot invite for another company\'s job');
  assert.match(await failure(sent(asha, job)) ?? '', /Job not found/);
  assert.match(await failure(respond(ravi, invId, true)) ?? '', /Invitation not found/, 'another candidate cannot answer');
  assert.ok(await failure(api.as(asha, (s) => s('select * from private.invitation_details'))));
  assert.ok(await failure(one(acme.owner, 'select public.ops_invitation_state()')), 'Admin CRM view is admin-only');
  assert.ok(await failure(one(acme.owner, 'select public.invitation_reminders_run()')), 'reminders are service-only');
});

test('accepting shares the profile for this opening only; contact needs its own consent; withdrawing stops both', async () => {
  assert.match(await failure(one(acme.owner, 'select * from public.invitation_contact($1)', [invId])) ?? '', /not agreed to share contact/);
  await respond(asha, invId, true, false);
  let [row] = await sent(acme.owner, job);
  assert.deepEqual([row.status, row.candidate, row.contact_available, row.stage], ['accepted', 'Asha Open', false, 'applied']);
  assert.ok(row.respond_by, 'response date set on acceptance');
  assert.match(await failure(one(acme.owner, 'select * from public.invitation_contact($1)', [invId])) ?? '', /not agreed to share contact/, 'profile yes, contact no');
  assert.equal((await api.q('select source from public.applications where job_id = $1 and candidate_id = $2', [job, asha.id])).rows[0].source, 'accepted_invitation');
  assert.match(await failure(respond(asha, invId, true)) ?? '', /already accepted/, 'no double answer');

  const inv2 = (await invite(acme.owner, job, ravi)).id;
  await respond(ravi, inv2, true, true);
  const c = await one(acme.owner, 'select * from public.invitation_contact($1)', [inv2]);
  assert.ok(c.email);
  assert.equal((await api.q('select count(*)::int n from public.contact_disclosures where candidate_id = $1 and company_id = $2', [ravi.id, acme.companyId])).rows[0].n, 1);
  assert.deepEqual(await events(inv2), ['sent', 'accepted', 'contact-shared', 'contact-viewed']);
  await one(ravi, 'select public.withdraw_invitation($1)', [inv2]);
  assert.match(await failure(one(acme.owner, 'select * from public.invitation_contact($1)', [inv2])) ?? '', /not agreed to share contact/, 'withdrawal stops contact');
  [row] = (await sent(acme.owner, job)).filter((r) => r.id === inv2);
  assert.deepEqual([row.candidate, row.withdrawn, row.stage, row.application_id], [null, true, 'withdrawn', null]);
  assert.match(await failure(one(ravi, 'select public.withdraw_invitation($1)', [inv2])) ?? '', /Invitation not found/, 'withdraw once');
  assert.ok((await events(inv2)).includes('withdrawn'));
});

test('decline, closed jobs and stale openings', async () => {
  const c3 = await makeCandidate(api, 'Decliner', { discovery: true });
  const inv3 = (await invite(acme.owner, job, c3)).id;
  await respond(c3, inv3, false);
  assert.equal((await mine(c3))[0].status, 'declined');
  assert.equal((await api.q('select count(*)::int n from public.applications where candidate_id = $1', [c3.id])).rows[0].n, 0, 'declining shares nothing');

  const c4 = await makeCandidate(api, 'Late Accepter', { discovery: true });
  const inv4 = (await invite(acme.owner, job, c4)).id;
  await api.as(admin, (s) => s(`select public.admin_review_job($1, 'pause', 'QA: hiring paused')`, [job]));
  assert.match(await failure(respond(c4, inv4, true)) ?? '', /no longer open/, 'cannot accept for a closed job');
  assert.equal((await mine(c4))[0].job_open, false);
  const c5 = await makeCandidate(api, 'Too Late', { discovery: true });
  assert.match(await failure(invite(acme.owner, job, c5)) ?? '', /Only published jobs/, 'no invitations for a closed job');
  await api.as(admin, (s) => s(`select public.admin_review_job($1, 'reinstate', 'QA: reopened')`, [job]));

  await api.q(`update public.jobs set last_confirmed_at = now() - interval '40 days', published_at = now() - interval '40 days' where id = $1`, [betaJob]);
  assert.match(await failure(invite(beta.owner, betaJob, c5)) ?? '', /still open/, 'stale openings must be reconfirmed');
});

test('one reminder after 3 days, one overdue notice after the promised date, both logged in the CRM for onboarded employers', async () => {
  const c6 = await makeCandidate(api, 'Slow Responder', { discovery: true });
  await api.q(`update public.jobs set status = 'published', moderation_hold = null where id = $1`, [job]);
  const inv6 = (await invite(acme.owner, job, c6)).id;
  // Acme came from a Business Operations listing: link it so CRM history mirrors the invitation.
  await api.q(`insert into private.ops_leads (email, company, role, location, source, observed, status) values ('hr@acme.example', 'Acme Logistics', 'CSE', 'Navi Mumbai', 'https://acme.example/careers', private.ops_today(), 'onboarded')`);
  await api.q(`insert into private.ops_listings (email, token_hash, expires_at, status, proposal, company_id) values ('hr@acme.example', repeat('a', 64), now(), 'published', '{"title":"CSE","city":"Navi Mumbai"}', $1)`, [acme.companyId]);
  await api.q(`update public.job_invitations set created_at = now() - interval '4 days' where id = $1`, [inv6]);
  const run = async () => (await api.asService((s) => s('select public.invitation_reminders_run() r'))).rows[0].r;
  assert.deepEqual(await run(), { reminded: 1, overdue: 0 });
  assert.deepEqual(await run(), { reminded: 0, overdue: 0 }, 'only once');
  assert.equal((await api.q(`select count(*)::int n from public.notifications where recipient_id = $1 and kind = 'invitation.reminder'`, [c6.id])).rows[0].n, 1);
  await respond(c6, inv6, true);
  await api.q('update private.invitation_details set respond_by = private.ops_today() - 1 where invitation_id = $1', [inv6]);
  assert.deepEqual(await run(), { reminded: 0, overdue: 1 });
  assert.deepEqual(await run(), { reminded: 0, overdue: 0 });
  const [row] = (await sent(acme.owner, job)).filter((r) => r.id === inv6);
  assert.equal(row.overdue, true, 'employer sees the overdue flag');
  const admins = (await one(admin, 'select public.ops_invitation_state() r')).r.find((x) => x.id === inv6);
  assert.deepEqual(admins.events.map((e) => e.kind), ['sent', 'reminded', 'accepted', 'overdue']);
  assert.equal(admins.company, 'Acme Logistics'); assert.equal(admins.candidate, undefined, 'no candidate identity in the CRM view');
  const crm = (await api.q(`select detail from private.ops_lead_events where email = 'hr@acme.example' and kind = 'invitation' order by id`)).rows.map((r) => r.detail);
  assert.deepEqual(crm.map((d) => d.split(': ').pop()), ['reminded', 'accepted', 'overdue']);
  // The employer decides: moving the application on clears the overdue flag; KaamSetu never changes the stage.
  const app = (await api.q('select id from public.applications where job_id = $1 and candidate_id = $2', [job, c6.id])).rows[0].id;
  await api.as(acme.owner, (s) => s(`select public.transition_application($1, 'shortlisted')`, [app]));
  assert.equal((await sent(acme.owner, job)).find((r) => r.id === inv6).overdue, false);
});

test('existing marketplace invitations keep working unchanged', async () => {
  const c7 = await makeCandidate(api, 'Classic Invitee', { discovery: true });
  const id = (await one(acme.owner, 'select public.invite_candidate($1,$2,null) id', [job, c7.id])).id;
  const [i] = await mine(c7);
  assert.deepEqual([i.id, i.verified, i.shift ?? null], [id, false, null]);
  await one(c7, 'select public.respond_to_invitation($1, true)', [id]);
  assert.equal((await mine(c7))[0].status, 'accepted');
});

// Regression (review of PR #57): the per-opening choice governs BOTH employer contact flows.
const consent = (c, on) => api.as(c, (s) => s(`select public.set_consent('contact_sharing', $1, '2026-11-18')`, [on]));
const shortlist = async (j, c) => {
  const app = (await api.q('select id from public.applications where job_id = $1 and candidate_id = $2', [j, c.id])).rows[0].id;
  await api.as(acme.owner, (s) => s(`select public.transition_application($1, 'shortlisted')`, [app]));
  return app;
};
const applicantContact = (app) => one(acme.owner, 'select * from public.get_applicant_contact($1)', [app]);

test('global contact sharing on, verified invitation accepted WITHOUT phone/email: shortlisting exposes contact through neither flow', async () => {
  const c = await makeCandidate(api, 'Global Sharer', { discovery: true });
  await consent(c, true);
  const id = (await invite(acme.owner, job, c)).id;
  await respond(c, id, true, false);
  const app = await shortlist(job, c);
  assert.match(await failure(applicantContact(app)) ?? '', /not agreed to share contact details for this opening/, 'Applicants flow refuses');
  assert.match(await failure(one(acme.owner, 'select * from public.invitation_contact($1)', [id])) ?? '', /not agreed to share contact/, 'invitation flow refuses');
  assert.equal((await api.q('select count(*)::int n from public.contact_disclosures where candidate_id = $1', [c.id])).rows[0].n, 0, 'nothing disclosed or logged');
});

test('per-opening yes allows both flows even with global sharing off; withdrawal ends both', async () => {
  const c = await makeCandidate(api, 'Opening Sharer', { discovery: true });
  await consent(c, false);
  const id = (await invite(acme.owner, job, c)).id;
  await respond(c, id, true, true);
  const app = await shortlist(job, c);
  assert.ok((await applicantContact(app)).email, 'Applicants flow follows the per-opening yes');
  assert.ok((await one(acme.owner, 'select * from public.invitation_contact($1)', [id])).email);
  await one(c, 'select public.withdraw_invitation($1)', [id]);
  assert.match(await failure(applicantContact(app)) ?? '', /after shortlisting|not agreed/, 'withdrawn: Applicants flow refuses');
  assert.match(await failure(one(acme.owner, 'select * from public.invitation_contact($1)', [id])) ?? '', /not agreed to share contact/);
  assert.match(await failure(one(beta.owner, 'select * from public.get_applicant_contact($1)', [app])) ?? '', /Application not found/, 'other employers never');
});

test('applications outside verified invitations keep the existing global rule', async () => {
  const yes = await makeCandidate(api, 'Direct Sharer'); await consent(yes, true);
  const no = await makeCandidate(api, 'Direct Private'); await consent(no, false);
  for (const c of [yes, no]) await api.as(c, (s) => s('select public.apply_to_job($1)', [job]));
  const a1 = await shortlist(job, yes); const a2 = await shortlist(job, no);
  assert.ok((await applicantContact(a1)).email, 'global yes: contact as before');
  assert.match(await failure(applicantContact(a2)) ?? '', /^The candidate has not agreed to share contact details$/, 'global no: refused as before');
  // A pending (never accepted) verified invitation does not change a direct application's rule.
  const p = await makeCandidate(api, 'Invited Then Applied', { discovery: true }); await consent(p, true);
  await invite(acme.owner, job, p);
  await api.as(p, (s) => s('select public.apply_to_job($1)', [job]));
  const a3 = await shortlist(job, p);
  assert.ok((await applicantContact(a3)).email);
  // Marketplace (non-verified) invitations keep the global rule too.
  const m = await makeCandidate(api, 'Classic Sharer', { discovery: true }); await consent(m, true);
  const mid = (await one(acme.owner, 'select public.invite_candidate($1,$2,null) id', [job, m.id])).id;
  await one(m, 'select public.respond_to_invitation($1, true)', [mid]);
  assert.ok((await applicantContact(await shortlist(job, m))).email);
});
