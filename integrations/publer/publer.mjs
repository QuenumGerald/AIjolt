import {readFile} from 'node:fs/promises';
const BASE='https://app.publer.com/api/v1';
function requireAccount(account){
  if(!account || !/^[a-f0-9]{24}$/i.test(account.id) || !/^@[A-Za-z0-9_]{1,15}$/.test(account.username))throw new Error('Invalid configured X account');
  return account;
}
export class PublerError extends Error {
  constructor(message,{status,ambiguous=false}={}){super(message);this.status=status;this.ambiguous=ambiguous;}
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export function postPayload(channel,account,text,{mode='draft',at,media=[],thread=[]}={}){
  const found=requireAccount(account);
  if(!['nox','mevric','klieg'].includes(channel) || typeof text!=='string' || !text.trim())throw new Error('Invalid channel or text');
  if(!['draft','schedule','immediate','auto'].includes(mode))throw new Error('Invalid mode');
  if(mode==='schedule'&&(!Number.isFinite(Date.parse(at))||Date.parse(at)<Date.now()+60_000))throw new Error('Future date required');
  if(mode==='auto'&&channel!=='klieg')throw new Error('Auto schedule only for timeless content; never for jobs/news');
  const video=media.some(m=>m.type==='video');
  if(video&&(channel!=='klieg'||media.length!==1||thread.length||!media[0].id||!Array.isArray(media[0].thumbnails)||!media[0].thumbnails.length))throw new Error('Only one validated Klieg video is supported');
  if(!video&&media.some(m=>!m.id||m.type!=='photo'))throw new Error('Only validated photo IDs are supported');
  const target={id:found.id};
  if(!Array.isArray(thread)||thread.length>24||thread.some(t=>typeof t!=='string'||!t.trim()||t.replace(/https?:\/\/[^\s]+/g,'x'.repeat(23)).length>265))throw Error('Invalid thread replies');
  if(thread.length){
    if(channel!=='klieg')throw Error('Thread mode limited to Klieg');
    target.comments=thread.map(text=>({text}));
  }
  if(mode==='schedule')target.scheduled_at=new Date(at).toISOString();
  const post={networks:{twitter:{type:video?'video':media.length?'photo':'status',text,...(media.length?{media:video?media.map(({type,...m})=>m):media}: {})}},accounts:[target]};
  if(mode==='auto')post.auto=true;
  return {bulk:{state:mode==='draft'?'draft':'scheduled',posts:[post]}};
}
export function normalizeState(p){
  if(!p||typeof p.state!=='string')return 'unknown';
  if(p.state==='published'||p.state==='published_posted')return p.post_link?'published':'unknown';
  if(p.state==='failed')return 'failed';
  if(p.state.startsWith('scheduled')||p.state==='queued')return 'queued';
  if(p.state.startsWith('draft'))return 'draft';
  return 'unknown';
}
export class Publer {
  constructor({keyFile,channel,account,workspace,fetcher=globalThis.fetch,allowKliegSchedule=false}){
    if(!['nox','mevric','klieg'].includes(channel)||!workspace||!keyFile)throw new Error('Missing config');
    this.keyFile=keyFile;this.channel=channel;this.account=requireAccount(account);this.workspace=workspace;this.fetcher=fetcher;this.allowKliegSchedule=allowKliegSchedule;
  }
  async request(path,{method='GET',body,params}={}){
    const key=(await readFile(this.keyFile,'utf8')).trim();
    if(key.length!==48||key.includes('*'))throw new Error('Publer key missing or invalid');
    const url=new URL(BASE+path);
    if(params)for(const [k,v] of Object.entries(params))url.searchParams.append(k,String(v));
    const headers={'Authorization':'Bearer-API '+key,'Publer-Workspace-Id':this.workspace,'Accept':'application/json'};
    let data;
    if(body instanceof FormData)data=body;else if(body!==undefined){headers['Content-Type']='application/json';data=JSON.stringify(body);}
    let res;
    try{res=await this.fetcher(url,{method,headers,body:data,signal:AbortSignal.timeout(20_000),redirect:'error'});}
    catch{throw new PublerError('Publer network error',{ambiguous:method==='POST'});}
    if(!res.ok)throw new PublerError('Publer HTTP '+res.status,{status:res.status,ambiguous:method==='POST'&&res.status>=500});
    return res.json();
  }
  async health(){
    const a=await this.request('/accounts');const account=a.find(x=>x.id===this.account.id&&x.username===this.account.username&&x.provider==='twitter');
    if(!account||account.locked)throw new Error('Wrong or unavailable account');
    return {account:account.username,ready:true};
  }
  async poll(job){
    if(!/^[a-f0-9]{24}$/i.test(job))throw new PublerError('Invalid job ID',{ambiguous:true});
    for(let i=0;i<20;i++){const j=await this.request('/job_status/'+job);if(j.status==='complete'){
      if(!j.payload||!j.payload.failures||Object.keys(j.payload.failures).length)throw new PublerError('Publer job not confirmed or rejected',{ambiguous:true});
      return j;
    } if(['failed','interrupted'].includes(j.status))throw new PublerError('Publer job failed',{ambiguous:true});await sleep(1000);}
    throw new PublerError('Publer job not confirmed in time',{ambiguous:true});
  }
  async list(state='all',query){
    return this.request('/posts',{params:{state,'account_ids[]':this.account.id,...(query?{query}:{})}});
  }
  async get(id){
    if(!/^[a-f0-9]{24}$/i.test(id))throw new Error('Invalid post ID');
    const p=await this.request('/posts/'+id);
    if(p.account_id!==this.account.id)throw new Error('Wrong account');
    return p;
  }
  async prepare(text,options={}){
    const mode=options.mode||'draft';
    const payload=postPayload(this.channel,this.account,text,options);
    if(mode!=='draft'&&!(mode==='schedule'&&this.channel==='klieg'&&this.allowKliegSchedule))throw new Error('Staging adapter: live publication disabled');
    await this.health();
    const query=text.match(/AIJOLT TEST [a-z0-9]+/)?.[0]||text.match(/https?:\/\/[^\s]+/)?.[0]||text.slice(0,40);
    const before=(await this.list('all',query)).posts.filter(p=>p.account_id===this.account.id&&p.text===text);
    if(before.length)throw new PublerError('Exact post already exists; refusing duplicate',{ambiguous:true});
    const {job_id}=await this.request('/posts/schedule',{method:'POST',body:payload});
    await this.poll(job_id);
    for(let i=0;i<5;i++){
      const rows=(await this.list(mode==='draft'?'draft':'scheduled',query)).posts.filter(p=>p.account_id===this.account.id&&p.text===text);
      if(rows.length===1){const p=await this.get(rows[0].id);if(p.text!==text)throw new PublerError('Text mismatch',{ambiguous:true});if(options.media?.[0]?.type==='video'&&(!Array.isArray(p.media)||!p.media.some(m=>m.id===options.media[0].id)))throw new PublerError('Video attachment not verified',{ambiguous:true});if(options.thread?.length){const comments=p.comments??rows[0].comments;if(!Array.isArray(comments)||comments.length!==options.thread.length||comments.some((c,i)=>c.text!==options.thread[i]))throw new PublerError('Thread replies not verified',{ambiguous:true});}if(mode==='draft'&&(p.state!=='draft'||p.scheduled_at))throw new PublerError('Unexpected draft state',{ambiguous:true});if(mode==='schedule'&&(normalizeState(p)!=='queued'||Math.abs(Date.parse(p.scheduled_at)-Date.parse(options.at))>1000||!Number.isFinite(Date.parse(p.scheduled_at))))throw new PublerError('Unexpected schedule state/time',{ambiguous:true});return p;}
      if(rows.length>1)throw new PublerError('Duplicate or ambiguous matches',{ambiguous:true});
      await sleep(1000);
    }
    throw new PublerError('Post was not verified after job completion; do not retry',{ambiguous:true});
  }
  async deleteTestDraft(id,expectedText){
    const p=await this.get(id);
    if(p.state!=='draft'||p.scheduled_at||p.text!==expectedText||!expectedText.includes('AIJOLT TEST'))throw new Error('Refusing to delete non-test post');
    const r=await this.request('/posts',{method:'DELETE',params:{'post_ids[]':id}});
    if(!r.deleted_ids?.includes(id))throw new Error('Test draft deletion not confirmed');
  }
  async insights(){return this.request('/analytics/'+this.account.id+'/post_insights');}
  async competitors(){return this.request('/competitors/'+this.account.id);}
  async competitorInsights(){return this.request('/analytics/'+this.account.id+'/post_insights',{params:{competitors:'true'}});}
  async bestTimes(){return this.request('/analytics/'+this.account.id+'/best_times');}
  async uploadVideo(file){
    if(this.channel!=='klieg')throw new Error('Video upload limited to Klieg');
    const bytes=await readFile(file);if(bytes.length<10000||bytes.length>20*1024*1024||bytes.subarray(4,8).toString()!=='ftyp')throw new Error('Invalid MP4 or size');
    const f=new FormData();f.append('file',new Blob([bytes],{type:'video/mp4'}),'klieg.mp4');f.append('in_library','false');
    const video=await this.request('/media',{method:'POST',body:f});
    if(!/^[a-f0-9]{24}$/i.test(video.id||'')||video.type!=='video'||!Array.isArray(video.thumbnails)||!video.thumbnails.length||video.validity?.twitter?.video===false)throw new Error('Video media upload not confirmed');
    return {id:video.id,type:'video',thumbnails:video.thumbnails,default_thumbnail:0};
  }
  async uploadPhoto(file,caption=''){
    const bytes=await readFile(file);if(bytes.length>5*1024*1024)throw new Error('Image exceeds X photo limit');
    const f=new FormData();f.append('file',new Blob([bytes],{type:'image/png'}),'card.png');f.append('in_library','false');
    const image=await this.request('/media',{method:'POST',body:f});if(!image.id||image.type!=='photo')throw new Error('Media upload not confirmed');
    return {id:image.id,type:'photo',caption};
  }
}
