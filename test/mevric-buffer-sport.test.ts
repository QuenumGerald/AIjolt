import {it,expect,vi} from 'vitest';
import Database from 'better-sqlite3';
it('counts Publer history and Buffer attempts in the same five post rolling cap with four hour spacing',async()=>{
 vi.resetModules(); vi.stubEnv('MEVRIC_TOPIC','sports');
 const {publishingGate,MEVRIC_24H_POST_LIMIT,MEVRIC_POST_SPACING_MINUTES}=await import('../src/mevric.js');
 const db=new Database(':memory:'); db.exec('CREATE TABLE stories(status TEXT,attempted_at TEXT,post_kind TEXT)');
 try { const now=Date.now(); const ins=db.prepare('INSERT INTO stories VALUES(?,?,?)');
 expect(MEVRIC_24H_POST_LIMIT).toBe(5);expect(MEVRIC_POST_SPACING_MINUTES).toBe(240);
 for(let i=0;i<5;i++) ins.run(i%2?'queued':'published',new Date(now-(i*4+4)*3600000).toISOString(),'news');
 expect(publishingGate(db,now)).toMatchObject({allowed:false,count:5});
 db.exec('DELETE FROM stories');ins.run('published',new Date(now-239*60000).toISOString(),'news');
 expect(publishingGate(db,now)).toMatchObject({allowed:false,count:1});expect(publishingGate(db,now+60000)).toMatchObject({allowed:true,count:1});
 }finally{db.close();vi.unstubAllEnvs();vi.resetModules();}
});
