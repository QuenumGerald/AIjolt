import test from 'node:test';
import assert from 'node:assert/strict';
import {rankEuro,euroSpec} from './eurostat.mjs';
import {rankCensus,censusSpec} from './census.mjs';
import {rankNasa,nasaSpec} from './nasa.mjs';
import {renderVerified} from './queue.mjs';
const EU='AT BE BG HR CY CZ DK EE FI FR DE EL HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE EU27_2020'.split(' ');
const cat=codes=>({category:{index:Object.fromEntries(codes.map((x,i)=>[x,i])),label:Object.fromEntries(codes.map(x=>[x,x]))}});
const mockEuro=()=>({class:'dataset',id:['time','geo','indic_ppp','freq','ppp_cat18'],size:[1,28,1,1,1],dimension:{time:cat(['2025']),geo:cat(EU),indic_ppp:cat(['PLI_EU27_2020']),freq:cat(['A']),ppp_cat18:cat(['A0101'])},value:Object.fromEntries(EU.map((x,i)=>[i,i===27?99999:80+i]))});
test('Eurostat prices preserve exact scope and filter aggregates, unavailable rows, and unsupported topics',()=>{
 const r=rankEuro(mockEuro(),{indicator:'EU.price.food',year:2025});assert.equal(r.ranked[0].code,'SE');assert.equal(r.coverage.observed,27);assert.equal(r.ranked.length,20);
 assert.ok(r.source.includes('PLI_EU27_2020'));assert.ok(r.source.includes('ppp_cat18=A0101'));
 assert.ok(renderVerified(euroSpec(r.indicator),r).at(-1).includes('EU27=100'));
 const bad=mockEuro();delete bad.value[0];delete bad.value[1];delete bad.value[2];
 assert.throws(()=>rankEuro(bad,{indicator:'EU.price.food',year:2025}),/coverage/);
 assert.throws(()=>renderVerified(euroSpec(r.indicator),{...r,source:'https://example.com/data'}),/Unapproved/);
});
const FIPS='01 02 04 05 06 08 09 10 12 13 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 44 45 46 47 48 49 50 51 53 54 55 56'.split(' ');
const census=()=>['SUMLEV,STATE,NAME,POPESTIMATE2025,POPESTIMATE2026,DOMESTICMIG2026',...FIPS.map((f,i)=>['040',f,'State '+f,100000,100000+i*100,i-20].join(',')),'040,11,DC,100000,999999,10000'].join('\n');
test('Census computes annual growth, never ranks aggregates/DC or incomplete state data',()=>{
 const r=rankCensus(census(),{indicator:'US.states.growth',year:2026});assert.equal(r.ranked[0].code,'56');assert.equal(r.coverage.observed,50);
 assert.ok(renderVerified(censusSpec(r.indicator),r).at(-1).includes('July 2025'));
 assert.throws(()=>rankCensus(census().replace(/040,01,.*\n/,''),{indicator:'US.states.growth',year:2026}),/50/);
});
const nasa=()=>Array.from({length:5000},(_,i)=>({pl_name:'Planet '+i,hostname:'Host '+i,sy_dist:i+1,pl_orbper:i+1,sy_pnum:1,disc_year:2025}));
test('NASA closest and shortest orbit use correct units and ascending order, missing catalog fails',()=>{
 const r=rankNasa(nasa(),{indicator:'NASA.exoplanets.closest',year:2026});assert.equal(r.ranked[0].value,3.26156);assert.equal(r.ranked[0].name,'Planet 0');
 assert.ok(renderVerified(nasaSpec(r.indicator),r).join('\n').includes('3.26 ly'));
 const short=rankNasa(nasa(),{indicator:'NASA.exoplanets.shortest-year',year:2026});assert.equal(short.ranked[0].value,24);
 assert.throws(()=>rankNasa(nasa().slice(0,20),{indicator:'NASA.exoplanets.closest',year:2026}),/Invalid/);
 const dup=nasa();dup[1].pl_name=dup[0].pl_name;assert.throws(()=>rankNasa(dup,{indicator:'NASA.exoplanets.closest',year:2026}),/duplicate/);
});
