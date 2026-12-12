import {caps, plan, requestFor, validate, assemble, estimate, main, StudyError} from './plan.js';
import {ids, cost, send, sleep, selectContext, label} from './providers.js';
import {getCatalog} from './catalog.js';
import {digest} from './store.js';

export function migrateLegacyGroq(job,requestyKey) {
    const pending=job.parts.filter(part=>part.provider==='groq'&&part.status!=='done');
    if(!pending.length)return false;
    if(!requestyKey) throw new StudyError('This saved session has unfinished Groq parts. Add and save a Requesty key to continue; the source stays local until you resume.');
    for(const part of pending)part.provider='requesty';
    job.used={...(job.used||{})};delete job.used.groq;
    if(job.inputCaps){job.inputCaps={...job.inputCaps};delete job.inputCaps.groq;}
    return true;
}

export async function dispatch(job,{profile,quota,save,signal,report,invoke,pause=sleep}) {
    const pendingBeforeResize=job.parts.filter(p=>p.status!=='done');
    const reserved=Object.fromEntries(ids.map(id=>[id,(job.used[id]||0)+pendingBeforeResize.filter(p=>p.provider===id).length]));
    const resized=[];let changed=false;
    for(const part of job.parts) {
        if(part.status==='done') {resized.push(part);continue;}
        const base=profile(part.provider),source=main(job.source,part);
        const cap=job.inputCaps?.[part.provider];
        const p=base&&Number.isFinite(cap)?{...base,target:Math.min(base.target||cap,cap)}:base;
        if(!p||!Number.isFinite(p.target)||estimate(source)<=p.target) {resized.push(part);continue;}
        const used={...(job.used||{}),[part.provider]:Math.max(0,reserved[part.provider]-1)};
        const children=plan(source,[p],job.task||'',used).map(child=>({...child,
            start:part.start+child.start,end:part.start+child.end,file:part.file,status:'pending'}));
        if(children.length<=1) {resized.push(part);continue;}
        resized.push(...children);reserved[part.provider]+=children.length-1;changed=true;
    }
    if(changed) {job.parts=resized;await save(job);}
    const pending=job.parts.filter(p=>p.status!=='done');
    const requests=new Map();
    // Preflight the entire wave before sending even a single document region.
    for (const id of ids) {
        const queue=pending.filter(p=>p.provider===id);
        if (!queue.length) continue;
        const p=profile(id);
        if (!p) throw new StudyError(`Enable ${label(id)} in Settings to resume this session.`);
        if ((job.used[id]||0)+queue.length>caps[id]) throw new StudyError(`${p.name}: attempt budget reached. Discard this session before starting a new wave.`);
        let total=0;
        for (const part of queue) {
            const request=requestFor(job,part);
            const tokens=cost(request);
            if (estimate(request.system+request.user)>p.context || tokens>(p.tpm||Infinity) || request.output>p.output) throw new StudyError(`${p.name}: part exceeds the model or token budget. Choose fewer pages or adjust limits.`);
            total+=tokens;
            requests.set(part,request);
        }
        if (total>p.dailyTokens || queue.length>p.remaining) throw new StudyError(`${p.name}: daily budget insufficient. Resume later.`);
    }
    async function worker(id) {
        for (const part of pending.filter(p=>p.provider===id)) {
            signal.throwIfAborted();
            const request=requests.get(part),tokens=cost(request);
            let delay;
            while ((delay=quota.delay(profile(id),tokens))>0) {
                if (delay>120000) throw new StudyError(`${label(id)} is cooling down. Resume after quota resets.`);
                report(job,part,'waiting');
                await pause(delay,signal);
            }
            // Reserve before network I/O. Interrupted/failed attempts count across reloads.
            job.used[id]=(job.used[id]||0)+1;
            await save(job);
            signal.throwIfAborted();
            report(job,part,'active');
            const text=await invoke(id,request,signal);
            signal.throwIfAborted();
            Object.assign(part,validate(job,part,text));
            await save(job);
            report(job,part,'done');
        }
    }
    const results=await Promise.allSettled(ids.map(worker));
    signal.throwIfAborted();
    const failed=results.find(r=>r.status==='rejected');
    if (failed) {
        const error=failed.reason;
        if(error?.code==='request-too-large'&&ids.includes(error.provider)) {
            const id=error.provider,current=job.inputCaps?.[id]||profile(id)?.target||1500;
            job.inputCaps={...(job.inputCaps||{}),[id]:Math.max(250,Math.floor(current/2))};
            await save(job);
            error.message=`${label(id)} rejected the request as too large. The source is saved; resume this session to retry with smaller sections.`;
        }
        throw error;
    }
    return assemble(job);
}

export function createEngine({store,quota,settings,report,stage,transport}) {
    function profile(id) {
        const {key,limits,model}=settings(id);
        return key && getCatalog(id).some(item=>item.id===model) ? quota.profile(id,{...limits,model}) : null;
    }
    function available() {
        const configured=ids.map(profile).filter(Boolean);
        if (!configured.length) throw new StudyError('Enable a provider and add its key in Settings.');
        const ready=configured.filter(p=>p.remaining>0 && p.dailyTokens>0 && p.until<=Date.now());
        if (!ready.length) throw new StudyError('All providers are cooling down or out of quota. Resume later.');
        return ready;
    }
    const invoke=(id,request,signal)=>{const config=settings(id);return send(id,config.key,{...request,model:config.model,limits:config.limits},signal,quota,transport);};
    async function process(job,signal) {
        signal.throwIfAborted();
        if(migrateLegacyGroq(job,settings('requesty')?.key))await store.save(job);
        await stage(job);
        return dispatch(job,{profile,quota,save:store.save,signal,report,invoke});
    }
    async function prepare(files,signal) {
        const id=await digest('study-v1:'+files.map(f=>f.hash).join(':'));
        let job=await store.get(id);
        if (!job) {
            const source=files.map((f,i)=>`--- File ${i+1} ---\n${f.text}`).join('\n\n');
            const name=files.map(f=>f.name).join(', ');
            const refs=files.map(({name,hash})=>({name,hash}));
            job={id,root:id,name,files:refs,source,kind:'Refined material',task:'',used:{},parts:[]};
            // Isolate individual files where possible so adding/removing PDFs can reuse them.
            const index=await store.list();
            const reserved={};
            let start=0;
            for (const [i,file] of files.entries()) {
                const end=start+`--- File ${i+1} ---\n${file.text}`.length+(i<files.length-1?2:0);
                const prior=index.find(r=>r.root===r.id && r.done===r.total && r.files.some(f=>f.hash===file.hash));
                const old=prior && await store.get(prior.id);
                const reusable=old?.parts.filter(p=>p.file===file.hash);
                if (reusable?.length) {
                    const delta=start-reusable[0].start;
                    for (const p of reusable) job.parts.push({...p,start:p.start+delta,end:p.end+delta,cached:true});
                    job.parts.at(-1).end=end;
                } else {
                    try {
                        const parts=plan(source.slice(start,end),available(),'',reserved);
                        for (const part of parts) {
                            reserved[part.provider]=(reserved[part.provider]||0)+1;
                            job.parts.push({...part,start:start+part.start,end:start+part.end,file:file.hash});
                        }
                    } catch (e) {
                        if (!(e instanceof StudyError)) throw e;
                        job.parts=plan(source,available());
                        break;
                    }
                }
                start=end;
            }
            if (job.parts.length>17) job.parts=plan(source,available());
            signal.throwIfAborted();
            await store.save(job);
        }
        return job;
    }
    async function run({files,root,kind,task,question,signal,resume}) {
        const base=root ? await store.get(root) : await prepare(files,signal);
        if (!base) throw new StudyError('Session not found. Extract the PDF again.');
        const markdown=await process(base,signal);
        if (question) {
            const {id,request,partial}=selectContext(available(),base.parts,question);
            signal.throwIfAborted();
            const answer=await invoke(id,request,signal);
            return {base,markdown:(partial?'*Context limit: answered from selected passages only.*\n\n':'')+answer};
        }
        if (!task && (!resume||resume===base.id)) return {base,markdown};
        const id=resume||await digest(JSON.stringify([base.id,kind,task]));
        let output=await store.get(id);
        if (!output) {
            if (resume) throw new StudyError('Output no longer available.');
            const source=base.parts.map(p=>p.content).join('\n\n');
            output={id,root:base.id,name:base.name,files:base.files,kind,source,task,used:{},parts:plan(source,available(),task)};
            await store.save(output);
        }
        return {base,markdown:await process(output,signal)};
    }
    return {run};
}
const minuteWait=60000;
