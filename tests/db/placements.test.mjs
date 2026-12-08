// Candidate sourcing and closing (migration 202612110001): opted-in matching, candidate permission before any identity
// is revealed, the interview → offer → joining → 30-day pipeline, and invoice drafts only on agreed terms.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate } from './fixtures.mjs';

let api, admin, reqId, open, far, outsider;
const act = (body, who = admin) => api.as(who, async (s) => (await s('select public.ops_placement_action($1::jsonb) r', [JSON.stringify(body)])).rows[0].r);
const state = async () => (await api.as(admin, (s) => s('select public.ops_placement_state() s'))).rows[0].s;
const mine = async (who) => (await api.as(who, (s) => s('select public.my_placement_requests() r'))).rows[0].r;
const respond = (who, id, allow) => api.as(who, async (s) => (await s('select public.respond_placement($1, $2) r', [id, allow])).rows[0].r);
const row = (cand, s) => s.placements.find((p) => p.candidate.headline === cand);

before(async () => {
  ({ api, admin } = await world());
  await api.as(admin, (s) => s('select public.ops_action($1::jsonb)', [JSON.stringify({ action: 'lead', email: 'hr@place.example', company: 'Place Co',
    role: 'Customer Support', location: 'Navi Mumbai', source: 'https://place.example/careers', observed: '2026-12-08' })]));
  open = await makeCandidate(api, 'Open Asha', { headline: 'Open Asha CRM', discovery: true, salary: 500000 });
  await makeCandidate(api, 'Private Ravi', { headline: 'Private Ravi CRM', discovery: false });
  far = await makeCandidate(api, 'Pune Meera', { headline: 'Pune Meera CRM', discovery: true, city: 'Pune' });
  outsider = await makeCandidate(api, 'Outsider');
  await api.q('update public.candidate_profiles set notice_days = 30 where user_id = $1', [open.id]);
});

test('only admins reach the pipeline; internals are not callable', async () => {
  assert.match(await failure(api.as(outsider, (s) => s('select public.ops_placement_state()'))), /Not authorised/);
  assert.match(await failure(act({ action: 'suggest', id: '00000000-0000-0000-0000-000000000000' }, outsider)), /Not authorised/);
  assert.match(await failure(api.as(admin, (s) => s('select * from private.ops_match(gen_random_uuid())'))), /permission denied/);
  assert.match(await failure(act({ action: 'requirement', email: 'nobody@x.example', title: 'Agent' })), /Leads first/);
});

test('matching suggests only opted-in candidates who fit, without names or contacts', async () => {
  reqId = await act({ action: 'requirement', email: 'hr@place.example', title: 'Customer Support Executive', city: 'Navi Mumbai',
    skills: ['CRM', 'Customer support'], min_months: 12, salary_max: 600000, notice_max: 45, vacancies: 1 });
  assert.equal(await act({ action: 'suggest', id: reqId }), 1, 'Pune (no relocation) and the private profile are excluded');
  assert.equal(await act({ action: 'suggest', id: reqId }), 0, 'suggesting again adds no duplicates');
  const s = await state();
  const p = row('Open Asha CRM', s);
  assert.ok(p.score >= 90, `score ${p.score}`);
  assert.equal(p.candidate.name, undefined); assert.equal(p.candidate.email, undefined); assert.equal(p.candidate.phone, undefined);
  assert.ok(!s.placements.some((x) => ['Private Ravi CRM', 'Pune Meera CRM'].includes(x.candidate.headline)));
  await api.q(`update public.candidate_profiles set relocation = 'anywhere_india' where user_id = $1`, [far.id]);
  assert.equal(await act({ action: 'suggest', id: reqId }), 1, 'willing to relocate now matches');
});

test('identity stays hidden until the candidate allows it; declining and withdrawing are respected', async () => {
  let p = row('Open Asha CRM', await state());
  assert.match(await failure(act({ action: 'share', id: p.id })), /not allowed sharing/);
  await act({ action: 'ask', id: p.id });
  const note = (await api.q(`select title, body from public.notifications where recipient_id = $1 and kind = 'placement.permission'`, [open.id])).rows[0];
  assert.match(note.body, /only if you allow it/);
  const req = (await mine(open))[0];
  assert.deepEqual([req.stage, req.company, req.title], ['asked', 'Place Co', 'Customer Support Executive']);
  assert.match(await failure(respond(outsider, p.id, true)), /no longer available/, 'another user cannot answer');
  assert.equal(await respond(open, p.id, true), 'consented');
  const card = await act({ action: 'share', id: p.id });
  assert.equal(card.name, 'Open Asha'); assert.ok(card.email);
  assert.equal(row('Open Asha CRM', await state()).stage, 'shared');
  assert.equal((await api.q(`select count(*)::int n from private.audit_events where action = 'ops.placement.share'`)).rows[0].n, 1);

  const m = row('Pune Meera CRM', await state());
  await act({ action: 'ask', id: m.id });
  assert.equal(await respond(far, m.id, false), 'declined');
  assert.match(await failure(act({ action: 'share', id: m.id })), /not allowed sharing/);
  assert.match(await failure(respond(far, m.id, true)), /no longer available/, 'a decline is final for this request');
});

test('pipeline steps need their facts, the 30-day check waits 30 days, invoices need agreed terms', async () => {
  const p = row('Open Asha CRM', await state());
  assert.match(await failure(act({ action: 'stage', id: p.id, stage: 'joined', joining_date: '2026-12-01' })), /not possible from shared/);
  assert.match(await failure(act({ action: 'stage', id: p.id, stage: 'interview' })), /interview date/);
  await act({ action: 'stage', id: p.id, stage: 'interview', interview_at: '2026-12-10T11:00:00+05:30' });
  assert.match(await failure(act({ action: 'stage', id: p.id, stage: 'offer' })), /annual CTC/);
  await act({ action: 'stage', id: p.id, stage: 'offer', ctc_annual: 480000 });
  await act({ action: 'stage', id: p.id, stage: 'joined', joining_date: '2026-11-01' });
  const s = await state();
  assert.equal(row('Open Asha CRM', s).check_due, true);
  assert.equal(s.requirements.find((r) => r.id === reqId).status, 'filled', 'one vacancy filled');
  assert.match(await failure(act({ action: 'invoice', id: p.id })), /fee terms/);
  assert.match(await failure(act({ action: 'terms', email: 'hr@place.example', fee_percent: 45, agreed_on: '2026-12-01' })), /Check the numbers/);
  await act({ action: 'terms', email: 'hr@place.example', fee_percent: 8.33, payment_days: 15, agreed_on: '2026-12-01' });
  const number = await act({ action: 'invoice', id: p.id });
  assert.match(number, /^KS-\d{4}-0001$/);
  const inv = (await state()).invoices[0];
  assert.deepEqual([inv.amount_inr, inv.status, inv.candidate_name], [39984, 'draft', 'Open Asha']);
  assert.match(await failure(act({ action: 'invoice', id: p.id })), /already has an invoice/);
  await act({ action: 'invoice-status', id: inv.id, status: 'sent' });
  assert.match(await failure(act({ action: 'invoice-status', id: inv.id, status: 'sent' })), /cannot move/);
  await act({ action: 'stage', id: p.id, stage: 'retained' });
  const hist = (await api.as(admin, (s) => s('select public.ops_placement_history($1) h', [p.id]))).rows[0].h.map((e) => e.stage);
  assert.deepEqual(hist.reverse(), ['suggested', 'asked', 'consented', 'shared', 'interview', 'offer', 'joined', 'retained']);
});

test('the 30-day check cannot be recorded early and a candidate can withdraw before joining', async () => {
  const c = await makeCandidate(api, 'Early Joiner', { headline: 'Early Joiner CRM', discovery: true });
  const r2 = await act({ action: 'requirement', email: 'hr@place.example', title: 'Support Lead', city: 'Navi Mumbai', skills: ['CRM'] });
  await act({ action: 'suggest', id: r2 });
  const p = (await state()).placements.find((x) => x.requirement_id === r2 && x.candidate.headline === 'Early Joiner CRM');
  await act({ action: 'ask', id: p.id });
  await respond(c, p.id, true);
  await act({ action: 'share', id: p.id });
  await act({ action: 'stage', id: p.id, stage: 'offer', ctc_annual: 400000 });
  assert.equal(await respond(c, p.id, false), 'withdrawn');
  assert.match(await failure(act({ action: 'stage', id: p.id, stage: 'joined', joining_date: '2026-12-08' })), /not possible from withdrawn/);
  const other = (await state()).placements.find((x) => x.requirement_id === r2 && x.stage === 'suggested');
  assert.ok(other, 'another suggested candidate exists');
  {
    const today = (await state()).today;
    await api.q(`update private.ops_placements set stage = 'joined', joining_date = $2::date - 5 where id = $1`, [other.id, today]);
    assert.match(await failure(act({ action: 'stage', id: other.id, stage: 'retained' })), /30-day check is due/);
  }
});
