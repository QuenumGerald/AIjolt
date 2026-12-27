import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,orderWithLuna} from './queue.mjs';
import {makePlan,scheduleOne} from './schedule.mjs';
const now=new Date('2026-12-27T15:00:00Z');
const fakeRank=async({indicator,year})=>({id:'id-'+indicator,indicator,year,coverage:{observed:150,eligible:200},ranked:Array.from({length:20},(_,i)=>({name:'Economy '+i,code:'ZZ'+i,value:100-i,rank:i+1})),source:'https://data.worldbank.org/indicator/'+indicator,iso2ByIso3:{}});
test('queue is data-only, rejects bad coverage on actual adapter and deterministic next topic',async()=>{
 const q=await collect({rank:fakeRank,now,maxTopics:2});assert.equal(q.candidates.length,2);
 const p=makePlan(q,{entries:[]},{now:+now});assert.equal(p.id,q.candidates[0].id);
 assert.equal(makePlan(q,{entries:[]},{now:+now,externalPosts:60}),null);
 assert.equal(makePlan(q,{entries:[{topic:p.topic,id:p.id,at:now.toISOString(),count:p.posts.length,state:'queued'}]},{now:+now}).topic,q.candidates[1].topic);
 assert.equal(makePlan(q,{entries:[]},{now:+now+8*86400000}),null);
 const q2=structuredClone(q);q2.candidates[0].posts[0]+=' fake';assert.throws(()=>makePlan(q2,{entries:[]},{now:+now}),/Unverified/);
});
test('Luna can reorder only exact candidates; no generated facts',async()=>{
 const q=await collect({rank:fakeRank,now,maxTopics:2});
 let options;
 const ordered=await orderWithLuna(q,{key:'mock',fetcher:async(url,o)=>{options=JSON.parse(o.body);return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(q.candidates.map((_,i)=>[i,1]).reverse())}}]}));}});
 assert.equal(options.model,'openai/gpt-6-luna');assert.equal(options.reasoning_effort,'none');assert.equal(ordered.candidates[0].id,q.candidates[1].id);assert.equal(ordered.candidates[0].hook,'question');assert.deepEqual(ordered.candidates[0].data,q.candidates[1].data);assert.match(ordered.candidates[0].posts[0],/Top 20:/);assert.ok(makePlan(ordered,{entries:[]},{now:+now}));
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
 assert.equal(result.status,'queued_not_published');assert.equal(ledger.entries[0].providerId,'test');assert.equal(ledger.entries[0].evidence.source,q.candidates[0].data.source);assert.equal(ledger.entries[0].evidence.ranked.length,20);
});
test('provider pagination counts each thread reply, validates totals and date range',async()=>{
 const {providerCapacity,ACCOUNT}=await import('./schedule.mjs');
 let calls=0;
 const row=i=>({id:'id'+i,account_id:ACCOUNT.id,state:'scheduled',scheduled_at:now.toISOString(),comments:[{},{}]});
 const client={request:async(path,{params})=>{calls++;assert.ok(params.from&&params.to);return params.state==='scheduled'?{total:2,posts:[row(params.page)]}:{total:0,posts:[]};}};
 assert.equal(await providerCapacity(client,{now:+now}),6);assert.equal(calls,3);
 await assert.rejects(providerCapacity({request:async()=>({total:2,posts:[row(0)]})},{now:+now}),/Duplicate/);
});
test('dated provider response total null is complete, not paginated',async()=>{
 const {providerCapacity,ACCOUNT}=await import('./schedule.mjs');
 let calls=0;
 const client={request:async(path,{params})=>{calls++;assert.equal(params.page,0);return {total:null,posts:params.state==='published'?[{id:'p',account_id:ACCOUNT.id,state:'published',scheduled_at:now.toISOString(),comments:[]}]:[]};}};
 assert.equal(await providerCapacity(client,{now:+now}),1);assert.equal(calls,2);
});
test('catalog metadata cannot become publishable without exact approved adapter and fresh coverage',async()=>{
 const catalog={schema:1,topics:[
  {topicKey:'worldbank:IT.CEL.SETS.P2',cooldownKey:'mobile',category:'technology',status:'metadata_verified',source:{provider:'worldbank',id:'IT.CEL.SETS.P2',url:'https://data.worldbank.org/indicator/IT.CEL.SETS.P2'}},
  {topicKey:'unsupported',status:'metadata_verified',category:'money',source:{provider:'worldbank',id:'NOT-APPROVED',url:'https://data.worldbank.org/indicator/NOT-APPROVED'}},
  {topicKey:'malicious-url',status:'metadata_verified',category:'money',source:{provider:'worldbank',id:'NY.GDP.PCAP.PP.CD',url:'https://evil.example/'}}
 ]};
 const calls=[];
 const rank=async p=>{calls.push(p.indicator);return fakeRank(p);};
 const q=await collect({catalog,rank,maxTopics:1,now});
 assert.deepEqual(calls,['IT.CEL.SETS.P2']);assert.equal(q.catalog.metadataCandidates,3);assert.equal(q.catalog.mappedAdapters,1);assert.equal(q.catalog.verifiedThreads,1);
 assert.equal(q.candidates[0].cooldownKey,'mobile');
 const second=await collect({catalog,rank,maxTopics:1,now,history:[{cooldownKey:'mobile',at:now.toISOString()}]});
 assert.notEqual(second.candidates[0].topic,'IT.CEL.SETS.P2');
});
test('Luna can generate a generic teaser but cannot alter factual ranking or smuggle unsupported claims',async()=>{
 const q=await collect({rank:fakeRank,now,maxTopics:2});
 const ordered=await orderWithLuna(q,{key:'mock',fetcher:async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify([[0,0,'Where would you expect your country to rank?'],[1,0,'Why is France the worst?']])}}]}))});
 assert.equal(ordered.candidates[0].teaser,'Where would you expect your country to rank?');
 assert.equal(ordered.candidates[1].teaser,undefined);
 assert.ok(ordered.candidates[0].posts[0].includes('GDP per person'));
 assert.equal(ordered.candidates[0].data,q.candidates[0].data);
 assert.ok(makePlan(ordered,{entries:[]},{now:+now}));
});

test('provider calendar-day overfetch is counted only in exact 24h windows',async()=>{
 const {providerCapacity,ACCOUNT}=await import('./schedule.mjs');
 const hour=3600000;
 const row=(id,offset,state='scheduled')=>({id,account_id:ACCOUNT.id,state,scheduled_at:new Date(+now+offset*hour).toISOString(),comments:[{}]});
 const client={request:async(path,{params})=>{assert.equal(new Date(params.from).getUTCHours(),0);assert.equal(new Date(params.to).getUTCHours(),23);return {total:null,posts:params.state==='scheduled'?[row('inside',23),row('future',26),row('past',-26)]:[row('published',-23,'published')]};}};
 assert.equal(await providerCapacity(client,{now:+now}),4);
 await assert.rejects(providerCapacity({request:async()=>({total:null,posts:[row('far',240)]})},{now:+now}),/outside requested range/);
 await assert.rejects(providerCapacity({request:async()=>({total:null,posts:[{...row('bad',0),comments:null}]})},{now:+now}),/comments incomplete/);
});
test('future reservations count in every overlapping rolling window but distant slots do not block',async()=>{
 const {rollingUsage}=await import('./schedule.mjs'),hour=3600000,at=+now;
 const e=(offset,count=1,kind)=>({at:new Date(at+offset*hour).toISOString(),count,kind,state:'queued'});
 const usage=rollingUsage({entries:[e(-22,4,'video'),e(-1,4),e(1,5,'video'),e(22,6,'video'),e(48,50,'video')]},at);
 assert.deepEqual(usage,{threads:3,posts:15,videos:2,lastKind:undefined});
 const q=await collect({rank:fakeRank,now,maxTopics:1});
 assert.ok(makePlan(q,{entries:[e(48,60)]},{now:+now}));
 assert.equal(makePlan(q,{entries:[e(1,59)]},{now:+now}),null);
});
