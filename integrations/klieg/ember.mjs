import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
export const SOURCE='https://ember-energy.org/data/yearly-electricity-data/';
export const CSV_URL='https://files.ember-energy.org/public-downloads/generation/outputs/release_generation_yearly_global.csv';
const MAX=20*1024*1024;
export function parseCsv(text){
 const rows=[];let row=[],field='',quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++;}else if(c==='"')quoted=false;else field+=c;}
  else if(c==='"'&&field==='')quoted=true;
  else if(c===','){row.push(field);field='';}
  else if(c==='\n'){row.push(field.replace(/\r$/,''));rows.push(row);row=[];field='';}else field+=c;
 }
 if(quoted)throw Error('Unclosed CSV quote');if(row.length||field){row.push(field.replace(/\r$/,''));rows.push(row);}
 return rows;
}
export function hydroRanking(csv,year,count=5){
 if(!Number.isInteger(count)||count<5||count>50)throw Error('Invalid ranking length');
 if(!/^20\d\d$/.test(String(year)))throw Error('Invalid common year');
 const [header,...rows]=parseCsv(csv);const names=['Area','ISO 3 code','Year','Area type','Electricity source','Share of generation (%)'];
 const indices=names.map(n=>header.indexOf(n));if(indices.some(i=>i<0))throw Error('Unexpected Ember schema');
 const totalAreas=new Set(),values=new Map();
 for(const r of rows){
  if(r.length!==header.length)throw Error('Malformed CSV row');
  const [name,code,y,type,source,share]=indices.map(i=>r[i]);
  if(type!=='Country or economy'||!code||!name||y!==String(year))continue;
  totalAreas.add(code);
  if(source!=='Hydro'||share==='')continue;
  const n=Number(share);if(!Number.isFinite(n)||n<0||n>100)throw Error('Invalid share');
  if(values.has(code))throw Error('Duplicate country-year metric');
  values.set(code,{name,code,value:n});
 }
 // Require at least 150 geographies so a partial recent year cannot masquerade as a global ranking.
 if(values.size<150||values.size<totalAreas.size*.85)throw Error('Incomplete annual dataset');
 const sorted=[...values.values()].sort((a,b)=>b.value-a.value||a.code.localeCompare(b.code));
 const ranked=sorted.slice(0,count).map((r,i)=>({...r,rank:i&&r.value===sorted[i-1].value?sorted.findIndex(x=>x.value===r.value)+1:i+1}));
 const txt=`Highest hydropower share of electricity generation (${year})\n\n`+ranked.map(r=>`${r.rank}. ${r.name}: ${r.value.toFixed(2)}%`).join('\n')+`\n\nSource: Ember (${values.size} economies)\n${SOURCE}`;
 if(count===5&&[...txt].length>280)throw Error('Editorial shortening required');
 return {id:createHash('sha256').update('ember:hydro:'+year+JSON.stringify(ranked)).digest('hex'),year,source:SOURCE,sourceLicense:'CC BY 4.0',observed:values.size,ranked,text:txt};
}
async function download(fetcher){
 const r=await fetcher(CSV_URL,{signal:AbortSignal.timeout(30000),redirect:'error'});if(!r.ok||Number(r.headers.get('content-length'))>MAX)throw Error('Ember download unavailable');
 let size=0;const chunks=[];for await(const c of r.body){size+=c.length;if(size>MAX)throw Error('Dataset exceeds limit');chunks.push(c);}return Buffer.concat(chunks).toString('utf8');
}
export async function makeHydroRanking({year,path,count=5,fetcher=globalThis.fetch}){return hydroRanking(path?await readFile(path,'utf8'):await download(fetcher),year,count);}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [year,path]=process.argv.slice(2);console.log(JSON.stringify(await makeHydroRanking({year,path}),null,2));
}
