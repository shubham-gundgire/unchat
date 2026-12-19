/**
 * A small, safe arithmetic language: "2x^2 + sin(pi*x) / 3".
 *
 * One engine for everything in the product that computes: curves on a Plot,
 * the @Calc function a generated app uses for its own arithmetic, and the
 * read-outs of sliders. An expression is parsed to a tree and evaluated by
 * walking it; nothing is ever passed to eval or Function, so text written by
 * a model or typed by a person can only ever produce a number.
 *
 *   compile("a*x^2 + b").evaluate({ a: 2, b: 1, x: 3 })  -> 19
 *
 * Grammar (lowest to highest precedence):
 *   comparison   a < b, a <= b, a > b, a >= b, a == b, a != b   (1 or 0)
 *   sum          a + b, a - b
 *   product      a * b, a / b, a % b, and implicit: 2x, 2(x+1), (a)(b), x y
 *   unary        -a, +a
 *   power        a ^ b (right associative), a ** b
 *   postfix      a!  a%  (percent only when nothing follows: "15%" is 0.15)
 *   atom         number, name, name(args), (expr), |expr|
 */

type Node =
  | { k: "num"; v: number }
  | { k: "var"; n: string }
  | { k: "un"; op: "-" | "!" | "pct"; a: Node }
  | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "call"; n: string; args: Node[] };

const CONSTANTS: Record<string, number> = { pi: Math.PI, "π": Math.PI, e: Math.E, tau: Math.PI * 2, inf: Infinity, phi: (1 + Math.sqrt(5)) / 2 };

function factorial(n: number): number {
  if (n < 0 || !Number.isInteger(n)) return NaN;
  if (n > 170) return Infinity;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

const FUNCTIONS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x),
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, sign: Math.sign,
  exp: Math.exp, ln: Math.log, log: (x, base) => (base === undefined ? Math.log10(x) : Math.log(x) / Math.log(base)),
  log2: Math.log2, log10: Math.log10,
  floor: Math.floor, ceil: Math.ceil, trunc: Math.trunc,
  round: (x, places = 0) => {
    const f = 10 ** Math.max(0, Math.min(12, Math.round(places)));
    return Math.round((x + Number.EPSILON) * f) / f;
  },
  min: (...a) => Math.min(...a), max: (...a) => Math.max(...a),
  pow: Math.pow, mod: (a, b) => ((a % b) + b) % b,
  hypot: (...a) => Math.hypot(...a),
  fact: factorial,
  deg: (x) => (x * 180) / Math.PI, rad: (x) => (x * Math.PI) / 180,
  clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)),
  if: (c, a, b) => (c ? a : b),
  nCr: (n, r) => factorial(n) / (factorial(r) * factorial(n - r)),
  nPr: (n, r) => factorial(n) / factorial(n - r),
};

type Tok = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  // The typographic signs a person or a calculator key would produce.
  const s = src.replace(/[×·∙]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-").replace(/√/g, "sqrt").replace(/,(?=\d{3}(\D|$))/g, "");
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === " " || c === "\t" || c === "\n") {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = s.slice(i).match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i);
      if (!m) throw new Error(`Unexpected "${c}"`);
      out.push({ t: "num", v: parseFloat(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_π]/.test(c)) {
      const m = s.slice(i).match(/^[A-Za-z_π][A-Za-z0-9_]*/)!;
      out.push({ t: "id", v: m[0] });
      i += m[0].length;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (["<=", ">=", "==", "!=", "**"].includes(two)) {
      out.push({ t: "op", v: two === "**" ? "^" : two });
      i += 2;
      continue;
    }
    if ("+-*/^%(),!<>|=".includes(c)) {
      out.push({ t: "op", v: c === "=" ? "==" : c });
      i++;
      continue;
    }
    throw new Error(`Unexpected "${c}"`);
  }
  return out;
}

function parse(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === "op" && peek()!.v === v;
  const eat = (v: string) => {
    if (!isOp(v)) throw new Error(`Expected "${v}"`);
    p++;
  };
  // Inside |...| a bar closes the absolute value instead of opening another.
  let bars = 0;

  const startsAtom = () => {
    const t = peek();
    if (!t) return false;
    if (t.t === "num" || t.t === "id") return true;
    return t.v === "(" || (t.v === "|" && bars === 0);
  };

  function comparison(): Node {
    let a = sum();
    while (peek()?.t === "op" && ["<", ">", "<=", ">=", "==", "!="].includes(String(peek()!.v))) {
      const op = toks[p++].v as string;
      a = { k: "bin", op, a, b: sum() };
    }
    return a;
  }
  function sum(): Node {
    let a = product();
    while (isOp("+") || isOp("-")) {
      const op = toks[p++].v as string;
      a = { k: "bin", op, a, b: product() };
    }
    return a;
  }
  function product(): Node {
    let a = unary();
    for (;;) {
      if (isOp("*") || isOp("/")) {
        const op = toks[p++].v as string;
        a = { k: "bin", op, a, b: unary() };
      } else if (isOp("%") && toks[p + 1] && (toks[p + 1].t !== "op" || toks[p + 1].v === "(")) {
        p++;
        a = { k: "bin", op: "%", a, b: unary() };
      } else if (startsAtom()) {
        // 2x, 2(x + 1), (a)(b), x y
        a = { k: "bin", op: "*", a, b: power() };
      } else return a;
    }
  }
  function unary(): Node {
    if (isOp("-")) {
      p++;
      return { k: "un", op: "-", a: unary() };
    }
    if (isOp("+")) {
      p++;
      return unary();
    }
    return power();
  }
  function power(): Node {
    const base = postfix();
    if (isOp("^")) {
      p++;
      return { k: "bin", op: "^", a: base, b: unary() };
    }
    return base;
  }
  function postfix(): Node {
    let a = atom();
    for (;;) {
      if (isOp("!")) {
        p++;
        a = { k: "un", op: "!", a };
      } else if (isOp("%") && (!toks[p + 1] || (toks[p + 1].t === "op" && toks[p + 1].v !== "("))) {
        p++;
        a = { k: "un", op: "pct", a };
      } else return a;
    }
  }
  function atom(): Node {
    const t = peek();
    if (!t) throw new Error("Incomplete expression");
    if (t.t === "num") {
      p++;
      return { k: "num", v: t.v };
    }
    if (t.t === "id") {
      p++;
      if (isOp("(") && (t.v in FUNCTIONS || !(t.v in CONSTANTS))) {
        // A name followed by "(" is a call when the name is a function; otherwise it multiplies.
        if (!(t.v in FUNCTIONS)) return { k: "var", n: t.v };
        p++;
        const args: Node[] = [];
        if (!isOp(")")) {
          args.push(comparison());
          while (isOp(",")) {
            p++;
            args.push(comparison());
          }
        }
        eat(")");
        return { k: "call", n: t.v, args };
      }
      return { k: "var", n: t.v };
    }
    if (t.v === "(") {
      p++;
      const saved = bars;
      bars = 0;
      const a = comparison();
      bars = saved;
      eat(")");
      return a;
    }
    if (t.v === "|") {
      p++;
      bars++;
      const a = comparison();
      bars--;
      eat("|");
      return { k: "call", n: "abs", args: [a] };
    }
    throw new Error(`Unexpected "${t.v}"`);
  }

  const tree = comparison();
  if (p < toks.length) throw new Error(`Unexpected "${String(toks[p].v)}"`);
  return tree;
}

function run(n: Node, scope: Record<string, number>): number {
  switch (n.k) {
    case "num":
      return n.v;
    case "var": {
      if (Object.prototype.hasOwnProperty.call(scope, n.n)) return Number(scope[n.n]);
      if (n.n in CONSTANTS) return CONSTANTS[n.n];
      throw new Error(`Unknown name "${n.n}"`);
    }
    case "un": {
      const a = run(n.a, scope);
      return n.op === "-" ? -a : n.op === "!" ? factorial(a) : a / 100;
    }
    case "call": {
      const f = FUNCTIONS[n.n];
      if (!f) throw new Error(`Unknown function "${n.n}"`);
      return f(...n.args.map((x) => run(x, scope)));
    }
    case "bin": {
      const a = run(n.a, scope);
      const b = run(n.b, scope);
      switch (n.op) {
        case "+": return a + b;
        case "-": return a - b;
        case "*": return a * b;
        case "/": return a / b;
        case "%": return a % b;
        case "^": return Math.pow(a, b);
        case "<": return a < b ? 1 : 0;
        case ">": return a > b ? 1 : 0;
        case "<=": return a <= b ? 1 : 0;
        case ">=": return a >= b ? 1 : 0;
        case "==": return Math.abs(a - b) < 1e-12 ? 1 : 0;
        case "!=": return Math.abs(a - b) < 1e-12 ? 0 : 1;
      }
    }
  }
  return NaN;
}

function names(n: Node, into: Set<string>): void {
  if (n.k === "var") {
    if (!(n.n in CONSTANTS)) into.add(n.n);
  } else if (n.k === "un") names(n.a, into);
  else if (n.k === "bin") {
    names(n.a, into);
    names(n.b, into);
  } else if (n.k === "call") n.args.forEach((a) => names(a, into));
}

export interface Compiled {
  /** NaN when the expression has no value at this point (a pole, a root of a negative, an unknown name). */
  evaluate: (scope?: Record<string, number>) => number;
  /** The names the expression reads, constants excluded. */
  variables: string[];
}

const cache = new Map<string, Compiled | null>();

/** Returns null when the text is not a valid expression. Results are cached by text. */
export function compile(text: string): Compiled | null {
  const src = String(text ?? "").trim().slice(0, 400);
  if (!src) return null;
  if (cache.has(src)) return cache.get(src)!;
  let out: Compiled | null = null;
  try {
    // "y = 2x + 1" and "f(x) = 2x + 1" are read as their right-hand side.
    const body = src.replace(/^\s*(?:[a-zA-Z]\w*\s*\(\s*[a-zA-Z]\w*\s*\)|y)\s*=(?!=)/, "");
    const tree = parse(body);
    const vars = new Set<string>();
    names(tree, vars);
    out = {
      variables: [...vars],
      evaluate: (scope = {}) => {
        try {
          return run(tree, scope);
        } catch {
          return NaN;
        }
      },
    };
  } catch {
    out = null;
  }
  if (cache.size > 500) cache.clear();
  cache.set(src, out);
  return out;
}

/** A number as a person would write it: no float noise, thousands separated when large. */
export function tidy(n: number, places = 10): string {
  if (!Number.isFinite(n)) return Number.isNaN(n) ? "Error" : n > 0 ? "∞" : "−∞";
  const r = Number(n.toPrecision(12));
  if (r !== 0 && (Math.abs(r) >= 1e15 || Math.abs(r) < 1e-7)) return r.toExponential(6).replace(/\.?0+e/, "e");
  const f = 10 ** places;
  return String(Math.round((r + Number.EPSILON) * f) / f);
}

/** Evaluates text to a number, or null when it is not a valid, finite calculation. */
export function calculate(text: string, scope: Record<string, number> = {}): number | null {
  const c = compile(text);
  if (!c) return null;
  const v = c.evaluate(scope);
  return Number.isFinite(v) ? v : null;
}
