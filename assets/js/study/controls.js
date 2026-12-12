import {ids,label} from './providers.js';
import {caps} from './plan.js';
import {fetchCatalog,getCatalog,getDefault,saveSelectedModel,selectedModel} from './catalog.js';

export function controls(doc,storage,quota,routerKey,change) {
    const byId=id=>doc.getElementById(id);
    const keyName=id=>`documind_study_${id}_api_key`;
    function loadKey(id) {try{return storage?.getItem(keyName(id))?.trim()||'';}catch{return '';}}
    const memory={gemini:loadKey('gemini'),requesty:loadKey('requesty')},fields={};
    try{storage?.removeItem('documind_study_groq_api_key');}catch{}
    function el(tag,text='',style='') {
        const node=doc.createElement(tag);
        if(text) node.textContent=text;
        if(style) node.className='study__'+style;
        return node;
    }
    function action(title,onClick) {
        const button=el('button',title,'action');
        button.type='button';
        button.addEventListener('click',onClick);
        return button;
    }
    function showModels(id,rows) {
        for(const field of fields[id]) {
            const selected=field.model.value||selectedModel(id,storage);
            field.model.replaceChildren();
            field.model.disabled=false;
            for(const item of rows) {
                const option=el('option',`${item.name}${item.freeTierEligible?' · free-tier eligible (limits vary)':''}`);
                option.value=item.id;
                option.title=item.availability;
                field.model.append(option);
            }
            const chosen=rows.some(item=>item.id===selected)?selected:
                rows.find(item=>item.id===getDefault(id)?.id)?.id||rows[0]?.id||'';
            field.model.value=chosen;
            if(chosen) saveSelectedModel(id,chosen,storage);
        }
    }
    async function refreshModels(id,field) {
        const config=settings(id);
        if(!config.key) {field.status.textContent=`Add your ${label(id)} key first.`;return;}
        field.refresh.disabled=true;
        field.status.textContent='Loading models available to this key…';
        try {
            const rows=await fetchCatalog(id,config.key);
            showModels(id,rows);
            field.status.textContent=`${rows.length} eligible model(s). ${rows[0]?.availability||''}`;
            change();
        } catch(error) {field.status.textContent=error.message;}
        finally {field.refresh.disabled=false;}
    }
    function createProvider(root,id,{onboarding=false}={}) {
        const group=el('section','','provider');
        group.setAttribute('aria-label',`${label(id)} provider settings`);
        const title=el('h4',`${label(id)} · up to ${caps[id]} parts`);
        group.append(title);
        let key=null,toggle=null;
        if(id!=='openrouter') {
            const row=el('div','','row');
            key=el('input','','field');key.type='password';key.autocomplete='off';key.spellcheck=false;key.value=memory[id];
            key.placeholder=`Paste ${label(id)} API key`;key.setAttribute('aria-label',key.placeholder);
            toggle=action('Show',()=>{key.type=key.type==='password'?'text':'password';toggle.textContent=key.type==='password'?'Show':'Hide';toggle.setAttribute('aria-label',toggle.textContent+' '+label(id)+' key');});
            toggle.setAttribute('aria-label','Show '+label(id)+' key');
            const save=action('Save key on this device',()=>{
                const value=key.value.trim();
                if(!value){status.textContent=`Paste your ${label(id)} key first.`;key.focus();return;}
                let saved=false;
                try{storage?.setItem(keyName(id),value);saved=storage?.getItem(keyName(id))===value;}catch{}
                memory[id]=value;
                for(const field of fields[id]||[]){if(field.key)field.key.value=value;field.model.disabled=false;field.status.textContent=saved?'Key saved in this browser. Refresh the model list to verify availability.':'Key active for this tab; browser storage was unavailable.';}
                change();
            });
            const clear=action('Clear',()=>{memory[id]='';try{storage?.removeItem(keyName(id));}catch{}for(const field of fields[id]||[]){if(field.key){field.key.value='';field.key.type='password';field.toggle.textContent='Show';}field.model.disabled=true;field.status.textContent='Key cleared from this browser and tab memory.';}change();});
            key.addEventListener('input',()=>{if(key.value.trim()!==memory[id])status.textContent='Unsaved key change. Select “Save key on this device” to use it.';});
            row.append(key,toggle,save,clear);group.append(row);
            const help=el('p','','hint');
            const link=el('a',id==='gemini'?'Get a Google Gemini API key':'Get a Requesty API key');
            link.href=id==='gemini'?'https://aistudio.google.com/app/apikey':'https://app.requesty.ai/api-keys';
            link.target='_blank';link.rel='noopener noreferrer';
            help.append(link,doc.createTextNode(' · Saved in this browser’s localStorage until cleared.'));group.append(help);
        }
        const select=el('select','','field');select.setAttribute('aria-label',`${label(id)} model`);
        select.disabled=id==='openrouter'?!routerKey():!memory[id];
        const placeholder=el('option','Load models available to your key…');placeholder.value='';placeholder.disabled=true;select.append(placeholder);
        const modelValue=selectedModel(id,storage);
        const cached=getCatalog(id);
        if(!cached.length) {const option=el('option',`Default: ${modelValue} · refresh to verify`);option.value=modelValue;select.append(option);select.value=modelValue;}
        select.addEventListener('change',()=>{saveSelectedModel(id,select.value,storage);change();});
        const refresh=action('Refresh model list',()=>refreshModels(id,{model:select,status,refresh}));
        const row=el('div','','row');row.append(select,refresh);group.append(row);
        const status=el('p',cached.length?`${cached.length} eligible model(s) loaded.`:'Model list not checked for this tab.','hint');
        group.append(status);
        const details=el('details');const summary=el('summary','Optional local quota limits');
        const grid=el('div','','limits');const limits={};
        for(const [name,text] of Object.entries({rpm:'Requests/min',tpm:'Tokens/min',rpd:'Requests/day',tpd:'Tokens/day'})) {
            const input=el('input','','field');input.type='number';input.min='1';input.step='1';
            const keyName=`documind_study_${id}_${name}`;
            try{input.value=storage.getItem(keyName)||'';}catch{}
            input.addEventListener('change',()=>{if(!input.validity.valid){input.reportValidity();return;}try{storage.setItem(keyName,input.value);}catch{}change();});
            limits[name]=input;const labelNode=el('label',text);labelNode.append(input);grid.append(labelNode);
        }
        details.append(summary,grid);group.append(details);
        const f={id,key,toggle,model:select,status,refresh,limits,group};
        if(!fields[id]) fields[id]=[];
        fields[id].push(f);root.append(group);
        if(cached.length) showModels(id,cached);
        if(onboarding) group.classList.add('study__onboarding-provider');
    }
    const settingsRoot=byId('studyProviders');
    const onboardingRoot=byId('studyOnboardingProviders');
    for(const id of ids) {
        createProvider(settingsRoot,id);
        createProvider(onboardingRoot,id,{onboarding:true});
    }
    function settings(id) {
        const group=fields[id]?.[0];
        const limits={};
        for(const [name,input] of Object.entries(group?.limits||{})) if(input.valueAsNumber>0) limits[name]=Math.floor(input.valueAsNumber);
        const key=id==='openrouter'?(routerKey()||''):memory[id]||'';
        return {key,model:selectedModel(id,storage),limits};
    }
    function usage() {
        for(const id of ids) {
            const p=quota.profile(id,{...settings(id).limits,model:settings(id).model});
            for(const field of fields[id]||[]) {
                field.status.dataset.modelStatus=field.model.value;
                const availability=getCatalog(id).find(m=>m.id===field.model.value)?.availability;
                const capacity=Number.isFinite(p.headerRequestsRemaining)?` · provider reports about ${p.headerRequestsRemaining} request(s) remaining`:'';
                const count=getCatalog(id).length;
                field.status.textContent=`${count?count+' eligible model(s) · ':''}Rolling 24h estimate: ${p.used} calls · ~${p.tokens.toLocaleString()} tokens${capacity}${availability?` · ${availability}`:''}`;
            }
        }
    }
    async function ensureCatalogs() {
        const errors=[];
        for(const id of ids) {
            const config=settings(id);
            if(!config.key) continue;
            if(getCatalog(id).some(item=>item.id===config.model)) continue;
            try {const rows=await fetchCatalog(id,config.key);showModels(id,rows);}
            catch(error){errors.push(error.message);}
        }
        const ready=ids.some(id=>{const config=settings(id);return !!config.key&&getCatalog(id).some(model=>model.id===config.model);});
        if(!ready) throw new Error(errors.join(' ')||'Add a provider key and load its available model list in Settings.');
        return errors;
    }
    function list(rows,open,remove) {
        const list=byId('studyList');
        list.replaceChildren();
        if(!rows.length) list.textContent='No study sessions yet. Choose a provider in Settings and extract a PDF.';
        const sorted=rows.sort((a,b)=>b.updated-a.updated);let offset=0;
        const next=action('More sessions',more);
        function more() {
            next.remove();
            for(const row of sorted.slice(offset,offset+15)) {
                const item=el('div','','provider'),actions=el('div','','row');
                actions.append(action(row.done===row.total?'Open':'Resume',()=>open(row)),action('Discard',()=>remove(row)));
                item.append(el('strong',row.name),el('p',`${row.kind} · ${row.done}/${row.total} parts · ${new Date(row.updated).toLocaleDateString()}`,'hint'),actions);
                list.append(item);
            }
            offset+=15;if(offset<sorted.length)list.append(next);
        }
        more();
    }
    byId('studySettings').hidden=false;
    return {settings,usage,list,ensureCatalogs,hasAnyKey:()=>ids.some(id=>!!settings(id).key),
        hasReadyProvider:()=>ids.some(id=>{const config=settings(id);return !!config.key&&getCatalog(id).some(item=>item.id===config.model);}),
        providers:()=>ids.map(id=>({id,...settings(id)})).filter(p=>p.key&&getCatalog(id).some(item=>item.id===p.model))};
}
