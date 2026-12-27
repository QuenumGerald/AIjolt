import {makeHydroRanking} from './ember.mjs';
import {pathToFileURL} from 'node:url';
export const CONTINUATION='Show more ↓ (thread)';
const ROOT_ROWS=2;
const MAX=265;
export const xLength=s=>s.replace(/https?:\/\/[^\s]+/g,'x'.repeat(23)).length;
export function flag(iso2){
 if(typeof iso2!=='string'||!/^[A-Z]{2}$/.test(iso2))return '🌐';
 return String.fromCodePoint(...[...iso2].map(c=>0x1f1e6+c.charCodeAt(0)-65));
}
export function splitRanking({title,year,ranked,source,sourceLabel,iso2ByIso3={},format=n=>n.toFixed(2)+'%',valid=n=>n>=0&&n<=100}){
 if(!title||!Array.isArray(ranked)||ranked.length<10||ranked.length>50)throw Error('Long ranking requires 10–50 verified rows');
 if(!/^https:\/\//.test(source)||!sourceLabel)throw Error('Verified source required');
 const header=`⚡ ${title} (${year})`;
 const rows=ranked.map((r,i)=>{
  if(typeof r.name!=='string'||!Number.isFinite(r.value)||!valid(r.value)||!Number.isInteger(r.rank))throw Error('Invalid row');
  if(i>0&&r.value>ranked[i-1].value)throw Error('Ranking out of order');
  return `${r.rank}. ${flag(iso2ByIso3[r.code])} ${r.name}: ${format(r.value)}`;
 });
 const sourceLine=`Source: ${sourceLabel}\n${source}`;
 const root=[];
 for(const row of rows.slice(0,ROOT_ROWS)){
  if(xLength([header+' (99/99)','',...root,row,'',CONTINUATION].join('\n'))>MAX)break;
  root.push(row);
 }
 if(!root.length)throw Error('First ranking row cannot fit with continuation');
 const chunks=[root];let current=[];
 for(const row of rows.slice(root.length)){
  const next=current.concat(row);const test=[header+' (99/99)','',...next,'',CONTINUATION].join('\n');
  if(xLength(test)>MAX&&current.length){chunks.push(current);current=[row];}else current=next;
 }
 if(current.length)chunks.push(current);
 const last=chunks.at(-1);
 if(xLength([header+' (99/99)','',...last,'',sourceLine].join('\n'))>MAX){
  const tail=[]; while(last.length&&xLength([header+' (99/99)','',...tail,'',sourceLine].join('\n'))<MAX){
   const next=[last.at(-1),...tail]; if(xLength([header+' (99/99)','',...next,'',sourceLine].join('\n'))>MAX)break; tail.unshift(last.pop());
  }
  if(!tail.length||!last.length)throw Error('Cannot fit source with ranking');
  chunks.push(tail);
 }
 const posts=chunks.map((chunk,i)=>[
  header+` (${i+1}/${chunks.length})`,'',...chunk,'',i===chunks.length-1?sourceLine:CONTINUATION
 ].join('\n'));
 if(posts.length>25||posts.some(p=>xLength(p)>MAX))throw Error('X thread length exceeds safe bound');
 return posts;
}
export async function getCountryFlags(fetcher=globalThis.fetch){
 const r=await fetcher('https://api.worldbank.org/v2/country?format=json&per_page=400',{signal:AbortSignal.timeout(15000),redirect:'error'});if(!r.ok)throw Error('Country metadata unavailable');
 const [meta,countries]=await r.json();if(Number(meta.pages)!==1||!Array.isArray(countries))throw Error('Country metadata incomplete');
 return Object.fromEntries(countries.filter(c=>c.region?.value!=='Aggregates'&&/^[A-Z]{2}$/.test(c.iso2Code)).map(c=>[c.id,c.iso2Code]));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [year,path]=process.argv.slice(2);
 const r=await makeHydroRanking({year,path,count:20});
 const posts=splitRanking({title:'Top 20 hydropower shares of electricity',year,ranked:r.ranked,source:r.source,sourceLabel:'Ember ('+r.observed+' economies)',iso2ByIso3:await getCountryFlags()});
 console.log(JSON.stringify({ranking:r,posts},null,2));
}
