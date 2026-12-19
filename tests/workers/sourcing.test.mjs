import assert from 'node:assert/strict';
import test from 'node:test';
import { runEmployerSourcing, scanEmployerFeed } from '../../scripts/workers/sourcing.mjs';
import { createGeographyPolicy } from '../../scripts/workers/geography.mjs';

test('Greenhouse keeps first-party regional listings and does not treat edits as posting dates', async () => {
  const jobs = [
    {id:1,title:'Hiring Coordinator',first_published:'2026-12-01T13:00:00Z',location:{name:'Pune, India'}},
    {id:2,title:'Customer Support',updated_at:'2026-12-07T13:00:00Z',location:{name:'Navi Mumbai'}},
    {id:3,title:'Engineer',location:{name:'Bengaluru'}},
  ];
  const found = await scanEmployerFeed({provider:'greenhouse',slug:'example'},(url, options) => {
    assert.equal(url,'https://boards-api.greenhouse.io/v1/boards/example/jobs');
    assert.equal(options.redirect,'error');
    return Response.json({jobs,meta:{total:3}});
  });
  assert.deepEqual(found.map(job => [job.external_id,job.posted_on]),[['1','2026-12-01'],['2',null]]);
  assert.equal(found[0].source,'https://job-boards.greenhouse.io/example/jobs/1');
});

test('Lever verifies a complete paginated snapshot and uses locations in allLocations', async () => {
  const called = [];
  const omitted = Array.from({length:100},(_,index) => ({id:String(index),categories:{location:'Delhi'}}));
  const opening = {id:'lead-001',text:'Shift Supervisor',categories:{location:'Delhi',allLocations:['Thane']},createdAt:Date.UTC(2026,11,1)};
  const found = await scanEmployerFeed({provider:'lever',slug:'example'},url => {
    const parsed = new URL(url);
    called.push(parsed.searchParams.get('skip'));
    return Response.json(called.length === 1 ? omitted : [opening]);
  });
  assert.deepEqual(called,['0','100']);
  assert.deepEqual(found,[{external_id:'lead-001',title:'Shift Supervisor',location:'Thane',industry:'other',source:'https://jobs.lever.co/example/lead-001',posted_on:'2026-12-01'}]);
  await assert.rejects(scanEmployerFeed({provider:'greenhouse',slug:'example'},() => Response.json({jobs:[],meta:{total:2}})),/incomplete/);
  await assert.rejects(scanEmployerFeed({provider:'lever',slug:'../../host'},() => assert.fail()),/Unsupported/);
});

test('worker records a provider error without treating it as an empty snapshot', async () => {
  const calls = [], counters = [];
  const db = {rpc:async (name,args) => {
    calls.push([name,args]);
    return {data:name === 'ops_sourcing_claim' ? [{id:'feed',lease:'lease'}] : true};
  }};
  await runEmployerSourcing(db,(counter) => counters.push(counter),async () => { throw new Error('timeout'); });
  assert.deepEqual(calls,[['ops_sourcing_claim',undefined],['ops_sourcing_finish',{p_feed:'feed',p_lease:'lease',p_openings:[],p_error:true}]]);
  assert.deepEqual(counters,['sourcing_feeds_due','sourcing_feed_retries']);
});

test('scan honours an explicitly widened geography policy', async () => {
  const jobs = [
    {id:1,title:'Engineer',location:{name:'Bengaluru, India'}},
    {id:2,title:'Designer',location:{name:'Remote - India'}},
    {id:3,title:'Analyst',location:{name:'Remote - US'}},
    {id:4,title:'Coordinator',location:{name:'Pune, India'}},
  ];
  const fetcher = () => Response.json({jobs,meta:{total:4}});
  const pilot = await scanEmployerFeed({provider:'greenhouse',slug:'example'},fetcher);
  assert.deepEqual(pilot.map(job => job.external_id),['4']);
  const indiaRemote = createGeographyPolicy({scope:'india',includeRemote:true});
  const widened = await scanEmployerFeed({provider:'greenhouse',slug:'example'},fetcher,indiaRemote);
  assert.deepEqual(widened.map(job => job.external_id),['1','2','4']);
});

test('worker validates geography configuration before claiming a feed', async () => {
  let claimed = false;
  const db = {rpc:async () => { claimed = true; return {data:[]}; }};
  await assert.rejects(
    runEmployerSourcing(db,() => {},undefined,{SOURCING_GEOGRAPHY_SCOPE:'worldwide'}),
    /Unsupported sourcing geography scope/,
  );
  assert.equal(claimed,false);
});

test('scan classifies industry from title and the feed department', async () => {
  const jobs = [
    {id:1,title:'Executive',location:{name:'Pune'},departments:[{name:'Supply Chain'}]},
    {id:2,title:'Staff Nurse',location:{name:'Thane'},departments:[{name:'Clinical Services'}]},
    {id:3,title:'Warehouse Supervisor',location:{name:'Panvel'}},
  ];
  const found = await scanEmployerFeed({provider:'greenhouse',slug:'example'},
    () => Response.json({jobs,meta:{total:3}}));
  assert.deepEqual(found.map(job => job.industry),
    ['logistics-warehouse','healthcare','logistics-warehouse']);
  const lever = await scanEmployerFeed({provider:'lever',slug:'example'},
    () => Response.json([{id:'a1',text:'Executive',categories:{location:'Mumbai',department:'Finance',team:'Accounts'}}]));
  assert.equal(lever[0].industry,'finance-accounts');
});
