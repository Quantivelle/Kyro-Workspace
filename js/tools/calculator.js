export const name = 'calculator';
export const description = 'Evaluate a basic arithmetic expression using a restricted numeric grammar.';
export const parameters = { type: 'object', properties: { expression: { type: 'string', description: 'Arithmetic expression with numbers and + - * / % ** and parentheses.' } }, required: ['expression'], additionalProperties: false };

const MAX_INPUT = 500;
const MAX_TOKENS = 200;
const MAX_EXPONENT = 1000;

export async function execute({ expression } = {}) {
  if (typeof expression !== 'string' || expression.length > MAX_INPUT) throw new TypeError('Provide an arithmetic expression of at most 500 characters.');
  const parser = new Parser(expression);
  const value = parser.parse();
  if (!Number.isFinite(value)) throw new RangeError('The result is not a finite number.');
  return { result: value };
}

// Recursive-descent parser: no eval/Function, property access, identifiers, or calls.
class Parser {
  constructor(source) {
    this.tokens = source.match(/\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|(\*\*|[()+\-*/%]))/gy) || [];
    this.index = 0;
    const compact = source.replace(/\s/g, '');
    if (this.tokens.join('').replace(/\s/g, '') !== compact || this.tokens.length > MAX_TOKENS) throw new SyntaxError('Expression contains unsupported syntax.');
    this.values = this.tokens.map(t => t.trim());
  }
  peek() { return this.values[this.index]; }
  take(value) { if (this.peek() === value) { this.index++; return true; } return false; }
  parse() { if (!this.values.length) throw new SyntaxError('Expression is empty.'); const value = this.additive(); if (this.index !== this.values.length) throw new SyntaxError(`Unexpected token: ${this.peek()}`); return value; }
  additive() { let value = this.multiplicative(); while (this.peek() === '+' || this.peek() === '-') { const op = this.values[this.index++]; const rhs = this.multiplicative(); value = op === '+' ? value + rhs : value - rhs; } return value; }
  multiplicative() { let value = this.unary(); while (['*', '/', '%'].includes(this.peek())) { const op = this.values[this.index++]; const rhs = this.unary(); if ((op === '/' || op === '%') && rhs === 0) throw new RangeError('Division by zero is not allowed.'); value = op === '*' ? value * rhs : op === '/' ? value / rhs : value % rhs; } return value; }
  unary() { if (this.take('+')) return this.unary(); if (this.take('-')) return -this.unary(); return this.power(); }
  power() { let base = this.primary(); if (this.take('**')) { const exponent = this.unary(); if (Math.abs(exponent) > MAX_EXPONENT) throw new RangeError('Exponent is too large.'); base = base ** exponent; } return base; }
  primary() {
    if (this.take('(')) { const value = this.additive(); if (!this.take(')')) throw new SyntaxError('Missing closing parenthesis.'); return value; }
    const token = this.peek();
    if (!token || !/^\d/.test(token) && !/^\.\d/.test(token)) throw new SyntaxError('Expected a number or parenthesized expression.');
    this.index++; const value = Number(token); if (!Number.isFinite(value)) throw new RangeError('Number is out of range.'); return value;
  }
}
