import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PublerClient, normalizePublerState, rollingRoom, schedulePayload, type Post } from '../src/publer.js';
const account='a'.repeat(24), workspace='b'.repeat(24), id='c'.repeat(24), job='d'.repeat(24);
const url='https://jobs.example.com/1', text='Employer hiring. Apply: '+url;
const dueAt=new Date(Date.now()+300000).toISOString();
const post:Post={id, account_id:account, text, state:'scheduled', scheduled_at:dueAt};
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
function client(fetcher:typeof fetch){
  const dir=mkdtempSync(join(tmpdir(),'nox-publer-')); const keyFile=join(dir,'key');
  writeFileSync(keyFile,'a'.repeat(48),{mode:0o600});
  return {api:new PublerClient({keyFile,account,workspace},fetcher,async()=>{}),cleanup:()=>rmSync(dir,{recursive:true})};
}
describe('Publer Nox safety',()=>{
  it('one target, exact URL/text, explicit scheduled mode',()=>{
    const result=schedulePayload(account,text,url,dueAt);
    expect(result.bulk.posts).toHaveLength(1);
    expect(result.bulk.posts[0]).toEqual({networks:{twitter:{type:'status',text}},accounts:[{id:account,scheduled_at:dueAt}]});
    expect(()=>schedulePayload(account,text+' '+url,url,dueAt)).toThrow();
    expect(()=>schedulePayload(account,text,url,'2020-01-01')).toThrow();
  });
  it('published requires an actual link to the correct X account',()=>{
    expect(normalizePublerState({...post,state:'published'})).toBe('unknown');
    expect(normalizePublerState({...post,state:'published',post_link:'https://x.com/other/status/123'})).toBe('unknown');
    expect(normalizePublerState({...post,state:'published',post_link:'https://x.com/Nox_alkimo/status/123'})).toBe('published');
    expect(normalizePublerState({...post,state:'published',post_link:'https://x.com/2084005084157911040/status/123'})).toBe('published');
    expect(normalizePublerState({...post,scheduled_at:'2020-01-01'})).toBe('queued');
  });
  it('counts distinct actual remote records and unconfirmed local claims with cap 96',()=>{
    const remote = Array.from({length:95},(_,i)=>({...post,id:String(i)}));
    expect(rollingRoom(remote,Date.now(),100)).toBe(1);
    expect(rollingRoom(remote,Date.now(),100,['publer:0'])).toBe(1);
    expect(rollingRoom(remote,Date.now(),100,['publer:pending:9'])).toBe(0);
    expect(rollingRoom(remote,Date.now(),100,['buffer:old'])).toBe(0);
    expect(rollingRoom(remote,Date.now(),100,[null])).toBe(0);
    expect(rollingRoom([{...post,state:'published',scheduled_at:'2020-01-01',post_link:'https://x.com/Nox_alkimo/status/123'}],Date.now(),100)).toBe(96);
    expect(rollingRoom([{...post,scheduled_at:'2020-01-01'}],Date.now(),100)).toBe(95);
  });
  it('schedule requires completed job plus exact verified Publer record',async()=>{
    let writes=0, calls=0;
    const fetcher=vi.fn(async (input:URL|RequestInfo, init?:RequestInit)=>{
      const u=new URL(String(input));
      if (u.pathname.endsWith('/posts/schedule')) { writes++;expect(JSON.parse(init?.body as string)).toEqual(schedulePayload(account,text,url,dueAt));return json({job_id:job}); }
      if(u.pathname.endsWith('/job_status/'+job))return json({status:'complete',payload:{failures:{}}});
      if(u.pathname.endsWith('/posts/'+id))return json(post);
      if(u.pathname.endsWith('/posts'))return json({posts:calls++?[post]:[],total:calls>1?1:0});
      throw Error('unexpected path');
    }) as typeof fetch;
    const {api,cleanup}=client(fetcher);try{expect(await api.schedule(text,url,dueAt)).toEqual(post);expect(writes).toBe(1)}finally{cleanup()}
  });
  it('ambiguous writes do not retry',async()=>{
    const fetcher=vi.fn(async(input:URL|RequestInfo)=>{
      const u=new URL(String(input)); if(u.pathname.endsWith('/posts'))return json({posts:[],total:0}); throw Error('timeout');
    }) as typeof fetch;
    const {api,cleanup}=client(fetcher);try{await expect(api.schedule(text,url,dueAt)).rejects.toThrow('writes must not be retried');expect(fetcher).toHaveBeenCalledTimes(5)}finally{cleanup()}
  });
  it('recovers a real accepted schedule from ambiguous async result by GET only',async()=>{
    let writes=0, reads=0; const fetcher=vi.fn(async(input:URL|RequestInfo)=>{
      const u=new URL(String(input));
      if(u.pathname.endsWith('/posts/schedule')){writes++; return json({job_id:job})}
      if(u.pathname.endsWith('/job_status/'+job))return json({status:'complete',payload:{}});
      if(u.pathname.endsWith('/posts/'+id))return json(post);
      if(u.pathname.endsWith('/posts'))return json({posts:reads++?[post]:[],total:reads>1?1:0});
      throw Error('unexpected path');
    }) as typeof fetch;
    const {api,cleanup}=client(fetcher);try{expect(await api.schedule(text,url,dueAt)).toEqual(post);expect(writes).toBe(1)}finally{cleanup()}
  });
  it('duplicate URL conflict fails closed before scheduling',async()=>{
    const fetcher=vi.fn(async(input:URL|RequestInfo)=>{
      const u=new URL(String(input));return u.pathname.endsWith('/posts')?json({posts:[post],total:1}):json({...post,text:'Changed '+url});
    }) as typeof fetch;
    const {api,cleanup}=client(fetcher);try{await expect(api.schedule(text,url,dueAt)).rejects.toThrow('URL conflict');expect(fetcher).toHaveBeenCalledTimes(2)}finally{cleanup()}
  });
  it('API missing post cannot confirm publication',async()=>{
    const {api,cleanup}=client(vi.fn(async()=>json({},422)) as typeof fetch);
    try{await expect(api.get(id)).rejects.toThrow('422')}finally{cleanup()}
  });
  it('allows unpaginated, bounded date range with imported numeric IDs',async()=>{
    const {api,cleanup}=client(vi.fn(async()=>json({posts:[{...post,id:249973768,state:'published'}],total:null})) as typeof fetch);
    try{expect(await api.list('published',undefined,'2026-12-22T00:00:00Z','2026-12-24T00:00:00Z')).toHaveLength(1); await expect(api.list('published')).rejects.toThrow('pagination');}finally{cleanup()}
  });
  it('pagination refuses to silently omit posts',async()=>{
    let n=0; const {api,cleanup}=client(vi.fn(async()=>json({posts:n++?[]:[post],total:2})) as typeof fetch);
    try{await expect(api.list('scheduled')).rejects.toThrow('pagination incomplete')}finally{cleanup()}
  });
});
