import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeList,normalizeCompetitors} from './health.mjs';
test('unknown count is not converted into zero',()=>{
 assert.equal(summarizeList({posts:[],total:null},'A').total,null);
 assert.equal(summarizeList({posts:[],total:0},'A').total,0);
 assert.throws(()=>summarizeList({posts:[{account_id:'B'}],total:1},'A'),/Unexpected account/);
});
test('competitors sync status stays explicit',()=>{
 assert.deepEqual(normalizeCompetitors([{name:'InfoX',username:'Info_X360',competitor_sync_in_queue:true}]),[{name:'InfoX',handle:'Info_X360',syncing:true}]);
});
