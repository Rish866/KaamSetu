import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { failure } from './harness.mjs';
import { world, makeCandidate } from './fixtures.mjs';

let api, admin, outsider;
const action = (actor, p) => api.as(actor, async sql => (await sql('select public.ops_sourcing_action($1::jsonb) as result',[JSON.stringify(p)])).rows[0].result);
const state = (actor = admin) => api.as(actor, async sql => (await sql('select public.ops_sourcing_state() as result')).rows[0].result);
const claim = () => api.asService(async sql => (await sql('select * from public.ops_sourcing_claim()')).rows);
const finish = (feed, openings, error = false) => api.asService(async sql => (await sql('select public.ops_sourcing_finish($1,$2,$3::jsonb,$4) as result',
  [feed.id,feed.lease,JSON.stringify(openings),error])).rows[0].result);
const source = {action:'add-feed',provider:'lever',slug:'qa-employer',company:'QA Employer',careers_url:'https://example.test/careers'};

before(async () => {
  ({api,admin} = await world());
  outsider = await makeCandidate(api,'Sourcing outsider');
  await api.q('update private.ops_sourcing_feeds set active=false');
});

test('admin-only settings, service-only claims, and protected feed identity', async () => {
  assert.ok(await failure(state(outsider)));
  assert.ok(await failure(action(outsider,source)));
  assert.ok(await failure(api.as(admin,sql => sql('select * from public.ops_sourcing_claim()'))));
  assert.ok(await failure(api.as(admin,sql => sql('select * from private.ops_sourcing_feeds'))));
  assert.match(await failure(action(admin,{...source,slug:'https://example.test'})) ?? '',/supported career feed/);
  await action(admin,source);
  assert.equal((await state()).feeds.filter(feed => feed.active).length,1);
});

test('successful snapshot creates one draft, opt-outs persist, and only a complete empty scan closes openings', async () => {
  const [feed] = await claim();
  assert.deepEqual(await claim(),[]);
  const today = (await api.q('select private.ops_today()::text d')).rows[0].d;
  const item = {external_id:'warehouse',title:'Warehouse Supervisor',location:'Navi Mumbai',industry:'logistics-warehouse',source:'https://jobs.lever.co/qa-employer/warehouse',posted_on:today};
  const oldDate = (await api.q("select (private.ops_today()-31)::text d")).rows[0].d;
  assert.equal(await finish(feed,[item,{...item,external_id:'old',posted_on:oldDate,industry:'not-a-real-industry'}]),true);
  assert.equal(await finish(feed,[]),false,'a replay cannot close the listing');
  const snapshot = await state();
  const opening = snapshot.openings.find(entry => entry.external_id === item.external_id);
  assert.equal(opening.industry,'logistics-warehouse');
  assert.equal(snapshot.openings.find(entry => entry.external_id === 'old').industry,null,'unknown industry is stored as unclassified, not an error');
  const draft = {action:'prepare',id:opening.id,email:'jobs@example.test',contact_source:'https://example.test/contact'};
  assert.match(await failure(action(admin,{...draft,id:snapshot.openings.find(entry => entry.external_id === 'old').id})) ?? '',/last 30 days/);
  const draftId = await action(admin,draft);
  assert.equal(await action(admin,draft),draftId);
  assert.equal((await api.q('select state,result from private.ops_tasks where id=$1',[draftId])).rows[0].result.subject,
    'Recruitment support for Warehouse Supervisor in Navi Mumbai');
  await api.as(admin,sql => sql('select public.ops_action($1::jsonb)',[JSON.stringify({action:'lead-status',email:draft.email,status:'opted-out'})]));
  assert.equal((await state()).openings.find(entry => entry.id === opening.id).draft_state,'withheld');

  await api.q('update private.ops_sourcing_feeds set next_scan=now() where id=$1',[feed.id]);
  const [retry] = await claim();
  assert.equal(await finish(retry,[],true),true);
  assert.equal((await state()).openings.find(entry => entry.id === opening.id).closed_at,null);
  assert.deepEqual(await claim(),[],'failed scans back off');
  await api.q('update private.ops_sourcing_feeds set next_scan=now() where id=$1',[feed.id]);
  const [next] = await claim();
  assert.equal(await finish(next,[item]),true);
  assert.equal((await state()).openings.filter(entry => entry.external_id === item.external_id).length,1);
  assert.equal(await action(admin,draft),draftId);
  assert.equal((await state()).openings.find(entry => entry.id === opening.id).lead_status,'opted-out');
  await api.q('update private.ops_sourcing_feeds set next_scan=now() where id=$1',[feed.id]);
  const [last] = await claim();
  assert.equal(await finish(last,[]),true);
  assert.ok((await state()).openings.find(entry => entry.id === opening.id).closed_at);
  assert.match(await failure(action(admin,draft)) ?? '',/active source check/);
});
