// Read-only live feed + article validation. Never opens a DB or publishes.
// MEVRIC_TOPIC=sports node scripts/mevric-source-check.mjs
import {feeds,parseFeed,verifyArticleHeadline,formatPost} from '../dist/mevric.js';
import {assessSportsHeadline,newSportsPublishers} from '../dist/mevric-sports.js';
import {isSameNewsEvent,materialEventUpdate} from '../dist/mevric-editorial.js';
if(process.env.MEVRIC_TOPIC!=='sports')throw Error('Use MEVRIC_TOPIC=sports');
const mapLimited=async(items,n,fn)=>{const rest=[...items],results=[];await Promise.all(Array.from({length:Math.min(n,rest.length)},async()=>{while(rest.length){const item=rest.shift();results.push(await fn(item));}}));return results;};
const now=Date.now();
const feedResults=await mapLimited(feeds,6,async f=>{try{const r=await fetch(f.url,{signal:AbortSignal.timeout(7000),headers:{'user-agent':'Mevric/1.0 (news reader)'}});if(!r.ok)throw Error('HTTP '+r.status);return {...f,ok:true,stories:parseFeed(await r.text(),now,f.publisher)};}catch(e){return {...f,ok:false,stories:[],error:e.name};}});
const unique=new Map();for(const result of feedResults)for(const s of result.stories)unique.set(s.url,s);
const good=[...unique.values()].filter(s=>assessSportsHeadline(s.title,s.url).eligible&&!!formatPost(s)).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
const verified=await mapLimited(good,4,async s=>({...s,verified:await verifyArticleHeadline(s)}));
const stats={};for(const f of feedResults){const t=stats[f.publisher]??={feeds:0,feedOK:0,freshUnique:0,editorialAndLength:0,verified:0};t.feeds++;if(f.ok)t.feedOK++;}for(const s of unique.values())stats[s.publisher].freshUnique++;for(const s of verified){stats[s.publisher].editorialAndLength++;if(s.verified)stats[s.publisher].verified++;}
const eventDistinct=[];for(const s of verified.filter(s=>s.verified).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt))){const matches=eventDistinct.filter(other=>isSameNewsEvent(s,other));if(matches.length<4&&materialEventUpdate(s,matches))eventDistinct.push(s);}
console.log(JSON.stringify({checkedAt:new Date(now).toISOString(),feedResults:feedResults.map(({publisher,url,ok,stories,error})=>({publisher,url,ok,fresh:stories.length,error})),stats,totals:{freshUnique:unique.size,filtered:good.length,verified:verified.filter(s=>s.verified).length,eventDistinct:eventDistinct.length,newVerified:verified.filter(s=>s.verified&&newSportsPublishers.includes(s.publisher)).length,newSince1h:verified.filter(s=>s.verified&&newSportsPublishers.includes(s.publisher)&&now-Date.parse(s.publishedAt)<=3600000).length}},null,2));
