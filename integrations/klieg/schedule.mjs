import {readFile,mkdir,rmdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Publer,normalizeState} from '../publer/publer.mjs';
import {saveAtomic} from './queue.mjs';
import {splitRanking} from './thread.mjs';
import {INDICATORS} from './worldbank.mjs';
import {topics} from './queue.mjs';
const DAY=86400000;
export const ACCOUNT={id:'6b311d1f7b1e356524855766',username:'@True_Klieg'};
const WORKSPACE='6b31168e35998a42fe2e581d';
const RECENT=90*DAY;
export const MAX_POSTS=60;
export const MAX_THREADS=9;
export function makePlan(queue,ledger,{now=Date.now(),externalPosts=0,maxPosts=MAX_POSTS,maxThreads=MAX_THREADS}={}){
 if(!Number.isFinite(externalPosts)||externalPosts<0||maxPosts>MAX_POSTS||maxThreads>MAX_THREADS)throw Error('Unsafe publication cap');
 if(queue.schema!==1||!Array.isArray(queue.candidates)||!Array.isArray(ledger.entries))throw Error('Invalid state');
 if(ledger.entries.some(e=>e.state==='reserved'||e.state==='ambiguous'))throw Error('Unresolved prior attempt; review manually before scheduling');
 const recent=ledger.entries.filter(e=>now-Date.parse(e.at)<DAY);
 if(recent.length>=maxThreads)return null;
 const used=recent.reduce((n,e)=>n+e.count,0)+externalPosts;
 const planned=queue.candidates.find(c=>{
  const age=now-Date.parse(c.verifiedAt);
  return age>=0&&age<=DAY*7&&Array.isArray(c.posts)&&c.posts.length>=2&&c.posts.length<=25&&used+c.posts.length<=maxPosts&&!ledger.entries.some(e=>now-Date.parse(e.at)<RECENT&&(e.topic===c.topic||e.id===c.id));
 });
 if(!planned)return null;
 // Reconstruct from the actual source record; never trust generated queue text.
 const spec=INDICATORS[planned.topic],topic=topics.find(t=>t.indicator===planned.topic),r=planned.data;
 if(!spec||!topic||r.indicator!==planned.topic||r.source!=='https://data.worldbank.org/indicator/'+planned.topic||r.ranked.length!==20||r.coverage.observed<r.coverage.eligible*.65)throw Error('Invalid evidence');
 const reconstructed=splitRanking({title:topic.title,year:r.year,ranked:r.ranked,source:r.source,
    sourceLabel:'World Bank, '+r.coverage.observed+'/'+r.coverage.eligible+' economies. '+spec.unit,iso2ByIso3:r.iso2ByIso3,format:spec.format,valid:spec.valid});
 if(JSON.stringify(reconstructed)!==JSON.stringify(planned.posts))throw Error('Unverified queue text');
 const at=new Date(now+5*60_000).toISOString();
 return {...planned,at};
}
export async function scheduleOne({client,queue,ledger,persist,now=Date.now(),externalPosts=0,live=false}){
 const plan=makePlan(queue,ledger,{now,externalPosts});
 if(!plan)return {status:'no_fresh_verified_content_or_capacity'};
 if(!live)return {status:'preview',topic:plan.topic,count:plan.posts.length,at:plan.at};
 const entry={id:plan.id,topic:plan.topic,at:plan.at,count:plan.posts.length,state:'reserved'};
 ledger.entries.push(entry);await persist(ledger);
 try{
  const post=await client.prepare(plan.posts[0],{mode:'schedule',at:plan.at,thread:plan.posts.slice(1)});
  if(normalizeState(post)!=='queued')throw Error('Schedule not confirmed');
  entry.state='queued';entry.providerId=post.id;await persist(ledger);
  return {status:'queued_not_published',topic:plan.topic,count:entry.count,id:post.id,at:entry.at};
 }catch(e){entry.state='ambiguous';await persist(ledger);throw Error('Reserved attempt needs manual reconciliation; no retry: '+e.message);}
}
async function load(path,fallback){try{return JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [dir,mode='preview']=process.argv.slice(2);
 if(!dir||!['preview','live'].includes(mode))throw Error('Usage: schedule.mjs STATE_DIR [preview|live]');
 const live=mode==='live';
 if(live&&(process.env.KLIEG_LIVE!=='approved-publer-klieg'||!process.env.KLIEG_PUBLER_KEY_FILE))throw Error('Explicit live activation required');
 await mkdir(dir,{recursive:true,mode:0o700});
 const lock=dir+'/schedule.lock';await mkdir(lock,{mode:0o700});
 try{
  const queue=await load(dir+'/queue.json',null),ledger=await load(dir+'/ledger.json',{entries:[]});
  const client=live?new Publer({keyFile:process.env.KLIEG_PUBLER_KEY_FILE,channel:'klieg',account:ACCOUNT,workspace:WORKSPACE,allowKliegSchedule:true}):null;
  let externalPosts=0;
  if(live){
   await client.health();
   // Count the known scheduled and recently published account posts, including comments.
   // Double counting our posts is intentional: it errs toward fewer submissions.
   const now=Date.now();
   for(const state of ['scheduled','published']){
    const result=await client.list(state);
    if(!Array.isArray(result.posts)||result.posts.length>=50||result.next_page||result.has_more)throw Error('Provider history incomplete; cannot safely estimate capacity');
    for(const p of result.posts){
     const time=Date.parse(p.scheduled_at??p.published_at??p.created_at);
     if(!Number.isFinite(time))throw Error('Provider history lacks timestamp');
     if(p.account_id===ACCOUNT.id&&time>=now-DAY)externalPosts+=1+(Array.isArray(p.comments)?p.comments.length:24);
    }
   }
  }
  console.log(JSON.stringify(await scheduleOne({client,queue,ledger,persist:data=>saveAtomic(dir+'/ledger.json',data),externalPosts,live})));
 }finally{await rmdir(lock);}
}
