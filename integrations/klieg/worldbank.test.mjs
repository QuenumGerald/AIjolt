import test from 'node:test';
import assert from 'node:assert/strict';
import {rankData} from './worldbank.mjs';
const names=['Alpha','Beta','Gamma','Delta','Epsilon'];
const countries=names.map((name,i)=>({id:'C0'+i,name,region:{id:'EUR',value:'Europe'}})).concat({id:'WLD',name:'World',region:{id:'NA',value:'Aggregates'}});
const observations=countries.map((c,i)=>({countryiso3code:c.id,date:'2024',indicator:{id:'SP.POP.TOTL'},value:i===5?99999999999:(i+1)*1e6}));
test('rank filters aggregates and includes same year, actual source, coverage',()=>{
 const r=rankData(countries,observations,{indicator:'SP.POP.TOTL',year:2024,count:3});
 assert.deepEqual(r.ranked.map(x=>x.name),['Epsilon','Delta','Gamma']);
 assert.deepEqual(r.coverage,{observed:5,eligible:5});assert.match(r.text,/2024/);assert.match(r.text,/World Bank/);assert.match(r.text,/https:\/\/data.worldbank.org/);
});
test('refuses incomplete coverage and duplicate data',()=>{
 assert.throws(()=>rankData(countries,observations.slice(0,2),{indicator:'SP.POP.TOTL',year:2024,count:3}),/coverage/);
 assert.throws(()=>rankData(countries,[...observations,observations[0]],{indicator:'SP.POP.TOTL',year:2024,count:3}),/Duplicate/);
});
test('equal values share rank',()=>{
 const tied=observations.map((v,i)=>i===3?{...v,value:5e6}:v);
 const r=rankData(countries,tied,{indicator:'SP.POP.TOTL',year:2024,count:3});
 assert.equal(r.ranked[0].rank,1);assert.equal(r.ranked[1].rank,1);assert.equal(r.ranked[2].rank,3);
});
