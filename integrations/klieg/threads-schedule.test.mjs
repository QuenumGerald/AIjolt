import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ACCOUNT,SLOTS,slots,fits,seen,schedulePayload,verifyScheduled,history} from './threads-schedule.mjs';
process.env.TZ='Europe/Paris';
const now=Date.parse('2026-12-30T05:00:00Z'),at='2026-12-30T07:00:00.000Z';
const acc={...ACCOUNT,provider:'threads',locked:false};
test('ten spaced local slots and 4 video slots, no expired times',()=>{
 const s=slots(now);assert.equal(s.length,10);assert.equal(s[0].at,at);assert.equal(s.filter(p=>p.kind==='video').length,4);
 assert.equal(slots(Date.parse('2026-12-30T20:00:00Z')).length,1);
 assert.equal(slots(Date.parse('2026-12-30T20:00:00Z'),true).length,10);
 assert.equal(slots(Date.parse('2027-07-01T04:00:00Z'))[0].at,'2027-07-01T06:00:00.000Z');
});
test('caps and time separation account for already published posts',()=>{
 const slot={at};assert.ok(fits([],slot,3));
 assert.equal(fits([{at:new Date(Date.parse(at)-30*60000).toISOString(),count:1}],slot,1),false);
 const p=SLOTS.map((s,i)=>({at:new Date(Date.parse(at)+i*90*60000).toISOString(),count:2}));
 assert.equal(fits(p,{at:'2026-12-30T22:59:00+01:00'},1),false);
 assert.equal(fits([{at:'2026-12-30T12:00:00Z',count:60}],slot,1),false);
});
test('dedup topics and IDs across old and manual posts',()=>{
 const c={id:'a',topic:'t',cooldownKey:'k'};
 assert.ok(seen(c,{entries:[{topic:'t',at}]},[],now));assert.ok(seen(c,{entries:[]},[{topic:'t'}],now));assert.equal(seen(c,{entries:[]},[],now),false);
});
test('schedule targets Threads only with exact time, replies and AI label',()=>{
 const p=schedulePayload(acc,['top','reply'],at);assert.equal(p.bulk.state,'scheduled');assert.deepEqual(Object.keys(p.bulk.posts[0].networks),['threads']);
 assert.deepEqual(p.bulk.posts[0].accounts,[{id:ACCOUNT.id,comments:[{text:'reply'}],scheduled_at:at,ai_generated:true}]);
 assert.throws(()=>schedulePayload({...acc,provider:'twitter'},['top'],at));
});
test('verifies provider schedule and refuses duplicate, wrong time or missing reply',async()=>{
 const p={id:'a',account_id:ACCOUNT.id,state:'scheduled',scheduled_at:at,text:'top',comments:[{text:'reply'}]};
 const c={list:async()=>({posts:[p]}),get:async()=>p};
 assert.equal((await verifyScheduled(c,['top','reply'],at)).id,'a');await assert.rejects(verifyScheduled(c,['top'],at),/mismatch/);
 await assert.rejects(verifyScheduled(c,['top','reply'],'2026-12-31T07:00:00Z'),/mismatch/);
 await assert.rejects(verifyScheduled({...c,list:async()=>({posts:[p,p]})},['top','reply'],at),/uniquely/);
});
test('history includes manual initial topics and refuses incorrect account',async()=>{
 const p={id:'6b351dd46eb9194656f6d97a',account_id:ACCOUNT.id,text:'list',published_at:at,comments:[]};
 const c={request:async(_,o)=>({total:null,posts:o.params.state==='published'?[p]:[]})};
 assert.equal((await history(c,now))[0].topic,'EU.work.hours');
 await assert.rejects(history({request:async()=>({total:null,posts:[{...p,account_id:'wrong'}]})},now),/wrong/);
});
