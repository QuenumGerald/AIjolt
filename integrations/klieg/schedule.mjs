import {readFile,mkdir,rmdir,stat} from 'node:fs/promises';
import {resolve,dirname,basename} from 'node:path';
import {videoCaption,TOPICS} from './video/dataset.mjs';
import {makeReveal} from './video/reveal.mjs';
import {verifiedLunaDataset} from './video/luna-search.mjs';
import {pathToFileURL} from 'node:url';
import {Publer,normalizeState} from '../publer/publer.mjs';
import {saveAtomic,renderVerified} from './queue.mjs';
import {topics} from './queue.mjs';
const DAY=86400000;
export const ACCOUNT={id:'6b311d1f7b1e356524855766',username:'@True_Klieg'};
const WORKSPACE='6b31168e35998a42fe2e581d';
const RECENT=90*DAY;
export const MAX_POSTS=100;
export const DEFAULT_POSTS=60;
export const MAX_THREADS=9;
export function rollingUsage(ledger,at){
 if(!Number.isFinite(at)||!Array.isArray(ledger.entries))throw Error('Invalid ledger timing');
 const entries=ledger.entries.map(e=>{const time=Date.parse(e.at);if(!Number.isFinite(time)||!Number.isSafeInteger(e.count)||e.count<1)throw Error('Invalid ledger entry');return {...e,time};});
 const ends=[at,...entries.filter(e=>e.time>at&&e.time<at+DAY).map(e=>e.time)];
 const max={threads:0,posts:0,videos:0};
 for(const end of ends){const window=entries.filter(e=>e.time>end-DAY&&e.time<=end);max.threads=Math.max(max.threads,window.length);max.posts=Math.max(max.posts,window.reduce((n,e)=>n+e.count,0));max.videos=Math.max(max.videos,window.filter(e=>e.kind==='video').length);}
 const prior=entries.filter(e=>e.time<=at).sort((a,b)=>a.time-b.time).at(-1);
 return {...max,lastKind:prior?.kind};
}
export function makePlan(queue,ledger,{now=Date.now(),externalPosts=0,maxPosts=DEFAULT_POSTS,maxThreads=MAX_THREADS}={}){
 if(!Number.isSafeInteger(externalPosts)||externalPosts<0||!Number.isSafeInteger(maxPosts)||maxPosts<1||maxPosts>MAX_POSTS||!Number.isSafeInteger(maxThreads)||maxThreads<1||maxThreads>MAX_THREADS)throw Error('Unsafe publication cap');
 if(queue.schema!==1||!Array.isArray(queue.candidates)||!Array.isArray(ledger.entries))throw Error('Invalid state');
 if(ledger.entries.some(e=>e.state==='reserved'||e.state==='ambiguous'))throw Error('Unresolved prior attempt; review manually before scheduling');
 const usage=rollingUsage(ledger,now+5*60_000);
 if(usage.threads>=maxThreads)return null;
 const used=usage.posts+externalPosts;
 const planned=queue.candidates.find(c=>{
  const age=now-Date.parse(c.verifiedAt);
  return age>=0&&age<=DAY*7&&Array.isArray(c.posts)&&c.posts.length>=2&&c.posts.length<=25&&used+c.posts.length<=maxPosts&&!ledger.entries.some(e=>now-Date.parse(e.at)<RECENT&&(e.topic===c.topic||e.id===c.id||(c.cooldownKey&&e.cooldownKey===c.cooldownKey)));
 });
 if(!planned)return null;
 // Reconstruct from the actual source record; never trust generated queue text.
 const topic=topics.find(t=>t.indicator===planned.topic),r=planned.data;
 if(!topic)throw Error('Unapproved topic');
 const reconstructed=renderVerified(topic,r,planned.hook??'ranking',planned.teaser);
 if(JSON.stringify(reconstructed)!==JSON.stringify(planned.posts))throw Error('Unverified queue text');
 const at=new Date(now+5*60_000).toISOString();
 return {...planned,at};
}
export function selectMixedPlan(queue,ledger,videoQueue,{now=Date.now(),externalPosts=0,maxPosts=DEFAULT_POSTS,maxVideos=4}={}){
 const list=makePlan(queue,ledger,{now,externalPosts,maxPosts});
 if(!videoQueue||videoQueue.schema!==1||!Array.isArray(videoQueue.candidates))return list;
 if(!Number.isSafeInteger(maxVideos)||maxVideos<0||maxVideos>4)throw Error('Unsafe video cap');
 const usage=rollingUsage(ledger,now+5*60_000),used=usage.posts+externalPosts;
 if(usage.threads>=MAX_THREADS||used+1>maxPosts||usage.videos>=maxVideos||usage.lastKind==='video'&&list)return list;
 const video=videoQueue.candidates.find(c=>c.mode!=='reveal'&&/^[a-f0-9]{64}$/.test(c.id)&&(TOPICS.some(t=>t.id===c.topic)||topics.some(t=>t.indicator===c.topic)||/^LUNA\.TABLE\.[a-f0-9]{20}$/.test(c.topic))&&now-Date.parse(c.verifiedAt)>=0&&now-Date.parse(c.verifiedAt)<=DAY*7&&!ledger.entries.some(e=>now-Date.parse(e.at)<RECENT&&(e.topic===c.topic||e.id===c.id)));
 return video?{...video,kind:'video',at:new Date(now+5*60_000).toISOString()}:list;
}
export async function verifyVideo(plan,dir){
 const input=resolve(dir,plan.id+'.json'),media=resolve(dir,plan.id+'.mp4');if(resolve(plan.input)!==input||resolve(plan.mp4)!==media)throw Error('Video outside approved state directory');
 const d=JSON.parse(await readFile(input,'utf8')),topic=TOPICS.find(t=>t.id===plan.topic);
 if(d.id!==plan.id||d.topic!==plan.topic||d.quality!=='official_source'||videoCaption(d)!==plan.caption)throw Error('Video evidence mismatch');
 if(d.mode==='reveal'){if(JSON.stringify(d.lunaEvidence?verifiedLunaDataset(d.lunaEvidence):makeReveal(d.sourceCandidate))!==JSON.stringify(d))throw Error('Reveal evidence mismatch');}
 else if(!topic||d.source.url!=='https://data.worldbank.org/indicator/'+d.topic||d.title!==topic.title||d.metric!==topic.metric)throw Error('Unapproved series source');
 const st=await stat(media);if(!st.isFile()||st.size<10000||st.size>20*1024*1024)throw Error('Video file missing or invalid');return {data:d,media};
}
export function slotAvailable(ledger,at,spacingMinutes=150){if(!Number.isFinite(at)||!Number.isFinite(spacingMinutes)||spacingMinutes<0)throw Error('Invalid slot spacing');return !ledger.entries.some(e=>['queued','published','reserved','ambiguous'].includes(e.state)&&Math.abs(at-Date.parse(e.at))<spacingMinutes*60_000);}
export async function scheduleOne({client,queue,ledger,persist,now=Date.now(),externalPosts=0,live=false,maxPosts=DEFAULT_POSTS,videoQueue,videoDir,videoEnabled=false,minSpacingMinutes=0}){
 if(minSpacingMinutes&&!slotAvailable(ledger,now+5*60_000,minSpacingMinutes))return {status:'slot_already_covered_or_too_close'};
 const plan=videoEnabled?selectMixedPlan(queue,ledger,videoQueue,{now,externalPosts,maxPosts}):makePlan(queue,ledger,{now,externalPosts,maxPosts});
 if(!plan)return {status:'no_fresh_verified_content_or_capacity'};
 if(plan.kind==='video'){
  const {data,media}=await verifyVideo(plan,videoDir);if(!live)return {status:'preview',kind:'video',topic:plan.topic,count:1,at:plan.at};
  const entry={id:plan.id,topic:plan.topic,kind:'video',at:plan.at,count:1,state:'reserved',evidence:{source:data.source,years:[data.series[0].year,data.series.at(-1).year],verifiedAt:data.verifiedAt}};
  ledger.entries.push(entry);await persist(ledger);
  try{const asset=await client.uploadVideo(media);entry.mediaId=asset.id;await persist(ledger);const post=await client.prepare(plan.caption,{mode:'schedule',at:plan.at,media:[asset]});if(normalizeState(post)!=='queued')throw Error('Video schedule not confirmed');entry.state='queued';entry.providerId=post.id;await persist(ledger);return {status:'queued_not_published',kind:'video',topic:plan.topic,count:1,id:post.id,at:entry.at};}catch(e){entry.state='ambiguous';await persist(ledger);throw Error('Video attempt needs manual reconciliation; no retry: '+e.message);}
 }
 if(!live)return {status:'preview',topic:plan.topic,count:plan.posts.length,at:plan.at};
 const entry={id:plan.id,topic:plan.topic,at:plan.at,count:plan.posts.length,state:'reserved',...(plan.cooldownKey?{cooldownKey:plan.cooldownKey}:{}),evidence:{source:plan.data.source,year:plan.data.year,indicator:plan.data.indicator,coverage:plan.data.coverage,ranked:plan.data.ranked,hook:plan.hook??'ranking',teaser:plan.teaser,verifiedAt:plan.verifiedAt}};
 ledger.entries.push(entry);await persist(ledger);
 try{
  const post=await client.prepare(plan.posts[0],{mode:'schedule',at:plan.at,thread:plan.posts.slice(1)});
  if(normalizeState(post)!=='queued')throw Error('Schedule not confirmed');
  entry.state='queued';entry.providerId=post.id;await persist(ledger);
  return {status:'queued_not_published',topic:plan.topic,count:entry.count,id:post.id,at:entry.at};
 }catch(e){entry.state='ambiguous';await persist(ledger);throw Error('Reserved attempt needs manual reconciliation; no retry: '+e.message);}
}
// Publer lists use 0-based pages and return total, without has_more.
export async function providerCapacity(client,{now=Date.now()}={}){
 if(!Number.isFinite(now))throw Error('Invalid provider time');
 let count=0;const globalSeen=new Set();
 // Publer date filters use calendar days, not precise timestamps. Ask for
 // full days with a guard day and count only the exact rolling local window.
 const fromMs=Math.floor((now-DAY)/DAY)*DAY-DAY;
 const toMs=Math.ceil((now+DAY)/DAY)*DAY+DAY-1;
 const from=new Date(fromMs).toISOString(),to=new Date(toMs).toISOString();
 const timezoneGuard=14*3600000;
 for(const state of ['scheduled','published']){
  const seen=new Set();let total;
  for(let page=0;page<20;page++){
   const result=await client.request('/posts',{params:{state,'account_ids[]':ACCOUNT.id,from,to,page}});
   if(!Array.isArray(result.posts))throw Error('Provider history incomplete');
   // Date-filtered Publer lists return all matching rows with total:null.
   const unpaginated=result.total===null;
   if(!unpaginated&&(!Number.isSafeInteger(result.total)||result.total<0))throw Error('Provider history incomplete');
   if(unpaginated&&(page!==0||result.posts.length>200))throw Error('Provider date range excessive');
   total??=unpaginated?result.posts.length:result.total;
   if(!unpaginated&&total!==result.total)throw Error('Provider history changed during review');
   for(const p of result.posts){
    if(!p.id||globalSeen.has(p.id)||p.account_id!==ACCOUNT.id||typeof p.state!=='string'||!p.state.startsWith(state))throw Error('Duplicate or mismatched provider history');
    seen.add(p.id);globalSeen.add(p.id);
    const time=Date.parse(p.scheduled_at??p.published_at??p.created_at);
    if(!Number.isFinite(time)||time<fromMs-timezoneGuard||time>toMs+timezoneGuard)throw Error('Provider history outside requested range');
    if(!Array.isArray(p.comments))throw Error('Provider comments incomplete');
    if(time>=now-DAY&&time<=now+DAY)count+=1+p.comments.length;
   }
   if(seen.size===total)break;
   if(seen.size>total||!result.posts.length||page===19)throw Error('Provider pagination incomplete');
  }
 }
 return count;
}
async function load(path,fallback){try{return JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [dir,mode='preview',requestedAt]=process.argv.slice(2);
 const slotTime=requestedAt?Date.parse(requestedAt):null;if(requestedAt&&(!Number.isFinite(slotTime)||slotTime<Date.now()+60_000||slotTime>Date.now()+90*60_000))throw Error('Explicit slot must be in next 90 minutes');const now=requestedAt?slotTime-5*60_000:Date.now();
 if(!dir||!['preview','live'].includes(mode))throw Error('Usage: schedule.mjs STATE_DIR [preview|live] [ISO future slot]');
 const live=mode==='live';
 if(live&&(process.env.KLIEG_LIVE!=='approved-publer-klieg'||!process.env.KLIEG_PUBLER_KEY_FILE))throw Error('Explicit live activation required');
 await mkdir(dir,{recursive:true,mode:0o700});
 const lock=dir+'/schedule.lock';await mkdir(lock,{mode:0o700});
 try{
  const queue=await load(dir+'/queue.json',null),ledger=await load(dir+'/ledger.json',{entries:[]});
  if(!slotAvailable(ledger,now+5*60_000,150)){
   console.log(JSON.stringify({status:'slot_already_covered_or_too_close'}));
  }else{
  const client=live?new Publer({keyFile:process.env.KLIEG_PUBLER_KEY_FILE,channel:'klieg',account:ACCOUNT,workspace:WORKSPACE,allowKliegSchedule:true}):null;
  let externalPosts=0;
  if(live){
   await client.health();
   externalPosts=await providerCapacity(client,{now:now+5*60_000});

  }
  const videoEnabled=process.env.KLIEG_VIDEO_MIX==='enabled',videoDir=dir+'/videos',videoQueue=videoEnabled?await load(videoDir+'/video-queue.json',null):null;
  console.log(JSON.stringify(await scheduleOne({client,queue,ledger,persist:data=>saveAtomic(dir+'/ledger.json',data),externalPosts,live,maxPosts:Number(process.env.KLIEG_DAILY_MAX||DEFAULT_POSTS),videoQueue,videoDir,videoEnabled,now,minSpacingMinutes:150})));
  }
 }finally{await rmdir(lock);}
}
