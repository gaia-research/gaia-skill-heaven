// Zero-dependency linear-time Thompson NFA regular expression matcher for
// --endpoint-regex (#346). Eliminates catastrophic backtracking (ReDoS /
// CWE-400) and avoids constructing RegExp from CLI arguments while preserving
// standard regular-expression benchmarking semantics.

const MAX_PATTERN_LENGTH = 4_096;
const MAX_NFA_STATES = 10_000;
const MAX_COMPILE_STEPS = 20_000;
const MAX_GROUP_DEPTH = 64;

type CharPred = (code: number) => boolean;

type AstNode =
  | { kind: "empty" }
  | { kind: "char"; pred: CharPred }
  | { kind: "anchor"; anchor: "start" | "end" | "word" | "nonword" }
  | { kind: "seq"; items: AstNode[] }
  | { kind: "alt"; branches: AstNode[] }
  | { kind: "repeat"; atom: AstNode; min: number; max: number | null };

type NfaState =
  | { op: "accept" }
  | { op: "eps"; out: number }
  | { op: "split"; out1: number; out2: number }
  | { op: "anchor"; anchor: "start" | "end" | "word" | "nonword"; out: number }
  | { op: "match"; pred: CharPred; out: number };

export interface SafeRegex {
  readonly source: string;
  test(input: string): boolean;
}

function syntaxError(pattern: string, reason: string): SyntaxError {
  return new SyntaxError(`Invalid regular expression: /${pattern}/: ${reason}`);
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function isWord(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

function isSpace(code: number): boolean {
  return (
    code === 32 ||
    code === 9 ||
    code === 10 ||
    code === 13 ||
    code === 12 ||
    code === 11 ||
    code === 0x00a0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

function isLineTerminator(code: number): boolean {
  return code === 10 || code === 13 || code === 0x2028 || code === 0x2029;
}

function isHexDigit(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
}

class Parser {
  private pos = 0;
  private depth = 0;

  constructor(private readonly pattern: string) {}

  parse(): AstNode {
    if (this.pattern.length > MAX_PATTERN_LENGTH) {
      throw syntaxError(this.pattern, `pattern exceeds ${MAX_PATTERN_LENGTH} characters`);
    }
    const node = this.parseAlt();
    if (this.pos < this.pattern.length) {
      throw syntaxError(this.pattern, `unexpected '${this.pattern[this.pos]}' at index ${this.pos}`);
    }
    return node;
  }

  private parseAlt(): AstNode {
    const branches: AstNode[] = [this.parseSeq()];
    while (this.pos < this.pattern.length && this.pattern[this.pos] === "|") {
      this.pos++;
      branches.push(this.parseSeq());
    }
    return branches.length === 1 ? branches[0] : { kind: "alt", branches };
  }

  private parseSeq(): AstNode {
    const items: AstNode[] = [];
    while (this.pos < this.pattern.length) {
      const ch = this.pattern[this.pos];
      if (ch === "|" || ch === ")") break;
      items.push(this.parseQuantified());
    }
    if (items.length === 0) return { kind: "empty" };
    return items.length === 1 ? items[0] : { kind: "seq", items };
  }

  private parseQuantified(): AstNode {
    const atom = this.parseAtom();
    const quant = this.tryParseQuantifier();
    if (!quant) return atom;
    if (atom.kind === "anchor") {
      throw syntaxError(this.pattern, "nothing to repeat after anchor");
    }
    // Optional non-greedy modifier (`?`); does not change boolean test() language.
    if (this.pos < this.pattern.length && this.pattern[this.pos] === "?") {
      this.pos++;
    }
    // Reject chained quantifiers such as `a++` or `a{1,2}+`.
    if (this.peekQuantifier()) {
      throw syntaxError(this.pattern, "nothing to repeat");
    }
    return { kind: "repeat", atom, min: quant.min, max: quant.max };
  }

  private peekQuantifier(): boolean {
    if (this.pos >= this.pattern.length) return false;
    const ch = this.pattern[this.pos];
    if (ch === "*" || ch === "+" || ch === "?") return true;
    if (ch === "{") {
      const saved = this.pos;
      const parsed = this.tryParseBraceQuantifier(false);
      this.pos = saved;
      return parsed !== null;
    }
    return false;
  }

  private tryParseQuantifier(): { min: number; max: number | null } | null {
    if (this.pos >= this.pattern.length) return null;
    const ch = this.pattern[this.pos];
    if (ch === "*") {
      this.pos++;
      return { min: 0, max: null };
    }
    if (ch === "+") {
      this.pos++;
      return { min: 1, max: null };
    }
    if (ch === "?") {
      this.pos++;
      return { min: 0, max: 1 };
    }
    if (ch === "{") {
      return this.tryParseBraceQuantifier(true);
    }
    return null;
  }

  private tryParseBraceQuantifier(validateOrder: boolean): { min: number; max: number | null } | null {
    const start = this.pos;
    let i = start + 1;
    let minDigits = "";
    while (i < this.pattern.length && isDigit(this.pattern.charCodeAt(i))) {
      minDigits += this.pattern[i++];
    }
    if (minDigits.length === 0 || i >= this.pattern.length) return null;

    let max: number | null;
    if (this.pattern[i] === "}") {
      i++;
      max = Number(minDigits);
    } else if (this.pattern[i] === ",") {
      i++;
      let maxDigits = "";
      while (i < this.pattern.length && isDigit(this.pattern.charCodeAt(i))) {
        maxDigits += this.pattern[i++];
      }
      if (i >= this.pattern.length || this.pattern[i] !== "}") return null;
      i++;
      max = maxDigits.length === 0 ? null : Number(maxDigits);
    } else {
      return null;
    }

    const min = Number(minDigits);
    if (validateOrder) {
      if (!Number.isSafeInteger(min) || min > MAX_NFA_STATES) {
        throw syntaxError(this.pattern, `quantifier bound exceeds maximum (${MAX_NFA_STATES})`);
      }
      if (max !== null) {
        if (!Number.isSafeInteger(max) || max > MAX_NFA_STATES) {
          throw syntaxError(this.pattern, `quantifier bound exceeds maximum (${MAX_NFA_STATES})`);
        }
        if (min > max) {
          throw syntaxError(this.pattern, "numbers out of order in {} quantifier");
        }
      }
    }
    this.pos = i;
    return { min, max };
  }

  private parseAtom(): AstNode {
    const ch = this.pattern[this.pos];
    if (ch === "*" || ch === "+" || ch === "?") {
      throw syntaxError(this.pattern, `nothing to repeat at index ${this.pos}`);
    }
    if (ch === "{") {
      const saved = this.pos;
      const quant = this.tryParseBraceQuantifier(false);
      this.pos = saved;
      if (quant) throw syntaxError(this.pattern, `nothing to repeat at index ${this.pos}`);
    }
    if (ch === "^") {
      this.pos++;
      return { kind: "anchor", anchor: "start" };
    }
    if (ch === "$") {
      this.pos++;
      return { kind: "anchor", anchor: "end" };
    }
    if (ch === ".") {
      this.pos++;
      return { kind: "char", pred: (code) => !isLineTerminator(code) };
    }
    if (ch === "(") {
      return this.parseGroup();
    }
    if (ch === "[") {
      return this.parseCharClass();
    }
    if (ch === "\\") {
      return this.parseEscapeOutsideClass();
    }
    this.pos++;
    const expected = ch.charCodeAt(0);
    return { kind: "char", pred: (code) => code === expected };
  }

  private parseGroup(): AstNode {
    this.pos++; // consume '('
    this.depth++;
    if (this.depth > MAX_GROUP_DEPTH) {
      throw syntaxError(this.pattern, `group nesting exceeds ${MAX_GROUP_DEPTH}`);
    }
    if (this.pos < this.pattern.length && this.pattern[this.pos] === "?") {
      const next = this.pattern[this.pos + 1];
      if (next === ":") {
        this.pos += 2;
      } else if (next === "=" || next === "!" || next === "<") {
        throw syntaxError(this.pattern, "lookarounds and named groups are not supported in linear-time regex");
      } else {
        throw syntaxError(this.pattern, "invalid group");
      }
    }
    const inner = this.parseAlt();
    if (this.pos >= this.pattern.length || this.pattern[this.pos] !== ")") {
      throw syntaxError(this.pattern, "unterminated group");
    }
    this.pos++; // consume ')'
    this.depth--;
    return inner;
  }

  private parseEscapeOutsideClass(): AstNode {
    this.pos++; // consume '\'
    if (this.pos >= this.pattern.length) {
      throw syntaxError(this.pattern, "\\ at end of pattern");
    }
    const ch = this.pattern[this.pos++];
    switch (ch) {
      case "b":
        return { kind: "anchor", anchor: "word" };
      case "B":
        return { kind: "anchor", anchor: "nonword" };
      case "d":
        return { kind: "char", pred: isDigit };
      case "D":
        return { kind: "char", pred: (c) => !isDigit(c) };
      case "w":
        return { kind: "char", pred: isWord };
      case "W":
        return { kind: "char", pred: (c) => !isWord(c) };
      case "s":
        return { kind: "char", pred: isSpace };
      case "S":
        return { kind: "char", pred: (c) => !isSpace(c) };
      case "k":
        throw syntaxError(this.pattern, "backreferences are not supported in linear-time regex");
      default: {
        if (ch >= "1" && ch <= "9") {
          throw syntaxError(this.pattern, "backreferences are not supported in linear-time regex");
        }
        const code = this.decodeSingleCharEscape(ch);
        return { kind: "char", pred: (c) => c === code };
      }
    }
  }

  private decodeSingleCharEscape(ch: string): number {
    switch (ch) {
      case "n":
        return 10;
      case "r":
        return 13;
      case "t":
        return 9;
      case "f":
        return 12;
      case "v":
        return 11;
      case "0":
        if (this.pos < this.pattern.length && isDigit(this.pattern.charCodeAt(this.pos))) {
          throw syntaxError(this.pattern, "octal escapes are not supported");
        }
        return 0;
      case "c": {
        if (this.pos < this.pattern.length) {
          const ctrl = this.pattern[this.pos];
          const code = ctrl.charCodeAt(0);
          if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
            this.pos++;
            return code % 32;
          }
        }
        throw syntaxError(this.pattern, "invalid control escape \\c");
      }
      case "p":
      case "P":
        throw syntaxError(this.pattern, "Unicode property escapes are not supported in linear-time regex");
      case "x": {
        const hex = this.pattern.slice(this.pos, this.pos + 2);
        if (hex.length === 2 && isHexDigit(hex[0]) && isHexDigit(hex[1])) {
          this.pos += 2;
          return parseInt(hex, 16);
        }
        throw syntaxError(this.pattern, "invalid hexadecimal escape \\x");
      }
      case "u": {
        if (this.pattern[this.pos] === "{") {
          throw syntaxError(this.pattern, "Unicode code point escapes \\u{...} are not supported");
        }
        const hex = this.pattern.slice(this.pos, this.pos + 4);
        if (hex.length === 4 && [...hex].every(isHexDigit)) {
          this.pos += 4;
          return parseInt(hex, 16);
        }
        throw syntaxError(this.pattern, "invalid Unicode escape \\u");
      }
      default:
        return ch.charCodeAt(0);
    }
  }

  private parseCharClass(): AstNode {
    this.pos++; // consume '['
    let negated = false;
    if (this.pos < this.pattern.length && this.pattern[this.pos] === "^") {
      negated = true;
      this.pos++;
    }
    const preds: CharPred[] = [];
    while (this.pos < this.pattern.length && this.pattern[this.pos] !== "]") {
      const first = this.readClassAtom();
      if (
        first.single !== undefined &&
        this.pos + 1 < this.pattern.length &&
        this.pattern[this.pos] === "-" &&
        this.pattern[this.pos + 1] !== "]"
      ) {
        this.pos++; // consume '-'
        const second = this.readClassAtom();
        if (second.single === undefined) {
          // e.g. [a-\d]: treat '-' as literal plus the class
          const a = first.single;
          preds.push((c) => c === a || c === 45);
          preds.push(second.pred);
        } else {
          if (first.single > second.single) {
            throw syntaxError(this.pattern, "range out of order in character class");
          }
          const lo = first.single;
          const hi = second.single;
          preds.push((c) => c >= lo && c <= hi);
        }
      } else {
        preds.push(first.pred);
      }
    }
    if (this.pos >= this.pattern.length || this.pattern[this.pos] !== "]") {
      throw syntaxError(this.pattern, "unterminated character class");
    }
    this.pos++; // consume ']'
    const matchAny: CharPred = (code) => {
      for (let i = 0; i < preds.length; i++) {
        if (preds[i](code)) return true;
      }
      return false;
    };
    return { kind: "char", pred: negated ? (code) => !matchAny(code) : matchAny };
  }

  private readClassAtom(): { pred: CharPred; single?: number } {
    const ch = this.pattern[this.pos++];
    if (ch !== "\\") {
      const code = ch.charCodeAt(0);
      return { pred: (c) => c === code, single: code };
    }
    if (this.pos >= this.pattern.length) {
      throw syntaxError(this.pattern, "\\ at end of pattern");
    }
    const esc = this.pattern[this.pos++];
    switch (esc) {
      case "b":
        return { pred: (c) => c === 8, single: 8 };
      case "d":
        return { pred: isDigit };
      case "D":
        return { pred: (c) => !isDigit(c) };
      case "w":
        return { pred: isWord };
      case "W":
        return { pred: (c) => !isWord(c) };
      case "s":
        return { pred: isSpace };
      case "S":
        return { pred: (c) => !isSpace(c) };
      default: {
        if (esc >= "1" && esc <= "9") {
          throw syntaxError(this.pattern, "octal escapes are not supported in character classes");
        }
        const code = this.decodeSingleCharEscape(esc);
        return { pred: (c) => c === code, single: code };
      }
    }
  }
}

class Compiler {
  readonly states: NfaState[] = [];
  private steps = 0;

  constructor(private readonly pattern: string) {}

  private tick(): void {
    this.steps++;
    if (this.steps > MAX_COMPILE_STEPS) {
      throw syntaxError(this.pattern, `pattern exceeds maximum compilation budget (${MAX_COMPILE_STEPS} steps)`);
    }
  }

  private addState(state: NfaState): number {
    if (this.states.length >= MAX_NFA_STATES) {
      throw syntaxError(this.pattern, `pattern exceeds maximum NFA complexity (${MAX_NFA_STATES} states)`);
    }
    return this.states.push(state) - 1;
  }

  compile(node: AstNode): { start: number; accept: number } {
    const accept = this.addState({ op: "accept" });
    const start = this.emit(node, accept);
    return { start, accept };
  }

  private emit(node: AstNode, next: number): number {
    this.tick();
    switch (node.kind) {
      case "empty":
        return next;
      case "char":
        return this.addState({ op: "match", pred: node.pred, out: next });
      case "anchor":
        return this.addState({ op: "anchor", anchor: node.anchor, out: next });
      case "seq": {
        let target = next;
        for (let i = node.items.length - 1; i >= 0; i--) {
          target = this.emit(node.items[i], target);
        }
        return target;
      }
      case "alt": {
        let current = this.emit(node.branches[node.branches.length - 1], next);
        for (let i = node.branches.length - 2; i >= 0; i--) {
          const left = this.emit(node.branches[i], next);
          current = this.addState({ op: "split", out1: left, out2: current });
        }
        return current;
      }
      case "repeat": {
        const { atom, min, max } = node;
        if (max !== null) {
          let target = next;
          // Optional tail: (max - min) copies, each may take atom or skip to target.
          for (let i = 0; i < max - min; i++) {
            const body = this.emit(atom, target);
            target = this.addState({ op: "split", out1: body, out2: next });
          }
          // Mandatory prefix: min copies.
          for (let i = 0; i < min; i++) {
            target = this.emit(atom, target);
          }
          return target;
        }
        // Unbounded upper bound: min mandatory copies followed by atom*.
        const loop = this.addState({ op: "split", out1: -1, out2: next });
        const body = this.emit(atom, loop);
        (this.states[loop] as { op: "split"; out1: number; out2: number }).out1 = body;
        let target = loop;
        for (let i = 0; i < min; i++) {
          target = this.emit(atom, target);
        }
        return target;
      }
    }
  }
}

function anchorMatches(
  anchor: "start" | "end" | "word" | "nonword",
  input: string,
  pos: number,
): boolean {
  switch (anchor) {
    case "start":
      return pos === 0;
    case "end":
      return pos === input.length;
    case "word": {
      const prev = pos > 0 && isWord(input.charCodeAt(pos - 1));
      const curr = pos < input.length && isWord(input.charCodeAt(pos));
      return prev !== curr;
    }
    case "nonword": {
      const prev = pos > 0 && isWord(input.charCodeAt(pos - 1));
      const curr = pos < input.length && isWord(input.charCodeAt(pos));
      return prev === curr;
    }
  }
}

export function compileSafeRegex(pattern: string): SafeRegex {
  const ast = new Parser(pattern).parse();
  const compiler = new Compiler(pattern);
  const { start } = compiler.compile(ast);
  const states = compiler.states;

  return {
    source: pattern,
    test(input: string): boolean {
      const visited = new Int32Array(states.length);
      let gen = 1;
      const stack: number[] = [];

      const addClosure = (entry: number, pos: number, out: number[]): boolean => {
        stack.push(entry);
        while (stack.length > 0) {
          const id = stack.pop()!;
          if (visited[id] === gen) continue;
          visited[id] = gen;
          const st = states[id];
          switch (st.op) {
            case "accept":
              stack.length = 0;
              return true;
            case "eps":
              stack.push(st.out);
              break;
            case "split":
              stack.push(st.out2, st.out1);
              break;
            case "anchor":
              if (anchorMatches(st.anchor, input, pos)) stack.push(st.out);
              break;
            case "match":
              out.push(id);
              break;
          }
        }
        return false;
      };

      let active: number[] = [];
      if (addClosure(start, 0, active)) return true;

      for (let pos = 0; pos < input.length; pos++) {
        const code = input.charCodeAt(pos);
        const next: number[] = [];
        gen++;
        for (let i = 0; i < active.length; i++) {
          const st = states[active[i]] as { op: "match"; pred: CharPred; out: number };
          if (st.pred(code)) {
            if (addClosure(st.out, pos + 1, next)) return true;
          }
        }
        // Unanchored match: allow a new match to begin at pos + 1.
        if (addClosure(start, pos + 1, next)) return true;
        active = next;
      }

      return false;
    },
  };
}

export function testSafeRegex(pattern: string, input: string): boolean {
  return compileSafeRegex(pattern).test(input);
}
