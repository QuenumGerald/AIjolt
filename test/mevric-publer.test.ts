import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {MevricPubler,PublerError,normalizePostState} from '../src/mevric-publer.js';
import {publish} from '../src/mevric.js';

const account='6b3119f635998a42fe2e60fc';
const workspace='6b31168e35998a42fe2e581d';
const job='1'.repeat(24), id='2'.repeat(24);
const title='U.S. senators advance major new national security bill';
const source='https://www.foxnews.com/politics/bill';
const text=title+'\n'+source+'\n#News';
const post=(state='scheduled',post_link?:string)=>({id,account_id:account,text,state,post_link});
const response=(body:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(body),{status,headers});
let dir:string,key:string,path:string;
let old:NodeJS.ProcessEnv;
beforeEach(()=>{
  old={...process.env};
  dir=mkdtempSync(join(tmpdir(),'mevric-publer-')); key=join(dir,'key');path=join(dir,'db');
  writeFileSync(key,'x'.repeat(48),{mode:0o600});
  Object.assign(process.env,{MEVRIC_PUBLISH_PROVIDER:'publer',PUBLER_ACCOUNT_ID:account,PUBLER_WORKSPACE_ID:workspace,
    PUBLER_EXPECTED_USERNAME:'@MevricNews',PUBLER_KEY_FILE:key,MEVRIC_DATABASE_PATH:path,
    MEVRIC_PUBLER_CUTOVER_AT:new Date(Date.now()-120_000).toISOString(),MEVRIC_MEDIA_APPROVED:'false'});
});
afterEach(()=>{vi.restoreAllMocks();process.env=old;rmSync(dir,{recursive:true,force:true});});
function service(fetcher:typeof fetch) {return new MevricPubler(key,fetcher,async()=>{});}
describe('Mevric Publer adapter',()=>{
  it('uses one account and exact original link, polls job and verifies record',async()=>{
    let gotBody:any,jobRecorded:string|undefined;
    const fetcher=vi.fn(async (url:URL,options?:RequestInit)=>{
      expect((options?.headers as Record<string,string>)['Publer-Workspace-Id']).toBe(workspace);
      if(url.pathname.endsWith('/accounts')) return response([{id:account,username:'@MevricNews',provider:'twitter'}]);
      if(url.pathname.endsWith('/posts/schedule')) {gotBody=JSON.parse(String(options?.body));return response({job_id:job});}
      if(url.pathname.includes('/job_status/')) return response({status:'complete',payload:{failures:{}}});
      if(url.pathname.endsWith('/posts')) {expect(url.searchParams.get('account_ids[]')).toBe(account);expect(url.searchParams.get('query')).toBe(source);return response({posts:[post()]});}
      if(url.pathname.endsWith('/posts/'+id)) return response(post());
      throw Error('Unexpected request');
    }) as unknown as typeof fetch;
    const p=service(fetcher);await p.health();
    expect(await p.submit(text,source,value=>jobRecorded=value)).toEqual({id,state:'queued',link:undefined});
    expect(jobRecorded).toBe(job);
    expect(gotBody.bulk.posts).toHaveLength(1);
    expect(gotBody.bulk.posts[0].accounts).toHaveLength(1);
    expect(gotBody.bulk.posts[0].accounts[0].id).toBe(account);
    expect(Date.parse(gotBody.bulk.posts[0].accounts[0].scheduled_at)-Date.now()).toBeGreaterThan(60_000);
    expect(gotBody.bulk.posts[0].networks.twitter).toEqual({type:'status',text});
  });
  it('does not count completed job, missing post, wrong account or link as public',async()=>{
    const create=service(vi.fn(async(url:URL)=>{
      if(url.pathname.endsWith('/posts/schedule'))return response({job_id:job});
      if(url.pathname.includes('/job_status/'))return response({status:'complete',payload:{failures:{}}});
      return response({posts:[]});
    }) as unknown as typeof fetch);
    await expect(create.submit(text,source,()=>{})).rejects.toThrow('no verified post');
    const bad=service(vi.fn(async()=>response({...post(),account_id:'wrong'})) as unknown as typeof fetch);
    await expect(bad.get(id,text)).rejects.toThrow('mismatch');
    expect(()=>normalizePostState(post('published'))).toThrow('Unverified');
    expect(()=>normalizePostState(post('published','https://x.com/Other/status/123'))).toThrow('Unverified');
    expect(normalizePostState(post('published_posted','https://x.com/MevricNews/status/123'))).toBe('published');
    expect(normalizePostState(post('published','https://x.com/1737725812030185472/status/2135543510379983112'))).toBe('published');
    expect(()=>normalizePostState(post('published','https://x.com/1737725812030185473/status/123'))).toThrow('Unverified');
    expect(normalizePostState(post('failed'))).toBe('failed');
  });
  it('stops at a partially failed job rather than automatically retrying',async()=>{
    const fetcher=vi.fn(async(url:URL)=>url.pathname.includes('/job_status/')
      ? response({status:'complete',payload:{failures:{one:'invalid'}}}) : response({job_id:job}));
    const p=service(fetcher as unknown as typeof fetch);
    await expect(p.submit(text,source,()=>{})).rejects.toThrow('rejected');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('honors provider 429 Retry-After (minimum two minutes)',async()=>{
    const p=service(vi.fn(async()=>response({},429,{'Retry-After':'600'})) as unknown as typeof fetch);
    try {await p.health();throw Error('expected failure');} catch(e) {expect(e).toBeInstanceOf(PublerError);expect((e as PublerError).retryAt).toBeGreaterThan(Date.now()+590_000);}
  });
});

async function seed(when=Date.now()-1_000){
  await publish(true);
  const db=new Database(path);db.prepare('INSERT INTO stories(url,title,publisher,published_at) VALUES(?,?,?,?)').run(source,title,'Fox News',new Date(when).toISOString());db.close();
}
function row(){const db=new Database(path,{readonly:true});try{return db.prepare('SELECT * FROM stories WHERE url=?').get(source) as Record<string,unknown>;}finally{db.close();}}
function mockPublishApi(mode:'success'|'timeout'|'quota'){
  let created=0, publicState=false;
  const mock=vi.spyOn(globalThis,'fetch').mockImplementation(async(url,options)=>{
    const address=String(url);
    if(address===source)return new Response('<meta property="og:title" content="'+title+'">',{headers:{'content-type':'text/html'}});
    if(address.includes('/accounts'))return response([{id:account,username:'@MevricNews',provider:'twitter'}]);
    if(address.includes('/posts/schedule')){
      created++;expect(row().status).toBe('attempted');expect(row().publer_text).toBe(text);
      if(mode==='timeout')throw Error('timeout after sending');
      if(mode==='quota')return response({},429,{'Retry-After':'600'});
      return response({job_id:job});
    }
    if(address.includes('/job_status/'))return response({status:'complete',payload:{failures:{}}});
    const p=publicState?post('published','https://x.com/MevricNews/status/123'):post();
    if(address.includes('/posts/'+id))return response(p);
    if(address.includes('/posts?'))return response({posts:created&&mode==='success'?[p]:[]});
    throw Error('Unexpected call');
  });
  return {mock,get created(){return created;},public(){publicState=true;}};
}
describe('Mevric durable publishing and reconciliation',()=>{
  it('claims before send, stores job and namespaced ID, then reconciles verified publication',async()=>{
    await seed();const api=mockPublishApi('success');
    await publish(false);
    expect(row()).toMatchObject({status:'queued',provider_id:'publer:'+id,publer_job_id:job,publer_text:text});
    api.public();
    const db=new Database(path);db.prepare("UPDATE mevric_publer_control SET value=0 WHERE key='reconcileAt'").run();db.close();
    await publish(false);
    expect(api.created).toBe(1);
    expect(row()).toMatchObject({status:'published',publer_link:'https://x.com/MevricNews/status/123'});
  });
  it('holds ambiguous timeout durably without replay',async()=>{
    await seed();const api=mockPublishApi('timeout');
    await expect(publish(false)).rejects.toThrow('outcome unknown');
    expect(row().status).toBe('attempted');
    await publish(false);
    expect(api.created).toBe(1);
  });
  it('holds quota and makes no further provider calls during cooldown',async()=>{
    await seed();const api=mockPublishApi('quota');
    await expect(publish(false)).rejects.toThrow('quota');
    expect(row().status).toBe('attempted');
    const n=api.mock.mock.calls.length;
    await publish(false);expect(api.mock.mock.calls.length).toBe(n);
    expect(api.created).toBe(1);
  });
  it('does not replay pre-cutover fresh backlog or create on dry run',async()=>{
    await seed(Date.now()-180_000);const api=mockPublishApi('success');
    await publish(true);await publish(false);
    expect(api.created).toBe(0);
    expect(row().status).toBe('new');
    expect(api.mock).not.toHaveBeenCalled();
  });
});
