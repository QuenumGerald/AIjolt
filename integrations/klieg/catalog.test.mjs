import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCatalog,pickForValidation,markCoverageVerified,pickPublishable} from './catalog.mjs';
import {validateWorldBankCatalog} from './catalog-validate.mjs';
const worldbank=JSON.stringify([{},[
 {id:'SP.POP.TOTL',name:'Population, total',sourceNote:'Total population',topics:[{value:'Urban Development'}]},
 {id:'ST.INT.ARVL',name:'International tourism, number of arrivals',sourceNote:'Arrivals',topics:[{value:'Infrastructure'}]},
 {id:'duplicate',name:'Population, total (persons)',sourceNote:'Total population',topics:[{value:'Urban Development'}]},
]]);
const eurostat='"title"\t"code"\t"type"\t"last update"\t"last structure"\t"start"\t"end"\t"values"\n"Database"\t"root"\t"folder"\n"    Population and social conditions"\t"pop"\t"folder"\n"        Labour market"\t"lab"\t"folder"\n"            Weekly hours worked by sex"\t"lfsa_a"\t"dataset"\t"2026"\t""\t"2000"\t"2025"\t1000\n"            Weekly hours worked by age"\t"lfsa_b"\t"dataset"\t"2026"\t""\t"2000"\t"2025"\t1000';
const now=new Date('2026-12-27T00:00:00Z');
const catalog=buildCatalog({worldbank,eurostat,now});
test('catalogue has stable distinct source and semantic keys, does not confer coverage',()=>{
 assert.equal(catalog.topics.length,3);
 assert.equal(new Set(catalog.topics.map(t=>t.semanticKey)).size,3);
 assert.ok(catalog.topics.every(t=>t.status==='metadata_verified'&&t.publishable===false));
 assert.deepEqual(pickPublishable(catalog),[]);
});
test('validation selection rotates categories and excludes active cooldowns',()=>{
 const first=pickForValidation(catalog,{limit:2,now});
 assert.equal(new Set(first.map(t=>t.category)).size,2);
 const second=pickForValidation(catalog,{limit:3,now,history:[{cooldownKey:first[0].cooldownKey,at:now.toISOString()}]});
 assert.equal(second.length,2);
 assert.ok(!second.some(t=>t.cooldownKey===first[0].cooldownKey));
 assert.throws(()=>pickForValidation(catalog,{limit:101}));
});
test('bad coverage never upgrades metadata and coverage alone is not publishable',()=>{
 const topic=catalog.topics[0], e={datasetId:topic.source.id,sourceUrl:topic.source.url,year:2025,observedCountries:50,eligibleCountries:50,unit:'people',dimensionsResolved:true,aggregatesExcluded:true,duplicatesExcluded:true,commonYear:true,verifiedAt:now.toISOString(),dataHash:'verified-hash'};
 for(const patch of [{observedCountries:19},{eligibleCountries:200},{commonYear:false},{dimensionsResolved:false},{sourceUrl:'https://example.org'},{duplicatesExcluded:false}])
  assert.throws(()=>markCoverageVerified(topic,{...e,...patch}));
 const checked=markCoverageVerified(topic,e);
 assert.equal(checked.status,'coverage_verified');assert.deepEqual(pickPublishable({topics:[checked]}),[]);
 const approved={...checked,status:'publication_reviewed',publishable:true,review:{approved:true,dataHash:'verified-hash'}};
 assert.equal(pickPublishable({topics:[approved]}).length,1);
 assert.deepEqual(pickPublishable({topics:[{...approved,review:{approved:true,dataHash:'wrong'}}]}),[]);
});
test('bounded independent validation uses only existing adapters',async()=>{
 const topics=await validateWorldBankCatalog(catalog,{now,rank:async({indicator,year})=>({
  indicator,year,source:'https://data.worldbank.org/indicator/'+indicator,unit:'people',coverage:{observed:150,eligible:200},id:'hash',
 })});
 assert.equal(topics.topics.filter(t=>t.status==='coverage_verified').length,1); // dedup may select duplicate by key
});
