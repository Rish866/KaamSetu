// Founder operations in Supabase (migration 202612090001): admin-only access, validation, CRM opt-outs, follow-up drafts,
// emergency pause, worker processing and the video queue. Mirrors business-ops/smoke.mjs for the old local server.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate, makeCompany } from './fixtures.mjs';

let api, admin, moderator;
const act = (who, body) => api.as(who, async (s) => (await s('select public.ops_action($1::jsonb) r', [JSON.stringify(body)])).rows[0].r);
const state = async (who = admin) => (await api.as(who, (s) => s('select public.ops_state() s'))).rows[0].s;
const tick = async () => (await api.asService((s) => s('select public.ops_tick() r'))).rows[0].r;
const task = async (id) => (await api.q('select * from private.ops_tasks where id = $1', [id])).rows[0];
const today = async () => (await api.q('select private.ops_today()::text d')).rows[0].d;
const lead = (o = {}) => ({ action: 'lead', email: 'HR@Example-Logistics.in', company: 'Example Logistics', role: 'Warehouse Associate',
  location: 'Taloja, Navi Mumbai', source: 'https://www.example-logistics.in/careers', observed: '2026-12-08', ...o });

before(async () => {
  ({ api, admin } = await world());
  moderator = await api.signUp('candidate', 'Ops Moderator'); await api.grantAdmin(moderator, 'moderator');
});

test('only platform admins can read or change operations; workers functions are service-only', async () => {
  const cand = await makeCandidate(api, 'Ops Outsider'); const emp = (await makeCompany(api, admin, 'Ops Employer')).owner;
  for (const who of [null, cand, emp, moderator]) {
    assert.ok(await failure(state(who)), 'state refused');
    assert.ok(await failure(act(who, lead())), 'action refused');
  }
  for (const who of [admin, cand]) {
    assert.match(await failure(api.as(who, (s) => s('select public.ops_tick()'))) ?? '', /Not authorised|permission denied/);
    assert.match(await failure(api.as(who, (s) => s('select * from public.ops_video_claim()'))) ?? '', /Not authorised|permission denied/);
  }
  for (const t of ['ops_tasks', 'ops_leads', 'ops_controls', 'ops_events', 'ops_records'])
    assert.ok(await failure(api.as(admin, (s) => s(`select * from private.${t}`))), `${t} not directly readable`);
  const s = await state();
  assert.equal(s.paused, false); assert.equal(s.agents.length, 12); assert.equal(s.today, await today());
});

test('leads: validated, normalised, deduplicated by email; an opt-out survives re-entry and withholds drafts', async () => {
  assert.match(await failure(act(admin, lead({ email: 'not-an-email' }))) ?? '', /business email/);
  assert.match(await failure(act(admin, lead({ source: 'http://example.in/jobs' }))) ?? '', /public HTTPS source/);
  assert.match(await failure(act(admin, lead({ source: 'https://user:pw@example.in/' }))) ?? '', /public HTTPS source/);
  assert.match(await failure(act(admin, lead({ company: '' }))) ?? '', /required field/);
  assert.match(await failure(act(admin, lead({ observed: '2026-02-30' }))) ?? '', /valid date/);
  await act(admin, lead()); await act(admin, lead({ role: 'Warehouse Supervisor' }));
  let s = await state();
  assert.equal(s.leads.filter((l) => l.email === 'hr@example-logistics.in').length, 1);
  assert.equal(s.leads.find((l) => l.email === 'hr@example-logistics.in').role, 'Warehouse Supervisor');

  const draft = await act(admin, { action: 'outreach', email: 'hr@example-logistics.in' });
  await act(admin, { action: 'lead-status', email: 'hr@example-logistics.in', status: 'opted-out' });
  assert.equal((await task(draft)).state, 'withheld', 'pending introduction withheld on opt-out');
  await act(admin, lead({ role: 'Picker' }));
  s = await state();
  assert.equal(s.leads.find((l) => l.email === 'hr@example-logistics.in').status, 'opted-out', 'opt-out survives re-entry');
  assert.match(await failure(act(admin, { action: 'outreach', email: 'hr@example-logistics.in' })) ?? '', /opted out/);
  await act(admin, { action: 'lead-status', email: 'hr@example-logistics.in', status: 'new' });
  assert.equal((await state()).leads.find((l) => l.email === 'hr@example-logistics.in').status, 'opted-out', 'status cannot leave opted-out');
});

test('worker: daily report once per IST day, introduction draft for review, agent packet ready; approval needs resume', async () => {
  await act(admin, lead({ email: 'careers@dock-co.in', company: 'Dock Co' }));
  const intro = await act(admin, { action: 'outreach', email: 'careers@dock-co.in' });
  const agent = await act(admin, { action: 'agent', agent: 'leads', brief: 'Find 10 Navi Mumbai warehouses hiring now', due: '2026-12-12' });
  assert.match(await failure(act(admin, { action: 'agent', agent: 'hacker', brief: 'x', due: '2026-12-12' })) ?? '', /Unknown agent/);
  const r1 = await tick(); const r2 = await tick();
  assert.ok(r1.processed >= 3, JSON.stringify(r1)); assert.equal(r2.processed, 0, 'nothing left');
  assert.equal((await api.q(`select count(*)::int n from private.ops_tasks where kind = 'report'`)).rows[0].n, 1);
  const report = await task(`report-${await today()}`);
  assert.equal(report.state, 'completed'); assert.equal(report.result.timezone, 'Asia/Kolkata');
  const d = await task(intro);
  assert.equal(d.state, 'review');
  assert.equal(d.result.subject, 'Free KaamSetu listing for Warehouse Associate opening in Taloja, Navi Mumbai');
  assert.match(d.result.text, /If you prefer no further messages/);
  assert.equal((await task(agent)).state, 'ready');
  assert.equal((await task(agent)).result.skill, '.agents/skills/kaamsetu-leads/SKILL.md');

  await act(admin, { action: 'pause', mode: 'pause' });
  assert.deepEqual(await tick(), { paused: true });
  assert.match(await failure(act(admin, { action: 'review', id: intro, state: 'approved' })) ?? '', /Resume operations/);
  await act(admin, { action: 'pause', mode: 'resume' });
  await act(admin, { action: 'review', id: intro, state: 'approved' });
  assert.equal((await task(intro)).state, 'approved');
  assert.match(await failure(act(admin, { action: 'review', id: intro, state: 'withheld' })) ?? '', /no longer pending/);
  await act(admin, { action: 'complete-agent', id: agent, note: 'Added 4 leads with sources' });
  assert.equal((await task(agent)).state, 'completed');
  assert.match(await failure(act(admin, { action: 'complete-agent', id: agent, note: 'again' })) ?? '', /not awaiting completion/);
  assert.ok((await state()).events.some((e) => e.action === 'approved'));
});

test('follow-ups: one draft per lead and due date; withheld when the employer replies or the date moves', async () => {
  const due = await today();
  await act(admin, lead({ email: 'hr@follow-co.in', company: 'Follow Co' }));
  await act(admin, { action: 'lead-status', email: 'hr@follow-co.in', status: 'contacted', follow: due });
  await tick(); await tick();
  const drafts = (await api.q(`select * from private.ops_tasks where kind = 'outreach' and payload->>'email' = 'hr@follow-co.in'`)).rows;
  assert.equal(drafts.length, 1); assert.equal(drafts[0].state, 'review');
  assert.match(drafts[0].result.subject, /^Following up on your /);
  await act(admin, { action: 'lead-status', email: 'hr@follow-co.in', status: 'replied' });
  assert.equal((await task(drafts[0].id)).state, 'withheld', 'reply withholds the pending follow-up');
});

test('videos: validated, claimed with a lease, retried, then sent to review; media bucket is admin-only and private', async () => {
  const bad = { action: 'video', title: 'Interview tips', language: 'en', due: '2026-12-15' };
  assert.match(await failure(act(admin, { ...bad, language: 'fr', script: 'a\nb' })) ?? '', /supported language/);
  assert.match(await failure(act(admin, { ...bad, script: 'only one line' })) ?? '', /two to eight lines/);
  assert.match(await failure(act(admin, { ...bad, script: `ok\n${'x'.repeat(91)}` })) ?? '', /two to eight lines/);
  const id = await act(admin, { ...bad, script: 'Arrive 10 minutes early.\nCarry two copies of your resume.\n' });
  assert.deepEqual((await task(id)).payload.lines, ['Arrive 10 minutes early.', 'Carry two copies of your resume.']);
  assert.equal((await tick()).videos_waiting, 1, 'the SQL tick leaves videos to the renderer');
  assert.equal((await api.asService((s) => s('select public.ops_video_pending() n'))).rows[0].n, 1);
  assert.ok(await failure(api.as(admin, (s) => s('select public.ops_video_pending()'))), 'service only');

  const claim = async () => (await api.asService((s) => s('select * from public.ops_video_claim()'))).rows;
  const finish = (ok, result, error) => api.asService((s) => s('select public.ops_video_finish($1, $2, $3::jsonb, $4)', [id, ok, result && JSON.stringify(result), error ?? null]));
  assert.deepEqual((await claim()).map((r) => r.id), [id]);
  assert.deepEqual(await claim(), [], 'leased task is not claimed twice');
  await finish(false, null, 'ffmpeg missing');
  assert.equal((await task(id)).state, 'queued');
  await api.q(`update private.ops_tasks set ready_at = now() where id = $1`, [id]);
  await claim();
  await finish(true, { duration: 6.2, resolution: '1080 × 1920', files: [`${id}/video.mp4`] });
  const t = await task(id);
  assert.equal(t.state, 'review'); assert.equal(t.attempts, 2); assert.equal(t.result.resolution, '1080 × 1920');

  const b = (await api.q(`select public, file_size_limit from storage.buckets where id = 'ops-media'`)).rows[0];
  assert.deepEqual(b, { public: false, file_size_limit: 52428800 });
  await api.q(`insert into storage.objects (bucket_id, name, owner_id) values ('ops-media', $1, null)`, [`${id}/video.mp4`]);
  assert.equal((await api.as(admin, (s) => s(`select name from storage.objects where bucket_id = 'ops-media'`))).rows.length, 1);
  assert.equal((await api.as(moderator, (s) => s(`select name from storage.objects where bucket_id = 'ops-media'`))).rows.length, 0);
  assert.equal((await api.as(await makeCandidate(api, 'Media Snoop'), (s) => s(`select name from storage.objects where bucket_id = 'ops-media'`))).rows.length, 0);
  const suspendedAdmin = await api.signUp('candidate', 'Suspended Ops Admin');
  await api.grantAdmin(suspendedAdmin, 'admin');
  await api.q(`update public.profiles set status = 'suspended' where id = $1`, [suspendedAdmin.id]);
  assert.equal((await api.as(suspendedAdmin, (s) => s(`select name from storage.objects where bucket_id = 'ops-media'`))).rows.length, 0);
});

test('failed tasks stop after three attempts and can be retried by hand; metrics are validated', async () => {
  await act(admin, lead({ email: 'hr@gone-co.in', company: 'Gone Co' }));
  const id = await act(admin, { action: 'outreach', email: 'hr@gone-co.in' });
  await api.q(`delete from private.ops_leads where email = 'hr@gone-co.in'`);
  for (let i = 0; i < 3; i++) { await tick(); await api.q(`update private.ops_tasks set ready_at = now() where id = $1`, [id]); }
  let t = await task(id);
  assert.equal(t.state, 'failed'); assert.equal(t.attempts, 3); assert.match(t.error, /missing or opted out/);
  await act(admin, { action: 'retry', id });
  t = await task(id); assert.equal(t.state, 'queued'); assert.equal(t.attempts, 0);

  assert.match(await failure(act(admin, { action: 'metric', kind: 'expense', name: 'Domain', units: -1, day: '2026-12-08' })) ?? '', /nonnegative/);
  assert.match(await failure(act(admin, { action: 'metric', kind: 'salary', name: 'x', units: 1, day: '2026-12-08' })) ?? '', /category/);
  await act(admin, { action: 'metric', kind: 'API', name: 'Resend emails', units: 40, rupees: 0, day: '2026-12-08' });
  assert.ok((await state()).summary.metrics.some((m) => m.name === 'Resend emails' && Number(m.units) === 40));
  assert.match(await failure(act(admin, { action: 'nope' })) ?? '', /Unknown action/);
});
