import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const BASE='https://api.worldbank.org/v2';
export const INDICATORS=Object.freeze({
 'EN.MAM.THRD.NO':{title:'Threatened mammal species',unit:'number of species occurring in each economy',format:n=>String(n),valid:n=>Number.isSafeInteger(n)&&n>=0},
 'SP.POP.TOTL':{title:'Most populous economies',unit:'people',format:n=>(n/1e6).toFixed(1)+'M',valid:n=>Number.isSafeInteger(n)&&n>=0},
 'IT.NET.USER.ZS':{title:'Highest internet use',unit:'% of population',format:n=>n.toFixed(1)+'%',valid:n=>n>=0&&n<=100},
 'NY.GDP.PCAP.PP.CD':{title:'GDP per person, PPP',unit:'current international dollars; not wages',format:n=>'$'+Math.round(n).toLocaleString('en-US')+' intl',valid:n=>n>=0},
 'IT.CEL.SETS.P2':{title:'Mobile subscriptions per 100 people',unit:'subscriptions per 100 people; not unique users',format:n=>n.toFixed(1),valid:n=>n>=0},
 'SP.DYN.LE00.IN':{title:'Life expectancy at birth',unit:'years',format:n=>n.toFixed(1)+' yrs',valid:n=>n>0&&n<=125},
 'ST.INT.ARVL':{title:'International tourist arrivals',unit:'arrivals; not unique visitors',format:n=>(n/1e6).toFixed(2)+'M',valid:n=>n>=0},
 'NY.GDP.PCAP.CD':{title:'GDP per person in US dollars',unit:'current USD; not wages',format:n=>'$'+Math.round(n).toLocaleString('en-US'),valid:n=>n>=0},
 'SP.URB.TOTL.IN.ZS':{title:'Population living in urban areas',unit:'% of population; national definitions',format:n=>n.toFixed(1)+'%',valid:n=>n>=0&&n<=100},
 'SP.DYN.TFRT.IN':{title:'Total fertility rate',unit:'births per woman',format:n=>n.toFixed(2),valid:n=>n>=0},
 'IT.NET.BBND.P2':{title:'Fixed broadband subscriptions per 100 people',unit:'subscriptions per 100 people',format:n=>n.toFixed(1),valid:n=>n>=0},
 'EG.ELC.ACCS.ZS':{title:'Access to electricity',unit:'% of population',format:n=>n.toFixed(1)+'%',valid:n=>n>=0&&n<=100},
 'IS.AIR.PSGR':{title:'Air transport passengers carried',unit:'passengers of registered airlines, not destination visitors',format:n=>(n/1e6).toFixed(1)+'M',valid:n=>n>=0},
 'PA.NUS.PPPC.RF':{title:'Price level ratio',unit:'PPP conversion factor (GDP) to market exchange rate; not a cost-of-living index',format:n=>n.toFixed(2),valid:n=>n>0},
 'NE.CON.PRVT.PC.KD':{title:'Household consumption per person',unit:'households and NPISHs, constant 2015 USD',format:n=>'$'+Math.round(n).toLocaleString('en-US'),valid:n=>n>=0},
 'SL.EMP.SELF.ZS':{title:'Self-employed workers',unit:'% of total employment, modeled ILO estimate',format:n=>n.toFixed(1)+'%',valid:n=>n>=0&&n<=100},
 'SP.POP.65UP.TO.ZS':{title:'Population aged 65+',unit:'% of population',format:n=>n.toFixed(1)+'%',valid:n=>n>=0&&n<=100},
 'EN.POP.DNST':{title:'Population density',unit:'people per sq km of land area',format:n=>Math.round(n).toLocaleString('en-US'),valid:n=>n>=0},
 'AG.LND.TOTL.K2':{title:'Land area',unit:'square km',format:n=>Math.round(n).toLocaleString('en-US')+' km²',valid:n=>n>=0},
 'TX.VAL.TECH.CD':{title:'High-tech exports',unit:'current USD',format:n=>'$'+(n/1e9).toFixed(1)+'B',valid:n=>n>=0},
 'SP.RUR.TOTL.ZS':{title:'Rural population',unit:'% of total population; national definitions',format:n=>n.toFixed(1)+'%',valid:n=>n>=0&&n<=100},
 'BX.TRF.PWKR.CD.DT':{title:'Personal remittances received',unit:'current USD',format:n=>'$'+(n/1e9).toFixed(2)+'B',valid:n=>n>=0},
 'SL.TLF.CACT.ZS':{title:'Labour force participation age 15+',unit:'% of population age 15+, modeled ILO estimate',format:n=>n.toFixed(1)+'%',valid:n=>n>=0&&n<=100},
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
 const spec=INDICATORS[indicator];if(!spec||!/^20\d\d$/.test(String(year))||!Number.isInteger(count)||count<3||count>50)throw Error('Invalid ranking parameters');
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
 if(count<=5&&[...text].length>280)throw Error('Text requires editorial shortening before publishing');
 return {id,indicator,year,unit:spec.unit,source,sourceLicense:'Check indicator license and attribution; World Bank WDI',coverage:{observed:rows.size,eligible:valid.size},ranked,text,iso2ByIso3:Object.fromEntries(countries.filter(c=>valid.has(c.id)&&/^[A-Z]{2}$/.test(c.iso2Code)).map(c=>[c.id,c.iso2Code]))};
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
