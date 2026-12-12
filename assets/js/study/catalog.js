import {StudyError} from './plan.js';

const endpoints={
    gemini:'https://generativelanguage.googleapis.com/v1beta/models',
    requesty:'https://router.requesty.ai/v1/models',
    openrouter:'https://openrouter.ai/api/v1/models'
};
const defaults={
    gemini:{id:'gemini-3.5-flash-lite',context:32768,output:4096,target:6000},
    requesty:{id:'nvidia/nemotron-3-super-120b-a12b',context:8192,output:4096,target:1500},
    openrouter:{id:'openrouter/free',context:32768,output:4096,target:10000}
};
const catalogs=new Map();
const excluded=/whisper|audio|speech|tts|embed|guard|safeguard|moderation|safety|rerank|transcri|image-generation/i;
const number=(value,fallback)=>Number.isFinite(Number(value))&&Number(value)>0?Math.floor(Number(value)):fallback;
const free=value=>value!==undefined&&value!==null&&String(value).trim()!==''&&Number(value)===0;
function requestyFree(item) {
    const tiers=Array.isArray(item.pricing)?item.pricing:[];
    return tiers.length>0&&tiers.every(tier=>free(tier.input_price??item.input_price)&&free(tier.output_price??item.output_price));
}

function responseError(id,status) {
    const provider=id==='gemini'?'Google Gemini':id==='requesty'?'Requesty':'OpenRouter';
    if(status===401||status===403) return `${provider}: key rejected or model access denied. Check the key and provider account.`;
    if(status===429) return `${provider}: model list is rate-limited. Wait before refreshing.`;
    return `${provider}: could not load models (${status}). Check network access, key permissions and provider CORS access.`;
}

export function getDefault(id) { return defaults[id]||null; }
export function getCatalog(id) { return catalogs.get(id)||[]; }
export function getModelSpec(id,selected) {
    const list=getCatalog(id);
    const found=list.find(item=>item.id===selected);
    if(found) return found;
    const fallback=defaults[id];
    return fallback ? {...fallback,available:false} : null;
}

export async function fetchCatalog(id,key,transport=fetch,signal) {
    if(!endpoints[id]||!key) throw new StudyError('Add the matching provider key before loading its model list.');
    const controller=new AbortController();
    const abort=()=>controller.abort();
    signal?.throwIfAborted();
    signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,15000);
    try {
        const headers={Accept:'application/json'};
        if(id==='gemini') headers['x-goog-api-key']=key;
        else if(id==='requesty'||id==='openrouter') headers.Authorization='Bearer '+key;
        const url=id==='gemini'?endpoints[id]+'?pageSize=100':endpoints[id];
        const response=await transport(url,{method:'GET',headers,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
        if(!response.ok) throw new StudyError(responseError(id,response.status));
        const json=await response.json();
        const rows=Array.isArray(json.models)?json.models:Array.isArray(json.data)?json.data:[];
        let models=[];
        if(id==='gemini') {
            models=rows.filter(item=>typeof item.name==='string' && /(?:^|\/)gemini-/i.test(item.name) &&
                (item.supportedGenerationMethods||[]).includes('generateContent') && !excluded.test(item.name))
                .map(item=>({id:item.name.replace(/^models\//,''),name:item.displayName||item.name.replace(/^models\//,''),
                    context:number(item.inputTokenLimit,32768),output:number(item.outputTokenLimit,4096),
                    target:Math.min(50000,number(item.inputTokenLimit,32768)),freeTierEligible:false,
                    availability:'Available to this key; provider pricing and free-tier quotas depend on account and region.'}));
        } else if(id==='requesty') {
            models=rows.filter(item=>typeof item.id==='string' && item.api==='chat' &&
                !excluded.test(item.id) && requestyFree(item) && number(item.context_window,0)>0)
                .map(item=>({id:item.id,name:item.id,context:Math.min(8192,number(item.context_window,32768)),
                    output:Math.min(4096,number(item.max_output_tokens,4096)),
                    target:Math.min(1500,number(item.context_window,32768)),freeTierEligible:true,
                    availability:'Listed free by Requesty; free-model quotas are shared across your organization and the catalog can change.'}));
        } else {
            models=rows.filter(item=>typeof item.id==='string' && /:free$/i.test(item.id) &&
                free(item.pricing?.prompt)&&free(item.pricing?.completion) && !excluded.test(item.id))
                .map(item=>({id:item.id,name:item.name||item.id,context:number(item.context_length,32768),
                    output:number(item.top_provider?.max_completion_tokens,4096),
                    target:Math.min(24000,number(item.context_length,32768)),freeTierEligible:true,
                    availability:'Catalog lists zero input/output price. Upstream availability and limits still vary.'}));
            if(models.length) models.push({...defaults.openrouter,name:'OpenRouter Free Router (selects a listed zero-price model)',freeTierEligible:true,
                availability:'Routes only to free models when available; upstream capacity and limits still vary.'});
        }
        const unique=[...new Map(models.map(item=>[item.id,item])).values()].sort((a,b)=>a.id.localeCompare(b.id));
        if(!unique.length) throw new StudyError(`${id==='gemini'?'Google Gemini':id==='requesty'?'Requesty':'OpenRouter'} returned no eligible ${id==='requesty'?'free ':''}text-generation models for this key.`);
        catalogs.set(id,unique);
        return unique;
    } catch(error) {
        signal?.throwIfAborted();
        if(error instanceof StudyError) throw error;
        throw new StudyError(`${id==='gemini'?'Google Gemini':id==='requesty'?'Requesty':'OpenRouter'} model list unavailable. Check the key, connection and CORS access.`);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort',abort);
    }
}

export function selectedModel(id,storage) {
    try { return storage.getItem('documind_study_model_'+id)||defaults[id]?.id||''; }
    catch { return defaults[id]?.id||''; }
}
export function saveSelectedModel(id,value,storage) {
    if(!defaults[id]||!getCatalog(id).some(item=>item.id===value)) return false;
    try { storage.setItem('documind_study_model_'+id,value); } catch {}
    return true;
}
export function normalizeModelId(id,value) {
    const clean=String(value||'').trim();
    if(id==='gemini') return clean.replace(/^models\//,'');
    return clean;
}
