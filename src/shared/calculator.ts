/**
 * Safe, zero-eval recursive-descent scientific math evaluator.
 * Supports: +, -, *, /, ^, parentheses, unary +/-, implicit multiplication (2(3+4), 2pi),
 * constants (pi, e), and functions (sqrt, abs, sin, cos, tan, log, ln, log2, floor, ceil).
 */

export type EvalResult =
  | { ok: true; value: number; formatted: string }
  | { ok: false; error: string };

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
};

const FUNCTIONS: Record<string, (x: number) => number> = {
  sqrt: (x) => {
    if (x < 0) throw new Error('Square root of negative number');
    return Math.sqrt(x);
  },
  abs: (x) => Math.abs(x),
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  log: (x) => {
    if (x <= 0) throw new Error('Logarithm requires positive input');
    return Math.log10(x);
  },
  ln: (x) => {
    if (x <= 0) throw new Error('Natural log requires positive input');
    return Math.log(x);
  },
  log2: (x) => {
    if (x <= 0) throw new Error('log2 requires positive input');
    return Math.log2(x);
  },
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
};

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let start = i;
      let dotCount = 0;
      while (i < input.length && /[0-9.]/.test(input[i])) {
        if (input[i] === '.') dotCount++;
        if (dotCount > 1) throw new Error('Invalid decimal number');
        i++;
      }
      const raw = input.slice(start, i);
      const num = Number(raw);
      if (!Number.isFinite(num)) throw new Error('Invalid number');
      tokens.push({ type: 'num', value: num });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let start = i;
      while (i < input.length && /[a-zA-Z0-9]/.test(input[i])) {
        i++;
      }
      tokens.push({ type: 'ident', value: input.slice(start, i).toLowerCase() });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    throw new Error(`Unsupported character "${ch}"`);
  }

  // Insert implicit multiplication tokens (e.g. 2(3+4), 2pi, (2)(3))
  const out: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const cur = tokens[idx];
    const prev = out[out.length - 1];
    if (prev) {
      const prevEndsValue =
        prev.type === 'num' ||
        prev.type === 'rparen' ||
        (prev.type === 'ident' && prev.value in CONSTANTS);
      const curStartsFactor =
        cur.type === 'lparen' || cur.type === 'ident' || cur.type === 'num';
      if (prevEndsValue && curStartsFactor) {
        out.push({ type: 'op', value: '*' });
      }
    }
    out.push(cur);
  }
  return out;
}

export function evaluateMathExpression(expression: string): EvalResult {
  const cleaned = expression.trim().replace(/×/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi');
  if (!cleaned) return { ok: false, error: 'Enter an expression' };
  if (cleaned.length > 200) return { ok: false, error: 'Expression too long' };

  try {
    const tokens = tokenize(cleaned);
    let pos = 0;

    const peek = (): Token | undefined => tokens[pos];
    const consume = (): Token => tokens[pos++];

    function parseExpr(): number {
      let left = parseTerm();
      while (true) {
        const tok = peek();
        if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
          consume();
          const right = parseTerm();
          left = tok.value === '+' ? left + right : left - right;
        } else {
          break;
        }
      }
      return left;
    }

    function parseTerm(): number {
      let left = parsePower();
      while (true) {
        const tok = peek();
        if (tok?.type === 'op' && (tok.value === '*' || tok.value === '/')) {
          consume();
          const right = parsePower();
          if (tok.value === '/') {
            if (Math.abs(right) < 1e-15) throw new Error('Division by zero');
            left = left / right;
          } else {
            left = left * right;
          }
        } else {
          break;
        }
      }
      return left;
    }

    function parsePower(): number {
      const base = parseUnary();
      const tok = peek();
      if (tok?.type === 'op' && tok.value === '^') {
        consume();
        const exp = parsePower();
        return Math.pow(base, exp);
      }
      return base;
    }

    function parseUnary(): number {
      const tok = peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const val = parseUnary();
        return tok.value === '-' ? -val : val;
      }
      return parsePrimary();
    }

    function parsePrimary(): number {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of expression');
      if (tok.type === 'num') {
        consume();
        return tok.value;
      }
      if (tok.type === 'ident') {
        consume();
        if (tok.value in CONSTANTS) {
          return CONSTANTS[tok.value];
        }
        if (tok.value in FUNCTIONS) {
          const next = peek();
          if (!next || next.type !== 'lparen') {
            throw new Error(`Expected "(" after ${tok.value}`);
          }
          consume();
          const arg = parseExpr();
          const close = peek();
          if (!close || close.type !== 'rparen') {
            throw new Error('Missing closing parenthesis');
          }
          consume();
          return FUNCTIONS[tok.value](arg);
        }
        throw new Error(`Unknown identifier "${tok.value}"`);
      }
      if (tok.type === 'lparen') {
        consume();
        const val = parseExpr();
        const close = peek();
        if (!close || close.type !== 'rparen') {
          throw new Error('Missing closing parenthesis');
        }
        consume();
        return val;
      }
      throw new Error('Unexpected token in expression');
    }

    const result = parseExpr();
    if (pos < tokens.length) {
      throw new Error('Unexpected trailing input');
    }
    if (!Number.isFinite(result)) {
      throw new Error('Result is not finite');
    }

    const normalized = Object.is(result, -0) ? 0 : Math.round(result * 1e10) / 1e10;
    return { ok: true, value: normalized, formatted: String(normalized) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid mathematical expression',
    };
  }
}
