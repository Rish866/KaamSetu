// Phase C part 1 (migration 202612150001): job Reels and captions from a published listing, rendered by the
// existing video queue, batch approval, manual post receipts, and applications attributed per post.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate, makeCompany, makeJob } from './fixtures.mjs';

let api, admin, cand, company, jobId, listingId, campaigns;
const content = (p, who = admin) => api.as(who, async (s) => (await s('select public.ops_content_action($1::jsonb) r', [JSON.stringify(p)])).rows[0].r);
const state = async () => (await api.as(admin, (s) => s('select public.ops_content_state() r'))).rows[0].r;
const svc = async (sql, p) => (await api.asService((s) => s(sql, p))).rows;
const record = (who, code, job, seen) => api.as(who, async (s) => (await s('select public.record_campaign_application($1, $2, $3) r', [code, job, seen])).rows[0].r);
const confirmed = { company: 'Bright Logistics', title: 'Warehouse Supervisor', city: 'Navi Mumbai', locality: 'Taloja MIDC', salary_min: 22000, salary_max: 28000,
  salary_period: 'monthly', shift: 'Day shift, 9:00 to 18:00', vacancies: 3, description: 'x'.repeat(60) };

async function publishedListing(job, details, email) {
  await api.q(`insert into private.ops_leads (email, company, role, location, source, observed, status) values ($1, $2, $3, $4, 'https://bright.example/careers', private.ops_today(), 'onboarded')`,
    [email, details.company, details.title, details.city]);
  return (await api.q(`insert into private.ops_listings (email, token_hash, expires_at, status, proposal, confirmed, job_id, decided_at)
      values ($1, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), now() + interval '14 days', 'published', $2::jsonb, $2::jsonb, $3, now()) returning id`,
    [email, JSON.stringify(details), job])).rows[0].id;
}

before(async () => {
  ({ api, admin } = await world());
  cand = await makeCandidate(api, 'Content Candidate');
  company = await makeCompany(api, admin, 'Bright Logistics');
  jobId = await makeJob(api, admin, company, { title: 'Warehouse Supervisor' });
  listingId = await publishedListing(jobId, confirmed, 'careers@bright.example');
});

test('only admins prepare content; candidates cannot read campaigns', async () => {
  assert.ok(await failure(api.as(cand, (s) => s('select public.ops_content_state()'))));
  assert.ok(await failure(content({ action: 'prepare', listing_id: listingId, languages: ['en'] }, cand)));
  assert.ok(await failure(api.as(null, (s) => s(`select public.record_campaign_application('abcdefgh', gen_random_uuid(), now())`))), 'anon cannot report');
  assert.ok((await state()).jobs.some((j) => j.listing_id === listingId));
});

test('scripts come only from the confirmed job facts, in English, Hindi and Hinglish, each with its own tracked link', async () => {
  assert.match(await failure(content({ action: 'prepare', listing_id: listingId, languages: ['fr'] })) ?? '', /English, Hindi/);
  assert.deepEqual(await content({ action: 'prepare', listing_id: listingId, languages: ['en', 'hi', 'hinglish'], channel: 'instagram' }), { prepared: 3, skipped: 0 });
  assert.deepEqual(await content({ action: 'prepare', listing_id: listingId, languages: ['en', 'hi'], channel: 'instagram' }), { prepared: 0, skipped: 2 }, 'no duplicate video per language and channel');
  campaigns = (await state()).campaigns;
  assert.equal(campaigns.length, 3);
  const by = Object.fromEntries(campaigns.map((c) => [c.language, c]));
  assert.deepEqual(by.en.lines, ['Now hiring: Warehouse Supervisor', 'Location: Taloja MIDC, Navi Mumbai', 'Salary: ₹22,000–28,000 a month',
    'Shift: Day shift, 9:00 to 18:00', 'Details confirmed by the employer', 'Apply free on KaamSetu']);
  assert.equal(by.hi.lines[0], 'भर्ती: Warehouse Supervisor'); assert.match(by.hi.lines[2], /प्रति माह$/);
  assert.match(by.hinglish.lines[4], /Employer ne details confirm ki hain/);
  for (const c of campaigns) {
    assert.ok(c.lines.length >= 2 && c.lines.length <= 8 && c.lines.every((l) => l.length <= 90), c.language);
    assert.match(c.code, /^[a-z0-9]{8}$/);
    assert.equal(c.link, `https://www.getkaamsetu.in/candidate/job?id=${jobId}&ref=${c.code}`);
    assert.ok(c.caption.includes(c.link)); assert.equal(c.status, 'rendering'); assert.equal(c.video_state, 'queued');
  }
  assert.match(by.en.caption, /never charges candidates/);
  assert.equal(new Set(campaigns.map((c) => c.code)).size, 3);
  const annual = await publishedListing(await makeJob(api, admin, company, { title: 'Operations Manager' }),
    { ...confirmed, title: 'Operations Manager', salary_min: 600000, salary_max: 850000, salary_period: 'annual', shift: '' }, 'ops@bright.example');
  await content({ action: 'prepare', listing_id: annual, languages: ['en'], channel: 'linkedin' });
  const a = (await state()).campaigns.find((c) => c.title === 'Operations Manager');
  assert.deepEqual(a.lines, ['Now hiring: Operations Manager', 'Location: Taloja MIDC, Navi Mumbai', 'Salary: ₹6 lakh–8.5 lakh a year',
    'Details confirmed by the employer', 'Apply free on KaamSetu'], 'no empty shift line');
});

test('the existing video queue renders them; batch approval takes only rendered videos', async () => {
  const claimed = await svc('select * from public.ops_video_claim(10)');
  assert.ok(claimed.filter((t) => campaigns.some((c) => t.payload.campaign === c.code)).length === 3);
  let opsTask;
  for (const t of claimed) {
    if (t.payload.title.startsWith('Operations Manager')) { opsTask = t; continue; }
    if (t.payload.language === 'hinglish') { await svc(`select public.ops_video_finish($1, false, null, 'ffmpeg failed')`, [t.id]); continue; }
    await svc(`select public.ops_video_finish($1, true, $2::jsonb)`, [t.id, JSON.stringify({ files: [`${t.id}/video.mp4`, `${t.id}/subtitles.srt`, `${t.id}/thumbnail.jpg`, `${t.id}/caption.txt`],
      resolution: '1080 × 1920', duration: 18.2, title: t.payload.title, language: t.payload.language })]);
  }
  let s = await state();
  const st = Object.fromEntries(s.campaigns.filter((c) => c.title === 'Warehouse Supervisor').map((c) => [c.language, [c.status, c.video_state]]));
  assert.deepEqual(st, { en: ['review', 'review'], hi: ['review', 'review'], hinglish: ['rendering', 'queued'] }, 'a failed render retries');
  const ids = s.campaigns.filter((c) => c.title === 'Warehouse Supervisor').map((c) => c.id);
  assert.deepEqual(await content({ action: 'approve', ids }), { approved: 2, skipped: 1 });
  s = await state();
  const en = s.campaigns.find((c) => c.title === 'Warehouse Supervisor' && c.language === 'en');
  assert.deepEqual([en.status, en.video_state], ['approved', 'approved']);
  assert.ok(en.files.some((f) => f.endsWith('subtitles.srt')), 'subtitles are part of the export');
  // Approving from the generic Review list keeps the campaign in step.
  const ops = s.campaigns.find((c) => c.title === 'Operations Manager');
  const t = opsTask;
  assert.equal(t.payload.campaign, ops.code);
  await svc(`select public.ops_video_finish($1, true, '{"files":[]}'::jsonb)`, [t.id]);
  await api.as(admin, (q) => q(`select public.ops_action($1::jsonb)`, [JSON.stringify({ action: 'review', id: t.id, state: 'approved' })]));
  assert.equal((await state()).campaigns.find((c) => c.id === ops.id).status, 'approved');
});

test('post receipts: only real post links, no duplicates across videos, corrections are explicit', async () => {
  const s = await state();
  const en = s.campaigns.find((c) => c.title === 'Warehouse Supervisor' && c.language === 'en');
  const hi = s.campaigns.find((c) => c.title === 'Warehouse Supervisor' && c.language === 'hi');
  const hinglish = s.campaigns.find((c) => c.title === 'Warehouse Supervisor' && c.language === 'hinglish');
  assert.match(await failure(content({ action: 'record-post', id: hinglish.id, url: 'https://www.instagram.com/reel/abc/' })) ?? '', /Approve the video/);
  assert.match(await failure(content({ action: 'record-post', id: en.id, url: 'https://example.com/post' })) ?? '', /published post/);
  await content({ action: 'record-post', id: en.id, url: 'https://www.instagram.com/reel/C1abc/' });
  assert.match(await failure(content({ action: 'record-post', id: hi.id, url: 'https://www.instagram.com/reel/C1ABC/' })) ?? '', /already recorded for another video/);
  assert.match(await failure(content({ action: 'record-post', id: en.id, url: 'https://www.instagram.com/reel/C1xyz/' })) ?? '', /Use Correct/);
  await content({ action: 'record-post', id: en.id, url: 'https://www.instagram.com/reel/C1xyz/', correct: true });
  const after = (await state()).campaigns.find((c) => c.id === en.id);
  assert.deepEqual([after.status, after.receipt.url, after.receipt.corrected], ['published', 'https://www.instagram.com/reel/C1xyz/', true]);
});

test('applications per post: only a real application to that job, after the visit, within 30 days, counted once', async () => {
  const en = (await state()).campaigns.find((c) => c.title === 'Warehouse Supervisor' && c.language === 'en');
  const seen = new Date(Date.now() - 60_000).toISOString();
  assert.equal(await record(cand, en.code, jobId, seen), false, 'no application yet');
  await api.as(cand, (s) => s('select public.apply_to_job($1)', [jobId]));
  assert.equal(await record(cand, 'zzzzzzzz', jobId, seen), false, 'unknown code');
  assert.equal(await record(cand, en.code, jobId, new Date(Date.now() - 31 * 86400e3).toISOString()), false, 'older than 30 days');
  assert.equal(await record(cand, en.code, jobId, new Date(Date.now() + 3600e3).toISOString()), false, 'future visit');
  const otherJob = await makeJob(api, admin, company, { title: 'Picker' });
  assert.equal(await record(cand, en.code, otherJob, seen), false, 'code belongs to another job');
  assert.equal(await record(cand, en.code, jobId, seen), true);
  assert.equal(await record(cand, en.code, jobId, seen), false, 'counted once');
  const late = await makeCandidate(api, 'Earlier Applicant');
  await api.as(late, (s) => s('select public.apply_to_job($1)', [jobId]));
  await api.q(`update public.applications set applied_at = now() - interval '2 days' where candidate_id = $1`, [late.id]);
  assert.equal(await record(late, en.code, jobId, seen), false, 'applied before seeing the post');
  assert.equal((await state()).campaigns.find((c) => c.id === en.id).applications, 1);
});

test('a closed job stops new content and approvals; withhold and retire work', async () => {
  await api.as(admin, (s) => s(`select public.admin_review_job($1, 'remove', 'QA: position filled')`, [jobId]));
  assert.match(await failure(content({ action: 'prepare', listing_id: listingId, languages: ['en'], channel: 'linkedin' })) ?? '', /still open/);
  const s = await state();
  const hinglish = s.campaigns.find((c) => c.title === 'Warehouse Supervisor' && c.language === 'hinglish');
  assert.equal(s.campaigns.find((c) => c.title === 'Warehouse Supervisor' && c.language === 'en').status, 'job closed', 'a published video shows the job is closed');
  assert.deepEqual(await content({ action: 'approve', ids: [hinglish.id] }), { approved: 0, skipped: 1 });
  await content({ action: 'withhold', id: hinglish.id });
  assert.equal((await api.q('select t.state from private.ops_campaigns c join private.ops_tasks t on t.id = c.video_task_id where c.id = $1', [hinglish.id])).rows[0].state, 'withheld');
  await content({ action: 'retire', id: hinglish.id });
  assert.equal((await state()).campaigns.find((c) => c.id === hinglish.id).status, 'retired');
});
