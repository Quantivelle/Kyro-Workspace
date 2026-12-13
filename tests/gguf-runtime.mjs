// Development only. Load local weights and prebuilt bindings on explicit
// opt-in. No downloads, prompt logging or persistent chat history.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { responseSchemas } from '../assets/js/core/document-checks.js';

export async function localRuntime(onClose, writeLimit, contextSize = 8192) {
    const moduleFile = createRequire(import.meta.url).resolve('node-llama-cpp');
    const { getLlama, LlamaChatSession } = await import(pathToFileURL(moduleFile));
    const llama = await getLlama({ gpu: false, build: 'never', skipDownload: true });
    onClose(() => llama.dispose());
    const model = await llama.loadModel({ modelPath: process.env.KYRO_GGUF });
    const context = await model.createContext({ contextSize, batchSize: 128, threads: 2 });
    const session = new LlamaChatSession({ contextSequence: context.getSequence() });
    const grammar = {};
    for (const [phase, schema] of Object.entries(responseSchemas)) grammar[phase] = await llama.createGrammarForJsonSchema(schema);
    const runtime = {
        context: context.contextSize,
        measure: text => model.tokenize(text).length,
        infer({ format = 'write', prompt, output, signal }) {
            session.resetChatHistory();
            // Only a verdict or issue list is short. A replacement note, a
            // grouped observation or a question/answer needs the writer budget.
            const short = format === 'check' || format === 'comparison';
            return session.prompt(prompt, { grammar: grammar[format], budgets: { thoughtTokens: 0 },
                maxTokens: Math.min(output, short ? 96 : writeLimit), temperature: 0, signal });
        }
    };
    return { model, runtime };
}
