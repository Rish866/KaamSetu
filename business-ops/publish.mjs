import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';

function config(name, pattern) {
  const variables = {
    KAAMSETU_YOUTUBE_TOKEN:process.env.KAAMSETU_YOUTUBE_TOKEN,
    KAAMSETU_INSTAGRAM_TOKEN:process.env.KAAMSETU_INSTAGRAM_TOKEN,
    KAAMSETU_INSTAGRAM_ACCOUNT:process.env.KAAMSETU_INSTAGRAM_ACCOUNT,
    KAAMSETU_META_API_VERSION:process.env.KAAMSETU_META_API_VERSION,
    KAAMSETU_LINKEDIN_TOKEN:process.env.KAAMSETU_LINKEDIN_TOKEN,
    KAAMSETU_LINKEDIN_OWNER:process.env.KAAMSETU_LINKEDIN_OWNER,
    KAAMSETU_LINKEDIN_VERSION:process.env.KAAMSETU_LINKEDIN_VERSION,
  };
  const value = variables[name];
  if (!value || (pattern && !pattern.test(value))) throw new Error('Set a valid ' + name + ' before connecting the provider.');
  return value;
}

export async function publish(channel, video, title, caption, fetcher = fetch) {
  const token = config('KAAMSETU_' + channel.toUpperCase() + '_TOKEN');
  async function call(url, options = {}, authenticated = true) {
    const headers = new Headers(options.headers);
    if (authenticated) headers.set('Authorization','Bearer ' + token);
    const response = await fetcher(url,{...options,headers,redirect:'error',signal:AbortSignal.timeout(90000)});
    if (!response.ok) throw new Error(channel + ' API returned HTTP ' + response.status);
    return response;
  }
  const json = (method,body,headers={}) => ({ method, headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body) });
  if (channel === 'youtube') {
    const metadata = JSON.stringify({snippet:{title,description:caption},status:{privacyStatus:'private'}});
    const start = await call('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':'video/mp4',
        'X-Upload-Content-Length':String(video.length)},body:metadata});
    const upload = new URL(start.headers.get('location'));
    if (upload.protocol !== 'https:' || !['www.googleapis.com','youtube.googleapis.com'].includes(upload.hostname)) {
      throw new Error('Unexpected YouTube upload destination.');
    }
    const response = await call(upload,{method:'PUT',headers:{'Content-Type':'video/mp4'},body:video});
    return (await response.json()).id;
  }
  if (channel === 'instagram') {
    const account=config('KAAMSETU_INSTAGRAM_ACCOUNT',/^\d+$/);
    const version=config('KAAMSETU_META_API_VERSION',/^v\d+\.\d+$/);
    const base='https://graph.facebook.com/'+version+'/';
    const container = await call(base+account+'/media',
      {method:'POST',body:new URLSearchParams({media_type:'REELS',upload_type:'resumable',caption})});
    const {id,uri}=await container.json();
    if (!/^\d+$/.test(id)) throw new Error('Instagram did not return a media container.');
    const upload = new URL(uri);
    if (upload.protocol !== 'https:' || upload.hostname !== 'rupload.facebook.com') throw new Error('Unexpected Instagram upload destination.');
    await call(upload,{method:'POST',headers:{Authorization:'OAuth '+token,offset:'0',file_size:String(video.length)},body:video},false);
    let finished=false;
    for (let i=0;i<20;i++) {
      const response=await call(base+id+'?fields=status_code');
      const status=(await response.json()).status_code;
      if (status==='FINISHED') { finished=true; break; }
      if (['ERROR','EXPIRED','PUBLISHED'].includes(status)) throw new Error('Instagram container status: '+status);
      await sleep(4000);
    }
    if(!finished) throw new Error('Instagram media is still processing.');
    const response=await call(base+account+'/media_publish',{method:'POST',body:new URLSearchParams({creation_id:id})});
    return (await response.json()).id;
  }
  if (channel === 'linkedin') {
    const owner=config('KAAMSETU_LINKEDIN_OWNER',/^urn:li:(organization|person):[A-Za-z0-9_-]+$/);
    const version=config('KAAMSETU_LINKEDIN_VERSION',/^\d{6}$/);
    const headers={'LinkedIn-Version':version,'X-Restli-Protocol-Version':'2.0.0'};
    const base='https://api.linkedin.com/rest/';
    const init=await call(base+'videos?action=initializeUpload',json('POST',
      {initializeUploadRequest:{owner,fileSizeBytes:video.length,uploadCaptions:false,uploadThumbnail:false}},headers));
    const {video:urn,uploadToken,uploadInstructions}= (await init.json()).value;
    const uploadedPartIds=[];
    for (const instruction of uploadInstructions) {
      const upload=new URL(instruction.uploadUrl);
      if(upload.protocol!=='https:' || !['www.linkedin.com','media.licdn.com'].includes(upload.hostname)) throw new Error('Unexpected LinkedIn upload destination.');
      const part=video.subarray(instruction.firstByte,instruction.lastByte+1);
      const response=await call(upload,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:part},false);
      const partId=response.headers.get('etag');
      if(!partId) throw new Error('LinkedIn part upload returned no receipt.');
      uploadedPartIds.push(partId.replace(/^"|"$/g,''));
    }
    await call(base+'videos?action=finalizeUpload',json('POST',{finalizeUploadRequest:{video:urn,uploadToken,uploadedPartIds}},headers));
    let ready=false;
    for(let i=0;i<20;i++) {
      const response=await call(base+'videos/'+encodeURIComponent(urn),{headers});
      const status=(await response.json()).status;
      if(status==='AVAILABLE'){ready=true;break;}
      if(status==='PROCESSING_FAILED') throw new Error('LinkedIn could not process the upload.');
      await sleep(4000);
    }
    if(!ready) throw new Error('LinkedIn video is still processing.');
    const response=await call(base+'posts',json('POST',{author:owner,commentary:caption,visibility:'PUBLIC',
      distribution:{feedDistribution:'MAIN_FEED',targetEntities:[],thirdPartyDistributionChannels:[]},
      content:{media:{id:urn,title}},lifecycleState:'PUBLISHED',isReshareDisabledByAuthor:false},headers));
    return response.headers.get('x-restli-id');
  }
  throw new Error('Unknown publishing channel.');
}

async function main() {
  const [id,channel,confirm] = process.argv.slice(2);
  if (!/^[a-f\d-]{36}$/.test(id || '') || !['youtube','instagram','linkedin'].includes(channel) || confirm !== '--publish-approved') {
    throw new Error('Use node business-ops/publish.mjs VIDEO_ID youtube|instagram|linkedin --publish-approved.');
  }
  config('KAAMSETU_' + channel.toUpperCase() + '_TOKEN');
  if (channel === 'instagram') {
    config('KAAMSETU_INSTAGRAM_ACCOUNT',/^\d+$/);
    config('KAAMSETU_META_API_VERSION',/^v\d+\.\d+$/);
  }
  if (channel === 'linkedin') {
    config('KAAMSETU_LINKEDIN_OWNER',/^urn:li:(organization|person):[A-Za-z0-9_-]+$/);
    config('KAAMSETU_LINKEDIN_VERSION',/^\d{6}$/);
  }
  const folder=resolve(process.env.KAAMSETU_OPS_DATA || fileURLToPath(new URL('./.runtime',import.meta.url)));
  const db=new DatabaseSync(join(folder,'operations.sqlite'),{timeout:5000});
  db.exec('CREATE TABLE IF NOT EXISTS publications (task TEXT, channel TEXT, state TEXT, remote TEXT, PRIMARY KEY(task,channel))');
  const video=await readFile(join(folder,id,'video.mp4'));
  const caption=await readFile(join(folder,id,'caption.txt'),'utf8');
  const item=db.prepare("SELECT result FROM tasks WHERE id=? AND kind='video' AND state='approved'").get(id);
  if (!item) throw new Error('Approve this specific video in the dashboard first.');
  const result=JSON.parse(item.result);
  const hash=createHash('sha256').update(video).update(caption).digest('hex');
  if(hash!==result.fingerprint) throw new Error('Video or caption changed after rendering. Render and approve an updated package.');
  const claimed=db.prepare("INSERT OR IGNORE INTO publications SELECT ?,?,'started',NULL WHERE EXISTS (SELECT 1 FROM controls WHERE id=1 AND paused=0) AND EXISTS (SELECT 1 FROM tasks WHERE id=? AND state='approved')").run(id,channel,id);
  if (!claimed.changes) throw new Error('Queue paused, approval unavailable or a previous attempt already exists. Check the platform before retrying.');
  try {
    const remote=await publish(channel,video,result.title,caption);
    if (!remote) throw new Error('The provider did not return a publication receipt.');
    db.prepare("UPDATE publications SET state='finished',remote=? WHERE task=? AND channel=?").run(remote,id,channel);
    console.log('Provider receipt saved for ' + channel + '.');
  } catch (error) {
    db.prepare("UPDATE publications SET state='needs reconciliation' WHERE task=? AND channel=?").run(id,channel);
    throw error;
  }
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
