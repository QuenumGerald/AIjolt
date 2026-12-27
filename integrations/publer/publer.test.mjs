import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Publer,postPayload,normalizeState} from './publer.mjs';
const account={id:'a'.repeat(24),username:'@test_account'};
const draftId='b'.repeat(24),jobId='c'.repeat(24);
test('draft payload preserves link, targets only one account, no time',()=>{
 const data=postPayload('nox',account,'A job https://example.com/job');
 assert.deepEqual(data.bulk.posts[0].accounts,[{id:account.id}]);
 assert.equal(data.bulk.state,'draft');
 assert.equal(data.bulk.posts[0].networks.twitter.text,'A job https://example.com/job');
});
test('auto schedule forbidden for perishable content and live past date rejected',()=>{
 assert.throws(()=>postPayload('mevric',account,'headline',{mode:'auto'}));
 assert.throws(()=>postPayload('nox',account,'job',{mode:'schedule',at:'2020-01-01'}));
});
test('not published until provider confirms link',()=>{
 assert.equal(normalizeState({state:'scheduled'}),'queued');
 assert.equal(normalizeState({state:'published'}),'unknown');
 assert.equal(normalizeState({state:'published',post_link:'https://x.com/test/status/111'}),'published');
 assert.equal(normalizeState({state:'failed'}),'failed');
});
test('draft e2e verifies text/account and deletes exact test; live gate shuts',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'publer-test-'));try{
 const key=join(dir,'key');await writeFile(key,'X'.repeat(48),{mode:0o600});const txt='AIJOLT TEST abc123 https://example.com/';
 let created=false,deleted=false,called=0;const p={id:draftId,account_id:account.id,text:txt,state:'draft',scheduled_at:null};
 const client=new Publer({channel:'nox',account,workspace:'test',keyFile:key,fetcher:async(url,request)=>{
 called++;const path=url.pathname;
 const json=v=>new Response(JSON.stringify(v),{status:200});
 if(path.endsWith('/accounts'))return json([{...account,provider:'twitter',locked:false}]);
 if(path.endsWith('/posts/schedule')){assert.equal(request.method,'POST');assert.equal(JSON.parse(request.body).bulk.state,'draft');created=true;return json({job_id:jobId});}
 if(path.endsWith('/job_status/'+jobId))return json({status:'complete',payload:{failures:{}}});
 if(path.endsWith('/posts/'+draftId))return json(p);
 if(path.endsWith('/posts')&&request.method==='DELETE'){assert.equal(url.searchParams.get('post_ids[]'),draftId);deleted=true;return json({deleted_ids:[draftId]});}
 if(path.endsWith('/posts'))return json({posts:created&&!deleted?[p]:[]});
 throw Error('unexpected path');
 }});
 await assert.rejects(client.prepare(txt,{mode:'schedule',at:new Date(Date.now()+300000).toISOString()}),/live publication disabled/);
 assert.equal(called,0);
 const draft=await client.prepare(txt);assert.equal(draft.id,draftId);
 await assert.rejects(client.prepare(txt),/duplicate/);
 await assert.rejects(client.deleteTestDraft(draft.id,'another text'),/Refusing/);
 await client.deleteTestDraft(draft.id,txt);assert.equal(deleted,true);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('Klieg thread sends follow-up text to same account only',()=>{
 const p=postPayload('klieg',account,'long list part 1',{thread:['part two','part three']});
 assert.deepEqual(p.bulk.posts[0].accounts,[{id:account.id,comments:[{text:'part two'},{text:'part three'}]}]);
 assert.equal(p.bulk.state,'draft');
 assert.throws(()=>postPayload('mevric',account,'text',{thread:['other text']}),/limited/);
 assert.throws(()=>postPayload('klieg',account,'text',{thread:['x'.repeat(266)]}),/Invalid thread/);
});
