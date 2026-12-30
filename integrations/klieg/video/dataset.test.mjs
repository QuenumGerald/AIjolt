import {test} from 'node:test';import assert from 'node:assert/strict';import {TOPICS,fromWorldBank,chooseWithLuna,videoCaption,raceStory,prepareRace,makeBatch,atomicJSON,reusableCandidate,verifyMedia,diverseOrder} from './dataset.mjs';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {postPayload} from '../../publer/publer.mjs';import {selectMixedPlan} from '../schedule.mjs';
const t=TOPICS[0],countries=Array.from({length:30},(_,i)=>({id:'C'+i,name:'Country '+i,iso2Code:'AA',region:{id:'X',value:'Example'}})),rows=Array.from({length:66},(_,i)=>countries.map((c,j)=>({date:1960+i,countryiso3code:c.id,value:(j+1)*1000+i,indicator:{id:t.id}}))).flat();
test('complete official time series, attribution in caption',()=>{let d=fromWorldBank(t,countries,rows);assert.equal(d.series.length,66);assert.equal(d.quality,'official_source');assert.match(videoCaption(d),/World Bank/);assert.match(videoCaption(d),/CC BY 4.0/);assert.throws(()=>fromWorldBank(t,countries,[...rows,rows[0]]),/Duplicate/);});
test('model ordering must choose approved topics',async()=>{const fetcher=async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify([TOPICS[1].id,TOPICS[0].id])}}]})});assert.equal((await chooseWithLuna(TOPICS,{key:'not-a-real-key',fetcher,max:2}))[0].id,TOPICS[1].id);await assert.rejects(chooseWithLuna(TOPICS,{key:'not-a-real-key',fetcher:async()=>({ok:true,json:async()=>({choices:[{message:{content:'["invented"]'}}]})})}),/Invalid model selection/);});
test('video attachment limited to Klieg, not thread media',()=>{const a={id:'6b311d1f7b1e356524855766',username:'@True_Klieg'},media=[{id:'6b311d1f7b1e356524855767',type:'video',thumbnails:[{id:'x',small:'https://example.com/a',real:'https://example.com/a'}]}];const p=postPayload('klieg',a,'video',{media});assert.equal(p.bulk.posts[0].networks.twitter.type,'video');assert.throws(()=>postPayload('nox',a,'video',{media}));assert.throws(()=>postPayload('klieg',a,'video',{media,thread:['reply']}));});
test('mixed slots respect shared cooldown, rolling cap and video ceiling',()=>{const now=Date.now(),v={schema:1,candidates:[{id:'a'.repeat(64),topic:t.id,verifiedAt:new Date(now).toISOString()}]},q={schema:1,candidates:[]};assert.equal(selectMixedPlan(q,{entries:[]},v,{now}).kind,'video');assert.equal(selectMixedPlan(q,{entries:[{topic:t.id,id:'x',at:new Date(now-1000).toISOString(),count:1,state:'queued'}]},v,{now}),null);assert.equal(selectMixedPlan(q,{entries:[]},v,{now,externalPosts:60}),null);});

test('suspense score rejects static rankings and rewards leader changes',async()=>{const {suspenseScore}=await import('./dataset.mjs');assert.equal(suspenseScore({series:[{values:{a:1,b:2}}]}),0);assert.ok(suspenseScore({series:[{values:{a:4,b:2,c:1}},{values:{a:4,b:2,c:1}},{values:{a:2,b:5,c:1}},{values:{a:2,b:5,c:1}}]})>=25);});

test('reserved future slot blocks the timer duplicate without raising frequency',async()=>{const {slotAvailable}=await import('../schedule.mjs');const at=Date.parse('2026-12-27T18:22:00Z');const entries=[{state:'queued',at:new Date(at).toISOString()}];assert.equal(slotAvailable({entries},at),false);assert.equal(slotAvailable({entries},at+3*3600000),true);assert.equal(slotAvailable({entries},at-3*3600000),true);});

test('ties and transient crossover are not a suspense story',()=>{
 const tied={format:'percent',series:[{values:{a:100,b:100,c:80}},{values:{b:100,a:100,c:81}},{values:{a:100,b:100,c:82}}]};
 assert.equal(raceStory(tied),null);
 const transient={series:[{values:{a:100,b:90,c:50}},{values:{a:100,b:90,c:50}},{values:{a:90,b:100,c:50}},{values:{a:100,b:90,c:50}}]};
 assert.equal(raceStory(transient),null);
});
test('category diversification and true top-three comeback',()=>{
 const first={a:100,b:90,c:80,d:70,e:60,f:50,g:40,h:30,i:20},last={...first,i:95};
 const story=raceStory({series:[{values:first},{values:last}]});
 assert.equal(story.type,'comeback');assert.equal(story.id,'i');assert.equal(story.to,2);assert.equal(story.from,9);
 assert.equal(new Set(diverseOrder(TOPICS).slice(0,8).map(x=>x.id.split('.')[0])).size,8);
});
const testNow=new Date('2026-12-30T12:00:00Z');
function fixture(topic,now=testNow){
 const changed=Array.from({length:topic.end-topic.start+1},(_,i)=>countries.map((c,j)=>({date:topic.start+i,countryiso3code:c.id,value:(j===29?80-i*.2:j===28?50+i*.8:j+1),indicator:{id:topic.id}}))).flat();
 return fromWorldBank(topic,countries,changed,{now});
}
const verify=async p=>{if((await readFile(p,'utf8'))!=='valid mock')throw Error('bad media');};
const render=async(d,dir)=>{const input=join(dir,d.id+'.json'),mp4=join(dir,d.id+'.mp4');await atomicJSON(input,d);await writeFile(mp4,'valid mock');return {input,mp4,caption:videoCaption(d),id:d.id,topic:d.topic,verifiedAt:d.verifiedAt,mode:'race',suspense:d.story.score};};
test('batch generates, reuses, rejects missing media and repairs without duplicate IDs',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'klieg-test-'));
 try{
   const ledger={entries:TOPICS.slice(1).map(t=>({topic:t.id,at:testNow.toISOString(),state:'queued'}))};
   let r=await makeBatch(dir,{ledger,limit:1,now:testNow,collect:async(t)=>fixture(t),render,verify});
   assert.equal(r.candidates.length,1);assert.deepEqual(r.generated,[TOPICS[0].id]);const id=r.candidates[0].id;
   r=await makeBatch(dir,{ledger,existing:r,limit:1,now:testNow,collect:async()=>{throw Error('must not fetch full queue')},render,verify});
   assert.equal(r.candidates[0].id,id);assert.deepEqual(r.generated,[]);assert.deepEqual(r.reused,[TOPICS[0].id]);
   await rm(r.candidates[0].mp4);
   r=await makeBatch(dir,{ledger,existing:r,limit:1,now:testNow,collect:async(t)=>fixture(t),render,verify});
   assert.equal(r.candidates[0].id,id);assert.deepEqual(r.generated,[TOPICS[0].id]);
   const later=new Date(testNow.getTime()+8*86400000);
   r=await makeBatch(dir,{ledger,existing:r,limit:1,now:later,collect:async(t)=>fixture(t,later),render:async()=>{throw Error('must not rerender unchanged media')},verify});
   assert.equal(r.candidates[0].id,id);assert.deepEqual(r.cached,[TOPICS[0].id]);assert.deepEqual(r.generated,[]);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('rejected sources get cooldown; ambiguous ledger fails closed',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'klieg-test-'));
 try{
  const ledger={entries:TOPICS.slice(1).map(t=>({topic:t.id,at:testNow.toISOString(),state:'queued'}))};
  let r=await makeBatch(dir,{ledger,now:testNow,limit:1,collect:async()=>{throw Error('Insufficient historical coverage')},render,verify});
  assert.equal(r.rejected.length,1);
  let calls=0;
  r=await makeBatch(dir,{ledger,now:new Date(+testNow+86400000),limit:1,existing:r,collect:async()=>{calls++;throw Error('no')},render,verify});
  assert.equal(calls,0);assert.equal(r.rejected.length,1);
  await assert.rejects(makeBatch(dir,{ledger:{entries:[{topic:'x',at:testNow.toISOString(),state:'ambiguous'}]},now:testNow,render,verify}),/ambiguous/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('manual one-topic run keeps other queued videos',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'klieg-test-'));
 try{
  const a=TOPICS[0],b=TOPICS.find(t=>t.id==='SP.URB.TOTL');
  const r=await makeBatch(dir,{requested:a.id,now:testNow,collect:async(t)=>fixture(t),render,verify});
  const r2=await makeBatch(dir,{requested:b.id,existing:r,now:testNow,collect:async(t)=>fixture(t),render,verify});
  assert.equal(r2.candidates.length,2);assert.equal(r2.candidates[0].id,r.candidates[0].id);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('candidate rejects evidence stored under a different asset ID',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'klieg-test-'));
 try{
  const a=prepareRace(fixture(TOPICS[0])),b=prepareRace(fixture(TOPICS.find(t=>t.id==='SP.URB.TOTL')));
  const candidate=await render(a,dir);
  await atomicJSON(candidate.input,b);
  await assert.rejects(reusableCandidate(dir,{...candidate,topic:b.topic,caption:videoCaption(b)},{now:testNow,verify}),/mismatched/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
