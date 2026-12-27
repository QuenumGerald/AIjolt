import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const API='https://app.publer.com/api/v1';
export function summarizeList(result,accountId){
 if(!result||!Array.isArray(result.posts))throw Error('Missing posts list');
 if(result.posts.some(p=>p.account_id!==accountId))throw Error('Unexpected account in provider response');
 const total=Number.isSafeInteger(result.total)&&result.total>=0?result.total:null;
 if(total!==null&&total<result.posts.length)throw Error('Inconsistent total');
 return {total,newest:result.posts[0]?{state:result.posts[0].state,scheduledAt:result.posts[0].scheduled_at,postLink:result.posts[0].post_link||null}:null};
}
export function normalizeCompetitors(list){
 if(!Array.isArray(list))throw Error('Unexpected competitor list');
 return list.map(x=>({handle:x.username,name:x.name,syncing:x.competitor_sync_in_queue===true}));
}
export async function health({keyFile,workspace,accounts,fetcher=globalThis.fetch,now=new Date()}){
 if(!workspace||!keyFile||!Array.isArray(accounts)||accounts.length===0)throw Error('Missing config');
 const key=(await readFile(keyFile,'utf8')).trim();if(key.length!==48||key.includes('*'))throw Error('Missing key');
 const headers={'Authorization':'Bearer-API '+key,'Publer-Workspace-Id':workspace,Accept:'application/json'};
 async function get(path,params={}){
  const u=new URL(API+path);for(const [k,v] of Object.entries(params))u.searchParams.append(k,String(v));
  const r=await fetcher(u,{headers,signal:AbortSignal.timeout(15000),redirect:'error'});if(!r.ok)throw Error('Publer HTTP '+r.status);return r.json();
 }
 const connected=await get('/accounts'),since=new Date(now.valueOf()-24*3600000);
 const results=[];
 for(const a of accounts){
  const match=connected.find(x=>x.id===a.id&&x.username===a.username&&x.provider==='twitter');
  if(!match||match.locked){results.push({account:a.username,connected:false});continue;}
  const result={account:a.username,connected:true,observedProviderCounts:{},quotaNote:'Imported posts, delayed sync and threads affect apparent counts; cap locally on submissions.'};
  for(const state of ['scheduled','failed','draft','published']){
   const p=await get('/posts',{state,'account_ids[]':a.id,page:0});result.observedProviderCounts[state]=summarizeList(p,a.id);
  }
  const recent=await get('/posts',{state:'published_posted','account_ids[]':a.id,from:since.toISOString(),to:now.toISOString()});
  result.reportedPublishedLast24h=summarizeList(recent,a.id);
  if(a.channel==='klieg')result.competitors=normalizeCompetitors(await get('/competitors/'+a.id));
  results.push(result);
 }
 return {checkedAt:now.toISOString(),results};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const cfg=JSON.parse(await readFile(process.argv[2],'utf8'));
 console.log(JSON.stringify(await health(cfg),null,2));
}
