const test=require('node:test');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const url=pathToFileURL(resolve(__dirname,'../assets/js/study/catalog.js')).href;
const providersUrl=pathToFileURL(resolve(__dirname,'../assets/js/study/providers.js')).href;
let catalog,providers;
test('load provider catalog module',async()=>{[catalog,providers]=await Promise.all([import(url),import(providersUrl)]);});

test('Gemini catalog uses key header, lists only generateContent Gemini models and keeps model limits',async()=>{
  let captured;
  const rows=await catalog.fetchCatalog('gemini','gem-secret',async(request,options)=>{
    captured={request,options};
    return new Response(JSON.stringify({models:[
      {name:'models/gemini-2.5-flash-lite',displayName:'Gemini 2.5 Flash-Lite',inputTokenLimit:1000000,outputTokenLimit:64000,supportedGenerationMethods:['generateContent']},
      {name:'models/gemini-embedding-001',inputTokenLimit:1000,outputTokenLimit:100,supportedGenerationMethods:['embedContent']},
      {name:'models/other-model',supportedGenerationMethods:['generateContent']}
    ]}),{status:200});
  });
  assert.equal(captured.request,'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100');
  assert.equal(captured.options.headers['x-goog-api-key'],'gem-secret');
  assert.equal(captured.options.credentials,'omit');
  assert.equal(rows.length,1);
  assert.equal(rows[0].id,'gemini-2.5-flash-lite');
  assert.equal(rows[0].context,1000000);
  assert.match(rows[0].availability,/account and region/);
});

test('Groq catalog filters inactive and non-text models available to the key',async()=>{
  const rows=await catalog.fetchCatalog('groq','groq-secret',async()=>new Response(JSON.stringify({data:[
    {id:'openai/gpt-oss-20b',active:true,context_window:131072,max_completion_tokens:16384},
    {id:'llama-3.3-70b-versatile',active:false,context_window:128000},
    {id:'whisper-large-v3',active:true,context_window:10000},
    {id:'qwen/qwen3-32b',active:true,context_window:32768,max_completion_tokens:8192}
  ]}),{status:200}));
  assert.deepEqual(rows.map(item=>item.id),['openai/gpt-oss-20b','qwen/qwen3-32b']);
  assert.equal(rows[0].output,16384);
  assert.ok(rows.every(item=>item.context<=8192),'Groq working context is conservatively capped');
  assert.ok(rows.every(item=>item.target<=1500),'Groq part size is conservatively capped');
  assert.match(rows[0].availability,/verify current free-tier/);
});

test('OpenRouter model catalog exposes only explicit zero-price entries plus free router',async()=>{
  const rows=await catalog.fetchCatalog('openrouter','or-secret',async()=>new Response(JSON.stringify({data:[
    {id:'org/free-model:free',name:'Free Model',context_length:65536,pricing:{prompt:'0',completion:'0'},top_provider:{max_completion_tokens:4096}},
    {id:'org/paid-model',context_length:65536,pricing:{prompt:'0.01',completion:'0.02'}},
    {id:'org/unpriced:free',pricing:{prompt:'0'}}
  ]}),{status:200}));
  assert.ok(rows.some(item=>item.id==='org/free-model:free'));
  assert.ok(rows.some(item=>item.id==='openrouter/free'));
  assert.ok(!rows.some(item=>item.id==='org/paid-model'||item.id==='org/unpriced:free'));
  assert.ok(rows.every(item=>item.freeTierEligible));
});

test('selected live model is passed to provider chat requests',async()=>{
  let body;
  const quota=providers.createQuota({getItem:()=>null,setItem:()=>{}});
  await providers.send('gemini','secret-key',{model:'gemini-2.5-flash-lite',system:'system',user:'owned text',output:500},new AbortController().signal,quota,async(url,options)=>{
    body=JSON.parse(options.body);
    return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'ok'}}]}),{status:200});
  });
  assert.equal(body.model,'gemini-2.5-flash-lite');
});

test('provider API keys never appear in catalog URLs and unusable errors stay actionable',async()=>{
  let urlSeen;
  await catalog.fetchCatalog('groq','secret',async(url,opts)=>{
    urlSeen=url;assert.equal(opts.headers.Authorization,'Bearer secret');
    return new Response('denied',{status:403});
  }).then(()=>assert.fail('expected key rejection'),error=>assert.match(error.message,/key rejected/));
  assert.equal(urlSeen,'https://api.groq.com/openai/v1/models');
  assert.doesNotMatch(urlSeen,/secret/);
});
