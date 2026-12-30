// Pure preview: no provider calls, scheduling, uploading or posting.
import {renderVerified,topics} from './queue.mjs';
import {videoCaption} from './video/dataset.mjs';
import {INDICATORS} from './worldbank.mjs';
import {euroSpec,euroSource} from './eurostat.mjs';
import {censusSpec,CENSUS_SOURCE} from './census.mjs';
import {nasaSpec} from './nasa.mjs';
const MAX=500, MAX_PARTS=25, DAY=86400000;
const rankLine=/^\d+\. /;
function fresh(date,now){const age=now-Date.parse(date);return Number.isFinite(age)&&age>=0&&age<=7*DAY;}
function validText(text){return typeof text==='string'&&text.trim()&&text.length<=MAX;}
export function threadsRankingParts(candidate,{now=Date.now()}={}){
 const topic=topics.find(t=>t.indicator===candidate?.topic);
 if(!topic||!fresh(candidate.verifiedAt,now))throw Error('Missing or stale verified ranking');
 const original=renderVerified(topic,candidate.data,candidate.hook??'ranking',candidate.teaser);
 if(JSON.stringify(original)!==JSON.stringify(candidate.posts))throw Error('Ranking evidence mismatch');
 const rankingPosts=original.filter(p=>p.split('\n').some(l=>rankLine.test(l)));
 const rows=rankingPosts.flatMap(p=>p.split('\n').filter(l=>rankLine.test(l)));
 if(rows.length!==candidate.data.ranked.length)throw Error('Ranking row loss');
 const header=rankingPosts[0].split('\n').filter(l=>l.trim()&&!rankLine.test(l)&&l!=='Show more ↓').join('\n').replace(/ \(\d+\/\d+\)$/,'');
 // Put the measurement definition next to the title, not in a source block.
 // Keep credit only when required by the source; evidence remains unchanged.
 const spec=INDICATORS[topic.indicator]||euroSpec(topic.indicator)||censusSpec(topic.indicator)||nasaSpec(topic.indicator);
 const note=spec.unit;
 const chunks=[];let current=header+(note?'\n'+note:'')+'\n\n';
 for(const row of rows){const combined=current+(current.endsWith('\n')?'':'\n')+row;
  if(combined.length>MAX-12){if(!current.split('\n').some(l=>rankLine.test(l)))throw Error('Cannot fit ranking row');chunks.push(current.trim());current='↳\n\n'+row;}else current=combined;}
 if(current.split('\n').some(l=>rankLine.test(l)))chunks.push(current.trim());
 const parts=chunks.map((p,i)=>p.replace(/^(.*?)(\n|$)/,(_,line,end)=>line+` (${i+1}/${chunks.length})`+end));
 const credits=original.filter(p=>!p.split('\n').some(l=>rankLine.test(l))).flatMap(p=>p.split('\n')).filter(l=>l.trim()&&l!==note);
 // Eurostat requires acknowledgement, not its long API URL. All other
 // required credits and license links remain exactly as verified.
 if(euroSpec(topic.indicator)){if(!credits.includes('Eurostat'))throw Error('Missing Eurostat attribution');parts.push('Eurostat');}
 else if(!censusSpec(topic.indicator)&&credits.length)parts.push(credits.join(' · '));
 if(parts.length>MAX_PARTS||!parts.every(validText))throw Error('Threads content exceeds limit');
 return parts;
}
function checkAccount(account){
 if(!account||account.provider!=='threads'||account.locked!==false||!/^[a-f0-9]{24}$/i.test(account.id)||typeof account.username!=='string'||!account.username.trim())throw Error('Explicit unlocked Threads profile required');
 return account.id;
}
export function threadsDraftPayload(account,parts,{media}={}){
 const id=checkAccount(account);if(!Array.isArray(parts)||!parts.length||parts.length>MAX_PARTS||!parts.every(validText))throw Error('Invalid Threads content');
 if(media&&(parts.length!==1||media.type!=='video'||!/^[a-f0-9]{24}$/i.test(media.id)||!Array.isArray(media.thumbnails)||!media.thumbnails.length||(media.validity?.threads!==true&&media.validity?.threads?.video!==true)))throw Error('Threads compatible media not verified');
 const target={id,...(parts.length>1?{comments:parts.slice(1).map(text=>({text}))}:{})};
 const content={type:media?'video':'status',text:parts[0],...(media?{media:[{id:media.id,thumbnails:media.thumbnails,default_thumbnail:0}]}:{})};
 return {bulk:{state:'draft',posts:[{networks:{threads:content},accounts:[target]}]}};
}
export function threadsVideoCaption(dataset,{now=Date.now()}={}){
 if(!fresh(dataset?.verifiedAt,now))throw Error('Missing or stale video evidence');
 // Validate first. Keep essential context (including interpolation and
 // comparable-series scope), but shorten/omit optional source references.
 const verified=videoCaption(dataset);
 const split=verified.lastIndexOf(' Source: ');
 if(split<0)throw Error('Missing caption evidence');
 const main=verified.slice(0,split);
 let credit=verified.slice(split+9);
 if(censusSpec(dataset.topic)&&dataset.source.name==='US Census'&&dataset.source.url===CENSUS_SOURCE)credit='';
 else if(euroSpec(dataset.topic)&&dataset.source.name==='Eurostat'&&dataset.mode==='reveal'&&dataset.source.url===euroSource(euroSpec(dataset.topic),dataset.series[0].year))credit='Eurostat';
 else if(dataset.source.license==='CC BY 4.0')credit+=' · https://creativecommons.org/licenses/by/4.0/';
 const caption=main+(credit?'\n\n'+credit:'');
 if(!validText(caption))throw Error('Threads video caption exceeds limit');return caption;
}
