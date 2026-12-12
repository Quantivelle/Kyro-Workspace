import { PipelineStore } from './pipeline/store.js';
import { split, estimateTokens } from './pipeline/splitter.js';
import { dispatch } from './pipeline/dispatcher.js';
import { merge } from './pipeline/merge.js';
import { QuotaGuard } from './pipeline/quota.js';
import { answerQuestion } from './pipeline/qa.js';
import * as openrouter from './providers/openrouter.js';
import * as groq from './providers/groq.js';
import * as gemini from './providers/gemini.js';
import { saveKeys, loadKeys, setForceGroqReduced, subscribeQuota, KEY_NAMES } from './settings.js';

const $ = id => document.getElementById(id);
const store = new PipelineStore();
const quota = new QuotaGuard(store);
const keys = loadKeys();
for (const provider of ['openrouter','groq','gemini']) $(`key-${provider}`).value = keys[provider];
$('force-reduced').checked = localStorage.getItem('kyro.forceGroqReduced') === '1';
$('save-keys').addEventListener('click', () => { const values = Object.fromEntries(['openrouter','groq','gemini'].map(p=>[p,$(`key-${p}`).value.trim()])); saveKeys(values); setForceGroqReduced($('force-reduced').checked); Object.assign(keys,values); $('key-status').textContent='Keys saved locally in this browser.'; });
$('force-reduced').addEventListener('change', e => setForceGroqReduced(e.target.checked));
$('test-keys').addEventListener('click', async () => { const vals=loadKeys(); const providers={openrouter:(m,o)=>openrouter.chat(m,o),groq:(m,o)=>groq.chat(m,o),gemini:(m,o)=>gemini.chat(m,o)}; const statuses=[]; for(const p of Object.keys(providers)){ const t=performance.now(); try{await providers[p]([{role:'user',content:'Reply OK.'}],{key:vals[p],model:p==='gemini'?gemini.GEMINI_DEFAULT_MODEL:undefined});statuses.push(`${p}: OK (${Math.round(performance.now()-t)} ms)`);}catch(err){statuses.push(`${p}: ${err.message}`);} } $('key-status').textContent=statuses.join(' · '); });
$('study-file').addEventListener('change', async e => { const file=e.target.files?.[0]; if(file) $('study-text').value=await file.text(); });
const providerFns={ openrouter:(messages,opts)=>openrouter.chat(messages,{...opts,key:opts.key,model:opts.model||'openrouter/auto'}), groq:(messages,opts)=>groq.chat(messages,{...opts,key:opts.key}), gemini:(messages,opts)=>gemini.chat(messages,{...opts,key:opts.key,model:opts.model||gemini.GEMINI_DEFAULT_MODEL}) };
function renderSlots(parts) { const root=$('slots'); root.replaceChildren(...parts.map(p=>{const el=document.createElement('div');el.className=`slot slot--${p.status}`;el.textContent=`Part ${p.index+1} · ${p.provider}`;const state=document.createElement('span');state.className='slot__state';state.textContent=p.status;el.append(state);return el;})); }
async function renderQuota(data) { const root=$('quota'); root.replaceChildren(); const limits={openrouter:{requests:50,tokens:10000},groq:{requests:100,tokens:8000},gemini:{requests:500,tokens:250000},gemma:{requests:14400,tokens:250000}}; for(const p of ['openrouter','groq','gemini','gemma']) {const c=data[p]||{requestsToday:0,tokensThisMinute:0};const el=document.createElement('div');const limit=limits[p];const fraction=Math.max(c.requestsToday/limit.requests,c.tokensThisMinute/limit.tokens);el.className=`quota__item${fraction>=.8?' quota__item--red':fraction>=.5?' quota__item--amber':''}`;el.textContent=`${p}: ${c.requestsToday}/${limit.requests} requests today · ${c.tokensThisMinute}/${limit.tokens} tokens / min`;root.append(el);} }
subscribeQuota(quota,renderQuota,store); quota.dashboard().then(renderQuota);
$('start-pipeline').addEventListener('click', async () => {
  const content=$('study-text').value.trim(); if(!content){$('pipeline-status').textContent='Add study text first.';return;}
  const status=$('pipeline-status'); $('start-pipeline').disabled=true;
  try {
    const existing=await store.getAllParts();
    const fingerprint=`${content.length}:${content.slice(0,100)}:${content.slice(-100)}`;
    const oldFingerprint=await store.getMeta('sourceFingerprint');
    if(!existing.length || oldFingerprint!==fingerprint){await store.clearParts();const parts=split(content,estimateTokens(content));await store.putParts(parts);await store.setMeta('sourceFingerprint',fingerprint);}
    let parts=await store.getAllParts();renderSlots(parts);
    status.textContent='Processing parts… refresh-safe progress is stored in IndexedDB.';
    await dispatch({store,providers:providerFns,keys:loadKeys(),models:{gemini:gemini.GEMINI_DEFAULT_MODEL},quota,onProgress:async()=>renderSlots(await store.getAllParts())});
    parts=await store.getAllParts();renderSlots(parts);
    const result=await merge({parts,store,providers:providerFns,keys:loadKeys(),models:{gemini:gemini.GEMINI_DEFAULT_MODEL}});
    $('output').textContent=result.markdown; $('download-md').disabled=false;$('download-json').disabled=false;
    $('download-md').onclick=()=>download('final_study_material.md',result.markdown,'text/markdown');
    $('download-json').onclick=()=>download('final_study_material.json',result.json,'application/json');
    status.textContent=`Finished: ${parts.filter(p=>p.status==='processed').length} processed; ${parts.filter(p=>p.status==='failed').length} failed.`;
  } catch(error){status.textContent=`Pipeline error: ${error.message}`;} finally {$('start-pipeline').disabled=false;}
});
$('ask').addEventListener('click',async()=>{const parts=await store.getAllParts();try{const result=await answerQuestion({question:$('question').value,parts,provider:'gemini',providers:providerFns,key:loadKeys().gemini,model:gemini.GEMINI_DEFAULT_MODEL});$('answer').textContent=result.answer||result.choices?.[0]?.message?.content||'';}catch(error){$('answer').textContent=error.message;}});
function download(filename,text,type){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
