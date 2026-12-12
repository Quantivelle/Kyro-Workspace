import {ids,label,model} from './providers.js';
import {caps} from './plan.js';

export function controls(doc,storage,quota,routerKey,change) {
    const byId=id=>doc.getElementById(id);
    function el(tag,text='',style='') {
        const node=doc.createElement(tag);
        node.textContent=text;
        if (style) node.className='study__'+style;
        return node;
    }
    function action(title,onClick) {
        const button=el('button',title,'action');
        button.type='button';
        button.addEventListener('click',onClick);
        return button;
    }
    const fields={};
    for (const id of ids) {
        const group=el('div','','provider');
        const check=el('input');
        check.type='checkbox';
        check.id='studyUse-'+id;
        const title=el('label',`${label(id)} · up to ${caps[id]} parts`,'check');
        title.prepend(check);
        group.append(title,el('p',model(id),'hint'));
        const key=el('input','','field');
        if (id!=='openrouter') {
            key.type='password';
            key.autocomplete='off';
            key.spellcheck=false;
            key.placeholder=label(id)+' key';
            key.id='studyKey-'+id;
            key.setAttribute('aria-label',key.placeholder);
            const row=el('div','','row');
            const toggle=action('Show',()=>{
                key.type=key.type==='password'?'text':'password';
                toggle.textContent=key.type==='password'?'Show':'Hide';
            });
            row.append(key,toggle,action('Clear',()=>{
                key.value=''; check.checked=false; key.type='password'; toggle.textContent='Show'; change();
            }));
            group.append(row);
        }
        const usage=el('p','','hint');
        const details=el('details');
        const grid=el('div','','limits');
        const limits={};
        for (const [name,text] of Object.entries({rpm:'Requests/min',tpm:'Tokens/min',rpd:'Requests/day',tpd:'Tokens/day'})) {
            const field=el('input','','field');
            field.type='number'; field.min='1'; field.step='1';
            const pref=`documind_study_${id}_${name}`;
            try { field.value=storage.getItem(pref)||''; } catch {}
            field.addEventListener('change',()=>{
                if (!field.validity.valid) {field.reportValidity(); return;}
                try {storage.setItem(pref,field.value);} catch {}
            });
            limits[name]=field;
            const wrapper=el('label',text);
            wrapper.append(field); grid.append(wrapper);
        }
        details.append(el('summary','Set local limits'),grid);
        group.append(usage,details);
        byId('studyProviders').append(group);
        fields[id]={check,key,limits,usage};
    }
    function settings(id) {
        const f=fields[id];
        const limits={};
        for (const [k,input] of Object.entries(f.limits)) if (input.valueAsNumber>0) limits[k]=Math.floor(input.valueAsNumber);
        return {limits,key:f.check.checked ? (id==='openrouter'?routerKey():f.key.value.trim()) : ''};
    }
    function usage() {
        for (const id of ids) {
            const p=quota.profile(id,settings(id).limits);
            const feedback=Number.isFinite(p.headerRequestsRemaining)?` · provider reports ~${p.headerRequestsRemaining} requests left`:'';
            fields[id].usage.textContent=`Rolling 24h: ${p.used} calls · ~${p.tokens.toLocaleString()} tokens reserved${feedback}`+(p.until>Date.now()?` · Retry after ${new Date(p.until).toLocaleString()}`:'');
        }
    }
    function list(rows,open,remove) {
        const list=byId('studyList');
        list.replaceChildren();
        if (!rows.length) list.textContent='No study sessions yet. Enable multi-provider processing in Settings, then extract a PDF.';
        const sorted=rows.sort((a,b)=>b.updated-a.updated);
        let offset=0;
        function more() {
            next.remove();
            for (const row of sorted.slice(offset,offset+15)) {
                const item=el('div','','provider');
                const actions=el('div','','row');
                actions.append(action(row.done===row.total?'Open':'Resume',()=>open(row)),action('Discard',()=>remove(row)));
                item.append(el('strong',row.name),el('p',`${row.kind} · ${row.done}/${row.total} parts · ${new Date(row.updated).toLocaleDateString()}`,'hint'),actions);
                list.append(item);
            }
            offset+=15;
            if (offset<rows.length) list.append(next);
        }
        const next=action('More sessions',more);
        more();
    }
    byId('studySettings').addEventListener('toggle',usage);
    byId('studySettings').addEventListener('input',change);
    byId('studySettings').hidden=false;
    usage();
    return {settings,usage,list};
}
