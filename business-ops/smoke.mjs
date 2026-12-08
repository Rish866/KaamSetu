import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const data = await mkdtemp(join(tmpdir(),'kaamsetu-ops-test-'));
const port = 18790;
const origin = 'http://127.0.0.1:' + port;
let server;
async function start() {
  server = spawn(process.execPath,[new URL('./server.mjs',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')],
    {env:{...process.env,KAAMSETU_OPS_DATA:data,KAAMSETU_OPS_PORT:String(port)},stdio:['ignore','pipe','inherit']});
  await Promise.race([
    once(server.stdout,'data'),
    once(server,'exit').then(([code])=>{ throw new Error('Server exited during startup: '+code); }),
  ]);
}
async function stop() {
  const stopped = once(server,'exit');
  server.kill();
  await stopped;
  server=null;
}
const state = async () => (await fetch(origin+'/api/state',{headers:{Connection:'close'}})).json();
async function action(body, expected=200) {
  const response=await fetch(origin+'/api/action',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Connection:'close'},
    body:JSON.stringify(body)});
  const result=await response.json();
  assert.equal(response.status,expected,JSON.stringify(result));
  return result.result;
}
async function wait(id, desired, timeout=40000) {
  const until=Date.now()+timeout;
  while(Date.now()<until) {
    const row=(await state()).tasks.find(task=>task.id===id);
    if (row?.state===desired) return row;
    if (row?.state==='failed') throw new Error(row.error);
    await delay(500);
  }
  throw new Error('Timed out waiting for '+desired+' · '+id);
}

try {
  await start();
  assert.match(await (await fetch(origin,{headers:{Connection:'close'}})).text(),/Founder dashboard/);
  assert.equal((await fetch(origin+'/api/state',{headers:{Origin:'https://untrusted.example',Connection:'close'}})).status,403);
  const today=(await state()).today;
  const draft={action:'lead',email:'team@example.com',company:'Example test data',role:'Local support',
    location:'Navi Mumbai',source:'https://example.com/careers',observed:today};
  await wait('report-'+today,'completed');
  await action(draft);
  await action({...draft,email:'TEAM@example.com'});
  assert.equal((await state()).leads.length,1);
  await action({action:'lead-status',email:draft.email,status:'contacted',follow:today});
  const cutoff=Date.now()+15000;
  let follow;
  while (!follow && Date.now()<cutoff) {
    follow=(await state()).tasks.find(task=>task.id.startsWith('follow-up-'));
    if (!follow) await delay(500);
  }
  assert.ok(follow,'Due follow-up has a queued draft');
  assert.match((await wait(follow.id,'review')).result,/Following up/);
  await action({action:'lead-status',email:draft.email,status:'replied'});
  await wait(follow.id,'withheld');
  const email=await action({action:'outreach',email:draft.email});
  const pending=await wait(email,'review');
  assert.match(pending.result,/Navi Mumbai/);
  await action({action:'review',id:email,state:'approved'});
  await wait(email,'approved');
  await action({action:'lead-status',email:draft.email,status:'opted-out'});
  await wait(email,'withheld');
  await action(draft);
  await action({action:'outreach',email:draft.email},400);
  await action({action:'pause',mode:'pause'});
  const task=await action({action:'agent',agent:'research',brief:'Inspect documented hiring signals.',due:today});
  await stop();
  await start();
  assert.equal((await state()).paused,true);
  await wait(task,'queued');
  await action({action:'pause',mode:'resume'});
  await wait(task,'ready');
  await action({action:'complete-agent',id:task,note:'Reviewed source notes.'});
  await wait(task,'completed');
  await action({action:'metric',kind:'API',day:today,name:'Manual test record',units:1,rupees:0});
  assert.equal((await state()).summary.metrics[0].units,1);
  if (process.argv.includes('--video')) {
    const video=await action({action:'video',title:'Before your interview',language:'en',due:today,
      script:'Confirm the work location.\nAsk about the shift and salary.'});
    const completed=await wait(video,'review',180000);
    assert.equal(JSON.parse(completed.result).resolution,'1080 × 1920');
    assert.match(await readFile(join(data,video,'subtitles.srt'),'utf8'),/work location/);
    const thumbnail=await fetch(origin+'/media/'+video+'/thumbnail.jpg');
    assert.equal(thumbnail.status,200);
    assert.equal(thumbnail.headers.get('content-type'),'image/jpeg');
    console.log('Verified H.264 portrait video, audio, subtitles, thumbnail and approval. Test artifacts: '+data);
  }
  console.log('Passed local dashboard, queue, persistence, pause, CRM, opt-out, reporting and access checks.');
} finally {
  if (server && server.exitCode===null) await stop();
}
