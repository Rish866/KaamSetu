import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { publish } from './publish.mjs';

const clip=Buffer.from('test clip');

test('YouTube creates a private upload and rejects an unrelated upload host',async()=>{
  process.env.KAAMSETU_YOUTUBE_TOKEN='local-fixture';
  const requests=[];
  const result=await publish('youtube',clip,'Title','Caption',async(url,request)=>{
    requests.push({url:String(url),request});
    if(request.method==='POST') return new Response(null,{headers:{location:'https://www.googleapis.com/upload/test'}});
    return Response.json({id:'video-id'});
  });
  assert.equal(result,'video-id');
  assert.equal(JSON.parse(requests[0].request.body).status.privacyStatus,'private');
  assert.equal(requests[1].request.body,clip);
  await assert.rejects(publish('youtube',clip,'Title','Caption',async()=>new Response(null,{
    headers:{location:'https://unrelated.example/upload'},
  })),/Unexpected YouTube/);
});

test('Instagram uploads the bytes and checks processing before publishing',async()=>{
  process.env.KAAMSETU_INSTAGRAM_TOKEN='local-fixture';
  process.env.KAAMSETU_INSTAGRAM_ACCOUNT='123';
  process.env.KAAMSETU_META_API_VERSION='v25.0';
  const steps=[];
  const receipt=await publish('instagram',clip,'Title','Caption',async(url,request)=>{
    const target=new URL(url);
    if(target.pathname.endsWith('/media')) {
      steps.push('container');
      assert.equal(request.body.get('media_type'),'REELS');
      return Response.json({id:'456',uri:'https://rupload.facebook.com/ig-api-upload/456'});
    }
    if(target.hostname==='rupload.facebook.com') {
      steps.push('upload');
      assert.equal(request.body,clip);
      return Response.json({success:true});
    }
    if(target.searchParams.get('fields')==='status_code') {
      steps.push('check');
      return Response.json({status_code:'FINISHED'});
    }
    assert.ok(target.pathname.endsWith('/media_publish'));
    steps.push('publish');
    return Response.json({id:'reel-id'});
  });
  assert.deepEqual(steps,['container','upload','check','publish']);
  assert.equal(receipt,'reel-id');
});

test('LinkedIn uploads only the assigned byte ranges and posts after processing',async()=>{
  process.env.KAAMSETU_LINKEDIN_TOKEN='local-fixture';
  process.env.KAAMSETU_LINKEDIN_OWNER='urn:li:organization:123';
  process.env.KAAMSETU_LINKEDIN_VERSION='202611';
  const urn='urn:li:video:fixture';
  const steps=[];
  const receipt=await publish('linkedin',clip,'Title','Caption',async(url,request)=>{
    const target=new URL(url);
    if(target.searchParams.get('action')==='initializeUpload') {
      steps.push('initialize');
      return Response.json({value:{video:urn,uploadToken:'fixture',uploadInstructions:[
        {firstByte:0,lastByte:3,uploadUrl:'https://www.linkedin.com/dms-uploads/test'},
      ]}});
    }
    if(request.method==='PUT') {
      steps.push('upload');
      assert.equal(request.body.toString(),'test');
      assert.equal(request.headers.get('Authorization'),null);
      return new Response(null,{headers:{etag:'"part-id"'}});
    }
    if(target.searchParams.get('action')==='finalizeUpload') {
      steps.push('finalize');
      assert.deepEqual(JSON.parse(request.body).finalizeUploadRequest.uploadedPartIds,['part-id']);
      return new Response(null);
    }
    if(target.pathname.includes('/videos/')) {
      steps.push('check');
      return Response.json({status:'AVAILABLE'});
    }
    assert.ok(target.pathname.endsWith('/posts'));
    steps.push('post');
    assert.equal(JSON.parse(request.body).content.media.id,urn);
    return new Response(null,{headers:{'x-restli-id':'post-id'}});
  });
  assert.deepEqual(steps,['initialize','upload','finalize','check','post']);
  assert.equal(receipt,'post-id');
});
