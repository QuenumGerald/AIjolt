// Independent publisher feeds, using only direct publisher article URLs.
// Keep general-news mode unchanged. No aggregation, pay-to-click picks, or betting links.
export const sportsFeeds = [
  ...['football','formula1','tennis','basketball','american-football','boxing','mixed-martial-arts','rugby-union','cricket'].map(sport => ({url:`https://feeds.bbci.co.uk/sport/${sport}/rss.xml`,publisher:'BBC'})),
  ...['sport','football','sport/nba','sport/nfl','sport/tennis'].map(path=>({url:`https://www.theguardian.com/${path}/rss`,publisher:'Guardian Sport'})),
  ...['12040','12028'].map(id=>({url:`https://www.skysports.com/rss/${id}`,publisher:'Sky Sports'})),
  {url:'https://www.motorsport.com/rss/f1/news/',publisher:'Motorsport'},
  {url:'https://www.espn.com/espn/rss/news',publisher:'ESPN'},
  ...['nfl','nba','nhl','mlb','soccer','tennis','ncf','ncb','mma','boxing','golf','wnba','rpm'].map(sport=>({url:`https://www.espn.com/espn/rss/${sport}/news`,publisher:'ESPN'})),
  {url:'https://www.cbssports.com/rss/headlines/',publisher:'CBS Sports'},
  ...['nfl','nba','nhl','mlb','soccer','college-football','college-basketball','golf'].map(sport=>({url:`https://www.cbssports.com/rss/headlines/${sport}/`,publisher:'CBS Sports'})),
  {url:'https://www.independent.co.uk/sport/rss',publisher:'Independent Sport'},
  ...['football','cricket','tennis','rugby','boxing'].map(sport=>({url:`https://www.independent.co.uk/sport/${sport}/rss`,publisher:'Independent Sport'})),
  {url:'https://www.mlb.com/feeds/news/rss.xml',publisher:'MLB'},
];
export const newSportsPublishers = ['ESPN','CBS Sports','Independent Sport','MLB'];
export function isTrustedSportsArticle(url:URL,publisher:string):boolean {
  const h=url.hostname.toLowerCase(), p=url.pathname;
  if(publisher==='Guardian Sport')return h==='www.theguardian.com'&&/^\/(sport|football)\//.test(p);
  if(publisher==='Sky Sports')return h==='www.skysports.com'&&/\/news\//.test(p);
  if(publisher==='Motorsport')return h==='www.motorsport.com'&&p.startsWith('/f1/news/');
  if(publisher==='BBC')return ['www.bbc.co.uk','www.bbc.com'].includes(h)&&p.startsWith('/sport/');
  if(publisher==='ESPN')return h==='www.espn.com'&&/^\/(?:nfl|nba|nhl|mlb|soccer|tennis|college-football|mens-college-basketball|womens-college-basketball|wnba|mma|boxing|golf|racing(?:\/(?:nascar|f1))?)\/story\/_\/id\/\d+\//.test(p);
  if(publisher==='CBS Sports')return h==='www.cbssports.com'&&/^\/(?:nfl|nba|nhl|mlb|soccer|college-football|college-basketball|golf|tennis|mma|boxing|wnba)\/news\/[^/]+\/?$/.test(p);
  if(publisher==='Independent Sport')return h==='www.independent.co.uk'&&/^\/sport\/(?:football|cricket|tennis|rugby|boxing|golf|motor-racing|f1|racing)\/.+-b\d+\.html$/.test(p);
  if(publisher==='MLB')return h==='www.mlb.com'&&/^\/news\/[^/]+\/?$/.test(p);
  return false;
}
export function assessSportsHeadline(title:string,url:string) {
  // Reject commercial wagering, tips, odds, watching instructions and stale
  // evergreen lists without widening the existing editorial selection.
  const nonNews=/\b(?:quiz|podcast|watch(?: live| online)?|how to (?:watch|stream)|live stream|betting|sportsbook|promo code|best bets|predictions?|fantasy(?: sports| football| baseball| basketball)?|power rankings|picks(?: and|,|:| for)|odds|bracketology|buy tickets|TV channels?|free stream|what time is)\b/i;
  const nonNewsPath=/\b(?:betting|sportsbook|promo-code|best-bets|predictions?|fantasy|power-rankings|how-to-watch|live-stream|tv-channels?)\b/i;
  return {eligible:!nonNews.test(title)&&!nonNewsPath.test(new URL(url).pathname),priority:/\b(?:wins?|won|beats?|defeats?|signs?|confirmed|record|champion|injury|final)\b/i.test(title)?120:80,reason:'sports'};
}
