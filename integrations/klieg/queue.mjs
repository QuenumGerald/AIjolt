import {makeRanking,INDICATORS} from './worldbank.mjs';
import {EURO_TOPICS,euroSpec,euroSource,makeEuroRanking} from './eurostat.mjs';
import {CENSUS_TOPICS,censusSpec,CENSUS_SOURCE,makeCensusRanking} from './census.mjs';
import {NASA_TOPICS,nasaSpec,NASA_SOURCE,makeNasaRanking} from './nasa.mjs';
import {pickForValidation} from './catalog.mjs';
import {splitRanking} from './thread.mjs';
import {pathToFileURL} from 'node:url';
import {writeFile,rename,readFile} from 'node:fs/promises';
const DAY=86400000;
const LOOKBACK=90*DAY;
const MAX_EVIDENCE_AGE=7*DAY;
const REFERENCE_YEAR=2026;
const editorialYear=new Date().getUTCFullYear();
// Source adapters use the previous completed reporting year, not a forever
// fixed 2025. Keep older fallback years, while never claiming current completeness.
const rollingYears=years=>Array.from(new Set([...years.map(y=>y+Math.max(0,editorialYear-REFERENCE_YEAR)),...years]));
const EDITORIAL=Object.freeze([
 {indicator:'NY.GDP.PCAP.PP.CD',years:[2025,2024],title:'20 economies by GDP per person (PPP, not salaries)'},
 {indicator:'IT.CEL.SETS.P2',years:[2025,2024],title:'20 economies with most mobile subscriptions per 100 people'},
 {indicator:'SP.DYN.LE00.IN',years:[2025,2024,2023],title:'20 economies with longest life expectancy at birth'},
 {indicator:'ST.INT.ARVL',years:[2025,2024,2023,2022],title:'20 destinations by international tourist arrivals'},
 {indicator:'SP.POP.TOTL',years:[2025,2024],title:'20 most populated economies'},
 {indicator:'IT.NET.USER.ZS',years:[2025,2024,2023],title:'20 economies by internet use (% of population)'},
 {indicator:'SP.URB.TOTL.IN.ZS',years:[2025,2024],title:'20 economies with greatest urban population share'},
 {indicator:'IT.NET.BBND.P2',years:[2025,2024,2023],title:'20 economies by fixed broadband subscriptions per 100 people'},
 {indicator:'IS.AIR.PSGR',years:[2025,2024,2023],title:'20 economies by passengers carried by registered airlines'},
 {indicator:'NE.CON.PRVT.PC.KD',years:[2025,2024,2023],title:'20 economies by household consumption per person'},
 {indicator:'SL.EMP.SELF.ZS',years:[2025,2024],title:'20 economies by share of self-employed workers'},
 {indicator:'SP.POP.65UP.TO.ZS',years:[2025,2024],title:'20 economies by share of people aged 65+'},
 {indicator:'EN.POP.DNST',years:[2025,2024,2023],title:'20 most densely populated economies'},
 {indicator:'AG.LND.TOTL.K2',years:[2025,2024,2023],title:'20 largest economies by land area'},
 {indicator:'TX.VAL.TECH.CD',years:[2025,2024,2023],title:'20 economies by high-technology export value'},
 {indicator:'BX.TRF.PWKR.CD.DT',years:[2025,2024,2023],title:'20 economies receiving most personal remittances'},
 {indicator:'SL.TLF.CACT.ZS',years:[2025,2024],title:'20 economies by labour force participation (15+)'},
 {indicator:'SP.DYN.TFRT.IN',years:[2025,2024,2023],title:'20 economies by births per woman'},
 {indicator:'EN.MAM.THRD.NO',years:[2025,2024,2023,2022],title:'20 economies by threatened mammal species recorded'},
 {indicator:'NY.GDP.PCAP.CD',years:[2025,2024],title:'20 economies by GDP per person (US dollars, not salaries)'},
 {indicator:'EG.ELC.ACCS.ZS',years:[2025,2024,2023],title:'20 economies with greatest access to electricity'},
 {indicator:'EG.ELC.RNEW.ZS',years:[2025,2024,2023],title:'20 economies by renewable electricity share'},
 {indicator:'SP.RUR.TOTL.ZS',years:[2025,2024],title:'20 economies by rural population share'},
 ...EURO_TOPICS,...CENSUS_TOPICS,...NASA_TOPICS,
].map(topic=>INDICATORS[topic.indicator]?{...topic,years:rollingYears(topic.years)}:topic));
export const topics=EDITORIAL;
const QUESTIONS=Object.freeze({
 'NY.GDP.PCAP.PP.CD':'Which economies have the highest GDP per person after PPP adjustment?',
 'IT.CEL.SETS.P2':'Where are mobile subscriptions most common per 100 people?',
 'SP.DYN.LE00.IN':'Where is life expectancy at birth highest?',
 'ST.INT.ARVL':'Which destinations receive the most international tourist arrivals?',
 'SP.POP.TOTL':'Where do the most people live?',
 'IT.NET.USER.ZS':'Where do the largest shares of people use the internet?',
 'SP.URB.TOTL.IN.ZS':'Where do the largest shares of people live in cities?',
 'IT.NET.BBND.P2':'Where are fixed broadband subscriptions most common per 100 people?',
 'IS.AIR.PSGR':'Which economies’ registered airlines carry the most passengers?',
 'NE.CON.PRVT.PC.KD':'Where is household consumption per person highest?',
 'SL.EMP.SELF.ZS':'Where are the largest shares of workers self-employed?',
 'SP.POP.65UP.TO.ZS':'Where is the share of people aged 65+ highest?',
 'EN.POP.DNST':'Which economies have the highest population density?',
 'AG.LND.TOTL.K2':'Which economies have the largest land areas?',
 'TX.VAL.TECH.CD':'Which economies export the most high-technology goods by value?',
 'BX.TRF.PWKR.CD.DT':'Which economies receive the most personal remittances?',
 'SL.TLF.CACT.ZS':'Where is labour force participation highest among age 15+?',
 'SP.DYN.TFRT.IN':'Which economies have the highest births per woman?'
});
export function hookVariants(topic){return {ranking:topic.title,question:QUESTIONS[topic.indicator]?'Top 20: '+QUESTIONS[topic.indicator]:topic.title};}
// The model may write a short genuinely generated question. It is not
// allowed to introduce a named entity, number, factual claim or metric rewrite.
export function validTeaser(text){
 if(typeof text!=='string'||text.length<12||text.length>62||!/^[A-Za-z][A-Za-z '-]*\?$/.test(text))return false;
 const words=text.slice(0,-1).toLowerCase().split(/\s+/);
 const allowed=new Set('where would you expect to see your country economy state place on this list which countries places states do think rank top the highest first what surprises surprised most about these rankings results how does compare with others did guess could have predicted guess before reading in world europe here can spot home'.split(' '));
 return ['where','which','what','how','did','could','can'].includes(words[0])&&words.every(w=>allowed.has(w));
}
export function renderVerified(topic,r,hook='ranking',teaser){
 const hooks=hookVariants(topic),wb=INDICATORS[topic.indicator],eu=euroSpec(topic.indicator),us=censusSpec(topic.indicator),nasa=nasaSpec(topic.indicator),spec=wb||eu||us||nasa;
 if(!spec||!r||r.indicator!==topic.indicator||!topic.years.includes(Number(r.year))||!(wb?[20,30].includes(r.ranked?.length):r.ranked?.length===20)||!Number.isSafeInteger(r.coverage?.observed)||!Number.isSafeInteger(r.coverage?.eligible)||r.coverage.observed<r.ranked.length||r.coverage.observed>r.coverage.eligible)throw Error('Invalid evidence');
 const expected=wb?'https://data.worldbank.org/indicator/'+topic.indicator:eu?euroSource(eu,r.year):us?CENSUS_SOURCE:NASA_SOURCE;
 if(r.source!==expected)throw Error('Unapproved source');
 if(wb&&r.coverage.observed<r.coverage.eligible*.65||eu&&(r.coverage.eligible!==27||r.coverage.observed<25)||us&&(r.coverage.observed!==50||r.coverage.eligible!==50)||nasa&&r.coverage.observed<r.coverage.eligible*.85)throw Error('Invalid evidence coverage');
 if(new Set(r.ranked.map(x=>x.code)).size!==r.ranked.length||r.ranked.some((x,i)=>!x.code||typeof x.name!=='string'||!x.name.trim()||!Number.isFinite(x.value)||!spec.valid(x.value)||x.rank!==(i&&x.value===r.ranked[i-1].value?r.ranked.findIndex(a=>a.value===x.value)+1:i+1)))throw Error('Invalid verified ranking rows');
 if(r.ranked[0].value===r.ranked.at(-1).value)throw Error('All displayed values tie');
 if(!Object.hasOwn(hooks,hook))throw Error('Unapproved LLM hook');
 if(teaser!==undefined&&!validTeaser(teaser))throw Error('Unapproved LLM teaser');
 const label=wb?'World Bank: WDI · CC BY 4.0':eu?'Eurostat':us?'US Census':'NASA Exoplanet Archive (Caltech/NASA)';
 return splitRanking({title:hooks[hook].replace(/\b20\b/,String(r.ranked.length)),year:r.year,ranked:r.ranked,source:r.source,sourceLabel:label,
    note:spec.unit,creditRequired:!us,linkRequired:true,licenseUrl:wb?'https://creativecommons.org/licenses/by/4.0/':undefined,iso2ByIso3:r.iso2ByIso3,format:spec.format,valid:spec.valid,direction:spec.direction,icon:nasa?'🪐':undefined,teaser});
}
export function diversityOrder(candidates){
 const family=id=>id.startsWith('EU.price.')?'prices':id.startsWith('EU.travel.')?'travel':id.startsWith('EU.wage.')||id.startsWith('EU.work.')?'work':id.startsWith('EU.digital.')?'digital':id.startsWith('US.states.')?'US':id.startsWith('NASA.')?'space':'world';
 const pending=[...candidates],out=[];let last;
 while(pending.length){const i=pending.findIndex(x=>family(x.topic)!==last);const x=pending.splice(i<0?0:i,1)[0];out.push(x);last=family(x.topic);}
 return out;
}

export function inspectCatalog(catalog,{history=[],now=new Date()}={}){
 if(!catalog||catalog.schema!==1||!Array.isArray(catalog.topics))return {ordered:EDITORIAL, mapped:new Map(),metadataCandidates:0};
 // Catalogue is a research reserve only. Map exact, known dataset IDs to an
 // independently tested registry. Never dereference a candidate-supplied URL.
 const approved=catalog.topics.filter(c=>c.source?.provider==='worldbank'&&
  c.source.url==='https://data.worldbank.org/indicator/'+c.source.id&&
  EDITORIAL.some(t=>t.indicator===c.source.id)&&['metadata_verified','coverage_verified'].includes(c.status));
 const mapped=new Map(approved.map(c=>[c.source.id,c]));
 const selected=pickForValidation({topics:[...mapped.values()].map(c=>({...c,status:'metadata_verified'}))},{history,now,limit:Math.min(100,approved.length)});
 const prioritized=selected.map(c=>EDITORIAL.find(t=>t.indicator===c.source.id));
 return {ordered:[...prioritized,...EDITORIAL.filter(t=>!mapped.has(t.indicator))],mapped,metadataCandidates:catalog.topics.length};
}
export function parseLedger(ledger,now=new Date()){
 if(!Array.isArray(ledger?.entries))throw Error('Invalid ledger entries');
 if(ledger.entries.some(e=>!e||typeof e.topic!=='string'||!Number.isFinite(Date.parse(e.at))))throw Error('Invalid ledger entry');
 if(ledger.entries.some(e=>['reserved','ambiguous'].includes(e.state)))throw Error('Unresolved prior attempt; refresh paused');
 return {history:ledger.entries,excluded:ledger.entries.filter(e=>+now-Date.parse(e.at)<LOOKBACK).map(e=>e.topic)};
}
function availableCandidate(c,{now,excluded,history}){
 if(!c||typeof c.id!=='string'||!c.id||!c.data||c.id!==c.data.id||excluded.includes(c.topic))return false;
 const age=+now-Date.parse(c.verifiedAt);
 if(!Number.isFinite(age)||age<0||age>MAX_EVIDENCE_AGE)return false;
 return !history.some(e=>+now-Date.parse(e.at)<LOOKBACK&&(e.topic===c.topic||e.id===c.id||(c.cooldownKey&&e.cooldownKey===c.cooldownKey)));
}
export function preserveVerified(queue,previous,{now=new Date(),excluded=[],history=[]}={}){
 const byTopic=new Map(queue.candidates.map(c=>[c.topic,c]));
 const retained=[];
 for(const c of previous?.schema===1&&Array.isArray(previous.candidates)?previous.candidates:[]){
  if(!availableCandidate(c,{now,excluded,history}))continue;
  const topic=topics.find(t=>t.indicator===c.topic),fresh=byTopic.get(c.topic);
  if(!topic||fresh&&Number(fresh.data.year)>=Number(c.data.year))continue;
  // Rerender using trusted layout and existing evidence. Never bump its
  // verification timestamp: fallback evidence expires after seven days.
  try{
   const posts=renderVerified(topic,c.data,'ranking');
   byTopic.set(c.topic,{...c,hook:'ranking',teaser:undefined,posts});
   retained.push(c.topic);
  }catch{}
 }
 const candidates=diversityOrder([...byTopic.values()]);
 return {...queue,candidates,retained,catalog:{...queue.catalog,verifiedThreads:candidates.length}};
}
export async function collect({rank=makeRanking,now=new Date(),excluded=[],history=[],catalog,maxTopics=64,concurrency=3,deadlineMs=420000,adapters={}}={}){
 if(!Number.isInteger(maxTopics)||maxTopics<1||maxTopics>100||!Number.isInteger(concurrency)||concurrency<1||concurrency>4||!Number.isFinite(deadlineMs)||deadlineMs<=0)throw Error('Invalid refresh limits');
 const {ordered,mapped,metadataCandidates}=inspectCatalog(catalog,{history,now});
 const selected=ordered.filter(x=>!excluded.includes(x.indicator)&&!history.some(e=>+now-Date.parse(e.at)<LOOKBACK&&(e.topic===x.indicator||(mapped.has(x.indicator)&&e.cooldownKey===mapped.get(x.indicator).cooldownKey)))).slice(0,maxTopics);
 const results=Array(selected.length);
 const deadline=Date.now()+deadlineMs;
 let next=0;
 async function worker(){
  while(next<selected.length){
   const index=next++,topic=selected[index],rejected=[];
   let candidate;
   for(const year of topic.years){
    if(Date.now()>=deadline){rejected.push({topic:topic.indicator,year,reason:'Refresh time budget exhausted'});break;}
    try{
     const adapter=adapters[topic.indicator]||(euroSpec(topic.indicator)?makeEuroRanking:censusSpec(topic.indicator)?makeCensusRanking:nasaSpec(topic.indicator)?makeNasaRanking:rank);
     const r=await adapter({indicator:topic.indicator,year,count:INDICATORS[topic.indicator]?30:20});
     if(!r?.id||typeof r.id!=='string')throw Error('Missing evidence identifier');
     if(r.ranked[0].value===r.ranked.at(-1).value)throw Error('All displayed values tie');
     const posts=renderVerified(topic,r);
     // No data, rank, date or metric ever comes from the editorial LLM.
     candidate={id:r.id,topic:topic.indicator,verifiedAt:now.toISOString(),data:r,posts,...(mapped.has(topic.indicator)?{catalogTopicKey:mapped.get(topic.indicator).topicKey,cooldownKey:mapped.get(topic.indicator).cooldownKey}: {})};
     break;
    }catch(e){rejected.push({topic:topic.indicator,year,reason:e.message});}
   }
   results[index]={candidate,rejected};
  }
 }
 await Promise.all(Array.from({length:Math.min(concurrency,selected.length)},worker));
 const candidates=results.flatMap(x=>x.candidate?[x.candidate]:[]),rejected=results.flatMap(x=>x.rejected);
 return {schema:1,verifiedAt:now.toISOString(),candidates:diversityOrder(candidates),rejected,catalog:{metadataCandidates,mappedAdapters:mapped.size,verifiedThreads:candidates.length}};
}
export async function orderWithLuna(queue,{key,fetcher=globalThis.fetch}={}){
 if(!key||!queue.candidates.length)return queue;
 const response=await fetcher('https://api.gmi-serving.com/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify({model:'openai/gpt-6-luna',reasoning_effort:'none',max_completion_tokens:700,messages:[
 {role:'system',content:'You are Klieg’s English editorial model. Rank these verified topics by human curiosity and select the best truthful hook from the provided options. Prefer topics readers can compare with their own country, money, everyday habits, entertainment, food, relationships and surprising differences. The ranking is revealed from lowest to highest; build interest without giving away the leader or inventing a claim. Return JSON array of [index,hookCode,teaser] triples, hookCode 0 for ranking or 1 for question. Use exactly the supplied indexes once each. For the first 8 selected topics, write an original, short English question to invite curiosity, e.g. ask readers where they expect their country to rank. The teaser must be generic, 12–62 characters, no names, numbers, links, facts or claims. Use only ordinary words (where, which, what, how, does, would, you, your, country, rank, compare, on, this, list, etc.). For remaining topics teaser must be null. Preserve exact metric and year. Never invent or rewrite data; never add a new factual claim.'},
 {role:'user',content:JSON.stringify(queue.candidates.map((c,index)=>({index,hooks:hookVariants(topics.find(t=>t.indicator===c.topic))})))}]}),signal:AbortSignal.timeout(60000),redirect:'error'});
 if(!response.ok)throw Error('GMI HTTP '+response.status);
 const j=await response.json(), raw=JSON.parse(j.choices?.[0]?.message?.content);
 if(!Array.isArray(raw)||raw.length!==queue.candidates.length||new Set(raw.map(x=>x?.[0])).size!==raw.length||raw.some(x=>!Array.isArray(x)||(x.length!==2&&x.length!==3)||!Number.isInteger(x[0])||x[0]<0||x[0]>=queue.candidates.length||![0,1].includes(x[1])))throw Error('Invalid LLM ordering/hook; do not generate content');
 const choices=raw.map(([index,h,teaser],i)=>({id:queue.candidates[index].topic,hook:h===0?'ranking':'question',teaser:i<8&&validTeaser(teaser)?teaser:undefined}));
 return {...queue,candidates:diversityOrder(choices.map(({id,hook,teaser})=>{const c=queue.candidates.find(c=>c.topic===id),topic=topics.find(t=>t.indicator===id);let posts;try{posts=renderVerified(topic,c.data,hook,teaser);}catch{teaser=undefined;posts=renderVerified(topic,c.data,hook);}return {...c,hook,...(teaser?{teaser}:{}),posts};})),editorModel:'openai/gpt-6-luna'};

}
export async function saveAtomic(path,data){
 const temp=path+'.'+process.pid+'.tmp';await writeFile(temp,JSON.stringify(data,null,2)+'\n',{mode:0o600});await rename(temp,path);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [path,ledgerPath]=process.argv.slice(2);if(!path)throw Error('Queue path required');
 const now=new Date();
 let excluded=[],history=[],previous;
 if(ledgerPath)try{({excluded,history}=parseLedger(JSON.parse(await readFile(ledgerPath,'utf8')),now));}catch(e){if(e.code!=='ENOENT')throw e;}
 try{previous=JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const catalog=JSON.parse(await readFile(new URL('./catalog/topics.json',import.meta.url),'utf8'));
 let queue=await collect({excluded,history,catalog,now});
 const fresh=queue.candidates.length;
 queue=preserveVerified(queue,previous,{now,excluded,history});
 if(!queue.candidates.length)throw Error('No eligible fresh evidence; previous queue left unchanged');
 if(fresh===0){
  queue.verifiedAt=new Date(Math.max(...queue.candidates.map(c=>Date.parse(c.verifiedAt)))).toISOString();
  console.error('No newly verified topics; retaining existing, unexpired evidence only');
 }
 if(fresh>0&&process.env.KLIEG_GMI_KEY_FILE)try{queue=await orderWithLuna(queue,{key:(await readFile(process.env.KLIEG_GMI_KEY_FILE,'utf8')).trim()});}catch(e){console.error('Editorial ordering unavailable; retaining verified order:',e.message);}
 await saveAtomic(path,queue);console.log(JSON.stringify({fresh,retained:queue.retained,verified:queue.candidates.map(c=>({topic:c.topic,year:c.data.year,posts:c.posts.length,verifiedAt:c.verifiedAt})),rejected:queue.rejected}));
 if(fresh===0)process.exitCode=1;
}
