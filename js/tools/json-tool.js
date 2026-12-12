export const name = 'json_tool';
export const description = 'Parse, stringify, or query JSON using a safe dot/bracket path.';
export const parameters = {
  type: 'object',
  properties: {
    operation: { type: 'string', enum: ['parse', 'stringify', 'query'] },
    json: { type: 'string', description: 'JSON text for parse/query operations.' },
    value: { description: 'JSON-compatible value to stringify.' },
    path: { type: 'string', description: 'Safe path such as a.b[0].c.' }
  },
  required: ['operation'], additionalProperties: false
};

export const MAX_JSON_BYTES = 2 * 1024 * 1024;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export class JsonToolError extends Error {
  constructor(message, name = 'JsonToolError') { super(message); this.name = name; }
}

export async function execute(args = {}) {
  try {
    const { operation } = args;
    if (!['parse', 'stringify', 'query'].includes(operation)) throw new JsonToolError('operation must be parse, stringify, or query.', 'JsonOperationError');
    if (operation === 'stringify') return { ok: true, result: safeStringify(args.value) };
    const source = args.json;
    if (typeof source !== 'string') throw new JsonToolError('json must be a string.', 'JsonInputError');
    assertSize(source);
    let parsed;
    try { parsed = JSON.parse(source); } catch (error) { throw new JsonToolError(`Invalid JSON: ${error.message}`, 'JsonParseError'); }
    rejectForbiddenKeys(parsed);
    if (operation === 'parse') return { ok: true, result: parsed };
    if (typeof args.path !== 'string') throw new JsonToolError('path must be a string for query.', 'JsonPathError');
    const result = resolvePath(parsed, args.path);
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: `${error.name || 'JsonToolError'}: ${error.message || 'JSON operation failed.'}` };
  }
}

function assertSize(text) {
  const bytes = new TextEncoder().encode(text).byteLength;
  if (bytes > MAX_JSON_BYTES) throw new JsonToolError(`JSON input exceeds the ${MAX_JSON_BYTES}-byte limit.`, 'JsonSizeError');
}
function safeStringify(value) {
  const seen = new WeakSet();
  const stack = new WeakSet();
  const check = (item, path = '$') => {
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return;
    if (typeof item === 'number') { if (!Number.isFinite(item)) throw new JsonToolError(`Non-finite number at ${path}.`, 'JsonSerializationError'); return; }
    if (typeof item !== 'object') throw new JsonToolError(`Non-JSON-serializable ${typeof item} at ${path}.`, 'JsonSerializationError');
    if (stack.has(item)) throw new JsonToolError(`Cyclic reference detected at ${path}.`, 'JsonCycleError');
    if (seen.has(item)) return; // repeated non-cyclic references serialize normally
    seen.add(item); stack.add(item);
    if (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) throw new JsonToolError(`Non-plain object at ${path}.`, 'JsonSerializationError');
    for (const key of Object.keys(item)) check(item[key], `${path}.${key}`);
    stack.delete(item);
  };
  check(value);
  let result;
  try { result = JSON.stringify(value); } catch (error) { throw new JsonToolError(`Unable to stringify value: ${error.message}`, 'JsonSerializationError'); }
  if (result === undefined) throw new JsonToolError('Value is not JSON-serializable.', 'JsonSerializationError');
  assertSize(result);
  return result;
}
function rejectForbiddenKeys(value) {
  if (!value || typeof value !== 'object') return;
  const stack = [value];
  while (stack.length) {
    const current = stack.pop();
    for (const key of Object.keys(current)) {
      if (FORBIDDEN_KEYS.has(key)) throw new JsonToolError(`Forbidden object key: ${key}.`, 'JsonPathError');
      if (current[key] && typeof current[key] === 'object') stack.push(current[key]);
    }
  }
}
function tokenizePath(path) {
  const tokens = [];
  const pattern = /(?:^|\.)([A-Za-z_$][\w$]*|\d+)|\[(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|(\d+))\]/gy;
  let cursor = 0;
  while (cursor < path.length) {
    pattern.lastIndex = cursor;
    const match = pattern.exec(path);
    if (!match) throw new JsonToolError(`Invalid path syntax near position ${cursor}.`, 'JsonPathError');
    const token = match[1] ?? match[2] ?? match[3] ?? match[4];
    if (FORBIDDEN_KEYS.has(token)) throw new JsonToolError(`Forbidden path segment: ${token}.`, 'JsonPathError');
    tokens.push(token);
    cursor = pattern.lastIndex;
  }
  if (!tokens.length) throw new JsonToolError('Path cannot be empty.', 'JsonPathError');
  return tokens;
}
function resolvePath(value, path) {
  let current = value;
  for (const segment of tokenizePath(path)) {
    if (current === null || (typeof current !== 'object' && typeof current !== 'string') || !Object.hasOwn(Object(current), segment)) throw new JsonToolError(`Path not found: ${path}`, 'JsonPathError');
    current = current[segment];
  }
  return current;
}
