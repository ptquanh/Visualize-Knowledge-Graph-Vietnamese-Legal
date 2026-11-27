import assert from 'node:assert/strict';
import {waitForArtifact} from './wait.mjs';

const name='github-pages-100-2',id='15213581452',artifact={name,id:Number(id),size:1024};
let checks=0,calls=0,clock=0,delays=[];
const environment=()=>({name,id,log:()=>{},now:()=>clock,sleep:async ms=>{delays.push(ms);clock+=ms;}});
const check=(actual,expected,message)=>{checks++;assert.deepEqual(actual,expected,message);};
async function rejects(options,pattern,message){checks++;await assert.rejects(()=>waitForArtifact({...environment(),...options}),pattern,message);}

let client={listArtifacts:async (...args)=>{calls++;check(args,[],'SDK polling never passes findBy or selects the separate REST index');return {artifacts:[artifact]};}};
check(await waitForArtifact({...environment(),client}),artifact,'matching name and upload ID is ready');
check(calls,1,'an already visible artifact does not wait');
check(delays,[],'no fixed delay is imposed on a ready artifact');
calls=0;clock=0;delays=[];
client={listArtifacts:async()=>({artifacts:++calls<4?[{name:'github-pages-100-1',id:7}]:[artifact]})};
check(await waitForArtifact({...environment(),client}),artifact,'eventual visibility resolves without uploading again');
check(delays,[1000,2000,4000],'transient misses use bounded backoff');
check(calls,4,'polls stop as soon as the exact uploaded artifact appears');
await rejects({client:{listArtifacts:async()=>({artifacts:[artifact,{...artifact,id:3}]})}},/Multiple artifacts/,'duplicate exact names fail rather than choosing arbitrarily');
await rejects({client:{listArtifacts:async()=>({artifacts:[{...artifact,id:9}]})}},/ID different/,'an artifact from another upload cannot satisfy readiness');
await rejects({client:{listArtifacts:async()=>({})}},/invalid listing/,'malformed service results fail explicitly');
calls=0;clock=0;delays=[];
client={listArtifacts:async()=>{if(++calls===1)throw new Error('server response containing secrets');return{artifacts:[artifact]};}};
const messages=[];
check(await waitForArtifact({...environment(),client,log:message=>messages.push(message)}),artifact,'temporary SDK failure is retried');
check(messages.some(message=>message.includes('secrets')),false,'raw SDK errors are not exposed in diagnostics');
clock=0;delays=[];
await rejects({client:{listArtifacts:async()=>({artifacts:[]})},timeoutMs:2500},/not visible within 2.5s/,'eventual consistency wait has a hard overall deadline');
check(delays,[1000,1500],'final backoff cannot exceed remaining timeout');
await rejects({client:{listArtifacts:()=>new Promise(()=>{})},now:Date.now,sleep:ms=>new Promise(resolve=>setTimeout(resolve,ms)),timeoutMs:5},/not visible within 0.005s/,'an unresponsive SDK request is bounded too');
for(const badId of ['',undefined,'x',0,'1.1','9007199254740992']) await rejects({client,id:badId},/valid artifact_id/,'invalid upload ID rejected before lookup');
for(const timeoutMs of [NaN,0,-1,300001]) await rejects({client,timeoutMs},/timeout must be/,'invalid timeout rejected');
await rejects({client,name:'\nunsafe'},/single artifact name/,'multiline artifact name rejected');
console.log(JSON.stringify({checks,failed:0}));
