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
 assert.ok(posts.slice(0,-2).every(p=>p.endsWith(CONTINUATION)));
 assert.ok(!posts.slice(0,-1).some(p=>p.includes('https://example.com/data')));
 assert.ok(posts.at(-1).includes('https://example.com/data'));
 assert.ok(!posts.at(-1).includes(CONTINUATION));assert.ok(!posts.at(-2).includes(CONTINUATION));
 assert.deepEqual(posts.flatMap(p=>p.split('\n').filter(l=>/^\d+\. /.test(l)).map(l=>Number(l.split('.')[0]))),ranked.map(r=>r.rank).reverse());
});
test('continuation appears in first screen, after at most five rows; remaining entries preserved',()=>{
 const ranked=Array.from({length:20},(_,i)=>({rank:i+1,name:'Economy '+(i+1),code:'FRA',value:100-i}));
 const posts=splitRanking({title:'Where does your money go furthest?',year:2025,ranked,source:'https://example.com/data',sourceLabel:'Verified official data',iso2ByIso3:{FRA:'FR'}});
 const root=posts[0].split('\n');
 assert.equal(root.filter(x=>/^\d+\. /.test(x)).length,5);
 assert.equal(root.at(-1),'Show more ↓');
 assert.ok(root.length<=9);
 assert.ok(posts.every(p=>xLength(p)<=265));
 assert.equal(posts.flatMap(p=>p.split('\n').filter(l=>/^\d+\. /.test(l))).length,20);
});
test('credit appears only after rank one when required',()=>{
 const ranked=Array.from({length:20},(_,i)=>({rank:i+1,name:'Economy '+(i+1),code:'FRA',value:100-i}));
 const args={title:'Top 20 verified ranks',year:2025,ranked,source:'https://example.com/data',sourceLabel:'Example attribution',licenseUrl:'https://example.com/license'};
 const posts=splitRanking(args);
 assert.equal(posts.filter(p=>p.includes(args.source)).length,1);assert.ok(posts.at(-1).includes(args.licenseUrl));assert.ok(posts.at(-2).includes('\n1. '));assert.ok(!posts.at(-1).split('\n').some(x=>/^\d+\. /.test(x)));assert.ok(!posts.slice(0,-1).some(p=>p.includes(args.source)));
 const uncredited=splitRanking({...args,creditRequired:false});
 assert.ok(uncredited.every(p=>!p.includes(args.source)&&!p.includes(args.licenseUrl)));
});

test('30-entry countdown ends with rank one',()=>{const ranked=Array.from({length:30},(_,i)=>({rank:i+1,name:'Country '+(i+1),code:'FRA',value:100-i}));const posts=splitRanking({title:'Which countries lead?',year:2025,ranked,source:'https://example.com/data',sourceLabel:'Official source'});const rows=posts.flatMap(p=>p.split('\n').filter(l=>/^\d+\. /.test(l)));assert.equal(rows.length,30);assert.ok(rows[0].startsWith('30.'));assert.ok(rows.at(-1).startsWith('1.'));assert.ok(!posts[0].split('\n').some(x=>/^1\. /.test(x)));});

test('minimal source name only when permitted; no URL in ranking',()=>{const ranked=Array.from({length:20},(_,i)=>({rank:i+1,name:'Economy '+(i+1),code:'FRA',value:100-i}));const posts=splitRanking({title:'Top 20 verified ranks',year:2025,ranked,source:'https://example.com/data',sourceLabel:'Eurostat',linkRequired:false});assert.ok(posts.at(-1).endsWith('Eurostat'));assert.ok(posts.every(p=>!p.includes('https://')));});
