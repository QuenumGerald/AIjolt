import {createHash} from 'node:crypto';
import {parseCsv} from './ember.mjs';
const DATA='https://www2.census.gov/programs-surveys/popest/datasets/2020-2026/state/totals/NST-EST2026-ALLDATA.csv';
export const CENSUS_SOURCE=DATA;
const states=new Set('01 02 04 05 06 08 09 10 12 13 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 44 45 46 47 48 49 50 51 53 54 55 56'.split(' '));
export const CENSUS_TOPICS=Object.freeze([
 {indicator:'US.states.growth',title:'20 fastest-growing US states',years:[2026],unit:'% population change July 2025–July 2026',value:r=>100*(Number(r.POPESTIMATE2026)/Number(r.POPESTIMATE2025)-1),format:n=>n.toFixed(2)+'%',valid:n=>Number.isFinite(n)},
 {indicator:'US.states.domestic-migration',title:'20 US states with greatest net domestic migration',years:[2026],unit:'net people moving within the US, year to July 2026',value:r=>Number(r.DOMESTICMIG2026),format:n=>Math.round(n).toLocaleString('en-US'),valid:n=>Number.isSafeInteger(n)},
 {indicator:'US.states.population',title:'20 most populous US states',years:[2026],unit:'estimated residents, July 1 2026',value:r=>Number(r.POPESTIMATE2026),format:n=>(n/1e6).toFixed(2)+'M',valid:n=>Number.isSafeInteger(n)&&n>0},
]);
export const censusSpec=id=>CENSUS_TOPICS.find(t=>t.indicator===id);
let cache;
export async function makeCensusRanking({indicator,year,count=20,fetcher=globalThis.fetch}){
 let csv=fetcher===globalThis.fetch?cache:null;
 if(!csv){const r=await fetcher(DATA,{signal:AbortSignal.timeout(20000),redirect:'error'});if(!r.ok)throw Error('Census HTTP '+r.status);csv=await r.text();if(csv.length>1000000)throw Error('Census file too large');if(fetcher===globalThis.fetch)cache=csv;}
 return rankCensus(csv,{indicator,year,count});
}
export function rankCensus(csv,{indicator,year,count=20}){
 const spec=censusSpec(indicator);if(!spec||Number(year)!==2026||count!==20)throw Error('Unapproved Census metric/year');
 const [header,...rows]=parseCsv(csv.replace(/^\uFEFF/,''));
 if(!header||['SUMLEV','STATE','NAME','POPESTIMATE2025','POPESTIMATE2026','DOMESTICMIG2026'].some(x=>!header.includes(x))||new Set(header).size!==header.length)throw Error('Census schema mismatch');
 const seen=new Set(),values=[];
 for(const a of rows){if(a.length!==header.length)throw Error('Malformed Census row');const r=Object.fromEntries(header.map((k,i)=>[k,a[i]]));if(r.SUMLEV!=='040'||!states.has(r.STATE))continue;
 if(seen.has(r.STATE))throw Error('Duplicate state');seen.add(r.STATE);
 if(!r.NAME||!r.POPESTIMATE2025||!r.POPESTIMATE2026||!r.DOMESTICMIG2026)throw Error('Missing Census value');
 const n=spec.value(r);if(!spec.valid(n))throw Error('Invalid Census metric');
 values.push({code:r.STATE,name:r.NAME,value:n});}
 if(values.length!==50)throw Error('Expected all 50 US states');
 values.sort((a,b)=>b.value-a.value||a.code.localeCompare(b.code));
 const ranked=values.slice(0,20).map((r,i)=>({...r,rank:i&&r.value===values[i-1].value?values.findIndex(x=>x.value===r.value)+1:i+1}));
 return {id:createHash('sha256').update(indicator+'|'+year+'|'+JSON.stringify(ranked)).digest('hex'),indicator,year,ranked,source:CENSUS_SOURCE,coverage:{observed:50,eligible:50},iso2ByIso3:Object.fromEntries([...states].map(c=>[c,'US']))};
}
