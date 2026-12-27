import test from 'node:test';
import assert from 'node:assert/strict';
import {splitRanking,flag,CONTINUATION,xLength} from './thread.mjs';
test('flag uses verified two-letter ISO code, fallback globe',()=>{
 assert.equal(flag('FR'),'🇫🇷');assert.equal(flag('XX1'),'🌐');
});
test('long ranking split preserves every entry in order; CTA except last',()=>{
 const ranked=Array.from({length:20},(_,i)=>({rank:i+1,name:'Economy '+(i+1),code:'FRA',value:100-i}));
 const posts=splitRanking({title:'Top 20 by hydro share',year:2023,ranked,source:'https://example.com/data',sourceLabel:'Example official data',iso2ByIso3:{FRA:'FR'}});
 assert.ok(posts.length>=2&&posts.length<=25);
 assert.ok(posts.every(p=>xLength(p)<=265));
 assert.ok(posts.slice(0,-1).every(p=>p.endsWith(CONTINUATION)));
 assert.ok(posts.at(-1).endsWith('https://example.com/data'));
 assert.ok(!posts.at(-1).includes(CONTINUATION));
 assert.deepEqual(posts.flatMap(p=>p.split('\n').filter(l=>/^\d+\. /.test(l)).map(l=>Number(l.split('.')[0]))),ranked.map(r=>r.rank));
});
