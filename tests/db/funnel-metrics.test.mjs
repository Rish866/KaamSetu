import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate } from './fixtures.mjs';

let api, admin, outsider;
const metrics = (actor) => api.as(actor, async sql =>
  (await sql('select public.ops_funnel_metrics() as result')).rows[0].result);

before(async () => {
  ({ api, admin } = await world());
  outsider = await makeCandidate(api, 'Funnel outsider');
});

test('funnel metrics are admin-only aggregate counts', async () => {
  assert.ok(await failure(metrics(outsider)), 'non-admin refused');
  assert.ok(await failure(api.as(null, async sql => sql('select public.ops_funnel_metrics()'))), 'anon refused');
  const f = await metrics(admin);
  for (const key of ['profiles', 'candidates', 'resumes', 'companies', 'applications', 'applications_7d',
    'sourcing_feeds', 'sourcing_openings_fresh_30d', 'employer_contacts_verified',
    'introductions_sent', 'employer_replies', 'hires_joined']) {
    assert.equal(typeof f[key], 'number', `${key} is a count`);
  }
  for (const key of ['jobs_by_status', 'leads_by_status', 'placements_by_stage']) {
    assert.equal(typeof f[key], 'object', `${key} is a breakdown`);
  }
  assert.ok(f.sourcing_feeds >= 21, 'seeded employer boards counted');
  assert.equal(f.introductions_sent, 0, 'no introduction sent in the fixture world');
  assert.ok(!JSON.stringify(f).includes('@'), 'no email addresses in aggregate output');
});

test('schema version moved with the funnel migration', async () => {
  const { rows } = await api.q('select public.schema_version() v');
  assert.equal(rows[0].v, '202612230001');
});
