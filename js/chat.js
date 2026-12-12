import { tools, getToolByName } from './tools/index.js';
import * as openrouter from './providers/openrouter.js';
const MAX_TOOL_ROUNDS = 5;
export async function chat(messages, { key, model, fetchImpl, onTool = () => {} } = {}) {
  const history = messages.map(message => ({ ...message }));
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const response = await openrouter.chat(history, { key, model, fetchImpl, tools: tools.map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } })) });
    const choice = response.choices?.[0];
    if (choice?.finish_reason !== 'tool_calls' || !choice.message?.tool_calls?.length) return choice?.message?.content || '';
    if (round === MAX_TOOL_ROUNDS) return 'Tool-call limit reached. Please continue with a new request.';
    history.push(choice.message);
    for (const call of choice.message.tool_calls) {
      let result;
      try {
        const tool = getToolByName(call.function?.name);
        if (!tool) throw new Error(`Unknown tool: ${call.function?.name}`);
        const args = JSON.parse(call.function.arguments || '{}');
        result = await tool.execute(args);
        onTool({ name: tool.name, ok: true });
      } catch (error) { result = { error: error?.message || 'Tool failed.' }; onTool({ name: call.function?.name, ok: false }); }
      history.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  return 'Tool-call limit reached.';
}
export const TOOL_LOOP_LIMIT = MAX_TOOL_ROUNDS;
