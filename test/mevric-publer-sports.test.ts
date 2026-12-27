import {describe,it,expect,vi} from 'vitest';
import Database from 'better-sqlite3';
describe('Mevric deployed sports profile',()=>{
  it('retains the live sports filters, original URL and 90/24h pacing without publishing', async()=>{
    const old=process.env.MEVRIC_TOPIC;
    process.env.MEVRIC_TOPIC='sports';vi.resetModules();
    try {
      const m=await import('../src/mevric.js');
      expect(m.MEVRIC_24H_POST_LIMIT).toBe(90);
      expect(m.MEVRIC_POST_SPACING_MINUTES).toBe(15);
      const now=Date.now(),date=new Date(now-60_000).toISOString();
      const make=(url:string,title:string,published=date)=>'<item><title>'+title+'</title><link>'+url+'</link><pubDate>'+published+'</pubDate></item>';
      const xml='<rss>'+make('https://www.theguardian.com/football/2026/dec/27/test','Team wins championship final')+make('https://www.theguardian.com/football/2026/dec/27/old','Old game', new Date(now-13*3600_000).toISOString())+'</rss>';
      const stories=m.parseFeed(xml,now,'Guardian Sport');
      expect(stories).toHaveLength(1);
      expect(m.formatPost(stories[0])).toBe('Team wins championship final\nhttps://www.theguardian.com/football/2026/dec/27/test\n#Sports');
      const db=new Database(':memory:');
      try{
        db.exec("CREATE TABLE stories(url TEXT PRIMARY KEY,title TEXT,publisher TEXT,published_at TEXT,status TEXT DEFAULT 'new',media_url TEXT,media_kind TEXT,attempted_at TEXT,post_kind TEXT)");
        const insert=db.prepare('INSERT INTO stories(url,title,publisher,published_at) VALUES(?,?,?,?)');
        for(const s of stories)insert.run(s.url,s.title,s.publisher,s.publishedAt);
        expect(m.selectEditorialStory(db,now,now-120_000)?.url).toBe(stories[0].url);
        expect(m.selectEditorialStory(db,now,now-30_000)).toBeUndefined();
      }finally{db.close();}
    }finally{if(old===undefined)delete process.env.MEVRIC_TOPIC;else process.env.MEVRIC_TOPIC=old;vi.resetModules();}
  });
});
