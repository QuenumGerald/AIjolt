import {makeRanking,INDICATORS} from './worldbank.mjs';
import {splitRanking} from './thread.mjs';
import {pathToFileURL} from 'node:url';
import {writeFile,rename,readFile} from 'node:fs/promises';
const EDITORIAL=Object.freeze([
 {indicator:'NY.GDP.PCAP.PP.CD',years:[2025,2024],title:'20 economies by GDP per person (PPP, not salaries)'},
 {indicator:'IT.CEL.SETS.P2',years:[2025,2024],title:'20 economies with most mobile subscriptions per 100 people'},
 {indicator:'SP.DYN.LE00.IN',years:[2025,2024,2023],title:'20 economies with longest life expectancy at birth'},
 {indicator:'ST.INT.ARVL',years:[2025,2024,2023,2022],title:'20 destinations by international tourist arrivals'},
 {indicator:'SP.POP.TOTL',years:[2025,2024],title:'20 most populated economies'},
 {indicator:'IT.NET.USER.ZS',years:[2025,2024,2023],title:'20 economies by internet use (% of population)'},
 {indicator:'SP.URB.TOTL.IN.ZS',years:[2025,2024],title:'20 economies with greatest urban population share'},
 {indicator:'IT.NET.BBND.P2',years:[2025,2024,2023],title:'20 economies by fixed broadband subscriptions per 100 people'},
 {indicator:'SP.DYN.TFRT.IN',years:[2025,2024,2023],title:'20 economies by births per woman'},
]);
export const topics=EDITORIAL;
export async function collect({rank=makeRanking,now=new Date(),excluded=[],maxTopics=9}={}){
 const candidates=[], rejected=[];
 for(const topic of EDITORIAL.filter(x=>!excluded.includes(x.indicator)).slice(0,maxTopics)){
  for(const year of topic.years)try{
   const r=await rank({indicator:topic.indicator,year,count:20});
   const spec=INDICATORS[topic.indicator];
   // Reject top-20 boundary ties: a list limited to 20 must not hide an equal first-place group.
   if(r.ranked[0].value===r.ranked.at(-1).value)throw Error('All displayed values tie');
   const posts=splitRanking({title:topic.title,year,ranked:r.ranked,source:r.source,
    sourceLabel:'World Bank, '+r.coverage.observed+'/'+r.coverage.eligible+' economies. '+spec.unit,iso2ByIso3:r.iso2ByIso3,format:spec.format,valid:spec.valid});
   candidates.push({id:r.id,topic:topic.indicator,verifiedAt:now.toISOString(),data:r,posts});break;
  }catch(e){rejected.push({topic:topic.indicator,year,reason:e.message});}
 }
 return {schema:1,verifiedAt:now.toISOString(),candidates,rejected};
}
export async function orderWithLuna(queue,{key,fetcher=globalThis.fetch}={}){
 if(!key||!queue.candidates.length)return queue;
 const response=await fetcher('https://api.gmi-serving.com/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify({model:'openai/gpt-6-luna',reasoning_effort:'none',max_completion_tokens:300,messages:[
 {role:'system',content:'Rank these verified editorial topics by everyday curiosity and variety. Return JSON array of provided indicator IDs only. Do not invent, amend, or repeat content.'},
 {role:'user',content:JSON.stringify(queue.candidates.map(c=>({id:c.topic,title:c.posts[0].split('\n')[0]})))}]}),signal:AbortSignal.timeout(60000),redirect:'error'});
 if(!response.ok)throw Error('GMI HTTP '+response.status);
 const j=await response.json(), ids=JSON.parse(j.choices?.[0]?.message?.content);
 if(!Array.isArray(ids)||ids.length!==queue.candidates.length||new Set(ids).size!==ids.length||ids.some(id=>!queue.candidates.some(c=>c.topic===id)))throw Error('Invalid LLM ordering; do not generate content');
 return {...queue,candidates:ids.map(id=>queue.candidates.find(c=>c.topic===id)),editorModel:'openai/gpt-6-luna'};
}
export async function saveAtomic(path,data){
 const temp=path+'.'+process.pid+'.tmp';await writeFile(temp,JSON.stringify(data,null,2)+'\n',{mode:0o600});await rename(temp,path);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [path]=process.argv.slice(2);if(!path)throw Error('Queue path required');
 let queue=await collect();
 if(process.env.KLIEG_GMI_KEY_FILE)try{queue=await orderWithLuna(queue,{key:(await readFile(process.env.KLIEG_GMI_KEY_FILE,'utf8')).trim()});}catch(e){console.error('Editorial ordering unavailable; retaining verified order:',e.message);}
 await saveAtomic(path,queue);console.log(JSON.stringify({verified:queue.candidates.map(c=>({topic:c.topic,year:c.data.year,posts:c.posts.length})),rejected:queue.rejected}));
}
