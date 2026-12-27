import {describe,it,expect,vi} from 'vitest';
import Database from 'better-sqlite3';
import {sportsFeeds,isTrustedSportsArticle,assessSportsHeadline,newSportsPublishers} from '../src/mevric-sports.js';
const fixtures=[
 {publisher:'ESPN',url:'https://www.espn.com/nba/story/_/id/12345/championship-final',title:"Team's captain confirms championship win"},
 {publisher:'CBS Sports',url:'https://www.cbssports.com/nfl/news/team-signs-new-player/',title:'Team signs new player before final'},
 {publisher:'Independent Sport',url:'https://www.independent.co.uk/sport/football/club-wins-final-b1234567.html',title:'Club wins final after scoring twice'},
 {publisher:'MLB',url:'https://www.mlb.com/news/player-sets-record',title:'Player sets new league record'},
];
describe('Verified sports source expansion',()=>{
  it('only accepts direct, publisher-specific sports article URLs, not betting sections, impersonators or other accounts',()=>{
    for (const f of fixtures) expect(isTrustedSportsArticle(new URL(f.url),f.publisher)).toBe(true);
    for (const f of [
      {publisher:'ESPN',url:'https://www.espn.com.evil.example/nba/story/_/id/12345/news'},
      {publisher:'ESPN',url:'https://www.espn.com/espn/feature/story/_/page/bracketology/foo'},
      {publisher:'CBS Sports',url:'https://www.cbssports.com/betting/news/foo/'},
      {publisher:'CBS Sports',url:'https://www.cbssports.com/prediction/news/foo/'},
      {publisher:'Independent Sport',url:'https://www.independent.co.uk/news/world/bar-b1234567.html'},
      {publisher:'MLB',url:'https://www.mlb.com/tickets'},
    ])expect(isTrustedSportsArticle(new URL(f.url),f.publisher)).toBe(false);
    expect(newSportsPublishers.every(p=>sportsFeeds.some(f=>f.publisher===p))).toBe(true);
  });
  it('excludes betting, watch guides, predictions, fantasy and commercial picks, while keeping confirmed outcomes',()=>{
    const url=fixtures[0].url;
    for(const title of ['NFL predictions for next game','Best bets for Saturday','How to watch the game','Fantasy football week 16','Power rankings','Sportsbook promo code','Betting odds']) expect(assessSportsHeadline(title,url).eligible).toBe(false);
    expect(assessSportsHeadline('Team wins league championship',url).eligible).toBe(true);
    expect(assessSportsHeadline('Team faces rivals',url.replace('championship-final','betting-preview')).eligible).toBe(false);
  });
  it('sports candidates have real source links and original verified titles; general news rejects expanded publishers',async()=>{
    const old=process.env.MEVRIC_TOPIC;process.env.MEVRIC_TOPIC='sports';vi.resetModules();
    try{
      const m=await import('../src/mevric.js');const now=Date.now();const publishedAt=new Date(now-60_000).toISOString();
      const db=new Database(':memory:');db.exec("CREATE TABLE stories(url TEXT PRIMARY KEY,title TEXT,publisher TEXT,published_at TEXT,status TEXT DEFAULT 'new',media_url TEXT,media_kind TEXT,attempted_at TEXT,post_kind TEXT)");
      try{
        for(const f of fixtures){const xml='<rss><item><title><![CDATA['+f.title+']]></title><link>'+f.url+'</link><pubDate>'+publishedAt+'</pubDate></item></rss>';
          const parsed=m.parseFeed(xml,now,f.publisher);expect(parsed).toHaveLength(1);expect(m.formatPost(parsed[0])).toBe(f.title+'\n'+f.url+'\n#Sports');
          expect(m.selectEditorialStory(db,now)).toBeUndefined();db.prepare('INSERT INTO stories(url,title,publisher,published_at) VALUES(?,?,?,?)').run(f.url,f.title,f.publisher,publishedAt);expect(m.selectEditorialStory(db,now)?.url).toBe(f.url);db.exec('DELETE FROM stories');}
        expect(m.parseFeed('<rss><item><title>Scores from today</title><link>https://www.cbssports.com/betting/news/foo/</link><pubDate>'+publishedAt+'</pubDate></item></rss>',now,'CBS Sports')).toHaveLength(0);
        const spy=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response('<meta property="og:title" content="'+fixtures[0].title+'">',{headers:{'content-type':'text/html'}}));
        expect(await m.verifyArticleHeadline({...fixtures[0],publishedAt})).toBe(true);spy.mockRestore();
      }finally{db.close();}
      delete process.env.MEVRIC_TOPIC;vi.resetModules();const news=await import('../src/mevric.js');
      expect(news.parseFeed('<rss><item><title>'+fixtures[0].title+'</title><link>'+fixtures[0].url+'</link><pubDate>'+publishedAt+'</pubDate></item></rss>',now,'ESPN')).toHaveLength(0);
    }finally{if(old===undefined)delete process.env.MEVRIC_TOPIC;else process.env.MEVRIC_TOPIC=old;vi.restoreAllMocks();vi.resetModules();}
  });
});
