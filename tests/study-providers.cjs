const test=require('node:test');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const modules=pathToFileURL(resolve(__dirname,'../assets/js/study/providers.js')).href;
let api;
test('load provider module',async()=>{api=await import(modules);});

test('quota manager applies rolling request/token limits and provider cooldown feedback',()=>{
  let now=1000000;
  const data=new Map();
  const store={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};
  const quota=api.createQuota(store,()=>now);
  const profile=quota.profile('requesty',{rpm:1,tpm:1000,rpd:10,tpd:5000});
  assert.equal(quota.delay(profile,100),0);
  quota.count('requesty',100);
  assert.equal(quota.delay(quota.profile('requesty',{rpm:1,tpm:1000,rpd:10,tpd:5000}),100),60000);
  quota.feedback('requesty',{status:429,headers:new Headers({'retry-after':'120'})});
  assert.equal(quota.profile('requesty').until,now+120000);
  now+=86400001;
  assert.equal(quota.profile('requesty').used,0);
});

test('Requesty free-tier defaults conservatively cap shared organization requests',()=>{
  const quota=api.createQuota({getItem:()=>null,setItem:()=>{}});
  const profile=quota.profile('requesty');
  assert.equal(profile.rpm,20);
  assert.equal(profile.remaining,200);
  for(let i=0;i<20;i++)quota.count('requesty',10);
  assert.ok(quota.delay(quota.profile('requesty'),10)>=59900);
  for(let i=20;i<200;i++)quota.count('requesty',10);
  assert.equal(quota.profile('requesty').remaining,0);
});

test('quota manager records actual exposed remaining-capacity headers and subtracts later local usage',()=>{
  let now=2000000;
  const data=new Map(),quota=api.createQuota({getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)},()=>now);
  quota.count('openrouter',250);
  quota.feedback('openrouter',{status:200,headers:new Headers({'x-ratelimit-remaining-requests':'4','x-ratelimit-remaining-tokens':'900','x-ratelimit-reset-requests':'60s','x-ratelimit-reset-tokens':'60s'})});
  assert.equal(quota.profile('openrouter',{rpd:50,tpd:5000}).headerRequestsRemaining,4);
  quota.count('openrouter',200);
  const profile=quota.profile('openrouter',{rpd:50,tpd:5000});
  assert.equal(profile.remaining,48);
  assert.equal(profile.headerRequestsRemaining,3);
  assert.equal(profile.dailyTokens,4550);
  assert.equal(profile.headerTokensRemaining,700);
  now+=61000;
  assert.equal(quota.profile('openrouter',{rpd:50,tpd:5000}).headerRequestsRemaining,Infinity);
});

test('retry-after and reset headers support seconds and HTTP dates without probes',()=>{
  assert.equal(api.waitTime('3',0),3000);
  assert.equal(api.waitTime('2m',0),120000);
  assert.equal(api.waitTime('1h30m',0),5400000);
  assert.equal(api.waitTime('Wed, 21 Oct 2015 07:28:00 GMT',Date.parse('Wed, 21 Oct 2015 07:27:00 GMT')),60000);
});

test('provider transport is direct, fresh-context, bounded, abortable and never streams history',async()=>{
  let captured;
  const quota=api.createQuota({getItem:()=>null,setItem:()=>{}});
  const controller=new AbortController();
  const result=await api.send('gemini','secret-key',{system:'work',user:'only this section',output:1024},controller.signal,quota,async(url,options)=>{
    captured={url,options,body:JSON.parse(options.body)};
    return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'complete'}}]}),{status:200,headers:{'content-type':'application/json'}});
  });
  assert.equal(result,'complete');
  assert.equal(captured.url,'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  assert.equal(captured.options.credentials,'omit');
  assert.equal(captured.options.redirect,'error');
  assert.equal(captured.options.referrerPolicy,'no-referrer');
  assert.equal(captured.options.headers.Authorization,'Bearer secret-key');
  assert.deepEqual(captured.body.messages,[{role:'system',content:'work'},{role:'user',content:'only this section'}]);
  assert.equal(captured.body.stream,undefined);
  assert.equal(captured.body.messages.some(m=>m.content.includes('secret-key')),false);
});

test('incomplete responses and HTTP errors do not retry or replace content',async()=>{
  let calls=0;
  const quota=api.createQuota({getItem:()=>null,setItem:()=>{}});
  await assert.rejects(api.send('requesty','key',{system:'s',user:'u',output:50},new AbortController().signal,quota,async()=>{
    calls++;return new Response(JSON.stringify({choices:[{finish_reason:'length',message:{content:'partial'}}]}),{status:200});
  }),/incomplete response/);
  await assert.rejects(api.send('openrouter','key',{system:'s',user:'u',output:50},new AbortController().signal,quota,async()=>{
    calls++;return new Response('rate limited',{status:429,headers:{'retry-after':'30'}});
  }),/Rate limited/);
  assert.equal(calls,2);
  assert.ok(quota.profile('openrouter').until>Date.now());
});

test('oversized provider requests return an actionable size error without changing source',async()=>{
  const quota=api.createQuota({getItem:()=>null,setItem:()=>{}});
  await assert.rejects(api.send('requesty','key',{system:'system',user:'source remains saved',output:100},new AbortController().signal,quota,async()=>
    new Response(JSON.stringify({error:{message:'Request too long for selected model'}}),{status:400,headers:{'content-type':'application/json'}})
  ),error=>{assert.match(error.message,/Requesty Free: request exceeded this model’s input limit.*source is still saved/);assert.equal(error.code,'request-too-large');assert.equal(error.provider,'requesty');return true;});
});

test('chat context selection uses all content if it fits and labels targeted retrieval if not',()=>{
  const profiles=[{id:'requesty',context:4000,output:4096,tpm:4000,dailyTokens:4000}];
  const parts=[{content:'Newton third law: action and reaction are equal. '.repeat(80),card:{concepts:['force'],headings:['Newton']}}];
  const fit=api.selectContext(profiles,parts,'Explain Newton’s third law');
  assert.equal(fit.partial,false);
  assert.match(fit.request.user,/Newton third law/);
  const limited=api.selectContext([{id:'requesty',context:700,output:100,tpm:700,dailyTokens:700}],parts,'Newton third law');
  assert.equal(limited.partial,true);
  assert.match(limited.request.user,/Newton third law/);
});
