// Independent publisher feeds, using only direct publisher article URLs.
// Keep general-news mode unchanged. No aggregation, pay-to-click picks, or betting links.
export const sportsFeeds = [
  ...['football','formula1','tennis','basketball','american-football','boxing','mixed-martial-arts','rugby-union','cricket'].map(sport => ({url:`https://feeds.bbci.co.uk/sport/${sport}/rss.xml`,publisher:'BBC'})),
  ...['sport','football','sport/nba','sport/nfl','sport/tennis'].map(path=>({url:`https://www.theguardian.com/${path}/rss`,publisher:'Guardian Sport'})),
  ...['12040','12028'].map(id=>({url:`https://www.skysports.com/rss/${id}`,publisher:'Sky Sports'})),
  {url:'https://www.motorsport.com/rss/f1/news/',publisher:'Motorsport'},
  {url:'https://www.cbssports.com/rss/headlines/',publisher:'CBS Sports'},
  ...['nfl','nba','nhl','mlb','soccer','college-football','college-basketball','golf'].map(sport=>({url:`https://www.cbssports.com/rss/headlines/${sport}/`,publisher:'CBS Sports'})),
  {url:'https://www.independent.co.uk/sport/rss',publisher:'Independent Sport'},
  ...['football','cricket','tennis','rugby','boxing'].map(sport=>({url:`https://www.independent.co.uk/sport/${sport}/rss`,publisher:'Independent Sport'})),
  {url:'https://www.sportingnews.com/us/rss',publisher:'Sporting News'},
  {url:'https://www.cyclingnews.com/rss/',publisher:'Cycling News'},
  {url:'https://www.autosport.com/rss/feed/all',publisher:'Autosport'},
  {url:'https://www.football-espana.net/feed',publisher:'Football Espana'},
  {url:'https://football-italia.net/feed/',publisher:'Football Italia'},
  {url:'https://www.getfootballnewsfrance.com/feed/',publisher:'Get French Football News'},
  {url:'https://www.bbc.co.uk/sport/rss.xml',publisher:'BBC'},
  ...['sport/cricket','sport/rugby-union','sport/boxing','sport/golf','sport/mlb','sport/motorsports'].map(path=>({url:`https://www.theguardian.com/${path}/rss`,publisher:'Guardian Sport'})),
];
export const newSportsPublishers = ['CBS Sports','Independent Sport','Sporting News','Cycling News','Autosport','Football Espana','Football Italia','Get French Football News'];
export function isTrustedSportsArticle(url:URL,publisher:string):boolean {
  const h=url.hostname.toLowerCase(), p=url.pathname;
  if(publisher==='Guardian Sport')return h==='www.theguardian.com'&&/^\/(sport|football)\//.test(p);
  if(publisher==='Sky Sports')return h==='www.skysports.com'&&/\/news\//.test(p);
  if(publisher==='Motorsport')return h==='www.motorsport.com'&&p.startsWith('/f1/news/');
  if(publisher==='BBC')return ['www.bbc.co.uk','www.bbc.com'].includes(h)&&p.startsWith('/sport/');
  if(publisher==='CBS Sports')return h==='www.cbssports.com'&&/^\/(?:nfl|nba|nhl|mlb|soccer|college-football|college-basketball|golf|tennis|mma|boxing|wnba)\/news\/[^/]+\/?$/.test(p);
  if(publisher==='Independent Sport')return h==='www.independent.co.uk'&&/^\/sport\/(?:football|cricket|tennis|rugby|boxing|golf|motor-racing|f1|racing)\/.+-b\d+\.html$/.test(p);
  if(publisher==='Sporting News')return h==='www.sportingnews.com'&&/^\/us\/(?:nfl|nba|mlb|nhl|soccer|tennis|golf|boxing|mma|ncaa-football|ncaa-basketball)(?:\/[^/]+){0,2}\/news\/[^/]+\/[a-f0-9]{20,30}\/?$/.test(p);
  if(publisher==='Cycling News')return h==='www.cyclingnews.com'&&(/^\/news\/[^/]+\/?$/.test(p)||/^\/races\/[^/]+\/[^/]+\/results\/?$/.test(p));
  if(publisher==='Autosport')return h==='www.autosport.com'&&/^\/(?:f1|motogp|nascar|wec|wrc|indycar|formula-e|f2|f3|gt)\/news\/[^/]+\/\d+\/?$/.test(p);
  if(publisher==='Football Espana')return h==='www.football-espana.net'&&/^\/20\d{2}\/\d{2}\/\d{2}\/[^/]+\/?$/.test(p);
  if(publisher==='Football Italia')return h==='football-italia.net'&&/^\/[^/]+\/$/.test(p);
  if(publisher==='Get French Football News')return h==='www.getfootballnewsfrance.com'&&/^\/20\d{2}\/[^/]+\/$/.test(p);
  return false;
}
export function assessSportsHeadline(title:string,url:string) {
  // Reject commercial wagering, tips, odds, watching instructions and stale
  // evergreen lists without widening the existing editorial selection.
  const nonNews=/\b(?:quiz|podcast|watch(?: live| online)?|how to (?:watch|stream)|live stream|betting|sportsbook|promo code|best bets|predictions?|fantasy(?: sports| football| baseball| basketball)?|power rankings|picks(?: and|,|:| for)|odds|bracketology|buy tickets|TV channels?|free stream|what time is)\b/i;
  const rumour=/\b(?:transfer rumou?rs?|rumou?red|reportedly|could (?:join|sign|leave|move)|linked with|linked to|transfer gossip|dream move|secret weapon)\b/i;
  const nonNewsPath=/\b(?:betting|sportsbook|promo-code|best-bets|predictions?|fantasy|power-rankings|how-to-watch|live-stream|tv-channels?)\b/i;
  return {eligible:!nonNews.test(title)&&!rumour.test(title)&&!nonNewsPath.test(new URL(url).pathname),priority:/\b(?:wins?|won|beats?|defeats?|signs?|confirmed|record|champion|injury|final)\b/i.test(title)?120:80,reason:'sports'};
}
