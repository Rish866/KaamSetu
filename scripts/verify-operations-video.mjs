import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const anonKey = process.env.ANON_KEY;
const serviceKey = process.env.SERVICE_KEY;
const connectionString = process.env.DB_URL;
const runId = process.env.GITHUB_RUN_ID;
assert(url === 'https://zrexqtzhdkkupyxmfqxd.supabase.co' && anonKey && serviceKey && connectionString && /^\d+$/.test(runId), 'Run as the production QA workflow.');
const options = {auth:{persistSession:false,autoRefreshToken:false}};
const service = createClient(url,serviceKey,options);
const qa = createClient(url,anonKey,options);
const db = new pg.Pool({connectionString,max:1,connectionTimeoutMillis:15000});
const email = `qa+ops-${runId}-${randomUUID().slice(0,8)}@getkaamsetu.in`;
const label = `Operations QA run ${runId}`;
const files = ['video.mp4','thumbnail.jpg','subtitles.srt','caption.txt'];
let user, task;

function checked(response, action) {
  if (response.error) throw new Error(`${action} failed (${response.error.code ?? response.error.status ?? 'unknown'}).`);
  return response.data;
}

try {
  const [{version,paused}] = (await db.query('select public.schema_version() version, paused from private.ops_controls where id=1')).rows;
  assert(Number(version) >= 202612090002 && !paused, 'Apply the operations update and resume the queue before probing.');

  const created = checked(await service.auth.admin.createUser({ email,email_confirm:true,
    user_metadata:{display_name:'Operations QA',account_kind:'candidate',accepted_notice_version:'2026-11-19'} }), 'Create QA account');
  user = created.user.id;
  await db.query("insert into private.app_roles (user_id,role) values ($1,'admin')",[user]);
  await db.query("select private.audit('admin.role_granted','user',$1,null,jsonb_build_object('role','admin','reason',$2::text))",[user,label]);
  const login = checked(await service.auth.admin.generateLink({type:'magiclink',email}), 'Generate internal QA login');
  checked(await qa.auth.verifyOtp({type:'email',token_hash:login.properties.hashed_token}), 'Sign in as QA admin');
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  task = checked(await qa.rpc('ops_action',{p:{action:'video',language:'en',title:'KaamSetu QA video',
    script:'This is a private KaamSetu test.\nThis video is for quality checks only.',due:today}}), 'Queue the private QA video');
  console.log('QA video queued through the active-admin API. Waiting for the production worker.');

  const deadline = Date.now() + 18 * 60_000;
  let current;
  while (Date.now() < deadline) {
    current = (await db.query('select state, result from private.ops_tasks where id=$1 and created_by=$2',[task,user])).rows[0];
    if (current?.state === 'review') break;
    assert(current?.state !== 'failed', 'The video worker reported a terminal failure.');
    await sleep(15_000);
  }
  assert(current?.state === 'review','The QA video did not reach review before timeout.');
  for (const file of files) {
    const path = `${task}/${file}`;
    const signed = checked(await qa.storage.from('ops-media').createSignedUrl(path,60), `Sign ${file}`);
    const result = await fetch(signed.signedUrl,{signal:AbortSignal.timeout(30_000)});
    assert(result.ok, `Download ${file} failed (${result.status}).`);
    const bytes = Buffer.from(await result.arrayBuffer());
    assert(bytes.length > 0, `${file} is empty.`);
    if (file === 'video.mp4') {
      const probe = spawnSync('ffprobe',['-v','error','-show_streams','-of','json','pipe:0'],{input:bytes,encoding:'utf8',timeout:15000});
      assert.equal(probe.status,0,'The downloaded MP4 must be readable.');
      const {streams} = JSON.parse(probe.stdout);
      assert(streams.some(s => s.width === 1080 && s.height === 1920) && streams.some(s => s.codec_type === 'audio'),'The downloaded MP4 must be vertical and have audio.');
    }
  }
  console.log('Active admin downloaded all four private review files. The MP4 is 1080 × 1920 with audio.');

  await db.query("update public.profiles set status='suspended' where id=$1",[user]);
  const signed = await qa.storage.from('ops-media').createSignedUrl(`${task}/video.mp4`,60);
  assert(signed.error && !signed.data,'Suspended admin should be denied a new signed URL.');
  const download = await qa.storage.from('ops-media').download(`${task}/video.mp4`);
  assert(download.error && !download.data,'Suspended admin should be denied an authenticated download.');
  console.log('Suspended admin denied a new signed URL and direct video download with the same session.');
} finally {
  try {
    if (task && user) {
      // Cancel only the QA row before removing its files. Allow a claimed render to finish first.
      const stop = Date.now() + 60_000;
      let state;
      do {
        state = (await db.query('select state from private.ops_tasks where id=$1 and created_by=$2',[task,user])).rows[0]?.state;
        if (state === 'running') await sleep(3000);
      } while (state === 'running' && Date.now() < stop);
      await db.query("update private.ops_tasks set state='withheld' where id=$1 and created_by=$2",[task,user]);
      checked(await service.storage.from('ops-media').remove(files.map(file => `${task}/${file}`)), 'Remove QA video files');
    }
  } finally {
    if (user) {
      await db.query('delete from private.app_roles where user_id=$1',[user]);
      await db.query("select private.audit('admin.role_revoked','user',$1,null,jsonb_build_object('role','admin','reason',$2::text))",[user,label]);
      checked(await service.auth.admin.deleteUser(user,true), 'Remove QA account');
    }
    await db.end();
  }
}
