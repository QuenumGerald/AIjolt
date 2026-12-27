import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

export const SOURCES=Object.freeze({
  worldbank:'https://api.worldbank.org/v2/indicator?source=2&format=json&per_page=3000',
  eurostat:'https://ec.europa.eu/eurostat/api/dissemination/catalogue/toc/txt?lang=en',
});
const euroFamilies={
 'Prices':'money','Demography, population stock and balance':'geography',
 'Population and housing censuses':'daily life','Migration':'travel',
 'Education and training':'education','Labour market':'work',
 'Living conditions and welfare':'daily life','Income, consumption and wealth':'money',
 'Culture':'culture','Sport':'sports','Tourism':'travel','Agriculture':'food',
 'Air transport':'travel','Railway transport':'travel','Road transport':'transport',
 'Digital economy and society':'technology','Quality of life':'daily life',
 'Housing':'money','Energy':'daily life','Science and technology':'technology',
 'Transport safety':'transport','Maritime transport':'travel','Fisheries':'food',
 'Environment':'geography','Health':'daily life','Disability':'daily life',
 'City statistics':'geography','Degree of urbanisation':'geography','Regional statistics by typology':'geography',
 'Population projections':'geography','Social protection':'money','Quality of employment':'work',
 'Skills-related statistics':'education','Children and youth':'education','Equality and non-discrimination':'daily life',
 'Business structure and dynamics':'work','International trade in goods':'money','International trade in services':'money',
 'National accounts (ESA 2010)':'money','Interest rates':'money','Exchange rates':'money','Forestry':'geography',
 'Climate change':'geography','Housing':'money','Land cover and land use, landscape (LUCAS)':'geography',
};
const wbFamilies={
 'Economy & Growth':'money','Poverty':'money','Financial Sector':'money',
 'Social Protection & Labor':'work','Education':'education','Health':'daily life',
 'Environment':'geography','Infrastructure':'transport','Science & Technology':'technology',
 'Agriculture & Rural Development':'food','Energy & Mining':'daily life',
 'Urban Development':'geography','Trade':'money','Social Development':'daily life',
};
const curiosity= /salary|wage|earning|income|cost|price|rent|household|afford|wealth|purchas|touris|travel|holiday|hotel|passport|airport|airline|flight|internet|mobile|phone|computer|smart|game|music|cinema|film|museum|book|sport|football|exercise|swim|food|fruit|vegetable|coffee|meat|fish|milk|cheese|wine|beer|restaurant|diet|sleep|work|job|employment|hour|vacation|commut|school|student|university|graduate|education|populat|birth|life expectancy|city|urban|road|car|vehicle|train|rail|electricity|water|home|housing|shopping|online|social media|news|language|forest|island|mountain|lake|land area|migration|citizen|age|marriage|divorce/i;
const boring=/methodolog|revision|balance sheet|technical provision|statistical discrepancy|classification|adjustment item|accounts payable|intermediate consumption|depreciation|capital formation|institutional sector|derivative|financial intermediation|expenditure approach|supply and use|national accounts aggregates|administrative burden|production account|non-produced assets/i;
const normalize=s=>s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
const semantic=s=>normalize(s.split(/\s+by\s+/i)[0].replace(/\s*\([^)]*\)/g,'').replace(/\s+[-–].*$/,''));
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,20);
function quality(title){
 if(boring.test(title)) return 0;
 const matches=title.match(new RegExp(curiosity.source,'gi'))??[];
 const publicInterest=/salary|wage|rent|income|price|touris|passport|mobile|internet|music|cinema|film|sport|football|food|coffee|cheese|wine|work(ed|ing)? hours|life expectancy|car|commut|electricity|housing|shopping|social media|language/i;
 return Math.max(1,Math.min(100,25+8*new Set(matches.map(x=>x.toLowerCase())).size+(publicInterest.test(title)?30:0)+(title.length<80?15:-10)-(title.match(/\bby\b/gi)?.length??0)*5));
}
function candidate({source,id,title,category,year,coverage,url,query,metadata}){
 const base=semantic(title);
 return {topicKey:source+':'+id,semanticKey:hash(base),cooldownKey:hash(base),cooldownDays:90,
 category,question:'How do '+(source==='worldbank'?'economies':'European countries')+' compare on '+title.replace(/^./,x=>x.toLowerCase()).replace(/[?.]$/,'')+'?',
 title,priority:quality(title),source:{provider:source,id,url,query},
 coverage:{...coverage,year,observedCountries:null,eligibleCountries:null},status:'metadata_verified',
 publishable:false,validation:null,metadata};
}
function parseEuroTsv(raw){
 const rows=raw.replace(/^\uFEFF/,'').split(/\r?\n/).slice(1).filter(Boolean);
 const paths=new Map(),ret=[];
 for(const line of rows){
  const [rawTitle,id,type,updated,,start,end,values]=line.split('\t').map(s=>s.replace(/^"|"$/g,'').replace(/""/g,'"'));
  if(!rawTitle||!type)continue;
  const level=Math.floor((rawTitle.length-rawTitle.trimStart().length)/4),title=rawTitle.trim();
  if(type==='folder'){for(const k of paths.keys())if(k>=level)paths.delete(k);paths.set(level,title);continue;}
  if(!['dataset','table'].includes(type)||!euroFamilies[paths.get(2)]||!/^20\d\d$/.test(end)||Number(end)<2020||!Number(values)||!curiosity.test(title)||quality(title)===0)continue;
  ret.push(candidate({source:'eurostat',id,title,category:euroFamilies[paths.get(2)],year:Number(end),
   coverage:{scope:'Europe; geography, dimensions and common year pending',start,end,metadataValueCount:Number(values)},
   url:'https://ec.europa.eu/eurostat/databrowser/view/'+id+'/default/table?lang=en',
   query:'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/'+id+'?lang=en',
   metadata:{catalogueUpdated:updated,family:paths.get(2),catalogueType:type}}));
 }
 return ret;
}
function parseWorldBank(raw){
 const all=JSON.parse(raw);
 if(!Array.isArray(all?.[1]))throw Error('World Bank indicator catalogue missing');
 const ret=[];
 for(const i of all[1]){
  const title=i.name,category=i.topics?.map(t=>wbFamilies[t.value.trim()]).find(Boolean);
  if(!category||!title||!curiosity.test(title)||quality(title)===0||!i.sourceNote||/\b(modeled ILO estimate|national estimate|male|female|current LCU|constant LCU)\b/i.test(title))continue;
  ret.push(candidate({source:'worldbank',id:i.id,title,category,year:null,
   coverage:{scope:'Worldwide economies; latest sufficiently covered common year pending'},
   url:'https://data.worldbank.org/indicator/'+i.id,
   query:'https://api.worldbank.org/v2/country/all/indicator/'+i.id+'?format=json&per_page=400',
   metadata:{definition:i.sourceNote}}));
 }
 return ret;
}
export function buildCatalog({worldbank,eurostat,now=new Date()}){
 const list=[...parseWorldBank(worldbank),...parseEuroTsv(eurostat)];
 // Multiple dataset views of the same headline share a key. Prefer a high-interest
 // view with a recent catalogue and a usable source; keep alternate datasets out.
 const used=new Set(),ids=new Set(),topics=[];
 for(const c of list.sort((a,b)=>b.priority-a.priority||(b.coverage.year??0)-(a.coverage.year??0)||a.topicKey.localeCompare(b.topicKey))){
  if(used.has(c.semanticKey)||ids.has(c.topicKey))continue;
  used.add(c.semanticKey);ids.add(c.topicKey);topics.push(c);
 }
 return {schema:1,createdAt:now.toISOString(),sources:SOURCES,topics};
}
export function pickForValidation(catalog,{limit=50,history=[],now=new Date()}={}){
 if(limit<0||limit>100||!Number.isInteger(limit))throw Error('Validation batch must contain at most 100 topics');
 const used=new Set(history.filter(x=>now-Date.parse(x.at)<90*86400000).map(x=>x.cooldownKey));
 const queues=new Map();
 for(const t of catalog.topics.filter(t=>t.status==='metadata_verified'&&!used.has(t.cooldownKey))){
  const q=queues.get(t.category)??[];q.push(t);queues.set(t.category,q);
 }
 const result=[];
 while(result.length<limit&&[...queues.values()].some(q=>q.length))
  for(const q of queues.values())if(q.length&&result.length<limit)result.push(q.shift());
 return result;
}
// Only an explicit, independently implemented data validator may produce this
// evidence. Metadata date ranges and cell counts do NOT establish comparability.
export function markCoverageVerified(topic,evidence){
 if(!topic||topic.status!=='metadata_verified'||evidence?.datasetId!==topic.source.id||
   evidence?.sourceUrl!==topic.source.url||!Number.isInteger(evidence.year)||evidence.year<1900||
   !Number.isInteger(evidence.observedCountries)||!Number.isInteger(evidence.eligibleCountries)||
   evidence.observedCountries<20||evidence.observedCountries>evidence.eligibleCountries||
   evidence.observedCountries/evidence.eligibleCountries<.65||!evidence.unit||
   evidence.dimensionsResolved!==true||evidence.aggregatesExcluded!==true||
   evidence.duplicatesExcluded!==true||evidence.commonYear!==true||!evidence.verifiedAt||
   !evidence.dataHash)throw Error('Insufficient independent coverage evidence');
 return {...topic,status:'coverage_verified',publishable:false,validation:{...evidence},
   coverage:{...topic.coverage,year:evidence.year,observedCountries:evidence.observedCountries,eligibleCountries:evidence.eligibleCountries}};
}
export function pickPublishable(catalog){
 return catalog.topics.filter(t=>t.status==='publication_reviewed'&&t.publishable===true&&
  t.validation?.commonYear===true&&t.validation?.dimensionsResolved===true&&
  t.validation?.observedCountries>=20&&t.validation?.observedCountries/t.validation?.eligibleCountries>=.65&&
  t.validation?.datasetId===t.source.id&&t.validation?.sourceUrl===t.source.url&&t.review?.approved===true&&
  t.review?.dataHash===t.validation?.dataHash);
}
const fetchFixed=async url=>{
 const r=await fetch(url,{signal:AbortSignal.timeout(60000),redirect:'error'});if(!r.ok)throw Error('Catalogue HTTP '+r.status);return r.text();
};
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [output,wbPath,euPath]=process.argv.slice(2);
 if(!output)throw Error('Usage: catalog.mjs OUTPUT [WDI JSON EUROSTAT TSV]');
 const [worldbank,eurostat]=await Promise.all([wbPath?readFile(wbPath,'utf8'):fetchFixed(SOURCES.worldbank),euPath?readFile(euPath,'utf8'):fetchFixed(SOURCES.eurostat)]);
 const catalog=buildCatalog({worldbank,eurostat});
 if(catalog.topics.length<1000)throw Error('Catalogue unexpectedly below minimum size');
 await writeFile(output,JSON.stringify(catalog)+'\n');
 console.log(JSON.stringify({total:catalog.topics.length,byCategory:Object.fromEntries([...new Set(catalog.topics.map(t=>t.category))].map(k=>[k,catalog.topics.filter(t=>t.category===k).length])),metadataVerified:catalog.topics.length,publishable:pickPublishable(catalog).length}));
}
