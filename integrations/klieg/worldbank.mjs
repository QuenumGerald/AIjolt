import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const BASE='https://api.worldbank.org/v2';
export const INDICATORS=Object.freeze({
 'EN.MAM.THRD.NO':{title:'Threatened mammal species',unit:'number of species occurring in each economy',format:n=>String(n),valid:n=>Number.isSafeInteger(n)&&n>=0},
 'SP.POP.TOTL':{title:'Most populous economies',unit:'people',format:n=>(n/1e6).toFixed(1)+'M',valid:n=>Number.isSafeInteger(n)&&n>=0},
 'IT.NET.USER.ZS':{title:'Highest internet use',unit:'% of population',format:n=>n.toFixed(1)+'%',valid:n=>n>=0&&n<=100},
 'EG.ELC.RNEW.ZS':{title:'Largest renewable electricity share',unit:'% of total electricity output',format:n=>n.toFixed(1)+'%',valid:n=>n>=0&&n<=100}
});
async function fetchPage(path,fetcher){
 const u=new URL(BASE+path);u.searchParams.set('format','json');u.searchParams.set('per_page','400');
 const response=await fetcher(u,{signal:AbortSignal.timeout(20000),redirect:'error'});
 if(!response.ok)throw Error('World Bank HTTP '+response.status);
 const [meta,rows]=await response.json();
 if(!Array.isArray(rows)||Number(meta.pages)!==1)throw Error('Incomplete or unexpected World Bank data');
 return rows;
}
export function rankData(countries,observations,{indicator,year,count=5}){
 const spec=INDICATORS[indicator];if(!spec||!/^20\d\d$/.test(String(year))||!Number.isInteger(count)||count<3||count>10)throw Error('Invalid ranking parameters');
 const valid=new Map(countries.filter(c=>c.id&&c.region?.value&&c.region.value!=='Aggregates'&&c.region.id!=='NA').map(c=>[c.id,c.name]));
 const rows=new Map();
 for(const row of observations){
  const code=row.countryiso3code;
  if(!valid.has(code)||String(row.date)!==String(year)||row.indicator?.id!==indicator||typeof row.value!=='number'||!Number.isFinite(row.value)||!spec.valid(row.value))continue;
  if(rows.has(code))throw Error('Duplicate country record');
  rows.set(code,{code,name:valid.get(code),value:row.value});
 }
 if(rows.size<count||rows.size<valid.size*.65)throw Error('Insufficient coverage for a global ranking');
 const ordered=[...rows.values()].sort((a,b)=>b.value-a.value||a.code.localeCompare(b.code));
 const ranked=ordered.slice(0,count).map((r,i)=>({...r,rank:i>0&&r.value===ordered[i-1].value?ordered.findIndex(x=>x.value===r.value)+1:i+1}));
 const source='https://data.worldbank.org/indicator/'+indicator;
 const id=createHash('sha256').update(indicator+'|'+year+'|'+JSON.stringify(ranked)).digest('hex');
 const text=`${spec.title} (${year})\n`+ranked.map((r,i)=>`${r.rank}. ${r.name}: ${spec.format(r.value)}`).join('\n')+`\nSource: World Bank, ${rows.size}/${valid.size} economies with data. ${source}`;
 if([...text].length>280)throw Error('Text requires editorial shortening before publishing');
 return {id,indicator,year,unit:spec.unit,source,sourceLicense:'Check indicator license and attribution; World Bank WDI',coverage:{observed:rows.size,eligible:valid.size},ranked,text};
}
export async function makeRanking({indicator,year,count=5,fetcher=globalThis.fetch}){
 if(!INDICATORS[indicator]||!/^20\d\d$/.test(String(year)))throw Error('Unapproved dataset/year');
 const [countries,rows]=await Promise.all([fetchPage('/country',fetcher),fetchPage('/country/all/indicator/'+indicator+'?date='+year+'&source=2',fetcher)]);
 return rankData(countries,rows,{indicator,year,count});
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [indicator,year]=process.argv.slice(2);
 const ranking=await makeRanking({indicator,year});
 console.log(JSON.stringify(ranking,null,2));
}
