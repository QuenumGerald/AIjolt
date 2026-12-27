import {Publer} from './publer.mjs';
const client=new Publer({
  channel:process.env.PUBLER_CHANNEL,
  account:{id:process.env.PUBLER_ACCOUNT_ID,username:process.env.PUBLER_EXPECTED_USERNAME},
  workspace:process.env.PUBLER_WORKSPACE_ID,
  keyFile:process.env.PUBLER_KEY_FILE
});
console.log(await client.health());
for(const [label,fn] of [['post_insights',()=>client.insights()],['best_times',()=>client.bestTimes()]]){
 const r=await fn();console.log(label,'OK',label==='post_insights'?'total='+r.total:'');
}
