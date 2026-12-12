import {createStore,digest} from './study/store.js';
import {createQuota,ids,label,sleep,acquireLock} from './study/providers.js';
import {createEngine} from './study/engine.js';
import {controls} from './study/controls.js';
import {estimate,StudyError} from './study/plan.js';

// Narrow adapter from the classic UI into the local-first study engine.
function mount() {
    const byId=id=>document.getElementById(id),sessions=byId('studySessions');
    let storage,factory;
    try{storage=localStorage;}catch{}
    try{factory=indexedDB;}catch{}
    const store=createStore(factory),quota=createQuota(storage);
    let source=[],root=null,currentName='',busy=false,incomplete=0;
    const ui=controls(document,storage,quota,()=>KEY,refresh);
    const error=e=>e instanceof StudyError?e.message:(e?.message||'Could not process this session. Check storage and network access.');
    const hasDocument=()=>ui.hasAnyKey()&&!!(root||source.length);
    function refresh(){ui.usage();}
    function invalidate(){source=[];root=null;currentName='';incomplete=0;}
    function attach(files,skipped){invalidate();source=files;incomplete=skipped;currentName=files.map(f=>f.name).join(', ');}
    async function exclusive(fn){
        if(!navigator.locks)return fn();
        return navigator.locks.request('documind-study',{ifAvailable:true},lock=>{
            if(!lock)throw new StudyError('Another tab is processing a study session. Wait for it to finish.');
            return fn();
        });
    }
    async function remove(row){
        if(genLocked||extractingFlag||!confirm('Discard this local session and its dependent outputs?'))return;
        try{
            await exclusive(async()=>{
                await store.remove((await store.list()).filter(r=>r.id===row.id||r.root===row.id).map(r=>r.id));
                if(root===row.id)invalidate();
            });
            await reload();
        }catch(e){toast(error(e),'er');}
    }
    async function reload(){
        try{ui.list(await store.list(),row=>generate({row,outEl:no}),remove);}
        catch(e){byId('studyList').textContent=error(e);}
    }
    async function clearCurrent(){
        try{
            if(root)await exclusive(async()=>store.remove((await store.list()).filter(r=>r.root===root).map(r=>r.id)));
            invalidate();return true;
        }catch(e){toast(error(e),'er');return false;}
    }
    async function clearAll(){
        if(busy)throw new StudyError('Stop processing before clearing data.');
        if(factory)await exclusive(()=>store.clear());
        invalidate();
    }
    const partLabel=(job,p)=>`Part ${job.parts.indexOf(p)+1} · ${label(p.provider)}`;
    function report(job,part,state){
        if(state==='waiting'){setStatusMessage(`${label(part.provider)} · waiting for quota`);return;}
        updateStatusStep(partLabel(job,part),state==='preserved'?'done':state);
        const counts=ids.map(id=>{
            const parts=job.parts.filter(p=>p.provider===id);
            const done=parts.filter(p=>p.status==='done').length;
            const kept=parts.filter(p=>p.quality==='original').length;
            return parts.length?`${label(id)} ${done}/${parts.length}${kept?` · ${kept} source part(s) kept`:''}`:'';
        }).filter(Boolean).join(' · ');
        setStatusMessage(state==='preserved'?`${counts} · response not verified; original text kept`:counts);
    }
    async function stage(job){
        if(!job.task)root=job.id;
        if(job.parts.every(p=>p.status==='done'))return;
        await showStatusPanel(job.kind,[...job.parts.map(p=>partLabel(job,p)),'Local assembly']);
        job.parts.filter(p=>p.status==='done').forEach(p=>report(job,p,p.quality==='original'?'preserved':'done'));
    }
    function taskFor(opts){
        if(!opts.contentType||opts.question)return '';
        if(opts.contentType==='pack')return 'Make a Markdown study pack for this part: conceptual notes, revision sheet, definitions, formulas, facts, Q:/A: flashcards, MCQs, true/false, fill blanks, short, long, competency, assertion-reason, case study, exam-style and expected questions with answers, common mistakes, last-minute guide and mnemonics.';
        const cfg=normalizeGenerationConfig(opts.config);
        const instruction=generatorPrompt(opts.contentType,null,null,cfg,null,true);
        return `Generate ${opts.label||opts.contentType} for this part in Markdown. ${instruction} Mode: ${cfg.mode}. Depth: ${cfg.depth}. Keep each question, answer, formula and explanation together.`;
    }
    async function run(opts,signal){
        if(!window.KyroConsent?.isAccepted())throw new StudyError('Review the privacy policy first.');
        if(!opts.row&&!source.length&&!root)throw new StudyError('Extract your current files first.');
        if(!opts.row&&!root&&incomplete)throw new StudyError('Some pages failed extraction. Repair or remove the affected PDF before generation.');
        const files=[];
        for(const file of source){
            if(!file.text.replace(/^--- Page \d+ ---$/gm,'').trim())throw new StudyError('A PDF has no selectable text. Check the extracted document.');
            files.push({...file,hash:file.hash||await digest(file.text)});
        }
        const engine=createEngine({store,quota,settings:ui.settings,report,stage});
        return exclusive(()=>engine.run({files,root:opts.row?.root||root,resume:opts.row?.id,kind:opts.label||opts.contentType,task:taskFor(opts),question:opts.question,signal}));
    }
    function lock(value){
        busy=value;
        for(const input of document.querySelectorAll('#studySettings input,#studySettings button,#studyOnboardingProviders input,#studyOnboardingProviders button'))input.disabled=value;
    }
    async function generate(opts={}){
        if(!tryAcquireLock('Study generation',opts.btn))return null;
        const controller=new AbortController();__pipelineAbort=controller;lock(true);
        try{
            if(opts.row)invalidate();
            const skipped=await ui.ensureCatalogs();
            if(skipped.length)setStatusMessage(`Some provider model lists could not be loaded; continuing with available models. ${skipped.join(' ')}`);
            await showStatusPanel(opts.label||opts.contentType||'Study generation',['Preparing providers','Plan','Local assembly']);
            updateStatusStep('Preparing providers','done');updateStatusStep('Plan','active');
            const {base,markdown}=await run(opts,controller.signal);
            controller.signal.throwIfAborted();currentName=base.name;
            updateStatusStep('Local assembly','active');setStatusMessage('Assembling and rendering locally…');
            await generationFrame(controller.signal);controller.signal.throwIfAborted();
            const out=opts.outEl||no,article=document.createElement('article');
            article.className='oc';article.dataset.studyOutput='1';
            article.innerHTML=processFullPipeline(markdown).html;
            if(typeof renderMathInElement==='function')renderMathInElement(article,{throwOnError:false});
            out.replaceChildren(article);out.dataset.smartReady='1';
            if(!opts.outEl||opts.row)document.querySelector('[data-tab="notes"]').click();
            if(opts.row){forceHideU();enableGenButtons();}
            updateStatusStep('Local assembly','done');hideStatusPanel();
            const originals=base.parts.filter(p=>p.quality==='original').length;
            if(originals)toast(`${originals} part(s) kept as original text because the AI response could not be verified.`,'wa',6000);
            return {markdown,title:base.parts[0]?.card?.title||base.name};
        }catch(e){
            const message=controller.signal.aborted?'Stopped. Completed parts remain available.':error(e);
            if(controller.signal.aborted)hideStatusPanel(true);else failStatusPanel(message);
            toast(message,'wa',5500);return null;
        }finally{
            __pipelineAbort=null;lock(false);releaseGenLock();ui.usage();if(sessions.open)reload();
        }
    }
    async function answer(question,system,onProgress,{signal,history=[]}){
        lock(true);
        try{
            const requested=String(question||history.filter(item=>item?.role==='user').at(-1)?.content||'').trim();
            if(!requested)throw new StudyError('Enter a question.');
            const skipped=await ui.ensureCatalogs();
            if(skipped.length)setStatusMessage('Some provider model lists were unavailable; using the others.');
            const {markdown}=await run({question:requested},signal);
            signal.throwIfAborted();hideStatusPanel();onProgress(markdown);return markdown;
        }catch(e){hideStatusPanel(true);throw new Error(signal.aborted?'Generation stopped':error(e));}
        finally{__pipelineAbort=null;lock(false);ui.usage();}
    }
    sessions.addEventListener('toggle',()=>{if(sessions.open)reload();});
    byId('studySettings').addEventListener('toggle',()=>{if(byId('studySettings').open)ui.usage();});
    window.KyroStudy=Object.freeze({
        shouldHandle:()=>ui.hasAnyKey(),hasDocument,generate,answer,attach,invalidate,digest,clearAll,clearCurrent,
        hasAnyKey:()=>ui.hasAnyKey(),
        async legacyBefore(body,signal){
            const sessionRelease=await acquireLock('documind-study',signal);let providerRelease=null;
            try{
                providerRelease=await acquireLock('documind-provider-openrouter',signal);
                const limits=ui.settings('openrouter').limits;
                const tokens=estimate(JSON.stringify(body))+Number(body.max_tokens||0);let delay;
                while((delay=quota.delay(quota.profile('openrouter',limits),tokens))>0){
                    setStatusMessage(`OpenRouter quota cooldown · ${Math.ceil(delay/1000)}s`);
                    if(delay>120000)throw new StudyError('OpenRouter quota is cooling down. Resume later.');
                    await sleep(delay,signal);
                }
                quota.count('openrouter',tokens);return ()=>{providerRelease?.();sessionRelease();};
            }catch(e){providerRelease?.();sessionRelease();throw e;}
        },
        legacyRelease:release=>release?.(),legacyFeedback:response=>quota.feedback('openrouter',response)
    });
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
