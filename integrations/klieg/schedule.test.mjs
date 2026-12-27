import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,orderWithLuna} from './queue.mjs';
import {makePlan,scheduleOne} from './schedule.mjs';
const now=new Date('2026-12-27T15:00:00Z');
const fakeRank=async({indicator,year})=>({id:'id-'+indicator,indicator,year,coverage:{observed:150,eligible:200},ranked:Array.from({length:20},(_,i)=>({name:'Economy '+i,code:'ZZ'+i,value:100-i,rank:i+1})),source:'https://data.worldbank.org/indicator/'+indicator,iso2ByIso3:{}});
test('queue is data-only, rejects bad coverage on actual adapter and deterministic next topic',async()=>{
 const q=await collect({rank:fakeRank,now,maxTopics:2});assert.equal(q.candidates.length,2);
 const p=makePlan(q,{entries:[]},{now:+now});assert.equal(p.id,q.candidates[0].id);
 assert.equal(makePlan(q,{entries:[]},{now:+now,externalPosts:96}),null);
 assert.equal(makePlan(q,{entries:[{topic:p.topic,id:p.id,at:now.toISOString(),count:p.posts.length,state:'queued'}]},{now:+now}).topic,q.candidates[1].topic);
 assert.equal(makePlan(q,{entries:[]},{now:+now+8*86400000}),null);
 const q2=structuredClone(q);q2.candidates[0].posts[0]+=' fake';assert.throws(()=>makePlan(q2,{entries:[]},{now:+now}),/Unverified/);
});
test('Luna can reorder only exact candidates; no generated facts',async()=>{
 const q=await collect({rank:fakeRank,now,maxTopics:2});
 let options;
 const ordered=await orderWithLuna(q,{key:'mock',fetcher:async(url,o)=>{options=JSON.parse(o.body);return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(q.candidates.map(c=>c.topic).reverse())}}]}));}});
 assert.equal(options.model,'openai/gpt-6-luna');assert.equal(options.reasoning_effort,'none');assert.equal(ordered.candidates[0],q.candidates[1]);
 await assert.rejects(orderWithLuna(q,{key:'mock',fetcher:async()=>new Response(JSON.stringify({choices:[{message:{content:'["fake"]'}}]}))}),/Invalid/);
});
test('preview never contacts Publer, reserve before write, ambiguity freezes retry',async()=>{
 const q=await collect({rank:fakeRank,now,maxTopics:1}), ledger={entries:[]};
 const client={prepare:async()=>{assert.equal(ledger.entries[0].state,'reserved');throw Error('timeout');}};
 const snapshots=[];
 const preview=await scheduleOne({client,queue:q,ledger,persist:async d=>snapshots.push(structuredClone(d)),now:+now});
 assert.equal(preview.status,'preview');assert.equal(snapshots.length,0);
 await assert.rejects(scheduleOne({client,queue:q,ledger,persist:async d=>snapshots.push(structuredClone(d)),now:+now,live:true}),/no retry/);
 assert.equal(snapshots[0].entries[0].state,'reserved');assert.equal(snapshots[1].entries[0].state,'ambiguous');
 assert.throws(()=>makePlan(q,ledger,{now:+now}),/Unresolved/);
});
test('provider queued is not published, exactly one request with native replies',async()=>{
 const q=await collect({rank:fakeRank,now,maxTopics:1}),ledger={entries:[]};
 const result=await scheduleOne({client:{prepare:async(text,opts)=>{assert.equal(text,q.candidates[0].posts[0]);assert.deepEqual(opts.thread,q.candidates[0].posts.slice(1));return {state:'scheduled',id:'test'};}},queue:q,ledger,persist:async()=>{},now:+now,live:true});
 assert.equal(result.status,'queued_not_published');assert.equal(ledger.entries[0].providerId,'test');
});
test('provider pagination counts each thread reply, validates totals and date range',async()=>{
 const {providerCapacity,ACCOUNT}=await import('./schedule.mjs');
 let calls=0;
 const row=i=>({id:'id'+i,account_id:ACCOUNT.id,scheduled_at:now.toISOString(),comments:[{},{}]});
 const client={request:async(path,{params})=>{calls++;assert.ok(params.from&&params.to);return params.state==='scheduled'?{total:2,posts:[row(params.page)]}:{total:0,posts:[]};}};
 assert.equal(await providerCapacity(client,{now:+now}),6);assert.equal(calls,3);
 await assert.rejects(providerCapacity({request:async()=>({total:2,posts:[row(0)]})},{now:+now}),/Duplicate/);
});
test('dated provider response total null is complete, not paginated',async()=>{
 const {providerCapacity,ACCOUNT}=await import('./schedule.mjs');
 let calls=0;
 const client={request:async(path,{params})=>{calls++;assert.equal(params.page,0);return {total:null,posts:params.state==='published'?[{id:'p',account_id:ACCOUNT.id,scheduled_at:now.toISOString(),comments:[]}]:[]};}};
 assert.equal(await providerCapacity(client,{now:+now}),1);assert.equal(calls,2);
});
test('96 tweet capacity counts matched provider thread only once and blocks a 97th–100th overflow',async()=>{
 const q=await collect({rank:fakeRank,now,maxTopics:2}),next=q.candidates[1],first=q.candidates[0];
 const ledger={entries:[{topic:first.topic,id:first.id,state:'queued',providerId:'confirmed',count:10,at:now.toISOString()}]};
 assert.equal(makePlan(q,ledger,{now:+now,externalPosts:96-next.posts.length,providerCounts:{confirmed:10}}).id,next.id);
 assert.equal(makePlan(q,ledger,{now:+now,externalPosts:97-next.posts.length,providerCounts:{confirmed:10}}),null);
 assert.equal(makePlan(q,ledger,{now:+now,externalPosts:96-next.posts.length}),null);
});
