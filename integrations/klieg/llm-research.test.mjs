import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCandidate,research} from './llm-research.mjs';
const proposal={topic:'A ranking',year:2022,source_url:'https://example.org/data',indicator_id:null,predicted_top_five:Array.from({length:5},(_,i)=>({country:'Example '+i,value:i}))};
test('LLM proposals never become publishable',()=>{
 assert.equal(parseCandidate(JSON.stringify(proposal)).publishable,false);
 assert.equal(parseCandidate(JSON.stringify(proposal)).verification,'unverified');
 assert.throws(()=>parseCandidate(''),/Empty/);
 assert.throws(()=>parseCandidate(JSON.stringify({...proposal,source_url:'file:///etc/passwd'})),/Invalid source/);
});
test('bounded non-reasoning model request rejects empty final answer',async()=>{
 await assert.rejects(research({base:'https://api.gmi-serving.com/v1',model:'fake',key:'test',fetcher:async(url,request)=>{
 const body=JSON.parse(request.body);assert.equal(body.max_tokens,650);assert.equal(body.thinking.type,'disabled');
 return new Response(JSON.stringify({choices:[{message:{content:''}}]}),{status:200});
 }}),/Empty/);
});
test('Luna uses its bounded documented non-reasoning parameters',async()=>{
 const j=await research({base:'https://api.gmi-serving.com/v1',key:'test',fetcher:async(url,request)=>{
 const body=JSON.parse(request.body);assert.equal(body.model,'openai/gpt-6-luna');assert.equal(body.max_completion_tokens,500);assert.equal(body.reasoning_effort,'none');assert.equal(body.thinking,undefined);
 return new Response(JSON.stringify({model:'gpt-6-luna',choices:[{message:{content:JSON.stringify(proposal)}}]}),{status:200});
 }}); assert.equal(j.candidate.publishable,false);
});
