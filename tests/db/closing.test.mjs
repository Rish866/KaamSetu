// Phase D (migration 202612170001): one vacancy, employer and candidate from sourcing to one invoice draft, through the
// real functions only (no direct inserts into the journey), with synthetic data. Also: retries, withdrawal, early
// departure, missing or unwritten terms, an incomplete 30-day period, unverified joining, and employer isolation.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate, makeCompany, makeJob } from './fixtures.mjs';

let api, admin, owner, companyId, jobId, rival, rivalJob, mainApp, mainCand;
const ACT = (fn) => (p, who = admin) => api.as(who, async (s) => (await s(`select public.${fn}($1::jsonb) r`, [JSON.stringify(p)])).rows[0].r);
const sourcing = ACT('ops_sourcing_action'), listing = ACT('ops_listing_action'), ops = ACT('ops_action'), placement = ACT('ops_placement_action'), closing = ACT('ops_closing_action');
const as1 = async (who, sql, p = []) => (await api.as(who, (s) => s(sql, p))).rows[0];
const days = async (n) => (await api.q('select (current_date + $1::int)::text d', [n])).rows[0].d;
const state = async () => (await as1(admin, 'select public.ops_closing_state() r')).r;
const hireRow = async (app) => (await state()).hires.find((h) => h.application_id === app);
const CONTACT = 'careers@harbour-foods.example';

before(async () => {
  ({ api, admin } = await world());
  // Sourced vacancy (employer's own careers page) → CRM lead → English draft → manual send → reply.
  const today = await days(0);
  const v = await sourcing({ action: 'intake-manual', company: 'Harbour Foods', title: 'Warehouse Supervisor', location: 'Taloja, Navi Mumbai',
    url: 'https://harbour-foods.example/careers/warehouse-supervisor', posted_on: today });
  const draft = await sourcing({ action: 'prepare', id: v.opening, email: CONTACT, contact_source: 'https://harbour-foods.example/contact' });
  await ops({ action: 'review', id: draft, state: 'approved' });
  await ops({ action: 'mark-sent', id: draft });
  await api.asService((s) => s('select public.ops_mail_inbound($1::jsonb, now())', [JSON.stringify([{ message_id: 'zd-1', from: CONTACT, subject: 'Re', summary: 'Yes, please list it', kind: 'reply' }])]));
  // Employer permission → verified work email → founder approval → published job → verified owner.
  const link = await listing({ action: 'link', email: CONTACT, opening_id: v.opening, proposal: { title: 'Warehouse Supervisor', city: 'Navi Mumbai' } });
  const token = new URL(link.url).searchParams.get('t');
  const fillBy = await days(60);
  const r = await api.asService((s) => s('select public.ops_listing_submit($1, $2::jsonb) r', [token, JSON.stringify({ decision: 'confirm', permission: 'true',
    name: 'Meera Rao', designation: 'HR Head', work_email: 'meera@harbour-foods.example',
    details: { company: 'Harbour Foods', legal_name: 'Harbour Foods Private Limited', title: 'Warehouse Supervisor', city: 'Navi Mumbai', locality: 'Taloja',
      salary_min: 25000, salary_max: 32000, salary_period: 'monthly', shift: 'Day shift, 9:00 to 18:00', vacancies: 10, fill_by: fillBy,
      skills: ['CRM'], description: 'Run inbound and outbound shifts, a team of pickers and daily stock counts at our Taloja warehouse.' } })]));
  assert.equal(r.rows[0].r, 'confirmed');
  owner = await api.signUp('employer', 'Meera Rao', { email: 'meera@harbour-foods.example' });
  await api.as(owner, (s) => s('select public.verify_listing_email($1)', [link.id]));
  jobId = await listing({ action: 'publish', id: link.id, authority: true, authority_note: 'Called the Harbour Foods office line from its website.' });
  companyId = (await api.q('select company_id from public.jobs where id = $1', [jobId])).rows[0].company_id;
  const inv = (await as1(owner, 'select public.my_listing_requests() r')).r.ownership[0];
  await api.as(owner, (s) => s('select public.accept_listing_ownership($1)', [inv.id]));
  // A second employer for isolation checks.
  rival = await makeCompany(api, admin, 'Rival Retail');
  rivalJob = await makeJob(api, admin, rival, { title: 'Store Associate' });
});

// Candidate journey through the real functions. Options stop it at any point.
async function hire(name, o = {}) {
  const c = o.cand ?? await makeCandidate(api, name, { discovery: true, skills: ['CRM'] });
  await api.as(c, (s) => s(`select public.set_consent('joining_verification', true, '2026-11-26')`));
  let app;
  if (o.direct) {
    app = (await as1(c, 'select public.apply_to_job($1) id', [o.job ?? jobId])).id;
  } else {
    const id = (await as1(owner, `select public.invite_candidate_verified($1, $2, 'Day shift, 9:00 to 18:00', 5, null) id`, [o.job ?? jobId, c.id])).id;
    await api.as(c, (s) => s('select public.respond_verified_invitation($1, true, false)', [id]));
    app = (await api.q('select id from public.applications where job_id = $1 and candidate_id = $2', [o.job ?? jobId, c.id])).rows[0].id;
    if (o.withdrawAfterAccept) { await api.as(c, (s) => s('select public.withdraw_invitation($1)', [id])); return { c, app }; }
  }
  await api.as(owner, (s) => s(`select public.transition_application($1, 'shortlisted')`, [app]));
  const iv = (await as1(owner, `select public.propose_interview($1, now() + interval '1 day', 'video', 'Google Meet') id`, [app])).id;
  await api.as(c, (s) => s(`select public.respond_to_interview($1, 'confirm')`, [iv]));
  await api.as(owner, (s) => s(`select public.transition_application($1, 'offer', null, 'Offer letter sent')`, [app]));
  if (o.ctc !== null) await api.as(owner, (s) => s('select public.set_offer_ctc($1, $2)', [app, o.ctc ?? 420000]));
  await api.as(c, (s) => s('select public.respond_to_offer($1, true)', [app]));
  if (o.stopAt === 'hired') return { c, app };
  const joined = (await as1(owner, `select public.report_hiring_milestone($1, 'joined_day_1', $2::date) id`, [app, await days(-(o.joinedDaysAgo ?? 35))])).id;
  if (o.confirmJoin !== false) await api.as(c, (s) => s('select public.confirm_hiring_milestone($1)', [joined]));
  if (o.leave) {
    const left = (await as1(owner, `select public.report_hiring_milestone($1, 'left_before_day_30', $2::date, null, $3) id`, [app, await days(-(o.joinedDaysAgo ?? 35) + 10), o.leaveTag])).id;
    await api.as(c, (s) => s('select public.confirm_hiring_milestone($1)', [left]));
    return { c, app };
  }
  if ((o.joinedDaysAgo ?? 35) >= 30 && o.confirmJoin !== false) {
    const d30 = (await as1(owner, `select public.report_hiring_milestone($1, 'retained_day_30') id`, [app])).id;
    if (o.confirm30 !== false) await api.as(c, (s) => s('select public.confirm_hiring_milestone($1)', [d30]));
  }
  return { c, app };
}

test('full journey: vacancy → CRM → listing → consent → interview → offer → verified joining → 30 days → one invoice draft', async () => {
  const { app, c: asha } = await hire('Asha Kulkarni');
  mainApp = app; mainCand = asha;
  let h = await hireRow(app);
  assert.deepEqual([h.company, h.job, h.via, h.stage, h.ctc_annual, h.joined_status, h.day30_status], ['Harbour Foods', 'Warehouse Supervisor', 'verified invitation', 'hired', 420000, 'confirmed', 'confirmed']);
  assert.deepEqual(h.blockers, [`No fee terms are saved for ${CONTACT}, who listed this vacancy`], 'missing terms block');
  assert.match(await failure(closing({ action: 'invoice', application_id: app })) ?? '', /No fee terms are saved/);

  await placement({ action: 'terms', email: CONTACT, fee_percent: 8.33, payment_days: 15, replacement_days: 30, agreed_on: await days(-40) });
  h = await hireRow(app);
  assert.deepEqual(h.blockers, ['Record where the employer agreed the terms in writing'], 'unwritten terms block');
  await placement({ action: 'terms', email: CONTACT, fee_percent: 8.33, payment_days: 15, replacement_days: 30, agreed_on: await days(-40), note: 'Signed terms by email from meera@harbour-foods.example' });
  assert.deepEqual((await hireRow(app)).blockers, []);

  const first = await closing({ action: 'invoice', application_id: app });
  assert.equal(first.created, true); assert.match(first.number, /^KS-\d{4}-\d{4}$/);
  const inv = (await api.q('select * from private.ops_invoices where application_id = $1', [app])).rows[0];
  assert.deepEqual([inv.amount_inr, Number(inv.fee_percent), inv.ctc_annual, inv.status, inv.email, inv.company, inv.role], [34986, 8.33, 420000, 'draft', CONTACT, 'Harbour Foods', 'Warehouse Supervisor']);
  assert.match(inv.note, /Signed terms by email/);
  assert.deepEqual([inv.source, inv.terms.contact, Number(inv.terms.fee_percent), inv.terms.payment_days, inv.terms.written, inv.terms.job_id],
    ['closing', CONTACT, 8.33, 15, 'Signed terms by email from meera@harbour-foods.example', jobId], 'the applicable terms are saved with the draft');

  // Retries never duplicate (sequential here; parallel on the real-Postgres CI job).
  const again = api.db.real
    ? await Promise.all([1, 2, 3].map(() => closing({ action: 'invoice', application_id: app })))
    : [await closing({ action: 'invoice', application_id: app }), await closing({ action: 'invoice', application_id: app })];
  assert.ok(again.every((x) => x.number === first.number && x.created === false));
  assert.equal((await api.q('select count(*)::int n from private.ops_invoices where application_id = $1', [app])).rows[0].n, 1);
  assert.ok(await failure(api.q(`insert into private.ops_invoices (number, application_id, email, company, role, candidate_name, joining_date, ctc_annual, fee_percent, amount_inr, due_on)
    values ('KS-DUP', $1, 'x', 'x', 'x', 'x', current_date, 1, 1, 1, current_date)`, [app])), 'unique per application');

  // One timeline from the sourced vacancy to the invoice.
  const tl = (await as1(admin, 'select public.ops_hire_timeline($1) r', [app])).r.map((e) => e.what);
  for (const step of ['Vacancy found', 'CRM · created', 'CRM · sent', 'CRM · reply', 'CRM · listing-link', 'CRM · permission', 'CRM · published',
    'Invitation · sent', 'Invitation · accepted', 'Application', 'Stage · shortlisted', 'Interview · confirmed', 'Stage · interview', 'Stage · offer',
    'Offer made', 'Offer CTC recorded', 'Offer accepted', 'Joined (day 1)', 'Still working at day 30', `Invoice draft ${first.number}`])
    assert.ok(tl.includes(step), `timeline has ${step}`);
  assert.ok(tl.indexOf('Vacancy found') < tl.indexOf('CRM · published') && tl.indexOf('CRM · published') < tl.indexOf(`Invoice draft ${first.number}`));
  const crm = (await api.q(`select kind, detail from private.ops_lead_events where email = $1 and kind in ('hiring', 'invoice') order by id`, [CONTACT])).rows;
  assert.ok(crm.some((e) => e.kind === 'hiring' && /Joined \(day 1\) · confirmed/.test(e.detail)), 'milestones in CRM history');
  assert.ok(crm.some((e) => e.kind === 'invoice' && e.detail.includes(first.number)));
});

test('blocked: withdrawal, early departure, incomplete 30 days, unverified joining, missing CTC, no acceptance', async () => {
  const cases = [
    ['Withdrew Early', { withdrawAfterAccept: true }, /The candidate withdrew/],
    ['Left Early', { leave: true, leaveTag: 'early_exit_resigned' }, /left before day 30/],
    ['Too Recent', { joinedDaysAgo: 10 }, /30-day period ends on .*Day 30 is not confirmed yet/],
    ['Join Pending', { confirmJoin: false }, /Joining is not verified yet \(pending\)/],
    ['Day30 Pending', { confirm30: false }, /Day 30 is not confirmed yet/],
    ['No Ctc', { ctc: null }, /offered annual CTC is not recorded/],
    ['Only Hired', { stopAt: 'hired' }, /Joining is not recorded/],
  ];
  for (const [name, o, why] of cases) {
    const r = await hire(name, o);
    const msg = await failure(closing({ action: 'invoice', application_id: r.app }));
    assert.match(msg ?? '', /Not ready to invoice/, name);
    assert.match(msg, why, `${name}: ${msg}`);
    assert.equal((await api.q('select count(*)::int n from private.ops_invoices where application_id = $1', [r.app])).rows[0].n, 0, name);
  }
  const early = (await hire('Day30 Early', { joinedDaysAgo: 5 })).app;
  assert.match(await failure(api.as(owner, (s) => s(`select public.report_hiring_milestone($1, 'retained_day_30')`, [early]))) ?? '', /Day 30 has not been reached/);
});

test('a direct application follows the same rules; the CTC locks at joining', async () => {
  const { app } = await hire('Direct Applicant', { direct: true });
  assert.equal((await hireRow(app)).via, 'own application');
  assert.match(await failure(api.as(owner, (s) => s('select public.set_offer_ctc($1, 500000)', [app]))) ?? '', /locked once joining/);
  const r = await closing({ action: 'invoice', application_id: app });
  assert.equal(r.created, true);
  assert.equal((await api.q('select amount_inr from private.ops_invoices where application_id = $1', [app])).rows[0].amount_inr, 34986);
});

test('each employer sees only its own records; candidates and employers cannot reach Admin billing', async () => {
  const outsider = await makeCandidate(api, 'Outsider');
  assert.match(await failure(api.as(rival.owner, (s) => s('select public.set_offer_ctc($1, 900000)', [mainApp]))) ?? '', /Application not found/);
  assert.match(await failure(as1(rival.owner, 'select public.company_hires($1) r', [companyId])) ?? '', /Company not found/);
  assert.deepEqual((await as1(rival.owner, 'select public.company_hires($1) r', [rival.companyId])).r, []);
  assert.equal((await api.as(rival.owner, (s) => s('select count(*)::int n from public.hiring_milestones where application_id = $1', [mainApp]))).rows[0].n, 0, 'RLS hides milestones');
  assert.match(await failure(api.as(rival.owner, (s) => s(`select public.report_hiring_milestone($1, 'joined_day_1')`, [mainApp]))) ?? '', /Application not found/);
  for (const who of [owner, rival.owner, outsider]) {
    assert.ok(await failure(as1(who, 'select public.ops_closing_state() r')), 'closing state is admin-only');
    assert.ok(await failure(closing({ action: 'invoice', application_id: mainApp }, who)), 'invoicing is admin-only');
    assert.ok(await failure(as1(who, 'select public.ops_hire_timeline($1) r', [mainApp])));
    assert.ok(await failure(api.as(who, (s) => s('select * from private.ops_invoices'))));
  }
  // The employer sees its own hire; the invoice only once the founder marks it sent.
  let mine = (await as1(owner, 'select public.company_hires($1) r', [companyId])).r.find((h) => h.application_id === mainApp);
  assert.deepEqual([mine.ctc_annual, mine.joined_status, mine.day30_status, mine.invoice], [420000, 'confirmed', 'confirmed', null]);
  const inv = (await api.q('select id from private.ops_invoices where application_id = $1', [mainApp])).rows[0];
  await placement({ action: 'invoice-status', id: inv.id, status: 'sent' });
  mine = (await as1(owner, 'select public.company_hires($1) r', [companyId])).r.find((h) => h.application_id === mainApp);
  assert.equal(mine.invoice.status, 'sent');
  assert.equal((await as1(admin, 'select public.ops_closing_state() r')).r.hires.filter((h) => h.company === 'Rival Retail').length, 0, 'only onboarded employers');
  assert.ok(rivalJob);
});

// ---- Regressions (review of PR #59) -------------------------------------------------------------------------------
async function legacyPlacement(cand, o = {}) {
  const req = await placement({ action: 'requirement', email: CONTACT, title: o.title ?? 'Warehouse Supervisor', city: 'Navi Mumbai', skills: ['CRM'] });
  await placement({ action: 'suggest', id: req });
  const pl = (await as1(admin, 'select public.ops_placement_state() r')).r.placements.find((x) => x.requirement_id === req && x.candidate.headline === cand.headline);
  assert.ok(pl, 'suggested');
  await placement({ action: 'ask', id: pl.id });
  await api.as(cand, (s) => s('select public.respond_placement($1, true)', [pl.id]));
  await placement({ action: 'share', id: pl.id });
  await placement({ action: 'stage', id: pl.id, stage: 'offer', ctc_annual: 420000 });
  await placement({ action: 'stage', id: pl.id, stage: 'joined', joining_date: await days(0) });
  return pl.id;
}
let legacyHeadline = 0;
const legacyCandidate = async () => makeCandidate(api, `Legacy ${++legacyHeadline}`, { discovery: true, skills: ['CRM'], headline: `Legacy headline ${legacyHeadline}` }).then((c) => Object.assign(c, { headline: `Legacy headline ${legacyHeadline}` }));

test('legacy Placements path: no invoice on the day of joining, nor without a confirmed KaamSetu hire', async () => {
  const c = await legacyCandidate();
  const pl = await legacyPlacement(c);
  assert.match(await failure(placement({ action: 'invoice', id: pl })) ?? '', /Not ready to invoice: joining and day 30 must be recorded and confirmed in KaamSetu/);
  // With a KaamSetu application that joined only 10 days ago, the shared rules block it too.
  await hire('unused', { cand: c, direct: true, joinedDaysAgo: 10 });
  assert.match(await failure(placement({ action: 'invoice', id: pl })) ?? '', /30-day period ends on/);
  assert.equal((await api.q('select count(*)::int n from private.ops_invoices where candidate_id = $1 or placement_id = $2', [c.id, pl])).rows[0].n, 0);
});

test('the same hire through both paths gets one draft, whichever path goes first', async () => {
  const a = await legacyCandidate();
  const plA = await legacyPlacement(a);
  const { app: appA } = await hire('unused', { cand: a, direct: true });
  const viaPlacements = await placement({ action: 'invoice', id: plA });
  const viaClosing = await closing({ action: 'invoice', application_id: appA });
  assert.deepEqual([viaClosing.number, viaClosing.created], [viaPlacements, false]);
  let rows = (await api.q('select source, placement_id, application_id from private.ops_invoices where candidate_id = $1', [a.id])).rows;
  assert.deepEqual(rows, [{ source: 'placements', placement_id: plA, application_id: appA }]);

  const b = await legacyCandidate();
  const plB = await legacyPlacement(b);
  const { app: appB } = await hire('unused', { cand: b, direct: true });
  const first = await closing({ action: 'invoice', application_id: appB });
  assert.equal(first.created, true);
  assert.equal(await placement({ action: 'invoice', id: plB }), first.number, 'Placements returns the existing draft');
  rows = (await api.q('select source, placement_id from private.ops_invoices where candidate_id = $1', [b.id])).rows;
  assert.deepEqual(rows, [{ source: 'closing', placement_id: plB }], 'linked, not duplicated');
});

test('auto-confirmed joining or day 30 does not qualify until KaamSetu records a decision', async () => {
  const { c, app } = await hire('Silent Employer', { confirmJoin: false });
  await api.q(`update public.hiring_milestones set reported_at = now() - interval '8 days' where application_id = $1 and kind = 'joined_day_1'`, [app]);
  assert.ok((await api.asService((s) => s('select public.hiring_milestones_auto_confirm() n'))).rows[0].n >= 1);
  const joined = (await api.q(`select id, status, confirmed_via from public.hiring_milestones where application_id = $1 and kind = 'joined_day_1'`, [app])).rows[0];
  assert.deepEqual([joined.status, joined.confirmed_via], ['confirmed', 'auto']);
  const d30 = (await as1(owner, `select public.report_hiring_milestone($1, 'retained_day_30') id`, [app])).id;
  await api.q(`update public.hiring_milestones set reported_at = now() - interval '8 days' where id = $1`, [d30]);
  await api.asService((s) => s('select public.hiring_milestones_auto_confirm()'));
  const msg = await failure(closing({ action: 'invoice', application_id: app }));
  assert.match(msg ?? '', /Joining was confirmed only because nobody replied in 7 days/);
  assert.match(msg, /Day 30 was confirmed only because nobody replied in 7 days/);
  assert.match(await failure(closing({ action: 'decide', milestone_id: joined.id, reason: 'short' })) ?? '', /at least 10 characters/);
  assert.ok(await failure(closing({ action: 'decide', milestone_id: joined.id, reason: 'Checked the payslip' }, owner)), 'admin only');
  await closing({ action: 'decide', milestone_id: joined.id, reason: 'Saw the joining letter and first attendance sheet.' });
  assert.match(await failure(closing({ action: 'invoice', application_id: app })) ?? '', /Day 30 was confirmed only because/);
  await closing({ action: 'decide', milestone_id: d30, reason: 'Employer HR confirmed by phone on the listed number.' });
  assert.match(await failure(closing({ action: 'decide', milestone_id: d30, reason: 'Second decision attempt here.' })) ?? '', /Only a pending or automatically confirmed/);
  assert.equal((await closing({ action: 'invoice', application_id: app })).created, true);
  assert.equal((await api.q(`select resolution_reason from public.hiring_milestones where id = $1`, [d30])).rows[0].resolution_reason, 'Employer HR confirmed by phone on the listed number.');
  assert.ok(c);
});

test('one company, two contacts with different written terms: each hire uses the terms of the contact who listed its vacancy', async () => {
  const B = 'hiring@harbour-foods.example';
  await ops({ action: 'lead', email: B, company: 'Harbour Foods', role: 'Dispatch Lead', location: 'Navi Mumbai', source: 'https://harbour-foods.example/careers', observed: await days(0) });
  const link = await listing({ action: 'link', email: B, proposal: { title: 'Dispatch Lead', city: 'Navi Mumbai' } });
  const fillBy = await days(60);
  await api.asService((s) => s('select public.ops_listing_submit($1, $2::jsonb)', [new URL(link.url).searchParams.get('t'), JSON.stringify({ decision: 'confirm', permission: 'true',
    name: 'Meera Rao', designation: 'HR Head', work_email: 'meera@harbour-foods.example',
    details: { company: 'Harbour Foods', legal_name: 'Harbour Foods Private Limited', title: 'Dispatch Lead', city: 'Navi Mumbai', salary_min: 30000, salary_max: 36000,
      salary_period: 'monthly', shift: 'Night shift, 21:00 to 06:00', vacancies: 2, fill_by: fillBy, skills: ['CRM'], description: 'Lead the night dispatch team, route planning and handover reports at the Taloja warehouse.' } })]));
  await api.as(owner, (s) => s('select public.verify_listing_email($1)', [link.id]));
  const job2 = await listing({ action: 'publish', id: link.id, authority: true, authority_note: 'Same HR head, confirmed by phone again.' });
  assert.equal((await api.q('select company_id from public.jobs where id = $1', [job2])).rows[0].company_id, companyId, 'same company');
  const { app } = await hire('Dispatch Hire', { job: job2 });
  assert.match(await failure(closing({ action: 'invoice', application_id: app })) ?? '', new RegExp(`No fee terms are saved for ${B}`), 'A\'s terms are not used for B\'s vacancy');
  await placement({ action: 'terms', email: B, fee_percent: 7, payment_days: 30, agreed_on: await days(-20), note: 'Terms email from hiring@harbour-foods.example' });
  const r = await closing({ action: 'invoice', application_id: app });
  const inv = (await api.q('select amount_inr, fee_percent, email, terms, due_on::text from private.ops_invoices where number = $1', [r.number])).rows[0];
  assert.deepEqual([inv.amount_inr, Number(inv.fee_percent), inv.email, inv.terms.contact, inv.terms.payment_days], [29400, 7, B, B, 30]);
  const main = (await api.q('select fee_percent, email from private.ops_invoices where application_id = $1', [mainApp])).rows[0];
  assert.deepEqual([Number(main.fee_percent), main.email], [8.33, CONTACT], 'the first vacancy keeps its own terms');
  // The candidate already invoiced for the first vacancy is hired again for the second: still one draft per hire.
  const { app: again } = await hire('unused', { cand: mainCand, direct: true, job: job2 });
  const first = (await api.q('select number from private.ops_invoices where application_id = $1', [mainApp])).rows[0].number;
  assert.match(await failure(closing({ action: 'invoice', application_id: again })) ?? '', new RegExp(`Same hire as invoice ${first}`));
  // Later changes to the terms do not change an existing draft.
  await placement({ action: 'terms', email: B, fee_percent: 9, payment_days: 30, agreed_on: await days(-1), note: 'Revised terms' });
  assert.equal(Number((await api.q('select terms from private.ops_invoices where number = $1', [r.number])).rows[0].terms.fee_percent), 7);
});

// ---- Second review of PR #59: exact links, one draft per actual hire, rehires, sending re-check -------------------
const invoicesOf = async (cand) => (await api.q(`select number, application_id, placement_id, source, status from private.ops_invoices where candidate_id = $1 order by created_at`, [cand.id])).rows;
const links = async (pl) => (await as1(admin, 'select public.ops_placement_link_options($1) r', [pl])).r;
async function secondJob(title) {
  const l = await listing({ action: 'link', email: CONTACT, proposal: { title, city: 'Navi Mumbai' } });
  const fill = await days(60);
  await api.asService((s) => s('select public.ops_listing_submit($1, $2::jsonb)', [new URL(l.url).searchParams.get('t'), JSON.stringify({ decision: 'confirm', permission: 'true',
    name: 'Meera Rao', designation: 'HR Head', work_email: 'meera@harbour-foods.example',
    details: { company: 'Harbour Foods', legal_name: 'Harbour Foods Private Limited', title, city: 'Navi Mumbai', salary_min: 20000, salary_max: 26000,
      salary_period: 'monthly', shift: 'Day shift, 9:00 to 18:00', vacancies: 2, fill_by: fill, skills: ['CRM'], description: 'Support the warehouse team with stock checks, packing and daily dispatch reports at Taloja.' } })]));
  await api.as(owner, (s) => s('select public.verify_listing_email($1)', [l.id]));
  return listing({ action: 'publish', id: l.id, authority: true, authority_note: 'Same HR head, confirmed on the office line.' });
}

test('one hire reached through both screens: one draft, and the placement is linked to that exact application', async () => {
  const c = await legacyCandidate();
  const pl = await legacyPlacement(c);
  const { app } = await hire('unused', { cand: c, direct: true });
  assert.equal((await links(pl)).choices.length, 1);
  const results = api.db.real
    ? await Promise.all([placement({ action: 'invoice', id: pl }), closing({ action: 'invoice', application_id: app }), placement({ action: 'invoice', id: pl }), closing({ action: 'invoice', application_id: app })])
    : [await placement({ action: 'invoice', id: pl }), await closing({ action: 'invoice', application_id: app }), await placement({ action: 'invoice', id: pl })];
  const numbers = new Set(results.map((r) => (typeof r === 'string' ? r : r.number)));
  assert.equal(numbers.size, 1, 'every retry on either screen returns one number');
  const rows = await invoicesOf(c);
  assert.equal(rows.length, 1); assert.deepEqual([rows[0].application_id, rows[0].placement_id], [app, pl]);
  assert.equal((await links(pl)).linked, app, 'linked to the exact application');
});

test('two vacancies for the same candidate at one company: the placement needs an explicit choice, and only one draft results', async () => {
  const c = await legacyCandidate();
  const pl = await legacyPlacement(c);
  const jobB = await secondJob('Packing Supervisor');
  const { app: appA } = await hire('unused', { cand: c, direct: true });
  const { app: appB } = await hire('unused', { cand: c, direct: true, job: jobB, joinedDaysAgo: 34 });
  assert.equal((await links(pl)).choices.length, 2);
  assert.match(await failure(placement({ action: 'invoice', id: pl })) ?? '', /Choose which KaamSetu application this placement is \(the candidate has 2/);
  assert.equal((await invoicesOf(c)).length, 0, 'ambiguity creates nothing');
  const other = await makeCandidate(api, 'Not This Person');
  const otherApp = (await as1(other, 'select public.apply_to_job($1) id', [jobId])).id;
  assert.match(await failure(placement({ action: 'link-application', id: pl, application_id: otherApp })) ?? '', /Choose one of this candidate/);
  await placement({ action: 'link-application', id: pl, application_id: appB });
  const n = await placement({ action: 'invoice', id: pl });
  assert.equal((await invoicesOf(c))[0].application_id, appB);
  // The other vacancy is the same actual hire (joining windows overlap): no second draft on either screen.
  assert.match(await failure(closing({ action: 'invoice', application_id: appA })) ?? '', new RegExp(`Same hire as invoice ${n}`));
  assert.match(await failure(placement({ action: 'link-application', id: pl, application_id: appA })) ?? '', /already has an invoice for another application/);
  assert.equal((await invoicesOf(c)).length, 1);
});

test('a separately verified rehire is billed only when the written terms allow a rehire fee', async () => {
  const { c, app: first } = await hire('Rehire Candidate', { joinedDaysAgo: 80 });
  // Terms for CONTACT already exist (8.33%, rehire not allowed) from the journey test.
  const n1 = (await closing({ action: 'invoice', application_id: first })).number;
  const jobR = await secondJob('Inventory Lead');
  const { app: again } = await hire('unused', { cand: c, direct: true, job: jobR, joinedDaysAgo: 35 });
  assert.match(await failure(closing({ action: 'invoice', application_id: again })) ?? '', new RegExp(`rehire after invoice ${n1}, and the written terms for ${CONTACT} do not allow a rehire fee`));
  await placement({ action: 'terms', email: CONTACT, fee_percent: 8.33, payment_days: 15, replacement_days: 30, agreed_on: await days(-40),
    note: 'Signed terms by email from meera@harbour-foods.example; rehires are billed again', rehire_fee: true });
  const r = await closing({ action: 'invoice', application_id: again });
  assert.equal(r.created, true);
  const rows = await invoicesOf(c);
  assert.deepEqual(rows.map((x) => x.application_id), [first, again]);
  assert.equal((await api.q('select terms from private.ops_invoices where number = $1', [r.number])).rows[0].terms.rehire_fee, true);
  // Its own joining must be verified too: a rehire with only silence-confirmed joining is blocked.
  const jobS = await secondJob('Loading Supervisor');
  const { app: third } = await hire('unused', { cand: c, direct: true, job: jobS, joinedDaysAgo: 0, stopAt: 'hired' });
  assert.match(await failure(closing({ action: 'invoice', application_id: third })) ?? '', /Joining is not recorded/);
  await placement({ action: 'terms', email: CONTACT, fee_percent: 8.33, payment_days: 15, replacement_days: 30, agreed_on: await days(-40), note: 'Signed terms by email from meera@harbour-foods.example' });
});

test('a draft cannot be marked sent after its hire stops being eligible', async () => {
  const { app } = await hire('Changed Later');
  const n = (await closing({ action: 'invoice', application_id: app })).number;
  const inv = (await api.q('select id from private.ops_invoices where number = $1', [n])).rows[0].id;
  // The written-terms record is removed (note cleared) after the draft was made.
  await placement({ action: 'terms', email: CONTACT, fee_percent: 8.33, payment_days: 15, agreed_on: await days(-40) });
  assert.match(await failure(placement({ action: 'invoice-status', id: inv, status: 'sent' })) ?? '', /eligibility changed after this draft was made: Record where the employer agreed the terms in writing/);
  await placement({ action: 'terms', email: CONTACT, fee_percent: 8.33, payment_days: 15, replacement_days: 30, agreed_on: await days(-40), note: 'Signed terms by email from meera@harbour-foods.example' });
  // The company is suspended after the draft was made.
  await api.as(admin, (s) => s(`select public.admin_review_company($1, 'suspend', 'QA: documents under review')`, [companyId]));
  assert.match(await failure(placement({ action: 'invoice-status', id: inv, status: 'sent' })) ?? '', /The company is not active/);
  assert.equal((await api.q('select status from private.ops_invoices where id = $1', [inv])).rows[0].status, 'draft');
  await api.as(admin, (s) => s(`select public.admin_review_company($1, 'restore', 'QA: documents checked')`, [companyId]));
  await placement({ action: 'invoice-status', id: inv, status: 'sent' });
  assert.equal((await api.q('select status from private.ops_invoices where id = $1', [inv])).rows[0].status, 'sent');
  // Void stays possible whatever happens.
  await placement({ action: 'invoice-status', id: inv, status: 'void' });
});

// ---- Third review: a later rehire never blocks an earlier valid draft; overlap is checked in either order ------------
const sendDraft = async (number) => {
  const id = (await api.q('select id from private.ops_invoices where number = $1', [number])).rows[0].id;
  await placement({ action: 'invoice-status', id, status: 'sent' });
  return (await api.q('select status from private.ops_invoices where id = $1', [id])).rows[0].status;
};
const writtenTerms = (rehire) => placement({ action: 'terms', email: CONTACT, fee_percent: 8.33, payment_days: 15, replacement_days: 30, agreed_on: '2026-10-01',
  note: rehire ? 'Signed terms by email from meera@harbour-foods.example; rehires are billed again' : 'Signed terms by email from meera@harbour-foods.example', rehire_fee: rehire });

test('original draft, then an eligible later rehire draft: both can be marked sent', async () => {
  await writtenTerms(true);
  const jobO = await secondJob('Shift Supervisor');
  const { c, app: original } = await hire('Original Then Rehire', { job: jobO, joinedDaysAgo: 85 });
  const n1 = (await closing({ action: 'invoice', application_id: original })).number;
  const job2 = await secondJob('Yard Supervisor');
  const { app: rehire } = await hire('unused', { cand: c, direct: true, job: job2, joinedDaysAgo: 40 });
  const n2 = (await closing({ action: 'invoice', application_id: rehire })).number;
  assert.notEqual(n1, n2);
  assert.deepEqual((await api.q('select private.invoice_blockers($1) b', [original])).rows[0].b, [], 'the earlier draft stays eligible');
  assert.equal(await sendDraft(n1), 'sent', 'the earlier draft is not blocked by the later rehire');
  assert.equal(await sendDraft(n2), 'sent');
  await writtenTerms(false);
});

test('overlapping joining windows are the same hire in either order; only earlier hires decide rehire terms', async () => {
  await writtenTerms(false);
  const jobL = await secondJob('Dock Supervisor');
  const { c, app: later } = await hire('Either Order', { job: jobL, joinedDaysAgo: 35 });
  const nLater = (await closing({ action: 'invoice', application_id: later })).number;
  // An application that joined 15 days EARLIER than the invoiced one overlaps it: same hire, no second draft.
  const job2 = await secondJob('Cold Store Lead');
  const { app: earlier } = await hire('unused', { cand: c, direct: true, job: job2, joinedDaysAgo: 50 });
  assert.match(await failure(closing({ action: 'invoice', application_id: earlier })) ?? '', new RegExp(`Same hire as invoice ${nLater}`));
  // A non-overlapping EARLIER hire (joined 80 days before) is the first hire, not a rehire: no rehire fee needed.
  const d = await makeCandidate(api, 'First Hire Invoiced Last', { discovery: true, skills: ['CRM'] });
  const job3 = await secondJob('Receiving Clerk');
  const { app: recent } = await hire('unused', { cand: d, direct: true, job: job3, joinedDaysAgo: 35 });
  await writtenTerms(true);
  const nRecent = (await closing({ action: 'invoice', application_id: recent })).number;   // no earlier invoice yet, so no rehire fee is needed
  await writtenTerms(false);
  const job4 = await secondJob('Stock Auditor');
  const { app: first } = await hire('unused', { cand: d, direct: true, job: job4, joinedDaysAgo: 85 });
  const r = await closing({ action: 'invoice', application_id: first });
  assert.equal(r.created, true, 'an earlier hire is never treated as a rehire of a later one');
  assert.equal(await sendDraft(r.number), 'sent');
  // The later one is now a rehire of the earlier hire; under terms without a rehire fee it can no longer be sent.
  assert.match(await failure(sendDraft(nRecent)) ?? '', /rehire after invoice .*do not allow a rehire fee/);
});
