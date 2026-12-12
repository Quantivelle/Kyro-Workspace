import {createStore,digest} from './study/store.js';
import {createQuota,ids,label,sleep,acquireLock} from './study/providers.js';
import {createEngine} from './study/engine.js';
import {controls} from './study/controls.js';
import {estimate,StudyError} from './study/plan.js';

// The only bridge between study sessions and the classic app's locks, keys and renderer.
function mount() {
    const byId=id=>document.getElementById(id);
    const mode=byId('studyMode'), status=byId('studyStatus'), sessions=byId('studySessions');
    let storage, factory;
    try { storage=localStorage; } catch {}
    try { factory=indexedDB; } catch {}
    const store=createStore(factory), quota=createQuota(storage);
    let source=[], root=null, currentName='', busy=false, incomplete=0;
    const ui=controls(document,storage,quota,()=>KEY,refresh);
    const enabled=()=>mode.checked;
    const hasDocument=()=>enabled() && !!(root||source.length);
    const error=e=>e instanceof StudyError ? e.message : 'Could not process this session. Check storage and network access.';
    function refresh() {
        const providers=ids.filter(id=>ui.settings(id).key).map(label);
        byId('studyHeading').textContent=enabled()?'Study sessions · '+(currentName||'Multi-provider'):'Multi-provider processing';
        byId('studyRefine').hidden=!enabled();
        byId('studyRefine').disabled=busy;
        status.textContent=enabled() ? (providers.join(' · ')||'Choose providers in Settings')+' — Up to 17 refinement calls. Merging is local. New formats and questions use additional calls.' : 'Optional: refine once, resume later and reuse your material across study tools.';
    }
    function invalidate() {
        source=[];root=null;currentName='';incomplete=0;
        refresh();
    }
    function attach(files,skipped) {
        invalidate(); source=files; incomplete=skipped;
        currentName=files.map(f=>f.name).join(', ');refresh();
    }
    async function exclusive(fn) {
        if (!navigator.locks) return fn();
        return navigator.locks.request('documind-study',{ifAvailable:true},lock=>{
            if (!lock) throw new StudyError('Another tab is processing a study session. Wait for it to finish.');
            return fn();
        });
    }
    async function remove(row) {
        if (genLocked || extractingFlag || !confirm('Discard this local session and its dependent outputs?')) return;
        try {
            await exclusive(async()=>{
                await store.remove((await store.list()).filter(r=>r.id===row.id || r.root===row.id).map(r=>r.id));
                if (root===row.id) invalidate();
            });
            await reload();
        } catch(e) {toast(error(e),'er');}
    }
    async function reload() {
        try {
            const rows=await store.list();
            ui.list(rows,row=>generate({row,outEl:no}),remove);
        } catch(e) {byId('studyList').textContent=error(e);}
    }
    async function clearCurrent() {
        try {
            if (root) await exclusive(async()=>store.remove((await store.list()).filter(r=>r.root===root).map(r=>r.id)));
            invalidate(); return true;
        } catch(e) {toast(error(e),'er');return false;}
    }
    async function clearAll() {
        if (busy) throw new StudyError('Stop processing before clearing data.');
        if (factory) await exclusive(()=>store.clear());
        invalidate();
    }
    const partLabel=(job,p)=>`Part ${job.parts.indexOf(p)+1} · ${label(p.provider)}`;
    function report(job,part,state) {
        if (state!=='waiting') updateStatusStep(partLabel(job,part),state);
        const counts=ids.map(id=>{
            const parts=job.parts.filter(p=>p.provider===id);
            return parts.length?`${label(id)} ${parts.filter(p=>p.status==='done').length}/${parts.length}`:'';
        }).filter(Boolean).join(' · ');
        status.textContent=counts;
        setStatusMessage(state==='waiting'?`${label(part.provider)} · waiting for quota`:counts);
    }
    async function stage(job) {
        if (!job.task) root=job.id;
        if (job.parts.every(p=>p.status==='done')) return;
        await showStatusPanel(job.kind,[...job.parts.map(p=>partLabel(job,p)),'Local assembly']);
        job.parts.filter(p=>p.status==='done').forEach(p=>report(job,p,'done'));
    }
    function taskFor(opts) {
        if (!opts.contentType || opts.question) return '';
        if (opts.contentType==='pack') return 'Make a Markdown study pack for this part: conceptual notes, revision sheet, definitions, formulas, facts, Q:/A: flashcards, MCQs, true/false, fill blanks, short, long, competency, assertion-reason, case study, exam-style and expected questions with answers, common mistakes, last-minute guide and mnemonics.';
        const cfg=normalizeGenerationConfig(opts.config);
        const instruction=generatorPrompt(opts.contentType,null,null,cfg,null,true);
        return `Generate ${opts.label||opts.contentType} for this part in Markdown. ${instruction} Mode: ${cfg.mode}. Depth: ${cfg.depth}. Keep every question, answer and explanation together.`;
    }
    async function run(opts,signal) {
        if (!window.KyroConsent?.isAccepted()) throw new StudyError('Review the privacy policy first.');
        if (!opts.row && !source.length && !root) throw new StudyError('Extract your current files first.');
        if (!opts.row && !root && incomplete) throw new StudyError('Some pages failed extraction. Repair or remove the affected PDF before refinement.');
        const files=[];
        for (const file of source) {
            if (!file.text.replace(/^--- Page \d+ ---$/gm,'').trim()) throw new StudyError('A PDF has no selectable text. Check the extracted document.');
            files.push({...file,hash:file.hash||await digest(file.text)});
        }
        const engine=createEngine({store,quota,settings:ui.settings,report,stage});
        return exclusive(()=>engine.run({files,root:opts.row?.root||root,resume:opts.row?.id,kind:opts.label||opts.contentType,task:taskFor(opts),question:opts.question,signal}));
    }
    function lock(value) {
        busy=value;
        for (const input of byId('studySettings').querySelectorAll('input,button')) input.disabled=value;
        byId('studyRefine').disabled=value;
    }
    async function generate(opts) {
        if (!tryAcquireLock('Study session',opts.btn)) return null;
        const controller=new AbortController();
        __pipelineAbort=controller;
        lock(true);
        try {
            if (opts.row) {mode.checked=true; invalidate();}
            await showStatusPanel('Study session',['Plan','Local assembly']);
            updateStatusStep('Plan','active');
            const {base,markdown}=await run(opts,controller.signal);
            controller.signal.throwIfAborted();
            currentName=base.name;
            updateStatusStep('Local assembly','active');
            setStatusMessage('Assembling and rendering locally…');
            await generationFrame();
            controller.signal.throwIfAborted();
            const out=opts.outEl||no;
            const article=document.createElement('article');
            article.className='oc';
            article.dataset.studyOutput='1';
            article.innerHTML=processFullPipeline(markdown).html;
            if (typeof renderMathInElement==='function') renderMathInElement(article,{throwOnError:false});
            out.replaceChildren(article);
            out.dataset.smartReady='1';
            if (!opts.outEl || opts.row) document.querySelector('[data-tab="notes"]').click();
            if (opts.row) {forceHideU();enableGenButtons();}
            updateStatusStep('Local assembly','done');
            hideStatusPanel();
            refresh();
            status.textContent=`${base.parts.length} refined part(s) saved locally. Verify AI output against your PDF.`;
            return {markdown,title:base.parts[0].card.title};
        } catch(e) {
            const message=controller.signal.aborted?'Stopped. Completed parts remain available.':error(e);
            if (controller.signal.aborted) hideStatusPanel(true); else failStatusPanel(message);
            status.textContent=message;
            toast(message,'wa',5500);
            return null;
        } finally {
            __pipelineAbort=null;
            lock(false);releaseGenLock();ui.usage();
            if (sessions.open) reload();
        }
    }
    async function answer(question,system,onProgress,{signal,history=[]}) {
        lock(true);
        try {
            const latest=history.filter(item=>item?.role==='user').at(-1)?.content;
            const requested=String(question||latest||'').trim();
            if (!requested) throw new StudyError('Enter a question.');
            const {markdown}=await run({question:requested},signal);
            signal.throwIfAborted();
            hideStatusPanel();
            onProgress(markdown);
            return markdown;
        } catch(e) {
            hideStatusPanel(true);
            throw new Error(signal.aborted?'Generation stopped':error(e));
        } finally { __pipelineAbort=null;lock(false);ui.usage(); }
    }
    sessions.addEventListener('toggle',()=>{if(sessions.open) reload();});
    byId('studyConfigure').addEventListener('click',event=>{
        event.stopPropagation();
        if (!byId('settingsPanel').classList.contains('open')) byId('settingsBtn').click();
        byId('studySettings').open=true; mode.focus();
    });
    byId('studyRefine').addEventListener('click',()=>generate({}));
    byId('studyWorkspace').hidden=sessions.hidden=false;
    refresh();
    window.KyroStudy=Object.freeze({enabled,hasDocument,generate,answer,attach,invalidate,digest,clearAll,clearCurrent,
        async legacyBefore(body,signal) {
            const sessionRelease=await acquireLock('documind-study',signal);
            let providerRelease=null;
            try {
                providerRelease=await acquireLock('documind-provider-openrouter',signal);
                const limits=ui.settings('openrouter').limits;
                const tokens=estimate(JSON.stringify(body))+Number(body.max_tokens||0);
                let delay;
                while ((delay=quota.delay(quota.profile('openrouter',limits),tokens))>0) {
                    setStatusMessage(`OpenRouter quota cooldown · ${Math.ceil(delay/1000)}s`);
                    if (delay>120000) throw new StudyError('OpenRouter quota is cooling down. Resume later.');
                    await sleep(delay,signal);
                }
                quota.count('openrouter',tokens);
                return ()=>{providerRelease?.();sessionRelease();};
            } catch(e) { providerRelease?.();sessionRelease();throw e; }
        },
        legacyRelease:release=>release?.(),
        legacyFeedback:response=>quota.feedback('openrouter',response)});
}
if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',mount,{once:true});
else mount();
