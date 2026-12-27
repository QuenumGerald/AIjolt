import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {markCoverageVerified} from './catalog.mjs';
import {makeRanking,INDICATORS} from './worldbank.mjs';

// Intentionally limited to existing, unit-tested ranking adapters. This is
// independent of scheduling, and does not attempt arbitrary metadata URLs.
export async function validateWorldBankCatalog(catalog,{rank=makeRanking,limit=20,now=new Date()}={}){
 if(!Number.isInteger(limit)||limit<1||limit>20)throw Error('Coverage check limited to 20 known indicators');
 const topics=[...catalog.topics],rejected=[];
 for(const t of topics.filter(t=>t.status==='metadata_verified'&&t.source.provider==='worldbank'&&Object.hasOwn(INDICATORS,t.source.id)).slice(0,limit)){
  let reason;
  for(const year of [now.getUTCFullYear()-1,now.getUTCFullYear()-2,now.getUTCFullYear()-3,now.getUTCFullYear()-4])try{
   const r=await rank({indicator:t.source.id,year,count:20});
   const validated=markCoverageVerified(t,{datasetId:r.indicator,sourceUrl:r.source,year:r.year,
    observedCountries:r.coverage.observed,eligibleCountries:r.coverage.eligible,unit:r.unit,dimensionsResolved:true,
    commonYear:true,aggregatesExcluded:true,duplicatesExcluded:true,verifiedAt:now.toISOString(),dataHash:r.id});
   topics[topics.indexOf(t)]=validated;reason=null;break;
  }catch(e){reason=e.message;}
  if(reason)rejected.push({topic:t.topicKey,reason});
 }
 return {...catalog,topics,coverageCheckedAt:now.toISOString(),coverageRejected:rejected};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [input,output]=process.argv.slice(2);
 if(!input||!output)throw Error('Usage: catalog-validate.mjs INPUT OUTPUT');
 const checked=await validateWorldBankCatalog(JSON.parse(await readFile(input,'utf8')));
 await writeFile(output,JSON.stringify(checked)+'\n');
 console.log(JSON.stringify({total:checked.topics.length,coverageVerified:checked.topics.filter(t=>t.status==='coverage_verified').length,rejected:checked.coverageRejected}));
}
