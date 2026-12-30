import {createHash} from 'node:crypto';
const BASE='https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/';
const EU27=new Set('AT BE BG HR CY CZ DK EE FI FR DE EL HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' '));
const price=Object.freeze({
 'food':['A0101','food & non-alcoholic drinks'],
 'meat':['A01010102','meat'],
 'dairy':['A01010104','milk, dairy & eggs'],
 'fruit':['A01010106','fruit & nuts'],
 'clothing':['A0103','clothing & footwear'],
 'energy':['A010405','electricity, gas & other fuels'],
 'vehicles':['A010701','vehicle purchases'],
 'fuel':['A010702','vehicle fuels & lubricants'],
 'passenger-transport':['A010703','passenger transport'],
 'tech-equipment':['A010801','information & communication equipment'],
 'culture':['A0109','recreation, sport & culture'],
 'restaurants':['A0111','restaurants & accommodation'],
 'household':['E011','household consumption'],
});
const moneySpecs=Object.entries(price).map(([k,[category,label]])=>({
 indicator:'EU.price.'+k,dataset:'prc_ppp_ind_1',filters:{freq:'A',indic_ppp:'PLI_EU27_2020',ppp_cat18:category},
 title:'Where is '+label+' most expensive in the EU? (Top 20)',years:[2025,2024],unit:'price index, EU27=100 (not euros)',format:n=>n.toFixed(1),valid:n=>n>0
}));
const digital=[
 ['social','I_IUSNET','participation in social networks'],
 ['banking','I_IUBK','online banking'],
 ['podcasts','I_IUPCAST','podcast listening or downloads'],
 ['music','I_IUMUSS','online music listening'],
 ['vod','I_IUVOD','commercial video-on-demand viewing'],
 ['gaming','I_IUPDG','playing or downloading games'],
 ['professional','I_IUPNET','professional social network use'],
].map(([key,code,label])=>({indicator:'EU.digital.'+key,dataset:'isoc_ci_ac_i',filters:{freq:'A',indic_is:code,unit:'PC_IND',ind_type:'IND_TOTAL'},title:'20 EU countries: '+label,years:[2025,2024],unit:'% of individuals aged 16–74',format:n=>n.toFixed(1)+'%',valid:n=>n>=0&&n<=100}));
const delta=Math.max(0,new Date().getUTCFullYear()-2026);
const rollingYears=years=>Array.from(new Set([...years.map(y=>y+delta),...years]));
export const EURO_TOPICS=Object.freeze([
 {indicator:'EU.wage.net-pps',dataset:'earn_nt_net',filters:{freq:'A',currency:'PPS',estruct:'NET',ecase:'P1_NCH_AW100'},title:'Where does an average net salary buy the most in the EU? (Top 20)',years:[2025,2024],unit:'PPS, single childless worker earning national avg; not cash',format:n=>Math.round(n).toLocaleString('en-US')+' PPS',valid:n=>n>=0},
 {indicator:'EU.wage.net-eur',dataset:'earn_nt_net',filters:{freq:'A',currency:'EUR',estruct:'NET',ecase:'P1_NCH_AW100'},title:'20 EU countries: annual net pay for an average earner',years:[2025,2024],unit:'EUR, single worker without children; modeled net earnings',format:n=>'€'+Math.round(n).toLocaleString('en-US'),valid:n=>n>=0},
 {indicator:'EU.work.hours',dataset:'lfsa_ewhun2',filters:{freq:'A',nace_r2:'TOTAL',wstatus:'SAL',worktime:'FT',age:'Y20-64',sex:'T',unit:'HR'},title:'20 EU countries by usual full-time weekly working hours',years:[2025,2024],unit:'hours in main job, employees aged 20–64',format:n=>n.toFixed(1)+'h',valid:n=>n>0&&n<=168},
 {indicator:'EU.travel.air',dataset:'avia_paoc',filters:{freq:'A',unit:'PAS',tra_meas:'PAS_CRD',tra_cov:'INTL',schedule:'TOTAL'},title:'20 EU countries by international air passengers carried',years:[2025,2024],unit:'passenger trips, not unique travelers',format:n=>(n/1e6).toFixed(2)+'M',valid:n=>n>=0},
 ...digital,
 ...moneySpecs,
 {indicator:'EU.travel.foreign-nights',dataset:'tour_occ_ninat',filters:{freq:'A',c_resid:'FOR',unit:'NR',nace_r2:'I551-I553'},title:'20 EU destinations by foreign visitors’ accommodation nights',yearScope:'EU27',years:[2025,2024],unit:'nights, not people; commercial accommodation',format:n=>(n/1e6).toFixed(2)+'M',valid:n=>n>=0},
 {indicator:'EU.travel.domestic-nights',dataset:'tour_occ_ninat',filters:{freq:'A',c_resid:'DOM',unit:'NR',nace_r2:'I551-I553'},title:'20 EU countries where residents spent most accommodation nights',yearScope:'EU27',years:[2025,2024],unit:'domestic nights, commercial accommodation',format:n=>(n/1e6).toFixed(2)+'M',valid:n=>n>=0},
].map(topic=>({...topic,years:rollingYears(topic.years)})));
export function euroSpec(id){return EURO_TOPICS.find(x=>x.indicator===id);}
export function euroSource(t,year){return BASE+t.dataset+'?'+new URLSearchParams({lang:'en',time:String(year),...t.filters}).toString();}
const cache=new Map();
export async function makeEuroRanking({indicator,year,count=20,fetcher=globalThis.fetch}){
 const spec=euroSpec(indicator);
 if(!spec||!spec.years.includes(Number(year))||count!==20)throw Error('Unapproved Eurostat topic/year');
 // Fetch one complete year/category bundle per dataset; share across approved metrics.
 const grouped=spec.dataset==='prc_ppp_ind_1'?{freq:'A',indic_ppp:'PLI_EU27_2020'}:spec.dataset==='tour_occ_ninat'?{freq:'A',unit:'NR',nace_r2:'I551-I553'}:spec.dataset==='isoc_ci_ac_i'?{freq:'A',unit:'PC_IND',ind_type:'IND_TOTAL'}:spec.filters;
 const url=new URL(BASE+spec.dataset);for(const [k,v] of Object.entries({lang:'en',time:String(year),...grouped}))url.searchParams.set(k,v);
 const key=url.href;
 let data=fetcher===globalThis.fetch?cache.get(key):null;
 if(!data){
  const res=await fetcher(url,{signal:AbortSignal.timeout(25000),redirect:'error'});if(!res.ok)throw Error('Eurostat HTTP '+res.status);
  data=await res.json();if(fetcher===globalThis.fetch)cache.set(key,data);
 }
 return rankEuro(data,{indicator,year,count});
}
function indexOf(dim,code){
 const i=dim.category?.index;
 return Array.isArray(i)?i.indexOf(code):Object.hasOwn(i??{},code)?i[code]:-1;
}
export function rankEuro(data,{indicator,year,count=20}){
 const spec=euroSpec(indicator);if(!spec||!spec.years.includes(Number(year))||count!==20)throw Error('Invalid Eurostat parameters');
 if(data.class!=='dataset'||!Array.isArray(data.id)||!Array.isArray(data.size)||data.id.length!==data.size.length||new Set(data.id).size!==data.id.length||!data.id.includes('geo')||!data.id.includes('time'))throw Error('Invalid Eurostat JSON-stat dataset');
 const filters={...spec.filters,time:String(year)};
 if(data.id.some(x=>x!=='geo'&&!Object.hasOwn(filters,x))||Object.keys(filters).some(x=>!data.id.includes(x)))throw Error('Unexpected Eurostat dimensions');
 const geo=data.dimension.geo.category;
 const values=[];
 for(const code of EU27){
  let offset=0,skip=false;
  for(let i=0;i<data.id.length;i++){
   const dim=data.id[i],pos=indexOf(data.dimension[dim],dim==='geo'?code:filters[dim]);
   if(pos<0||pos>=data.size[i]){skip=true;break;}
   offset=offset*data.size[i]+pos;
  }
  if(skip)continue;
  const n=data.value?.[offset],label=geo.label?.[code];
  // Missing, low reliability, break in series or confidentiality are not used.
  const status=data.status?.[offset]??'';
  if(typeof n!=='number'||!Number.isFinite(n)||!spec.valid(n)||typeof label!=='string'||/[ubc]/i.test(status))continue;
  values.push({code,name:label,value:n});
 }
 if(values.length<25)throw Error('Insufficient EU27 coverage: '+values.length+'/27');
 values.sort((a,b)=>b.value-a.value||a.code.localeCompare(b.code));
 const ranked=values.slice(0,count).map((r,i)=>({...r,rank:i&&r.value===values[i-1].value?values.findIndex(x=>x.value===r.value)+1:i+1}));
 const source=euroSource(spec,year),coverage={observed:values.length,eligible:27};
 return {id:createHash('sha256').update(indicator+'|'+year+'|'+JSON.stringify(ranked)).digest('hex'),indicator,year,ranked,source,sourceLabel:'Eurostat, EU27 '+coverage.observed+'/27. '+spec.unit,unit:spec.unit,coverage,iso2ByIso3:Object.fromEntries([...EU27].map(c=>[c,c==='EL'?'GR':c]))};
}
