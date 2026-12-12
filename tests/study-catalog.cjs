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

test('Requesty catalog keeps only explicitly zero-priced chat models available to the key',async()=>{
  let captured;
  const rows=await catalog.fetchCatalog('requesty','requesty-secret',async(url,options)=>{
    captured={url,options};
    return new Response(JSON.stringify({data:[
      {api:'chat',id:'nvidia/nemotron-3-super-120b-a12b',context_window:1000000,max_output_tokens:16384,pricing:[{input_price:0,output_price:0}]},
      {api:'chat',id:'example/paid-model',context_window:32000,max_output_tokens:8192,pricing:[{input_price:0.000001,output_price:0.000002}]},
      {api:'embedding',id:'example/free-embedding',context_window:32000,pricing:[{input_price:0,output_price:0}]},
      {api:'chat',id:'nvidia/nemotron-3.5-content-safety',context_window:32000,max_output_tokens:1024,pricing:[{input_price:0,output_price:0}]},
      {api:'chat',id:'example/unpriced',context_window:32000,max_output_tokens:1024}
    ]}),{status:200});
  });
  assert.equal(captured.url,'https://router.requesty.ai/v1/models');
  assert.equal(captured.options.headers.Authorization,'Bearer requesty-secret');
  assert.deepEqual(rows.map(item=>item.id),['nvidia/nemotron-3-super-120b-a12b']);
  assert.equal(rows[0].output,4096);
  assert.ok(rows.every(item=>item.context<=8192),'Requesty working context is conservatively capped');
  assert.ok(rows.every(item=>item.target<=1500),'Requesty part size is conservatively capped');
  assert.equal(rows[0].freeTierEligible,true);
  assert.match(rows[0].availability,/Listed free by Requesty/);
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

test('Requesty requests use the free selected model through its OpenAI-compatible router',async()=>{
  let captured;
  const quota=providers.createQuota({getItem:()=>null,setItem:()=>{}});
  await providers.send('requesty','requesty-secret',{model:'nvidia/nemotron-3-super-120b-a12b',system:'system',user:'owned text',output:500},new AbortController().signal,quota,async(url,options)=>{
    captured={url,options,body:JSON.parse(options.body)};
    return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'ok'}}]}),{status:200});
  });
  assert.equal(captured.url,'https://router.requesty.ai/v1/chat/completions');
  assert.equal(captured.options.headers.Authorization,'Bearer requesty-secret');
  assert.equal(captured.body.model,'nvidia/nemotron-3-super-120b-a12b');
});

test('provider API keys never appear in catalog URLs and unusable errors stay actionable',async()=>{
  let urlSeen;
  await catalog.fetchCatalog('requesty','secret',async(url,opts)=>{
    urlSeen=url;assert.equal(opts.headers.Authorization,'Bearer secret');
    return new Response('denied',{status:403});
  }).then(()=>assert.fail('expected key rejection'),error=>assert.match(error.message,/key rejected/));
  assert.equal(urlSeen,'https://router.requesty.ai/v1/models');
  assert.doesNotMatch(urlSeen,/secret/);
});
