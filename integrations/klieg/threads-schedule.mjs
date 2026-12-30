import {readFile,mkdir,rmdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Publer,normalizeState} from '../publer/publer.mjs';
import {saveAtomic} from './queue.mjs';
import {threadsRankingParts,threadsDraftPayload,threadsVideoCaption} from './threads-preview.mjs';
import {reusableCandidate} from './video/dataset.mjs';

export const ACCOUNT={id:'6b351d97dd70fd080d190759',username:'@true_klieg'};
const WORKSPACE='6b31168e35998a42fe2e581d',DAY=86400000,MIN=60000;
export const SLOTS=['08:00','09:30','11:00','12:30','14:00','15:30','17:00','18:30','20:00','21:30'];
const VIDEO_SLOTS=new Set([1,3,6,8]);
const ONBOARDING={'6b351dd46eb9194656f6d97a':'EU.work.hours','6b351ec441bde8af1356c23d':'SP.URB.TOTL'};
const datekey=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
const header=text=>text.split('\n')[0].replace(/\s*\(\d+\/\d+\)$/,'').trim().toLowerCase();
export function slots(now=Date.now(),tomorrow=false){
 if(process.env.TZ!=='Europe/Paris')throw Error('Set TZ=Europe/Paris');
 const day=new Date(now);if(tomorrow)day.setDate(day.getDate()+1);
 return SLOTS.map((s,i)=>{const [h,m]=s.split(':').map(Number),d=new Date(day);d.setHours(h,m,0,0);return {at:d.toISOString(),kind:VIDEO_SLOTS.has(i)?'video':'list'};}).filter(s=>Date.parse(s.at)>now+5*MIN);
}
function row(p){
 if(p.account_id!==ACCOUNT.id||!p.id||typeof p.text!=='string'||!Array.isArray(p.comments))throw Error('Incomplete or wrong provider record');
 const at=p.scheduled_at??p.published_at??p.created_at;
 if(!Number.isFinite(Date.parse(at)))throw Error('Invalid provider timestamp');
 return {id:p.id,at,count:1+p.comments.length,text:p.text,topic:ONBOARDING[p.id],kind:p.media?.length?'video':'list'};
}
export async function history(client,now){
 const found=[];
 for(const state of ['scheduled','published']){
  const from=new Date(now-2*DAY).toISOString(),to=new Date(now+3*DAY).toISOString();
  const ids=new Set();let total;
  for(let page=0;page<20;page++){
   const r=await client.request('/posts',{params:{state,'account_ids[]':ACCOUNT.id,from,to,page}});
   if(!Array.isArray(r.posts)||!(r.total===null||Number.isSafeInteger(r.total)))throw Error('Incomplete provider history');
   const n=r.total===null?r.posts.length:r.total;
   if(total!==undefined&&total!==n)throw Error('Provider history changed');
   total=n;
   for(const p of r.posts){const v=row(p);if(ids.has(v.id)||Date.parse(v.at)<Date.parse(from)||Date.parse(v.at)>Date.parse(to))throw Error('Invalid provider history');ids.add(v.id);found.push(v);}
   if(ids.size===total)break;
   if(!r.posts.length||ids.size>total||page===19)throw Error('Incomplete provider pagination');
  }
 }
 if(new Set(found.map(p=>p.id)).size!==found.length)throw Error('Inconsistent provider history');
 return found;
}
export function fits(posts,slot,count){
 const at=Date.parse(slot.at),day=datekey(at);
 if(posts.some(p=>Math.abs(Date.parse(p.at)-at)<75*MIN))return false;
 if(posts.filter(p=>datekey(Date.parse(p.at))===day).length>=10)return false;
 // Count individual replies as well, even though cadence is ten root posts.
 const timeline=[...posts,{at:slot.at,count}];
 return timeline.filter(p=>Math.abs(Date.parse(p.at)-at)<DAY).reduce((n,p)=>n+p.count,0)<=60;
}
export function seen(candidate,ledger,posts,now){
 return ledger.entries.some(e=>now-Date.parse(e.at)<90*DAY&&(e.topic===candidate.topic||e.id===candidate.id||(candidate.cooldownKey&&e.cooldownKey===candidate.cooldownKey)))||posts.some(p=>p.topic===candidate.topic);
}
export function schedulePayload(account,parts,at,media){
 const payload=threadsDraftPayload(account,parts,{media});
 payload.bulk.state='scheduled';
 const target=payload.bulk.posts[0].accounts[0];
 target.scheduled_at=at;
 // Luna chooses editorial framing; mark the assisted content transparently.
 target.ai_generated=true;
 return payload;
}
async function upload(client,file){
 const bytes=await readFile(file);
 if(bytes.length<10000||bytes.length>20*1024*1024||bytes.subarray(4,8).toString()!=='ftyp')throw Error('Invalid MP4');
 const form=new FormData();form.append('file',new Blob([bytes],{type:'video/mp4'}),'klieg.mp4');form.append('in_library','false');
 return client.request('/media',{method:'POST',body:form});
}
export async function verifyScheduled(client,parts,at,media){
 const result=await client.list('scheduled',parts[0].slice(0,40));
 const matches=result.posts.filter(p=>p.account_id===ACCOUNT.id&&p.text===parts[0]);
 if(matches.length!==1)throw Error('Scheduled post not uniquely verified');
 const p=await client.get(matches[0].id);
 if(normalizeState(p)!=='queued'||p.text!==parts[0]||Math.abs(Date.parse(p.scheduled_at)-Date.parse(at))>1000||!Number.isFinite(Date.parse(p.scheduled_at))||!Array.isArray(p.comments)||JSON.stringify(p.comments.map(x=>x.text))!==JSON.stringify(parts.slice(1))||(media&&!p.media?.some(m=>m.id===media.id)))throw Error('Schedule verification mismatch');
 return p;
}
async function load(path,fallback){try{return JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code==='ENOENT'&&fallback)return fallback;throw e;}}
export async function run({client,dir,live=false,tomorrow=false,now=Date.now(),persist,verify=reusableCandidate}){
 const account=(await client.request('/accounts')).find(a=>a.id===ACCOUNT.id&&a.username===ACCOUNT.username&&a.provider==='threads'&&a.locked===false);
 if(!account)throw Error('Klieg Threads unavailable');
 const ledger=await load(dir+'/threads-ledger.json',{entries:[]});
 if(!Array.isArray(ledger.entries)||ledger.entries.some(e=>!e.topic||!Number.isFinite(Date.parse(e.at))||['reserved','ambiguous'].includes(e.state)))throw Error('Unresolved or invalid Threads ledger; manual review required');
 const posts=await history(client,now);
 for(const p of posts)if(p.topic&&!ledger.entries.some(e=>e.providerId===p.id))ledger.entries.push({id:p.id,topic:p.topic,providerId:p.id,at:p.at,count:p.count,state:'published',kind:p.kind});
 if(live)await persist(ledger);
 const q=await load(dir+'/queue.json'),v=await load(dir+'/videos/video-queue.json');
 if(q.schema!==1||v.schema!==1||!Array.isArray(q.candidates)||!Array.isArray(v.candidates))throw Error('Invalid verified queues');
 const outcomes=[];
 for(const slot of slots(now,tomorrow)){
  if(!fits(posts,slot,1))continue;
  let plan;
  // Prefer 4 videos and 6 lists, fall back to another verified format if needed.
  for(const kind of [slot.kind,slot.kind==='video'?'list':'video']){
   for(const c of (kind==='list'?q:v).candidates){
    if(seen(c,ledger,posts,now))continue;
    let parts,assetPath;
    try{
     if(kind==='list'){if(c.id!==c.data?.id)continue;parts=threadsRankingParts(c,{now});}
     else {const verified=await verify(resolve(dir,'videos'),c,{now:new Date(now)});const d=await load(verified.input);parts=[threadsVideoCaption(d,{now})];assetPath=verified.mp4;}
     if(posts.some(p=>header(p.text)===header(parts[0]))||!fits(posts,slot,parts.length))continue;
    }catch(e){console.error('Skipped invalid candidate',c.topic,e.message);continue;}
    // Exact text check catches older manually submitted content and existing drafts.
    if(live){const existing=await client.list('all',parts[0].slice(0,40));if(!Array.isArray(existing.posts))throw Error('Incomplete duplicate check');if(existing.posts.some(p=>p.account_id===ACCOUNT.id&&p.text===parts[0]))continue;}
    plan={c,parts,assetPath,kind};break;
   }
   if(plan)break;
  }
  if(!plan)continue;
  const {c,parts,assetPath,kind}=plan;
  const entry={id:c.id,topic:c.topic,cooldownKey:c.cooldownKey,kind,at:slot.at,count:parts.length,state:'reserved'};
  ledger.entries.push(entry);posts.push({...entry,text:parts[0]});
  if(!live){entry.state='preview';outcomes.push({...entry});continue;}
  await persist(ledger);
  try{
   const media=assetPath?await upload(client,assetPath):undefined;
   if(media){entry.mediaId=media.id;await persist(ledger);}
   const {job_id}=await client.request('/posts/schedule',{method:'POST',body:schedulePayload(account,parts,slot.at,media)});
   entry.jobId=job_id;await persist(ledger);
   // Job completion can lose its one-shot payload. Never resubmit the POST;
   // the exact provider record, if present, is authoritative.
   try{await client.poll(job_id);}catch(e){console.error('Job result inconclusive; checking exact record:',e.message);}
   const p=await verifyScheduled(client,parts,slot.at,media);
   entry.providerId=p.id;entry.state='queued';await persist(ledger);outcomes.push({...entry});
  }catch(e){entry.state='ambiguous';await persist(ledger);throw Error('Threads schedule paused; reconcile before retry: '+e.message);}
 }
 return outcomes;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [dir,mode='preview',day='today']=process.argv.slice(2);
 if(!dir||!['preview','live'].includes(mode)||!['today','tomorrow'].includes(day))throw Error('Usage: STATE_DIR preview|live today|tomorrow');
 const live=mode==='live',keyFile=process.env.KLIEG_PUBLER_KEY_FILE;
 if(!keyFile||(live&&process.env.KLIEG_THREADS_LIVE!=='approved-threads-klieg'))throw Error('Explicit Threads configuration required');
 const client=new Publer({channel:'klieg',account:ACCOUNT,workspace:WORKSPACE,keyFile});
 const lock=dir+'/threads-schedule.lock';await mkdir(lock,{mode:0o700});
 try{const outcomes=await run({client,dir,live,tomorrow:day==='tomorrow',persist:l=>saveAtomic(dir+'/threads-ledger.json',l)});console.log(JSON.stringify({mode,count:outcomes.length,outcomes}));}finally{await rmdir(lock);}
}
