import { responseSchemas } from '../core/document-checks.js';
import { checkStop, DocumentError } from '../core/document-engine.js';

// Use only an already-installed, on-device LanguageModel. In particular, never
// turn 'downloadable' into a large automatic download on a student's device.
export async function installedModel(api) {
    try { return (await api?.availability()) === 'available'; }
    catch { return false; }
}

function destroy(session) {
    try { session.destroy(); } catch { /* The browser may already have evicted it. */ }
}

export async function openBrowserModel(api, signal) {
    checkStop(signal);
    const ready = await installedModel(api);
    checkStop(signal);
    if (!ready) throw new DocumentError('No on-device model is ready. Use Source review instead.');
    let session;
    try { session = await api.create({ signal }); }
    catch {
        checkStop(signal);
        throw new DocumentError('Could not open the installed model. Free device memory or use Source review.');
    }
    const measure = session.measureInputUsage || session.countPromptTokens;
    const context = session.contextWindow ?? session.inputQuota ?? session.maxTokens;
    if (signal?.aborted || typeof session.clone !== 'function' || typeof measure !== 'function' ||
        !Number.isSafeInteger(context) || context < 4096) {
        destroy(session);
        checkStop(signal);
        throw new DocumentError('This browser needs measurable, isolated prompts and a 4,096-token window. Use Source review instead.');
    }
    return {
        context,
        measure: text => measure.call(session, text),
        async infer({ phase, format = phase, prompt, signal }) {
            // Cloning an empty session shares the model, not previous messages.
            // The browser owns decoding; the controller rejects oversized replies.
            checkStop(signal);
            const pass = await session.clone({ signal });
            let overflow = false;
            const mark = () => { overflow = true; };
            try {
                pass.addEventListener('contextoverflow', mark);
                pass.addEventListener('quotaoverflow', mark);
                checkStop(signal);
                const raw = await pass.prompt(prompt, {
                    signal, responseConstraint: responseSchemas[format], omitResponseConstraintInput: true
                });
                checkStop(signal);
                if (overflow) throw new DocumentError('The on-device model exceeded its context.');
                return raw;
            } finally {
                pass.removeEventListener('contextoverflow', mark);
                pass.removeEventListener('quotaoverflow', mark);
                destroy(pass);
            }
        },
        close: () => destroy(session)
    };
}
