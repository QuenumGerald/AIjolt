import {pathToFileURL} from 'node:url';
export function parseCandidate(text) {
  if(typeof text!=='string'||!text.trim())throw new Error('Empty LLM answer');
  const raw=text.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,'');
  const candidate=JSON.parse(raw);
  if(!candidate.topic||typeof candidate.topic!=='string'||!Number.isInteger(candidate.year)||candidate.year<1900||candidate.year>new Date().getUTCFullYear())throw new Error('Invalid candidate topic or year');
  const source=new URL(candidate.source_url);if(source.protocol!=='https:'||source.username||source.password)throw Error('Invalid source URL');
  if(!Array.isArray(candidate.predicted_top_five)||candidate.predicted_top_five.length!==5||candidate.predicted_top_five.some(x=>!x||typeof x.country!=='string'||(x.value!==null&&!Number.isFinite(x.value))))throw Error('Invalid candidate rows');
  return {...candidate,verification:'unverified',publishable:false};
}
export const DEFAULT_MODEL='openai/gpt-6-luna';
export async function research({base,model=DEFAULT_MODEL,key,fetcher=globalThis.fetch}){
  if(!base||!model||!key)throw Error('Missing GMI configuration');
  const endpoint=new URL(base.replace(/\/$/,'')+'/chat/completions');
  if(endpoint.protocol!=='https:'||endpoint.hostname!=='api.gmi-serving.com')throw Error('Unexpected GMI endpoint');
  const r=await fetcher(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+key},body:JSON.stringify({
    model,reasoning_effort:'none',...(model.startsWith('openai/')?{max_completion_tokens:500}:{max_tokens:650,thinking:{type:'disabled'},temperature:0.2}),
    messages:[
      {role:'system',content:'Klieg English data journalism editor. Find a question ordinary readers genuinely want answered before they see the list. Prioritize practical money and purchasing power, travel, consumer technology, sports and entertainment, cultural habits, and unusually revealing comparisons. Avoid dry technical metrics, sensationalism, rankings of harm, invented statistics, and copying other accounts. No browsing assumed. JSON only.'},
      {role:'user',content:'Propose one compelling top-20 ranking in English for a text-first X thread. Provide an official reproducible dataset that measures exactly the question, a common year, and five illustrative candidate rows only. A source must support the specific metric, not just a related topic. JSON fields topic, year, exact source URL (source_url), indicator_id if applicable, and predicted_top_five array of {country,value}, with approximate numbers or null if unsure. These are hypotheses we will check. Avoid claims of having verified live sources.'}
    ]
  }),signal:AbortSignal.timeout(60000),redirect:'error'});
  if(!r.ok)throw Error('GMI HTTP '+r.status);const j=await r.json();
  return {candidate:parseCandidate(j.choices?.[0]?.message?.content),model:j.model||model,usage:j.usage};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 console.log(JSON.stringify(await research({base:process.env.GMI_LLM_BASE_URL,model:process.env.KLIEG_LLM_MODEL||DEFAULT_MODEL,key:process.env.GMI_API_KEY}),null,2));
}
