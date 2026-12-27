import {createHash} from 'node:crypto';
const NASA_YEAR=new Date().getUTCFullYear();
const QUERY='select pl_name,hostname,sy_dist,pl_orbper,sy_pnum,disc_year from pscomppars where disc_year<='+NASA_YEAR;
const ENDPOINT='https://exoplanetarchive.ipac.caltech.edu/TAP/sync';
export const NASA_SOURCE=ENDPOINT+'?'+new URLSearchParams({query:QUERY,format:'json'}).toString();
export const NASA_TOPICS=Object.freeze([
 {indicator:'NASA.exoplanets.closest',title:'20 closest known exoplanets to Earth',years:[NASA_YEAR],unit:'approx. light-years, catalog systems’ distance',field:'sy_dist',value:r=>r.sy_dist*3.26156,direction:'asc',format:n=>n.toFixed(2)+' ly',valid:n=>n>0},
 {indicator:'NASA.exoplanets.shortest-year',title:'20 confirmed exoplanets with the shortest years',years:[NASA_YEAR],unit:'orbital period in hours, archive estimates',field:'pl_orbper',value:r=>r.pl_orbper*24,direction:'asc',format:n=>n.toFixed(2)+'h',valid:n=>n>0},
 {indicator:'NASA.exoplanets.system-planets',title:'20 star systems with the most confirmed exoplanets',years:[NASA_YEAR],unit:'catalog-confirmed planets per host system',field:'sy_pnum',value:r=>r.sy_pnum,direction:'desc',group:true,format:n=>String(n),valid:n=>Number.isSafeInteger(n)&&n>0},
]);
export const nasaSpec=id=>NASA_TOPICS.find(t=>t.indicator===id);
let cache;
export async function makeNasaRanking({indicator,year,count=20,fetcher=globalThis.fetch}){
 let records=fetcher===globalThis.fetch?cache:null;
 if(!records){const url=new URL(ENDPOINT);url.searchParams.set('query',QUERY);url.searchParams.set('format','json');const r=await fetcher(url,{signal:AbortSignal.timeout(30000),redirect:'error'});if(!r.ok)throw Error('NASA HTTP '+r.status);const raw=await r.text();if(raw.length>10000000)throw Error('NASA result too large');records=JSON.parse(raw);if(fetcher===globalThis.fetch)cache=records;}
 return rankNasa(records,{indicator,year,count});
}
export function rankNasa(records,{indicator,year,count=20}){
 const spec=nasaSpec(indicator);if(!spec||Number(year)!==NASA_YEAR||count!==20||!Array.isArray(records)||records.length<5000||records.length>20000)throw Error('Invalid NASA catalog/year');
 const all=new Set(),vals=new Map(),names=new Set();
 for(const r of records){if(!r?.pl_name||!r.hostname||!Number.isInteger(r.disc_year)||r.disc_year>year||names.has(r.pl_name))throw Error('NASA catalog schema, duplicate or future discovery');names.add(r.pl_name);const key=spec.group?r.hostname:r.pl_name;all.add(key);
 if(typeof r[spec.field]!=='number'||!Number.isFinite(r[spec.field]))continue;
 const n=spec.value(r);if(!spec.valid(n))continue;
 if(vals.has(key)&&vals.get(key).value!==n)throw Error('Conflicting host planet count');
 vals.set(key,{code:key,name:key,value:n});
 }
 if(vals.size<all.size*.85)throw Error('Insufficient NASA measurement coverage');
 const values=[...vals.values()].sort((a,b)=>(spec.direction==='asc'?a.value-b.value:b.value-a.value)||a.name.localeCompare(b.name));
 const ranked=values.slice(0,20).map((r,i)=>({...r,rank:i&&r.value===values[i-1].value?values.findIndex(x=>x.value===r.value)+1:i+1}));
 return {id:createHash('sha256').update(indicator+'|'+year+'|'+JSON.stringify(ranked)).digest('hex'),indicator,year,ranked,source:NASA_SOURCE,coverage:{observed:values.length,eligible:all.size},iso2ByIso3:{}};
}
