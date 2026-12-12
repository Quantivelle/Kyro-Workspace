import {StudyError} from './plan.js';

export async function digest(value) {
    if (!globalThis.crypto?.subtle) throw new StudyError('Open Kyro over HTTPS for local document matching.');
    const bytes=typeof value==='string'?new TextEncoder().encode(value):value;
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}

// Separate database: neither PDF binaries nor keys enter the saved-notes store.
export function createStore(factory) {
    let connection;
    const failure=()=>new StudyError('Cannot save local sessions. Enable IndexedDB or free storage space, then try again.');
    async function open() {
        if (!connection) connection=new Promise((resolve,reject)=>{
            const r=factory.open('documind_study',1);
            r.onupgradeneeded=()=>{
                r.result.createObjectStore('jobs',{keyPath:'id'});
                r.result.createObjectStore('index',{keyPath:'id'});
            };
            r.onblocked=r.onerror=()=>reject(failure());
            r.onsuccess=()=>{
                r.result.onversionchange=()=>{r.result.close();connection=null;};
                resolve(r.result);
            };
        });
        return connection;
    }
    async function run(write,operation) {
        try {
            const db=await open();
            return await new Promise((resolve,reject)=>{
                const tx=db.transaction(['jobs','index'],write?'readwrite':'readonly');
                tx.onabort=()=>reject(failure());
                const request=operation(tx.objectStore('jobs'),tx.objectStore('index'));
                tx.oncomplete=()=>resolve(request?.result);
            });
        } catch { connection=null; throw failure(); }
    }
    return {
        get:id=>run(false,j=>j.get(id)),
        list:()=>run(false,(_,i)=>i.getAll()),
        save:job=>run(true,(j,i)=>{
            j.put(job);
            const {id,root,name,kind,parts,files}=job;
            i.put({id,root,name,kind,files,updated:Date.now(),total:parts.length,done:parts.filter(p=>p.status==='done').length});
        }),
        remove:keys=>run(true,(j,i)=>{for(const key of keys){j.delete(key);i.delete(key);}}),
        clear:()=>run(true,(j,i)=>{j.clear();i.clear();})
    };
}
