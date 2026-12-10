// Phase D (migration 202612170001): one vacancy, employer and candidate from sourcing to one invoice draft, through the
// real functions only (no direct inserts into the journey), with synthetic data. Also: retries, withdrawal, early
// departure, missing or unwritten terms, an incomplete 30-day period, unverified joining, and employer isolation.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate, makeCompany, makeJob } from './fixtures.mjs';

let api, admin, owner, companyId, jobId, rival, rivalJob, mainApp;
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
  const c = await makeCandidate(api, name, { discovery: true, skills: ['CRM'] });
  await api.as(c, (s) => s(`select public.set_consent('joining_verification', true, '2026-11-26')`));
  let app;
  if (o.direct) {
    app = (await as1(c, 'select public.apply_to_job($1) id', [jobId])).id;
  } else {
    const id = (await as1(owner, `select public.invite_candidate_verified($1, $2, 'Day shift, 9:00 to 18:00', 5, null) id`, [jobId, c.id])).id;
    await api.as(c, (s) => s('select public.respond_verified_invitation($1, true, false)', [id]));
    app = (await api.q('select id from public.applications where job_id = $1 and candidate_id = $2', [jobId, c.id])).rows[0].id;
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
  const { app } = await hire('Asha Kulkarni');
  mainApp = app;
  let h = await hireRow(app);
  assert.deepEqual([h.company, h.job, h.via, h.stage, h.ctc_annual, h.joined_status, h.day30_status], ['Harbour Foods', 'Warehouse Supervisor', 'verified invitation', 'hired', 420000, 'confirmed', 'confirmed']);
  assert.deepEqual(h.blockers, ['No fee terms are saved for this employer'], 'missing terms block');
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
