import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,parseLedger,preserveVerified,renderVerified,topics,inspectCatalog} from './queue.mjs';

const now=new Date('2026-12-30T12:00:00Z');
const DAY=86400000;
const rank=async({indicator,year})=>({
 id:indicator+':'+year,indicator,year,source:'https://data.worldbank.org/indicator/'+indicator,
 coverage:{observed:150,eligible:200},ranked:Array.from({length:20},(_,i)=>({code:'C'+i,name:'Country '+i,value:100-i,rank:i+1}))
});
const empty={schema:1,verifiedAt:now.toISOString(),candidates:[],catalog:{verifiedThreads:0}};

test('refresh retains fresh previous evidence during provider outage, without extending expiry',async()=>{
 const previous=await collect({rank,now:new Date(+now-DAY),maxTopics:2});
 const current=await collect({rank:async()=>{throw Error('HTTP 503');},now,maxTopics:2});
 assert.equal(current.candidates.length,0);
 const merged=preserveVerified(current,previous,{now});
 assert.equal(merged.candidates.length,2);
 assert.equal(merged.retained.length,2);
 for(const c of merged.candidates)assert.equal(c.verifiedAt,previous.verifiedAt);
 assert.equal(preserveVerified(current,previous,{now:new Date(+now+7*DAY)}).candidates.length,0);
 assert.equal(preserveVerified(current,previous,{now,excluded:[previous.candidates[0].topic]}).candidates.length,1);
});

test('older successful fetch does not replace newer still-fresh evidence',async()=>{
 const previous=await collect({rank,now:new Date(+now-DAY),maxTopics:1});
 const current=await collect({rank:async p=>{if(p.year===2025)throw Error('Unavailable latest year');return rank(p);},now,maxTopics:1});
 assert.equal(current.candidates[0].data.year,2024);
 assert.equal(preserveVerified(current,previous,{now}).candidates[0].data.year,2025);
 // Once prior evidence expires the older verified year is allowed.
 assert.equal(preserveVerified(current,previous,{now:new Date(+now+7*DAY)}).candidates[0].data.year,2024);
});

test('do not retain invalid, tampered, future or already-used evidence',async()=>{
 const previous=await collect({rank,now:new Date(+now-DAY),maxTopics:2});
 const invalid=structuredClone(previous);
 invalid.candidates[0].data.source='https://invalid.invalid';
 invalid.candidates[1].verifiedAt=new Date(+now+DAY).toISOString();
 assert.equal(preserveVerified(empty,invalid,{now}).candidates.length,0);
 const used=previous.candidates[0];
 assert.equal(preserveVerified(empty,previous,{now,history:[{id:used.id,at:now.toISOString()}]}).candidates.length,1);
});

test('bounded network workers preserve deterministic candidate ordering',async()=>{
 let active=0,peak=0;
 const r=async p=>{active++;peak=Math.max(active,peak);await new Promise(r=>setTimeout(r,5));active--;return rank(p);};
 const a=await collect({rank:r,now,maxTopics:4,concurrency:2});
 const b=await collect({rank,now,maxTopics:4,concurrency:1});
 assert.equal(peak,2);assert.deepEqual(a.candidates,b.candidates);
 const expired=await collect({rank:r,now,maxTopics:4,concurrency:1,deadlineMs:1});
 assert.equal(expired.candidates.length,1);assert.ok(expired.rejected.some(x=>x.reason.includes('budget')));
});

test('recent ledger exclusions include future reservations; malformed/unresolved ledger fails closed',()=>{
 assert.throws(()=>parseLedger({entries:[{topic:'x',at:'invalid'}]},now),/Invalid/);
 assert.throws(()=>parseLedger({entries:[{topic:'x',at:now.toISOString(),state:'ambiguous'}]},now),/Unresolved/);
 assert.deepEqual(parseLedger({entries:[{topic:'x',at:new Date(+now+DAY).toISOString()},{topic:'old',at:new Date(+now-91*DAY).toISOString()}]},now).excluded,['x']);
});

test('duplicate catalogue metadata cannot double-generate a topic',()=>{
 const id='IT.CEL.SETS.P2',row={topicKey:'test',cooldownKey:'test',category:'tech',status:'metadata_verified',source:{provider:'worldbank',id,url:'https://data.worldbank.org/indicator/'+id}};
 const {ordered}=inspectCatalog({schema:1,topics:[row,{...row,topicKey:'another'}]},{now});
 assert.equal(ordered.filter(t=>t.indicator===id).length,1);
});

test('verified ranking refuses impossible coverage',async()=>{
 const c=(await collect({rank,now,maxTopics:1})).candidates[0];
 const topic=topics.find(t=>t.indicator===c.topic);
 assert.throws(()=>renderVerified(topic,{...c.data,coverage:{observed:10,eligible:10}}),/Invalid evidence/);
});
