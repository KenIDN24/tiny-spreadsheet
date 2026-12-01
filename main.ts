// Tiny spreadsheet evaluator — implements make.fun's formula subset v1 (SPEC.md).
//
// Reads every workbook under MAKEFUN_INPUT_DIR (or /input) and writes one
// values.txt per workbook under MAKEFUN_OUTPUT_DIR (or /output): one line
// "<ref>\t<value>" for every formula cell, in file order.
//
// A value is a number, a string, a boolean, null (blank) or an error object
// { err: code }. Formula cells memoize their (blank-normalized) value, so a
// reference to a formula whose value is blank reads 0, exactly as the SPEC
// states a formula cell's value is its formula's value.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- errors

const ERROR_CODES = ['#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#N/A', '#NUM!', '#CIRC!'];
const ERRORS = new Map(ERROR_CODES.map((c) => [c, Object.freeze({ err: c })]));
const isError = (v) => v !== null && typeof v === 'object' && typeof v.err === 'string';
const makeError = (code) => ERRORS.get(code);

// ---------------------------------------------------------------- dates
//
// Proleptic Gregorian day numbers (Howard Hinnant's civil-date algorithms;
// day 0 is 1970-01-01). Serial 0 is 1899-12-30, so serial 61 is 1900-03-01,
// Excel's serial from then on.

function daysFromCivil(y, m, d) {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = m > 2 ? m - 3 : m + 9;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z) {
  const zz = z + 719468;
  const era = Math.floor(zz / 146097);
  const doe = zz - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return [y, m, d];
}

const EPOCH_DAY = daysFromCivil(1899, 12, 30);
const SERIAL_MIN = 61;
const SERIAL_MAX = 2958465;

// ---------------------------------------------------------------- workbook

const COLS = 26;
const ROWS = 999;
const cellKey = (c, r) => `${c},${r}`;
const refName = (c, r) => String.fromCharCode(64 + c) + r;

/** A cell's typed content: a formula is handled by the sheet; anything else is a constant. */
function constantOf(content) {
  if (content.startsWith("'")) return content.slice(1);
  if (content === 'TRUE') return true;
  if (content === 'FALSE') return false;
  if (/^-?\d+(\.\d+)?$/.test(content)) return Number(content);
  return content;
}

/** workbook.txt's lines: [{ ref, c, r, content }] in file order. */
function parseWorkbook(text) {
  const cells = [];
  for (const line of text.split('\n')) {
    if (line === '') continue;
    const tab = line.indexOf('\t');
    const m = /^([A-Z])([1-9]\d{0,2})$/.exec(line.slice(0, tab));
    if (tab < 0 || m === null) throw new Error('workbook.txt: a line that is no <ref>\\t<content>: ' + JSON.stringify(line.slice(0, 40)));
    cells.push({ ref: m[0], c: m[1].charCodeAt(0) - 64, r: Number(m[2]), content: line.slice(tab + 1) });
  }
  return cells;
}

// ---------------------------------------------------------------- tokenizer
//
// Hand-written scanner. A token is { kind, val } with kind one of 'num',
// 'str', 'ref', 'word', 'op'. Numbers are digits with an optional fraction
// (no exponent, no leading dot). A reference is an uppercase column letter
// and a row of 1-3 digits (first non-zero), each optionally $-marked, with
// an optional ":<reference>" range; it only counts as a reference when the
// next character is not a letter, digit, underscore, dot or '(', so "A1B"
// and "A1(" fall through to the word rule. Words are upper-cased.

function scan(src) {
  const toks = [];
  const n = src.length;
  let i = 0;
  const isDigit = (ch) => ch >= '0' && ch <= '9';
  const isUpper = (ch) => ch >= 'A' && ch <= 'Z';
  const isLetter = (ch) => isUpper(ch) || (ch >= 'a' && ch <= 'z');
  const isWordChar = (ch) => isLetter(ch) || isDigit(ch) || ch === '_' || ch === '.';
  const isRefStop = (ch) => ch !== undefined && (isLetter(ch) || isDigit(ch) || ch === '_' || ch === '.' || ch === '(');
  const isSpace = (ch) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';

  // Parse one reference (no range) at j; returns its end index, or -1.
  function singleRefEnd(j) {
    if (src[j] === '$') j++;
    if (j >= n || !isUpper(src[j])) return -1;
    j++;
    if (src[j] === '$') j++;
    if (j >= n || src[j] < '1' || src[j] > '9') return -1;
    const rowStart = j;
    j++;
    while (j < n && isDigit(src[j]) && j - rowStart < 3) j++;
    return j;
  }

  // Try a reference (or range) at i; returns { end, text } or null.
  function tryRef(at) {
    const first = singleRefEnd(at);
    if (first < 0) return null;
    if (src[first] === ':') {
      const second = singleRefEnd(first + 1);
      if (second > 0 && !isRefStop(src[second])) {
        return { end: second, text: src.slice(at, second) };
      }
    }
    if (isRefStop(src[first])) return null;
    return { end: first, text: src.slice(at, first) };
  }

  while (i < n) {
    const ch = src[i];
    if (isSpace(ch)) { i++; continue; }
    if (isDigit(ch)) {
      let j = i;
      while (j < n && isDigit(src[j])) j++;
      if (src[j] === '.' && isDigit(src[j + 1])) {
        j++;
        while (j < n && isDigit(src[j])) j++;
      }
      toks.push({ kind: 'num', val: Number(src.slice(i, j)) });
      i = j;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let out = '';
      for (;;) {
        if (j >= n) throw new SyntaxError('unterminated string in ' + JSON.stringify(src));
        if (src[j] === '"') {
          if (src[j + 1] === '"') { out += '"'; j += 2; continue; }
          j++;
          break;
        }
        out += src[j];
        j++;
      }
      toks.push({ kind: 'str', val: out });
      i = j;
      continue;
    }
    if (ch === '$' || isUpper(ch)) {
      const ref = tryRef(i);
      if (ref !== null) {
        toks.push({ kind: 'ref', val: ref.text.replaceAll('$', '') });
        i = ref.end;
        continue;
      }
      if (ch === '$') throw new SyntaxError('no token at ' + i + ' of ' + JSON.stringify(src));
    }
    if (isLetter(ch) || ch === '_') {
      let j = i;
      while (j < n && isWordChar(src[j])) j++;
      toks.push({ kind: 'word', val: src.slice(i, j).toUpperCase() });
      i = j;
      continue;
    }
    if (src.startsWith('<>', i) || src.startsWith('<=', i) || src.startsWith('>=', i)) {
      toks.push({ kind: 'op', val: src.slice(i, i + 2) });
      i += 2;
      continue;
    }
    if ('-+*/^&=<>%(),'.includes(ch)) {
      toks.push({ kind: 'op', val: ch });
      i++;
      continue;
    }
    throw new SyntaxError('no token at ' + i + ' of ' + JSON.stringify(src));
  }
  return toks;
}

// ---------------------------------------------------------------- parser
//
// Recursive descent, loosest to tightest: comparison, concatenation (&),
// additive, multiplicative, power (left-associative), percent (postfix),
// sign (prefix, binds tighter than ^), primary. A node is { t, ... } with
// t one of 'lit', 'ref', 'range', 'call', 'name', 'un', 'pct', 'bin'.

function parseFormula(src) {
  const ts = scan(src);
  let i = 0;
  const peek = () => ts[i];
  const isOp = (v) => ts[i] !== undefined && ts[i].kind === 'op' && ts[i].val === v;
  const expect = (v) => {
    if (!isOp(v)) throw new SyntaxError('expected ' + v + ' in ' + JSON.stringify(src));
    i++;
  };
  const level = (next, ops) => () => {
    let a = next();
    while (ts[i] !== undefined && ts[i].kind === 'op' && ops.includes(ts[i].val)) {
      const op = ts[i++].val;
      a = { t: 'bin', op, a, b: next() };
    }
    return a;
  };
  const primary = () => {
    const t = ts[i++];
    if (t === undefined) throw new SyntaxError('unexpected end of ' + JSON.stringify(src));
    if (t.kind === 'num' || t.kind === 'str') return { t: 'lit', v: t.val };
    if (t.kind === 'ref') {
      const [p, q] = t.val.split(':');
      if (q === undefined) return { t: 'ref', c: p.charCodeAt(0) - 64, r: Number(p.slice(1)) };
      const a = { c: p.charCodeAt(0) - 64, r: Number(p.slice(1)) };
      const b = { c: q.charCodeAt(0) - 64, r: Number(q.slice(1)) };
      return { t: 'range', c1: Math.min(a.c, b.c), r1: Math.min(a.r, b.r), c2: Math.max(a.c, b.c), r2: Math.max(a.r, b.r) };
    }
    if (t.kind === 'word') {
      if (isOp('(')) {
        i++;
        const args = [];
        if (!isOp(')')) {
          args.push(comparison());
          while (isOp(',')) {
            i++;
            args.push(comparison());
          }
        }
        expect(')');
        return { t: 'call', name: t.val, args };
      }
      if (t.val === 'TRUE' || t.val === 'FALSE') return { t: 'lit', v: t.val === 'TRUE' };
      return { t: 'name', v: t.val };
    }
    if (t.kind === 'op' && t.val === '(') {
      const e = comparison();
      expect(')');
      return e;
    }
    throw new SyntaxError('unexpected ' + t.val + ' in ' + JSON.stringify(src));
  };
  const unary = () => {
    if (isOp('-') || isOp('+')) {
      const op = ts[i++].val;
      return { t: 'un', op, a: unary() };
    }
    return primary();
  };
  const percent = () => {
    let a = unary();
    while (isOp('%')) {
      i++;
      a = { t: 'pct', a };
    }
    return a;
  };
  const power = level(percent, ['^']);
  const product = level(power, ['*', '/']);
  const sum = level(product, ['+', '-']);
  const concat = level(sum, ['&']);
  const comparison = level(concat, ['=', '<>', '<', '>', '<=', '>=']);
  const tree = comparison();
  if (peek() !== undefined) throw new SyntaxError('trailing ' + peek().val + ' in ' + JSON.stringify(src));
  return tree;
}

/** Every cell a tree names: single references into `singles`, ranges into `rects`. */
function collectNames(node, singles, rects) {
  if (node.t === 'ref') singles.push(node);
  else if (node.t === 'range') rects.push(node);
  else if (node.t === 'bin') {
    collectNames(node.a, singles, rects);
    collectNames(node.b, singles, rects);
  } else if (node.t === 'un' || node.t === 'pct') collectNames(node.a, singles, rects);
  else if (node.t === 'call') for (const a of node.args) collectNames(a, singles, rects);
}

// ---------------------------------------------------------------- sheet

class Sheet {
  constructor(cells) {
    this.byKey = new Map();
    for (const cell of cells) {
      const formula = cell.content.startsWith('=');
      // A formula that cannot be parsed (the SPEC says every formula parses,
      // so this should never fire) must not take the whole run down: mark it
      // #NAME? with no graph edges, so the other cells of the instance — and
      // the other instances — still evaluate.
      let ast = null;
      if (formula) {
        try {
          ast = parseFormula(cell.content.slice(1));
        } catch {
          ast = { t: 'name', v: '' };
        }
      }
      this.byKey.set(cellKey(cell.c, cell.r), { ...cell, formula, ast, value: formula ? undefined : constantOf(cell.content) });
    }
    this.formulas = [...this.byKey.values()].filter((x) => x.formula);
    this.circular = this.findCycles();
  }

  /** Kosaraju's two passes over the reference graph: a formula cell on a cycle is #CIRC!. */
  findCycles() {
    const deps = new Map();
    for (const f of this.formulas) {
      const singles = [];
      const rects = [];
      collectNames(f.ast, singles, rects);
      const out = new Set();
      for (const s of singles) {
        const g = this.byKey.get(cellKey(s.c, s.r));
        if (g !== undefined && g.formula) out.add(g);
      }
      for (const q of rects) {
        for (const g of this.formulas) {
          if (g.c >= q.c1 && g.c <= q.c2 && g.r >= q.r1 && g.r <= q.r2) out.add(g);
        }
      }
      deps.set(f, [...out]);
    }
    const rev = new Map(this.formulas.map((f) => [f, []]));
    for (const [f, outs] of deps) for (const w of outs) rev.get(w).push(f);
    const seen = new Set();
    const finish = [];
    const visit1 = (v) => {
      seen.add(v);
      for (const w of deps.get(v)) if (!seen.has(w)) visit1(w);
      finish.push(v);
    };
    for (const f of this.formulas) if (!seen.has(f)) visit1(f);
    const comp = new Map();
    let nextId = 0;
    const visit2 = (v, id) => {
      comp.set(v, id);
      for (const w of rev.get(v)) if (!comp.has(w)) visit2(w, id);
    };
    for (let k = finish.length - 1; k >= 0; k--) {
      const v = finish[k];
      if (!comp.has(v)) visit2(v, nextId++);
    }
    const size = new Map();
    for (const id of comp.values()) size.set(id, (size.get(id) ?? 0) + 1);
    const circular = new Set();
    for (const f of this.formulas) {
      if (size.get(comp.get(f)) > 1) circular.add(f);
      else if (deps.get(f).includes(f)) circular.add(f);
    }
    return circular;
  }

  /** A cell's value: a number, a string, a boolean, an error, or null (blank). */
  cellValue(c, r) {
    const rec = this.byKey.get(cellKey(c, r));
    if (rec === undefined) return null;
    if (!rec.formula) return rec.value;
    if (this.circular.has(rec)) return makeError('#CIRC!');
    if (rec.value === undefined) rec.value = this.finalize(this.evalNode(rec.ast));
    return rec.value;
  }

  /** A formula's value as a cell holds it: a blank becomes 0. */
  finalize(v) {
    if (v === null) return 0;
    if (v === undefined) return makeError('#VALUE!');
    return v;
  }

  // ------------------------------------------------------------ coercion

  toNum(v) {
    if (typeof v === 'number') return v;
    if (v === null) return 0;
    if (isError(v)) return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    const m = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(%?)\s*$/.exec(v);
    if (m === null) return makeError('#VALUE!');
    return m[2] === '%' ? Number(m[1]) / 100 : Number(m[1]);
  }

  /** A number as text: fifteen significant digits, trailing zeros dropped. */
  numText(n) {
    if (n === 0) return '0';
    return String(Number(n.toPrecision(15)));
  }

  toText(v) {
    if (typeof v === 'string') return v;
    if (v === null) return '';
    if (isError(v)) return v;
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return this.numText(v);
  }

  toBool(v) {
    if (typeof v === 'boolean') return v;
    if (isError(v)) return v;
    if (v === null) return false;
    if (typeof v === 'number') return v !== 0;
    const u = v.toUpperCase();
    if (u === 'TRUE') return true;
    if (u === 'FALSE') return false;
    return makeError('#VALUE!');
  }

  /** Truncate toward zero (an error stays itself). */
  whole(v) {
    return isError(v) ? v : Math.trunc(v);
  }

  /** A finite number, or #NUM! when it is not finite. */
  finite(x) {
    return Number.isFinite(x) ? x : makeError('#NUM!');
  }

  // ------------------------------------------------------------ comparison

  rankOf(v) {
    return typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2;
  }

  /** -1, 0 or 1: a before b in the comparison order (numbers, then text case-folded, then FALSE and TRUE). */
  compare(a, b) {
    let x = a;
    let y = b;
    if (x === null || y === null) {
      if (x === null && y === null) return 0;
      if (x === null) x = typeof y === 'number' ? 0 : typeof y === 'string' ? '' : false;
      else y = typeof x === 'number' ? 0 : typeof x === 'string' ? '' : false;
    }
    const rx = this.rankOf(x);
    const ry = this.rankOf(y);
    if (rx !== ry) return rx < ry ? -1 : 1;
    if (rx === 1) {
      const lx = x.toLowerCase();
      const ly = y.toLowerCase();
      return lx < ly ? -1 : lx > ly ? 1 : 0;
    }
    const nx = Number(x);
    const ny = Number(y);
    return nx < ny ? -1 : nx > ny ? 1 : 0;
  }

  sameType(a, b) {
    return a !== null && b !== null && !isError(a) && !isError(b) && this.rankOf(a) === this.rankOf(b);
  }

  // ------------------------------------------------------------ references

  rectOf(node) {
    if (node.t === 'range') return node;
    if (node.t === 'ref') return { c1: node.c, r1: node.r, c2: node.c, r2: node.r };
    return null;
  }

  /** A rectangle's cells in row-major order (left to right along the top row, then down). */
  cellsOf(q) {
    const out = [];
    for (let r = q.r1; r <= q.r2; r++) {
      for (let c = q.c1; c <= q.c2; c++) out.push(this.cellValue(c, r));
    }
    return out;
  }

  /** The numbers SUM, AVERAGE, MIN and MAX read: a reference's numbers (its first error stops them), a value coerced. */
  numbers(args) {
    const out = [];
    for (const a of args) {
      const q = this.rectOf(a);
      if (q !== null) {
        for (const v of this.cellsOf(q)) {
          if (isError(v)) return v;
          if (typeof v === 'number') out.push(v);
        }
      } else {
        const v = this.toNum(this.evalNode(a));
        if (isError(v)) return v;
        out.push(v);
      }
    }
    return out;
  }

  /** The position (0-based) MATCH and VLOOKUP find for v in list by match type t (0, 1 or -1), -1 when none. */
  lookup(v, list, t) {
    let found = -1;
    for (let k = 0; k < list.length; k++) {
      const x = list[k];
      if (!this.sameType(x, v)) continue;
      const o = this.compare(x, v);
      if (t === 0) {
        if (o === 0) return k;
      } else if (t === 1 ? o <= 0 : o >= 0) found = k;
      else break;
    }
    return found;
  }

  hasArgs(args, lo, hi) {
    return args.length >= lo && args.length <= hi;
  }

  // ------------------------------------------------------------ evaluation

  /** A tree's value in a value context (a range there is #VALUE!). */
  evalNode(n) {
    switch (n.t) {
      case 'lit':
        return n.v;
      case 'ref':
        return this.cellValue(n.c, n.r);
      case 'range':
        return makeError('#VALUE!');
      case 'name':
        return makeError('#NAME?');
      case 'un': {
        const v = this.evalNode(n.a);
        if (n.op === '+') return v;
        const x = this.toNum(v);
        return isError(x) ? x : x === 0 ? 0 : -x;
      }
      case 'pct': {
        const x = this.toNum(this.evalNode(n.a));
        return isError(x) ? x : x / 100;
      }
      case 'call': {
        const f = FUNCTIONS.get(n.name);
        return f === undefined ? makeError('#NAME?') : f(this, n.args);
      }
      case 'bin':
        return this.evalBinary(n.op, n.a, n.b);
    }
    throw new Error('no node ' + n.t);
  }

  /** A binary operator, evaluated left to right: the first error met is the value. */
  evalBinary(op, aNode, bNode) {
    if (op === '&') {
      const s = this.toText(this.evalNode(aNode));
      if (isError(s)) return s;
      const t = this.toText(this.evalNode(bNode));
      return isError(t) ? t : s + t;
    }
    if (op === '=' || op === '<>' || op === '<' || op === '>' || op === '<=' || op === '>=') {
      const a = this.evalNode(aNode);
      if (isError(a)) return a;
      const b = this.evalNode(bNode);
      if (isError(b)) return b;
      const o = this.compare(a, b);
      return op === '=' ? o === 0 : op === '<>' ? o !== 0 : op === '<' ? o < 0 : op === '>' ? o > 0 : op === '<=' ? o <= 0 : o >= 0;
    }
    const x = this.toNum(this.evalNode(aNode));
    if (isError(x)) return x;
    const y = this.toNum(this.evalNode(bNode));
    if (isError(y)) return y;
    if (op === '+') return this.finite(x + y);
    if (op === '-') return this.finite(x - y);
    if (op === '*') return this.finite(x * y);
    if (op === '/') return y === 0 ? makeError('#DIV/0!') : this.finite(x / y);
    if (x === 0 && y === 0) return makeError('#NUM!');
    if (x === 0 && y < 0) return makeError('#DIV/0!');
    const p = Math.pow(x, y);
    return Number.isNaN(p) ? makeError('#NUM!') : this.finite(p);
  }
}

// ---------------------------------------------------------------- functions

const FUNCTIONS = new Map([
  ['SUM', (s, args) => {
    const xs = s.numbers(args);
    if (isError(xs)) return xs;
    let total = 0;
    for (const x of xs) total += x;
    return s.finite(total);
  }],
  ['AVERAGE', (s, args) => {
    const xs = s.numbers(args);
    if (isError(xs)) return xs;
    if (xs.length === 0) return makeError('#DIV/0!');
    let total = 0;
    for (const x of xs) total += x;
    return s.finite(total / xs.length);
  }],
  ['MIN', (s, args) => {
    const xs = s.numbers(args);
    if (isError(xs)) return xs;
    let m = xs.length === 0 ? 0 : xs[0];
    for (const x of xs) if (x < m) m = x;
    return m;
  }],
  ['MAX', (s, args) => {
    const xs = s.numbers(args);
    if (isError(xs)) return xs;
    let m = xs.length === 0 ? 0 : xs[0];
    for (const x of xs) if (x > m) m = x;
    return m;
  }],
  ['COUNT', (s, args) => {
    let n = 0;
    for (const a of args) {
      const q = s.rectOf(a);
      if (q !== null) {
        for (const v of s.cellsOf(q)) if (typeof v === 'number') n++;
        continue;
      }
      const v = s.evalNode(a);
      if (typeof v === 'number') n++;
      else if (typeof v === 'boolean' || (typeof v === 'string' && !isError(s.toNum(v)))) n++;
    }
    return n;
  }],
  ['IF', (s, args) => {
    if (!s.hasArgs(args, 2, 3)) return makeError('#VALUE!');
    const c = s.toBool(s.evalNode(args[0]));
    if (isError(c)) return c;
    if (c) return s.evalNode(args[1]);
    return args.length === 3 ? s.evalNode(args[2]) : false;
  }],
  ['VLOOKUP', (s, args) => {
    if (!s.hasArgs(args, 3, 4)) return makeError('#VALUE!');
    const v = s.evalNode(args[0]);
    if (isError(v)) return v;
    if (v === null) return makeError('#N/A');
    const q = s.rectOf(args[1]);
    if (q === null) return makeError('#VALUE!');
    const col = s.whole(s.toNum(s.evalNode(args[2])));
    if (isError(col)) return col;
    const approx = args.length === 4 ? s.toBool(s.evalNode(args[3])) : true;
    if (isError(approx)) return approx;
    if (col < 1) return makeError('#VALUE!');
    if (col > q.c2 - q.c1 + 1) return makeError('#REF!');
    const keys = s.cellsOf({ c1: q.c1, r1: q.r1, c2: q.c1, r2: q.r2 });
    const k = s.lookup(v, keys, approx ? 1 : 0);
    if (k < 0) return makeError('#N/A');
    return s.cellValue(q.c1 + col - 1, q.r1 + k);
  }],
  ['INDEX', (s, args) => {
    if (!s.hasArgs(args, 2, 3)) return makeError('#VALUE!');
    const q = s.rectOf(args[0]);
    if (q === null) return makeError('#VALUE!');
    let row = s.whole(s.toNum(s.evalNode(args[1])));
    if (isError(row)) return row;
    let col = 1;
    if (args.length === 3) {
      col = s.whole(s.toNum(s.evalNode(args[2])));
      if (isError(col)) return col;
    } else if (q.r1 === q.r2 && q.c2 > q.c1) {
      col = row;
      row = 1;
    }
    if (row < 1 || col < 1) return makeError('#VALUE!');
    if (row > q.r2 - q.r1 + 1 || col > q.c2 - q.c1 + 1) return makeError('#REF!');
    return s.cellValue(q.c1 + col - 1, q.r1 + row - 1);
  }],
  ['MATCH', (s, args) => {
    if (!s.hasArgs(args, 2, 3)) return makeError('#VALUE!');
    const v = s.evalNode(args[0]);
    if (isError(v)) return v;
    if (v === null) return makeError('#N/A');
    const q = s.rectOf(args[1]);
    if (q === null) return makeError('#VALUE!');
    let t = 1;
    if (args.length === 3) {
      t = s.whole(s.toNum(s.evalNode(args[2])));
      if (isError(t)) return t;
      t = Math.sign(t);
    }
    if (q.r1 !== q.r2 && q.c1 !== q.c2) return makeError('#N/A');
    const k = s.lookup(v, s.cellsOf(q), t);
    return k < 0 ? makeError('#N/A') : k + 1;
  }],
  ['CONCAT', (s, args) => {
    let out = '';
    for (const a of args) {
      const q = s.rectOf(a);
      for (const v of q !== null ? s.cellsOf(q) : [s.evalNode(a)]) {
        const t = s.toText(v);
        if (isError(t)) return t;
        out += t;
      }
    }
    return out;
  }],
  ['LEFT', (s, args) => side(s, args, true)],
  ['RIGHT', (s, args) => side(s, args, false)],
  ['LEN', (s, args) => {
    if (!s.hasArgs(args, 1, 1)) return makeError('#VALUE!');
    const t = s.toText(s.evalNode(args[0]));
    return isError(t) ? t : t.length;
  }],
  ['DATE', (s, args) => {
    if (!s.hasArgs(args, 3, 3)) return makeError('#VALUE!');
    const p = [];
    for (const a of args) {
      const x = s.whole(s.toNum(s.evalNode(a)));
      if (isError(x)) return x;
      p.push(x);
    }
    const [y, m, d] = p;
    if (y < 1900 || y > 9999) return makeError('#NUM!');
    const months = y * 12 + (m - 1);
    const yy = Math.floor(months / 12);
    const serial = daysFromCivil(yy, months - yy * 12 + 1, 1) + (d - 1) - EPOCH_DAY;
    if (serial < SERIAL_MIN || serial > SERIAL_MAX) return makeError('#NUM!');
    return serial;
  }],
  ['YEAR', (s, args) => datePart(s, args, 0)],
  ['MONTH', (s, args) => datePart(s, args, 1)],
  ['DAY', (s, args) => datePart(s, args, 2)],
]);

function side(s, args, left) {
  if (!s.hasArgs(args, 1, 2)) return makeError('#VALUE!');
  const t = s.toText(s.evalNode(args[0]));
  if (isError(t)) return t;
  const n = args.length === 2 ? s.whole(s.toNum(s.evalNode(args[1]))) : 1;
  if (isError(n)) return n;
  if (n < 0) return makeError('#VALUE!');
  return left ? t.slice(0, n) : n === 0 ? '' : t.slice(-n);
}

function datePart(s, args, k) {
  if (!s.hasArgs(args, 1, 1)) return makeError('#VALUE!');
  let n = s.toNum(s.evalNode(args[0]));
  if (isError(n)) return n;
  n = Math.floor(n);
  if (n < SERIAL_MIN || n > SERIAL_MAX) return makeError('#NUM!');
  return civilFromDays(n + EPOCH_DAY)[k];
}

// ---------------------------------------------------------------- answers

/** A value as values.txt writes it: a number in JavaScript's shortest form, text as a JSON string, TRUE, FALSE or an error code. */
function formatValue(v) {
  if (isError(v)) return v.err;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'string') return JSON.stringify(v);
  if (v === null) return '0';
  return String(v === 0 ? 0 : v);
}

// ---------------------------------------------------------------- main

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(INPUT_DIR).sort()) {
  let lines;
  try {
    const text = readFileSync(join(INPUT_DIR, id, 'workbook.txt'), 'utf8');
    const cells = parseWorkbook(text);
    const sheet = new Sheet(cells);
    lines = [];
    for (const cell of cells) {
      if (cell.content.startsWith('=')) {
        lines.push(`${cell.ref}\t${formatValue(sheet.cellValue(cell.c, cell.r))}\n`);
      }
    }
  } catch {
    // One instance must never take the whole set down: answer every formula
    // cell of the failed instance with #VALUE! (its points are lost, but the
    // other instances still score) instead of crashing with no output at all.
    let cells = [];
    try {
      cells = parseWorkbook(readFileSync(join(INPUT_DIR, id, 'workbook.txt'), 'utf8'));
    } catch {
      cells = [];
    }
    lines = cells.filter((c) => c.content.startsWith('=')).map((c) => `${c.ref}\t#VALUE!\n`);
  }
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'values.txt'), lines.join(''));
}
