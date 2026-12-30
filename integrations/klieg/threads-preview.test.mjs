import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderVerified,topics} from './queue.mjs';
import {euroSpec,euroSource} from './eurostat.mjs';
import {CENSUS_SOURCE} from './census.mjs';
import {threadsRankingParts,threadsDraftPayload,threadsVideoCaption} from './threads-preview.mjs';
const account={provider:'threads',id:'a'.repeat(24),username:'@fixture',locked:false};
const now=Date.parse('2026-12-30T12:00:00Z');
const topic=topics.find(t=>t.indicator==='SP.POP.TOTL');
function fixture(){const data={indicator:topic.indicator,year:2025,source:'https://data.worldbank.org/indicator/'+topic.indicator,ranked:Array.from({length:30},(_,i)=>({rank:i+1,name:'Synthetic Fixture '+(i+1),code:'F'+i,value:1000-i})),coverage:{observed:30,eligible:40}};return {topic:topic.indicator,verifiedAt:new Date(now).toISOString(),data,posts:renderVerified(topic,data)};}
test('ranking keeps all 30 rows in countdown order, no X call to action, final source preserved',()=>{const c=fixture(),parts=threadsRankingParts(c,{now});const rows=p=>p.flatMap(x=>x.split('\n').filter(l=>/^\d+\. /.test(l)));assert.deepEqual(rows(parts),rows(c.posts));assert.ok(parts.every(t=>t.length<=500));assert.ok(parts.at(-1).includes(c.data.source));assert.ok(!parts.join('\n').includes('Show more ↓'));assert.ok(rows(parts).at(-1).startsWith('1. '));});
test('stale or changed data rejected',()=>{const c=fixture();assert.throws(()=>threadsRankingParts(c,{now:now+8*86400000}),/stale/);c.posts[0]+=' fake';assert.throws(()=>threadsRankingParts(c,{now}),/mismatch/);});
test('preview never routes to X nor schedules',()=>{const p=threadsDraftPayload(account,['first','second']);assert.equal(p.bulk.state,'draft');assert.deepEqual(Object.keys(p.bulk.posts[0].networks),['threads']);assert.deepEqual(p.bulk.posts[0].accounts,[{id:account.id,comments:[{text:'second'}]}]);assert.throws(()=>threadsDraftPayload({...account,provider:'twitter'},['a']),/Threads profile/);assert.throws(()=>threadsDraftPayload({...account,locked:true},['a']));assert.throws(()=>threadsDraftPayload(account,['x'.repeat(501)]));});
test('video attachment must be explicitly supported by Threads',()=>{const media={id:'b'.repeat(24),type:'video',thumbnails:['fixture'],validity:{threads:{video:true}}};assert.equal(threadsDraftPayload(account,['caption'],{media}).bulk.posts[0].networks.threads.type,'video');assert.equal(threadsDraftPayload(account,['caption'],{media:{...media,validity:{threads:true}}}).bulk.posts[0].networks.threads.type,'video');assert.throws(()=>threadsDraftPayload(account,['caption'],{media:{...media,validity:{threads:false}}}));assert.throws(()=>threadsDraftPayload(account,['caption'],{media:{...media,validity:{twitter:{video:true}}}}));assert.throws(()=>threadsDraftPayload(account,['caption','reply'],{media}));assert.throws(()=>threadsVideoCaption({verifiedAt:new Date(now).toISOString(),quality:'model_candidate'},{now}),/Unapproved/);});

function otherFixture(indicator,year,source,coverage){const t=topics.find(t=>t.indicator===indicator);const data={indicator,year,source,coverage,ranked:Array.from({length:20},(_,i)=>({rank:i+1,name:'Fixture '+(i+1),code:'F'+i,value:1000-i}))};return {topic:indicator,data,verifiedAt:new Date(now).toISOString(),posts:renderVerified(t,data)};}
test('Eurostat links removed from display, required name remains last and actual measurement retained',()=>{
 const t=euroSpec('EU.price.food'),c=otherFixture(t.indicator,2025,euroSource(t,2025),{observed:27,eligible:27});
 const p=threadsRankingParts(c,{now});assert.equal(p.at(-1),'Eurostat');assert.ok(p[0].includes(t.unit));assert.ok(!p.join('\n').includes('https://'));assert.ok(p.at(-2).includes('1. '));assert.ok(c.posts.at(-1).includes(c.data.source));
});
test('public domain Census data no extra source reply, retains metric definition',()=>{
 const c=otherFixture('US.states.population',2026,CENSUS_SOURCE,{observed:50,eligible:50});const p=threadsRankingParts(c,{now});
 assert.ok(p.at(-1).includes('1. '));assert.ok(!p.join('\n').includes('Census'));assert.ok(!p.join('\n').includes('https://'));assert.ok(c.data.source.startsWith('https://'));
});
test('video captions omit optional sources, compress Eurostat, preserve mandatory WDI credit',()=>{
 const fixture={quality:'official_source',mode:'reveal',verifiedAt:new Date(now).toISOString(),title:'Fixture',metric:'people',series:[{year:2026}]};
 const census={...fixture,topic:'US.states.population',source:{name:'US Census',url:CENSUS_SOURCE,license:'Source attribution'}};
 assert.equal(threadsVideoCaption(census,{now}),'Fixture (2026). people.');
 const t=euroSpec('EU.price.food');const euro={...fixture,topic:t.indicator,series:[{year:2025}],source:{name:'Eurostat',url:euroSource(t,2025),license:'Source attribution'}};
 assert.match(threadsVideoCaption(euro,{now}),/\n\nEurostat$/);assert.ok(!threadsVideoCaption(euro,{now}).includes('https://'));
 const wb={...fixture,topic:'SP.POP.TOTL',source:{name:'World Bank, WDI',url:'https://data.worldbank.org/indicator/SP.POP.TOTL',license:'CC BY 4.0'}};
 assert.match(threadsVideoCaption(wb,{now}),/World Bank/);assert.match(threadsVideoCaption(wb,{now}),/creativecommons\.org/);assert.match(threadsVideoCaption(wb,{now}),/data\.worldbank\.org/);
});
