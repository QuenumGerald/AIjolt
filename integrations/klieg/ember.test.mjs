import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCsv,hydroRanking} from './ember.mjs';
test('CSV escaped quotation and commas',()=>{
 assert.deepEqual(parseCsv('A,B\r\n"one, two","a""b"\r\n'),[['A','B'],['one, two','a"b']]);
});
const h='Area,ISO 3 code,Year,Area type,Electricity source,Share of generation (%)\n';
const data=Array.from({length:160},(_,i)=>'Example '+i+',C'+i+',2023,Country or economy,Hydro,'+(i/2)).join('\n');
test('valid ranking excludes regional totals and cites Ember',()=>{
 const r=hydroRanking(h+data+'\nWorld,,2023,Region,Hydro,100\n',2023);
 assert.equal(r.observed,160);assert.equal(r.ranked[0].name,'Example 159');assert.match(r.text,/Ember/);assert.match(r.text,/2023/);
});
test('refuses partial recent year or invalid values',()=>{
 assert.throws(()=>hydroRanking(h+data,2025),/Incomplete/);
 assert.throws(()=>hydroRanking(h+data+'\nBad,XX,2023,Country or economy,Hydro,101',2023),/Invalid share/);
});
