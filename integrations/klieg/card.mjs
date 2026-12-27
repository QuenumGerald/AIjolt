import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {INDICATORS} from './worldbank.mjs';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
export function makeCard(r) {
 const spec=INDICATORS[r.indicator];
 if(!spec||!Array.isArray(r.ranked)||r.ranked.length!==5||r.ranked.some(x=>typeof x.name!=='string'||!Number.isFinite(x.value)||!spec.valid(x.value)))throw Error('Invalid ranking');
 if(r.ranked.some((x,i)=>i>0&&x.value>r.ranked[i-1].value))throw Error('Ranking not ordered');
 const max=r.ranked[0].value;if(!(max>0))throw Error('Ranking is empty');
 const rows=r.ranked.map((x,i)=>{
 const y=245+i*130;
 return `<g><text x="74" y="${y}" font-size="33" font-weight="700" fill="#9cabb6">${String(x.rank??i+1).padStart(2,'0')}</text><text x="155" y="${y}" font-size="${Math.min(34,Math.floor(560/(x.name.length*.62)))}" font-weight="700">${esc(x.name)}</text><text x="1000" y="${y}" text-anchor="end" font-size="34" font-weight="700">${esc(spec.format(x.value))}</text><rect x="155" y="${y+24}" width="${Math.max(1,845*x.value/max)}" height="27" rx="4" fill="${i===0?'#d8fa62':'#6d9fac'}"/></g>`;
 }).join('');
 return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080"><rect width="1080" height="1080" fill="#101b25"/><g font-family="DejaVu Sans, sans-serif" fill="#f3f5f7"><text x="74" y="65" font-size="29" font-weight="700" fill="#d8fa62">KLIEG / DATA BRIEF</text><line x1="74" x2="1006" y1="87" y2="87" stroke="#68818e" stroke-width="1"/><text x="74" y="151" font-size="${Math.min(48,Math.floor(930/(spec.title.length*.64)))}" font-weight="700">${esc(spec.title)}</text><text x="74" y="190" font-size="26" fill="#a9bac5">${esc(r.year)} · ${esc(r.unit)}</text>${rows}<line x1="74" x2="1006" y1="924" y2="924" stroke="#68818e"/><text x="74" y="960" font-size="21">Source: World Bank, World Development Indicators</text><text x="74" y="995" font-size="20" fill="#a9bac5">${esc(r.coverage.observed)}/${esc(r.coverage.eligible)} economies with data · ${esc(r.indicator)}</text><text x="74" y="1030" font-size="19" fill="#a9bac5">${esc(r.source)}</text></g></svg>`;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [input,output]=process.argv.slice(2);
 if(!input||!output)throw Error('Usage: card.mjs ranking.json card.svg');
 const ranking=JSON.parse(await readFile(input,'utf8'));
 await writeFile(output,makeCard(ranking),{flag:'wx'});
}
