const test=require('node:test');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const engineUrl=pathToFileURL(resolve(__dirname,'../assets/js/study/engine.js')).href;
const providerUrl=pathToFileURL(resolve(__dirname,'../assets/js/study/providers.js')).href;
const planUrl=pathToFileURL(resolve(__dirname,'../assets/js/study/plan.js')).href;
let engine,providers,plan;
test('load study engine modules',async()=>{
  [engine,providers,plan]=await Promise.all([import(engineUrl),import(providerUrl),import(planUrl)]);
});

test('legacy pending Groq parts migrate only after a new Requesty key is configured',()=>{
  const job={source:'original',used:{groq:2},inputCaps:{groq:600},parts:[
    {start:0,end:4,provider:'groq',status:'pending'},
    {start:4,end:8,provider:'groq',status:'done',content:'done'}
  ]};
  assert.throws(()=>engine.migrateLegacyGroq(job,''),/Add and save a Requesty key/);
  assert.equal(job.parts[0].provider,'groq');
  assert.equal(engine.migrateLegacyGroq(job,'requesty-key'),true);
  assert.equal(job.parts[0].provider,'requesty');
  assert.equal(job.parts[1].provider,'groq');
  assert.equal(job.used.groq,undefined);
  assert.equal(job.inputCaps.groq,undefined);
  assert.equal(engine.migrateLegacyGroq(job,'requesty-key'),false);
});

test('dispatch runs three provider queues in parallel, sequential per provider, and assembles owned slots',async()=>{
  const source='Part A has value 1.\nPart B has value 2.\nPart C has value 3.';
  const ranges=[[0,source.indexOf('Part B')],[source.indexOf('Part B'),source.indexOf('Part C')],[source.indexOf('Part C'),source.length]];
  const ids=['gemini','requesty','openrouter'];
  const parts=ranges.map(([start,end],i)=>({start,end,provider:ids[i],status:'pending',output:500}));
  const job={source,parts,task:'',used:{}};
  const active={gemini:0,requesty:0,openrouter:0},calls={gemini:0,requesty:0,openrouter:0};
  let overall=0,maxOverall=0;
  const quota=providers.createQuota({getItem:()=>null,setItem:()=>{}});
  const profile=id=>({...quota.profile(id),name:id,context:1e6,output:10000,tpm:1e6,dailyTokens:1e6,remaining:10});
  const result=await engine.dispatch(job,{
    profile,quota,save:async()=>{},signal:new AbortController().signal,report:()=>{},
    invoke:async(id)=>{
      calls[id]++;active[id]++;overall++;maxOverall=Math.max(maxOverall,overall);
      assert.equal(active[id],1);
      await new Promise(resolve=>setTimeout(resolve,12));
      const i=ids.indexOf(id),part=parts[i];
      const content=source.slice(part.start,part.end).trim();
      const card={part:i+1,title:`Part ${i+1}`,introduction:'Section.',headings:[],concepts:[],prerequisites:[],key_formulas:[],summary:'Details.'};
      quota.count(id,100);
      active[id]--;overall--;
      return JSON.stringify(card)+'\n'+content;
    }
  });
  assert.equal(maxOverall,3);
  assert.deepEqual(calls,{gemini:1,requesty:1,openrouter:1});
  assert.ok(parts.every(part=>part.status==='done'));
  assert.match(result,/Part A has value 1/);
  assert.match(result,/Part B has value 2/);
  assert.match(result,/Part C has value 3/);
  assert.ok(result.indexOf('Part 1: Part 1')<result.indexOf('Part 2: Part 2'));
});

test('oversized saved Requesty parts are split more conservatively after a provider size rejection',async()=>{
  const source='Requesty request sizing example. '.repeat(130);
  const job={source,task:'',used:{},parts:[{start:0,end:source.length,provider:'requesty',status:'pending'}]};
  const quota=providers.createQuota({getItem:()=>null,setItem:()=>{}});
  const profile=id=>({...quota.profile(id),name:'Requesty',context:20000,output:4096,target:1500,tpm:20000,dailyTokens:20000,remaining:10});
  await assert.rejects(engine.dispatch(job,{profile,quota,save:async()=>{},signal:new AbortController().signal,report:()=>{},
    invoke:async()=>{const error=new plan.StudyError('too large');error.code='request-too-large';error.provider='requesty';throw error;}
  }),/resume this session to retry with smaller sections/);
  assert.equal(job.inputCaps.requesty,750);
  assert.equal(job.parts.length,1);
  let calls=0;
  await engine.dispatch(job,{profile,quota,save:async()=>{},signal:new AbortController().signal,report:()=>{},
    invoke:async()=>{calls++;return 'invalid metadata';}
  });
  assert.ok(calls>1);
  assert.ok(job.parts.every(part=>plan.estimate(source.slice(part.start,part.end))<=750));
  assert.equal(job.parts.map(part=>part.content).join(''),source);
});

test('dispatch preflights all provider queues before any request when a budget is short',async()=>{
  const source='A 1. B 2.';
  const parts=[{start:0,end:source.length,provider:'requesty',status:'pending',output:500}];
  let calls=0;
  await assert.rejects(engine.dispatch({source,parts,task:'',used:{}},{
    profile:()=>({name:'Requesty',context:10000,output:1000,tpm:1000,dailyTokens:1,remaining:10}),
    quota:providers.createQuota({getItem:()=>null,setItem:()=>{}}),save:async()=>{},signal:new AbortController().signal,
    report:()=>{},invoke:async()=>{calls++;return '';}
  }),/daily budget insufficient/);
  assert.equal(calls,0);
});
