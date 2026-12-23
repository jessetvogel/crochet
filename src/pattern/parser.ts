import { tokenizeLine, type Token } from './tokenizer';
import { isColorName, isShadePrefix } from './colors';
import type {
  ChainItem,
  Diagnostic,
  GroupItem,
  Item,
  ParseResult,
  Statement,
  StitchItem,
  StitchType,
} from './types';

type WorkStitch = Exclude<StitchType, 'mr' | 'ch'>;

const HEADER_WORDS: Record<string, 'round' | 'row'> = {
  r: 'round',
  rd: 'round',
  rds: 'round',
  rnd: 'round',
  rnds: 'round',
  round: 'round',
  rounds: 'round',
  row: 'row',
  rows: 'row',
};

const BASIC_STITCHES: Record<string, WorkStitch> = {
  sc: 'sc',
  hdc: 'hdc',
  dc: 'dc',
  tr: 'tr',
  trc: 'tr',
  slst: 'slst',
};

const STITCH_WORDS = new Set(['st', 'sts', 'stitch', 'stitches', 'ch', 'chs', 'chain', 'chains', 'sp', 'space', 'loop', 'loops', 'sc', 'hdc', 'dc', 'tr', 'one']);
const COUNT_WORDS = new Set(['st', 'sts', 'stitch', 'stitches', 'total', 'sc', 'hdc', 'dc', 'tr', 'ch', 'in', 'all']);
const INC_WORDS = new Set(['inc', 'incr', 'increase', 'increases', 'incs']);
const DEC_WORDS = new Set(['dec', 'decr', 'decrease', 'decreases', 'decs', 'invdec']);
const CHAIN_WORDS = new Set(['ch', 'chain', 'chains', 'chs']);
const RING_WORDS = new Set(['mr', 'ring', 'circle', 'mc']);
const SEPARATOR_WORDS = new Set(['then', 'and', 'also']);
const SEPARATOR_PUNCT = new Set([',', ';', '.', ':', '&', '+', '/']);
const NOTE_WORDS = new Set([
  'fasten', 'fo', 'stuff', 'stuffing', 'leave', 'weave', 'sew', 'place', 'pm', 'cut', 'pull', 'close',
  'finish', 'finished', 'do', 'note', 'notes', 'insert', 'attach', 'embroider', 'continue', 'mark', 'marker',
  'tie', 'secure', 'set', 'add', 'end', 'rs', 'ws', 'right', 'wrong', 'flatten', 'fold', 'tip', 'optional',
  'remember', 'tighten', 'yarn', 'hook', 'gauge', 'size', 'materials', 'we', 'you', 'this', 'it', 'don\'t',
]);
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

class LineParser {
  private pos = 0;
  constructor(
    private tokens: Token[],
    private diagnostics: Diagnostic[],
  ) {}

  // ---------------------------------------------------------------- helpers

  private peek(k = 0): Token | undefined {
    return this.tokens[this.pos + k];
  }

  private isWord(k: number, ...words: string[]): boolean {
    const t = this.peek(k);
    return !!t && t.type === 'word' && (words.length === 0 || words.includes(t.text));
  }

  private isPunct(k: number, ...chars: string[]): boolean {
    const t = this.peek(k);
    return !!t && t.type === 'punct' && chars.includes(t.text);
  }

  private isNum(k: number): boolean {
    return this.peek(k)?.type === 'num';
  }

  private acceptWord(...words: string[]): Token | null {
    if (this.isWord(0, ...words)) return this.tokens[this.pos++];
    return null;
  }

  private acceptPunct(...chars: string[]): Token | null {
    if (this.isPunct(0, ...chars)) return this.tokens[this.pos++];
    return null;
  }

  private acceptNum(): number | null {
    if (this.isNum(0)) return parseInt(this.tokens[this.pos++].text, 10);
    // Number words only in repeat phrases: "five more times".
    const t = this.peek();
    if (t?.type === 'word' && t.text in NUMBER_WORDS && this.isWord(1, 'more', 'times', 'time')) {
      this.pos++;
      return NUMBER_WORDS[t.text];
    }
    return null;
  }

  private get prevEnd(): number {
    return this.tokens[this.pos - 1]?.to ?? this.tokens[0]?.from ?? 0;
  }

  private error(from: number, to: number, message: string, severity: Diagnostic['severity'] = 'error') {
    this.diagnostics.push({ from, to, severity, message });
  }

  get done(): boolean {
    return this.pos >= this.tokens.length;
  }

  private isSeparator(k = 0): boolean {
    const t = this.peek(k);
    if (!t) return false;
    if (t.type === 'punct') return SEPARATOR_PUNCT.has(t.text);
    return t.type === 'word' && SEPARATOR_WORDS.has(t.text);
  }

  /** Skip to the next separator (used after an error or for notes). */
  private skipClause() {
    let depth = 0;
    while (!this.done) {
      const t = this.peek()!;
      if (t.type === 'punct' && (t.text === '(' || t.text === '[' || t.text === '{')) depth++;
      if (t.type === 'punct' && (t.text === ')' || t.text === ']' || t.text === '}')) {
        if (depth === 0) return;
        depth--;
      }
      if (depth === 0 && t.type === 'punct' && (t.text === ',' || t.text === ';' || t.text === '.')) return;
      this.pos++;
    }
  }

  // ----------------------------------------------------------------- header

  parseHeader(stmt: Statement): void {
    const start = this.peek();
    if (!start) return;
    if (start.type === 'word' && start.text in HEADER_WORDS && this.isNum(1)) {
      stmt.header = HEADER_WORDS[start.text];
      this.pos++;
      stmt.first = stmt.last = this.acceptNum()!;
      this.parseHeaderRange(stmt);
      this.acceptPunct(':', '.', ')');
      stmt.headerSpan = { from: start.from, to: this.prevEnd };
      return;
    }
    // Bare numbers: "1: 6 sc in MR", "4-8. sc around"
    if (start.type === 'num') {
      const save = this.pos;
      this.pos++;
      const first = parseInt(start.text, 10);
      const tmp: Statement = { ...stmt, first, last: first };
      this.parseHeaderRange(tmp);
      if (this.acceptPunct(':', '.', ')')) {
        stmt.first = tmp.first;
        stmt.last = tmp.last;
        stmt.headerSpan = { from: start.from, to: this.prevEnd };
        return;
      }
      this.pos = save;
    }
  }

  private parseHeaderRange(stmt: Statement) {
    const save = this.pos;
    if (this.acceptPunct('-', '~') || this.acceptWord('to', 'through', 'thru')) {
      if (this.isWord(0) && this.peek()!.text in HEADER_WORDS) this.pos++;
      const last = this.acceptNum();
      if (last !== null) {
        stmt.last = last;
        if (last < stmt.first!) {
          this.error(this.tokens[save].from, this.prevEnd, `Range ${stmt.first}-${last} goes backwards`);
          stmt.last = stmt.first;
        }
        return;
      }
      this.pos = save;
    }
  }

  // -------------------------------------------------------------- sequences

  /** Parses items until `stop` matches or the line ends. */
  parseSeq(stmt: Statement, stop: (t: Token) => boolean): Item[] {
    const items: Item[] = [];
    while (!this.done) {
      const t = this.peek()!;
      if (stop(t)) break;
      if (this.isSeparator()) {
        this.pos++;
        continue;
      }
      const before = this.pos;
      const ok = this.parseItem(stmt, items);
      if (!ok) this.skipClause();
      if (this.pos === before) {
        // Unbalanced closing bracket or similar: report and move on.
        this.error(t.from, t.to, `Unexpected '${t.text}'`);
        this.pos++;
      }
    }
    return items;
  }

  /** Parses one item and pushes it (or modifies the previous one). Returns false on error. */
  private parseItem(stmt: Statement, items: Item[]): boolean {
    const t = this.peek()!;

    if (t.type === 'punct') {
      if (t.text === '(' || t.text === '[' || t.text === '{') return this.parseBracket(stmt, items);
      if (t.text === '*') return this.parseStarGroup(stmt, items);
      if ((t.text === '-' || t.text === '=') && this.isNum(1)) {
        // "sc around - 18 sts" / "= 18"
        this.pos++;
        const n = this.acceptNum()!;
        while (this.isWord(0) && COUNT_WORDS.has(this.peek()!.text)) this.pos++;
        stmt.count = { value: n, from: t.from, to: this.prevEnd };
        return true;
      }
      this.error(t.from, t.to, `Unexpected '${t.text}'`);
      return false;
    }

    if (t.type === 'num' || (t.type === 'word' && t.text === 'x' && this.isNum(1))) {
      // "(sc, inc), 6 times" / ", x6" → applies to the previous item
      if (t.text === 'x' || this.isWord(1, 'times', 'x', 'more')) {
        const prev = items[items.length - 1];
        const r = { times: 1, around: false };
        this.parseTimes(r);
        if (prev && (prev.kind === 'group' || prev.kind === 'stitch')) {
          prev.times *= r.times;
          prev.to = this.prevEnd;
          return true;
        }
        this.error(t.from, this.prevEnd, 'Unclear what to repeat');
        return false;
      }
    }

    if (t.type === 'num') {
      // "6 sc", "3 ch", "6 inc"
      const n = this.acceptNum()!;
      if (this.isWord(0) && CHAIN_WORDS.has(this.peek()!.text)) {
        this.pos++;
        return this.finishChain(t.from, n, items);
      }
      const unit = this.parseUnit();
      if (unit) {
        items.push(this.finishStitch(t.from, unit, n));
        return true;
      }
      const next = this.peek();
      if (!next) {
        this.error(t.from, t.to, `A number on its own is unclear. Write the stitch count as (${n})`, 'warning');
        return true;
      }
      this.error(next.from, next.to, `Expected a stitch after '${n}'`);
      return false;
    }

    if (t.type === 'ord') {
      this.error(t.from, t.to, `Unexpected '${t.text}'`);
      return false;
    }

    if (t.type !== 'word') {
      this.error(t.from, t.to, `Unexpected character '${t.text}'`);
      return false;
    }

    const w = t.text;

    // "with B: Rnd 5: sc around" — header after a colour prefix
    if (w in HEADER_WORDS && this.isNum(1) && !stmt.headerSpan && items.every((i) => i.kind === 'color')) {
      this.parseHeader(stmt);
      return true;
    }
    if (RING_WORDS.has(w) && w !== 'ring' && w !== 'circle' && !this.isColorContext()) {
      this.pos++;
      items.push({ kind: 'mr', from: t.from, to: t.to });
      return true;
    }
    if ((w === 'magic' || w === 'adjustable') && this.isWord(1, 'ring', 'circle', 'loop')) {
      this.pos += 2;
      items.push({ kind: 'mr', from: t.from, to: this.prevEnd });
      return true;
    }
    if (w === 'make' || w === 'form' || w === 'create') {
      // "make a magic ring" / "make 2"
      const save = this.pos;
      this.pos++;
      this.acceptWord('a', 'an');
      if (this.isWord(0, 'mr')) {
        this.pos++;
        items.push({ kind: 'mr', from: t.from, to: this.prevEnd });
        return true;
      }
      if (this.isWord(0, 'magic', 'adjustable') && this.isWord(1, 'ring', 'circle', 'loop')) {
        this.pos += 2;
        items.push({ kind: 'mr', from: t.from, to: this.prevEnd });
        return true;
      }
      this.pos = save;
      this.skipClause();
      return true;
    }

    // Chains
    if (CHAIN_WORDS.has(w)) {
      this.pos++;
      const n = this.acceptNum() ?? 1;
      return this.finishChain(t.from, n, items);
    }

    // Join
    if (w === 'join' || w === 'joining') {
      this.pos++;
      this.skipJoinTail();
      items.push({ kind: 'join', from: t.from, to: this.prevEnd });
      return true;
    }

    if (w === 'turn') {
      this.pos++;
      items.push({ kind: 'turn', from: t.from, to: t.to });
      return true;
    }

    // Skip stitches
    if (w === 'sk' || w === 'skip') {
      this.pos++;
      this.acceptWord('the');
      this.acceptWord('next');
      const n = this.acceptNum() ?? 1;
      this.acceptWord('st', 'sts', 'stitch', 'stitches', 'ch', 'chs', 'sc', 'dc', 'hdc', 'tr');
      items.push({ kind: 'skip', n, from: t.from, to: this.prevEnd });
      return true;
    }

    // Repeats: "rep rnd 3", "rep 5 more times", "rep from * …" (without a star group)
    if (w === 'rep' || w === 'repeat' || w === 'repeating') {
      return this.parseRepeatWord(stmt, items);
    }

    // Colour changes
    if (this.tryColor(items)) return true;

    // Filler words before a stitch
    if (w === 'work' || w === 'working') {
      this.pos++;
      if (this.isWord(0, 'in', 'on', 'into', 'along', 'across', 'around', 'even', 'evenly', 'rounds', 'rows', 'spiral')) {
        this.skipClause();
      }
      return true;
    }
    if ((w === 'in' || w === 'on' || w === 'along') && (this.isWord(1, 'other', 'opposite', 'back', 'front', 'reverse', 'continuous', 'spiral', 'rounds', 'rows') || (this.isWord(1, 'the') && this.isWord(2, 'other', 'opposite', 'back', 'front', 'reverse')))) {
      this.skipClause();
      return true;
    }

    // Stitches
    const unit = this.parseUnit();
    if (unit) {
      const item = this.finishStitch(t.from, unit, null);
      items.push(item);
      return true;
    }

    // Free text notes
    if (NOTE_WORDS.has(w)) {
      this.skipClause();
      return true;
    }

    this.error(t.from, t.to, `Unknown stitch or instruction '${w}'. Use // for comments`);
    return false;
  }

  // --------------------------------------------------------------- brackets

  private static CLOSE: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

  private parseBracket(stmt: Statement, items: Item[]): boolean {
    const open = this.tokens[this.pos];
    const close = LineParser.CLOSE[open.text];
    const inner = this.peek(1);

    // Stitch count: (18), [18 sts], (6 sc)
    if (inner?.type === 'num') {
      let k = 2;
      while (k < 4 && this.isWord(k) && COUNT_WORDS.has(this.peek(k)!.text)) k++;
      if (this.isPunct(k, close) && !this.isRepeatSuffixAt(k + 1)) {
        this.pos += k + 1;
        stmt.count = { value: parseInt(inner.text, 10), from: open.from, to: this.prevEnd };
        return true;
      }
    }

    // "(counts as dc)" after a chain
    if (inner?.type === 'word' && (inner.text === 'counts' || inner.text === 'count' || inner.text === 'does' || inner.text === 'doesn\'t')) {
      this.pos++;
      const negated = this.acceptWord('does', 'doesn\'t') !== null;
      if (negated) this.acceptWord('not');
      this.acceptWord('counts', 'count');
      let st: WorkStitch | undefined;
      if (this.acceptWord('as')) {
        this.acceptWord('first', 'a', 'an', 'the', 'one', 'beg');
        this.acceptNum();
        const unit = this.parseUnit();
        st = unit?.st;
      }
      this.skipTo(close);
      const prev = items[items.length - 1];
      if (!negated && st && prev?.kind === 'chain') prev.countsAs = st;
      return true;
    }

    // Groups start with something stitch-like; anything else is a note.
    if (!this.looksLikeItemStart(1)) {
      const from = open.from;
      this.pos++;
      this.skipTo(close);
      this.error(from, this.prevEnd, 'Note ignored', 'info');
      return true;
    }

    this.pos++;
    const groupItems = this.parseSeq(stmt, (t) => t.type === 'punct' && (t.text === close || t.text === ')' || t.text === ']' || t.text === '}'));
    if (!this.acceptPunct(close)) {
      this.error(open.from, open.to, `Missing '${close}'`);
      return false;
    }
    const group: GroupItem = { kind: 'group', items: groupItems, times: 1, around: false, from: open.from, to: this.prevEnd };
    this.parseRepeatSuffix(group);
    group.to = this.prevEnd;
    items.push(group);
    return true;
  }

  private skipTo(close: string) {
    while (!this.done && !this.isPunct(0, close)) this.pos++;
    this.acceptPunct(close);
  }

  private looksLikeItemStart(k: number): boolean {
    const t = this.peek(k);
    if (!t) return false;
    if (t.type === 'num') return true;
    if (t.type === 'punct') return t.text === '*' || t.text === '(' || t.text === '[';
    if (t.type !== 'word') return false;
    const w = t.text;
    return (
      w in BASIC_STITCHES ||
      INC_WORDS.has(w) ||
      DEC_WORDS.has(w) ||
      CHAIN_WORDS.has(w) ||
      /^(sc|hdc|dc|tr)\d?tog$/.test(w) ||
      ['sl', 'slip', 'single', 'half', 'double', 'treble', 'triple', 'inv', 'invisible', 'sk', 'skip', 'with', 'change', 'switch', 'color', 'colour', 'join', 'turn', 'mr', 'magic', 'rep', 'repeat'].includes(w)
    );
  }

  // ------------------------------------------------------------------ stars

  /** `*sc, inc; rep from * 5 more times` or `*sc, inc* x6` */
  private parseStarGroup(stmt: Statement, items: Item[]): boolean {
    const star = this.tokens[this.pos++];
    // "**" nested markers are treated like a single star.
    while (this.isPunct(0, '*')) this.pos++;
    const groupItems = this.parseSeq(stmt, (t) => (t.type === 'punct' && (t.text === '*' || t.text === ')' || t.text === ']')) || (t.type === 'word' && (t.text === 'rep' || t.text === 'repeat')));
    const group: GroupItem = { kind: 'group', items: groupItems, times: 1, around: false, from: star.from, to: this.prevEnd };

    if (this.acceptPunct('*')) {
      while (this.isPunct(0, '*')) this.pos++;
      if (!this.parseRepeatSuffix(group)) {
        // "*sc, inc*, rep 5 more times" / "*…*; repeat from * around"
        const save = this.pos;
        while (this.isSeparator()) this.pos++;
        if (this.isWord(0, 'rep', 'repeat')) {
          this.pos++;
          this.parseRepPhrase(group);
        } else {
          this.pos = save;
        }
      }
    } else if (this.acceptWord('rep', 'repeat')) {
      this.parseRepPhrase(group);
    } else {
      this.error(star.from, star.to, "Missing 'rep from *' for this repeat", 'warning');
    }
    group.to = this.prevEnd;
    items.push(group);
    return true;
  }

  /** After "rep": `from * 5 more times`, `from * around`, `5 times`, `twice more`… */
  private parseRepPhrase(group: GroupItem): void {
    if (this.acceptWord('from')) {
      this.acceptPunct('*');
      while (this.isPunct(0, '*')) this.pos++;
      if (this.acceptWord('to')) {
        this.acceptPunct('*');
        while (this.isPunct(0, '*')) this.pos++;
      }
    }
    this.acceptWord('all');
    this.acceptWord('across', 'around', 'to') ? this.markAround(group) : this.parseTimes(group);
  }

  private markAround(group: GroupItem) {
    group.around = true;
    // "to end", "to the end", "around", "across", "all around"
    this.acceptWord('the');
    this.acceptWord('end', 'around', 'across');
  }

  /** Parses `5 more times`, `5 times`, `x5`, `twice more`, `once more`. */
  private parseTimes(target: { times: number; around: boolean }): boolean {
    const start = this.pos;
    let n: number | null = null;
    if (this.acceptWord('x')) n = this.acceptNum();
    else if (this.acceptWord('twice')) n = 2;
    else if (this.acceptWord('once')) n = 1;
    else if (this.acceptWord('thrice')) n = 3;
    else {
      n = this.acceptNum();
      if (n !== null) this.acceptWord('x');
    }
    if (n === null) {
      if (this.acceptWord('around', 'across')) {
        target.around = true;
        return true;
      }
      this.pos = start;
      return false;
    }
    const more = this.acceptWord('more') !== null;
    this.acceptWord('times', 'time');
    const moreAfter = this.acceptWord('more') !== null;
    target.times = more || moreAfter ? n + 1 : n;
    return true;
  }

  /** `x6`, `* 6`, `6 times`, `around` after a group or stitch. */
  private parseRepeatSuffix(target: { times: number; around: boolean }): boolean {
    if (this.isPunct(0, '*') && this.isNum(1) && !(this.isWord(2) && this.looksLikeItemStart(2))) {
      this.pos++;
      target.times *= this.acceptNum()!;
      this.acceptWord('times');
      return true;
    }
    if (this.isWord(0, 'x') || (this.isNum(0) && this.isWord(1, 'times', 'x', 'more')) || this.isWord(0, 'twice', 'once', 'thrice')) {
      const t = { times: 1, around: false };
      this.parseTimes(t);
      target.times *= t.times;
      return true;
    }
    if (this.isWord(0, 'around', 'across')) {
      this.pos++;
      target.around = true;
      return true;
    }
    if (this.isWord(0, 'all') && this.isWord(1, 'around')) {
      this.pos += 2;
      target.around = true;
      return true;
    }
    if (this.isWord(0, 'rep', 'repeat') && (this.isNum(1) || this.isWord(1, 'x', 'twice', 'once', 'around', 'across'))) {
      this.pos++;
      const t = { times: 1, around: false };
      this.parseTimes(t);
      target.times *= t.times;
      target.around ||= t.around;
      return true;
    }
    return false;
  }

  private isRepeatSuffixAt(k: number): boolean {
    return (
      this.isWord(k, 'x', 'times', 'twice', 'thrice') ||
      (this.isPunct(k, '*') && this.isNum(k + 1)) ||
      (this.isNum(k) && this.isWord(k + 1, 'times', 'x'))
    );
  }

  /** "rep rnd 3", "repeat previous round", "rep 5 more times" (applies to previous item). */
  private parseRepeatWord(_stmt: Statement, items: Item[]): boolean {
    const start = this.tokens[this.pos++];
    if (this.isWord(0) && this.peek()!.text in HEADER_WORDS) {
      this.pos++;
      const n = this.acceptNum();
      if (n === null) {
        this.error(start.from, this.prevEnd, 'Which round should be repeated?');
        return false;
      }
      let last = n;
      if (this.acceptPunct('-') || this.acceptWord('to', 'through', 'thru')) {
        if (this.isWord(0) && this.peek()!.text in HEADER_WORDS) this.pos++;
        last = this.acceptNum() ?? n;
      }
      for (let i = n; i <= last; i++) items.push({ kind: 'repeatRow', n: i, from: start.from, to: this.prevEnd });
      return true;
    }
    if (this.isWord(0, 'prev', 'previous', 'last') && this.isWord(1) && this.peek(1)!.text in HEADER_WORDS) {
      this.pos += 2;
      items.push({ kind: 'repeatRow', n: -1, from: start.from, to: this.prevEnd });
      return true;
    }
    if (this.isWord(0, 'from')) {
      this.error(start.from, this.peek()!.to, "'rep from *' without a matching '*'");
      return false;
    }
    const prev = items[items.length - 1];
    if (prev && (prev.kind === 'group' || prev.kind === 'stitch')) {
      const t = { times: 1, around: false };
      if (this.parseTimes(t) || this.acceptWord('around', 'across')) {
        if (t.around) prev.around = true;
        else prev.times *= t.times;
        prev.to = this.prevEnd;
        return true;
      }
    }
    this.error(start.from, start.to, 'Unclear what to repeat');
    return false;
  }

  // ----------------------------------------------------------------- colour

  private isColorContext(): boolean {
    // "MC" after "with"/"change to" is a colour, handled by tryColor.
    const w = this.peek()?.text;
    return w === 'mc' && (this.isWord(1, 'and', 'yarn') || this.isPunct(1, ':'));
  }

  /** Reads a colour reference: "B", "color 2", "MC", "CC1", "light blue". */
  private readColorName(explicit: boolean): string | null {
    const t = this.peek();
    if (!t) return null;
    if (t.type === 'num' && explicit) {
      this.pos++;
      return String.fromCharCode(64 + Math.max(1, Math.min(26, parseInt(t.text, 10))));
    }
    if (t.type !== 'word') return null;
    const w = t.text;
    if (w === 'mc' || (w === 'main' && this.isWord(1, 'color', 'colour'))) {
      this.pos += w === 'main' ? 2 : 1;
      return 'A';
    }
    if (w === 'cc' || w === 'contrast') {
      this.pos++;
      this.acceptWord('color', 'colour');
      const n = this.acceptNum() ?? 1;
      return String.fromCharCode(65 + Math.min(25, n));
    }
    if (w.length === 1 && /[a-z]/.test(w)) {
      // "with a hook" is not a colour, "with A" is.
      if (w === 'a' && !explicit && this.peek(1) && !this.isSeparator(1) && !this.isPunct(1, ')', ']')) return null;
      this.pos++;
      return w.toUpperCase();
    }
    if (isShadePrefix(w) && this.isWord(1)) {
      this.pos += 2;
      return `${w} ${this.tokens[this.pos - 1].text}`;
    }
    if (isColorName(w) || explicit) {
      this.pos++;
      return w;
    }
    return null;
  }

  private tryColor(items: Item[]): boolean {
    const start = this.pos;
    const t = this.peek()!;
    const w = t.text;
    let explicit = false;
    if (w === 'change' || w === 'switch' || w === 'chg' || w === 'changing' || w === 'switching') {
      this.pos++;
      this.acceptWord('to', 'over', 'yarn', 'colors', 'colours', 'color', 'colour');
      this.acceptWord('to');
      explicit = true;
      if (this.acceptWord('color', 'colour', 'col', 'yarn')) explicit = true;
    } else if (w === 'with' || w === 'using' || w === 'use' || w === 'in') {
      this.pos++;
      if (this.acceptWord('color', 'colour', 'col')) explicit = true;
      else if (w === 'in') {
        this.pos = start;
        return false;
      }
      this.acceptWord('yarn');
    } else if (w === 'color' || w === 'colour' || w === 'col') {
      this.pos++;
      explicit = true;
    } else if (w === 'mc' || w === 'cc') {
      // Bare "MC:" / "CC:" at the start of a clause.
      if (!(this.isPunct(1, ':') || this.isPunct(1, ',') || (w === 'cc' && this.isNum(1)))) return false;
    } else {
      return false;
    }
    const name = this.readColorName(explicit);
    if (name === null) {
      if (w === 'with' || w === 'using' || w === 'use') {
        // "with right side facing" etc. → ignore as a note.
        this.skipClause();
        return true;
      }
      this.pos = start;
      const tok = this.peek(1) ?? t;
      this.error(t.from, tok.to, 'Expected a colour, e.g. "color B" or "white"');
      this.pos++;
      return true;
    }
    this.acceptWord('yarn');
    items.push({ kind: 'color', color: name, from: t.from, to: this.prevEnd });
    return true;
  }

  // --------------------------------------------------------------- stitches

  /** Recognises a stitch unit at the current position (sc, inc, hdc2tog, "single crochet", …). */
  private parseUnit(): { st: WorkStitch; perParent: number; parents: number } | null {
    const t = this.peek();
    if (!t || t.type !== 'word') return null;
    const w = t.text;

    const tog = /^(sc|hdc|dc|tr)(\d)tog$/.exec(w);
    if (tog) {
      this.pos++;
      return { st: tog[1] as WorkStitch, perParent: 1, parents: parseInt(tog[2], 10) };
    }
    if (INC_WORDS.has(w)) {
      this.pos++;
      return { st: 'sc', perParent: 2, parents: 1 };
    }
    if (DEC_WORDS.has(w)) {
      this.pos++;
      return { st: 'sc', perParent: 1, parents: 2 };
    }
    if ((w === 'inv' || w === 'invisible') && this.isWord(1, 'dec', 'decrease')) {
      this.pos += 2;
      return { st: 'sc', perParent: 1, parents: 2 };
    }

    let st: WorkStitch | null = null;
    if (w in BASIC_STITCHES) {
      st = BASIC_STITCHES[w];
      this.pos++;
    } else if (w === 'sl' || w === 'slip') {
      this.pos++;
      this.acceptWord('st', 'stitch');
      st = 'slst';
    } else if (w === 'single' && this.isWord(1, 'crochet', 'crochets')) {
      this.pos += 2;
      st = 'sc';
    } else if (w === 'half' && this.isWord(1, 'double') && this.isWord(2, 'crochet', 'crochets')) {
      this.pos += 3;
      st = 'hdc';
    } else if (w === 'double' && this.isWord(1, 'crochet', 'crochets')) {
      this.pos += 2;
      st = 'dc';
    } else if (w === 'treble' || w === 'triple') {
      this.pos++;
      this.acceptWord('crochet', 'crochets');
      st = 'tr';
    }
    if (!st) return null;

    if (this.acceptWord(...INC_WORDS)) return { st, perParent: 2, parents: 1 };
    if (this.acceptWord(...DEC_WORDS)) return { st, perParent: 1, parents: 2 };
    if (this.isNum(0) && this.isWord(1, 'tog')) {
      const n = this.acceptNum()!;
      this.pos++;
      return { st, perParent: 1, parents: n };
    }
    return { st, perParent: 1, parents: 1 };
  }

  private finishStitch(from: number, unit: { st: WorkStitch; perParent: number; parents: number }, prefix: number | null): Item {
    const item: StitchItem = {
      kind: 'stitch',
      st: unit.st,
      perParent: unit.perParent,
      parents: unit.parents,
      times: 1,
      target: 'next',
      around: false,
      leave: 0,
      skipFirst: 0,
      from,
      to: this.prevEnd,
    };

    // "sc 3", "inc 6" (but not "sc 2nd…")
    let postfix: number | null = null;
    if (this.isNum(0) && !this.isWord(1, 'times', 'x', 'more', 'tog')) postfix = this.acceptNum();

    const placement = this.parsePlacement(item);
    if (placement === 'join') {
      return { kind: 'join', from, to: this.prevEnd };
    }

    const isSimple = unit.perParent === 1 && unit.parents === 1;
    if (prefix !== null) {
      if (placement === 'single' && isSimple) item.perParent = prefix; // "3 sc in next st"
      else if (placement === 'each' && isSimple) item.perParent = prefix; // "2 sc in each st around"
      else item.times *= prefix; // "6 sc", "6 sc in MR", "3 inc"
      if (placement === 'none' || placement === 'ring' || placement === 'around') item.around = false;
    }
    if (postfix !== null) item.times *= postfix;

    this.parseRepeatSuffix(item);
    item.to = this.prevEnd;
    return item;
  }

  /**
   * Parses "in each st around", "in next 3 sts", "in MR", "in 2nd ch from hook
   * and across", "across", "to last 2 sts", "to join"…
   */
  private parsePlacement(item: StitchItem): 'none' | 'single' | 'each' | 'around' | 'ring' | 'join' {
    let kind: 'none' | 'single' | 'each' | 'around' | 'ring' | 'join' = 'none';
    for (;;) {
      if (this.isWord(0, 'in', 'into', 'through', 'thru')) {
        const save = this.pos;
        this.pos++;
        this.acceptWord('to');
        this.acceptWord('the', 'a');
        if (this.acceptWord('each', 'every', 'all')) {
          if (this.acceptWord('of')) {
            this.acceptWord('the');
            this.acceptWord('next');
            const n = this.acceptNum();
            if (n !== null) item.times *= n;
            else item.around = true;
          } else {
            this.acceptWord('remaining', 'rem');
            item.around = true;
          }
          this.acceptStitchWord();
          this.acceptWord('around', 'across', 'remaining', 'rem');
          kind = 'each';
          continue;
        }
        if (this.acceptWord('next', 'following')) {
          const n = this.acceptNum();
          this.acceptStitchWord();
          if (n !== null && n > 1) {
            item.times *= n;
            kind = 'each';
          } else {
            kind = 'single';
          }
          continue;
        }
        if (this.acceptWord('same')) {
          this.acceptStitchWord();
          item.target = 'same';
          kind = 'single';
          continue;
        }
        if (this.acceptWord('first', 'last', 'beg', 'beginning', 'end', 'final', 'top')) {
          this.acceptWord('of');
          this.acceptStitchWord();
          kind = 'single';
          continue;
        }
        if (this.isWord(0, 'remaining', 'rem')) {
          this.pos++;
          this.acceptStitchWord();
          item.around = true;
          kind = 'each';
          continue;
        }
        const ord = this.peek();
        if (ord?.type === 'ord' || (ord?.type === 'word' && ord.text === 'second')) {
          this.pos++;
          const n = ord.type === 'ord' ? parseInt(ord.text, 10) : 2;
          this.acceptStitchWord();
          if (this.acceptWord('from')) this.acceptWord('hook');
          item.skipFirst = n - 1;
          kind = 'single';
          continue;
        }
        if (this.isWord(0, 'magic', 'adjustable')) {
          this.pos++;
          this.acceptWord('ring', 'circle', 'loop');
          item.target = 'ring';
          kind = 'ring';
          continue;
        }
        if (this.isWord(0, ...RING_WORDS)) {
          this.pos++;
          item.target = 'ring';
          kind = 'ring';
          continue;
        }
        if (this.acceptStitchWord()) {
          kind = 'single';
          continue;
        }
        if (this.isWord(0, 'color', 'colour', 'col')) {
          // "sc in color B" is a colour change, not a placement.
          this.pos = save;
          return kind;
        }
        this.pos = save;
        return kind;
      }
      if (this.isWord(0, 'around', 'across')) {
        this.pos++;
        item.around = true;
        if (kind === 'none') kind = 'around';
        continue;
      }
      if (this.isWord(0, 'all') && this.isWord(1, 'around', 'across')) {
        this.pos += 2;
        item.around = true;
        if (kind === 'none') kind = 'around';
        continue;
      }
      if (this.isWord(0, 'to', 'until', 'till') ) {
        if (this.isWord(1, 'join')) {
          this.pos += 2;
          return 'join';
        }
        if (this.isWord(1, 'end') || (this.isWord(1, 'the') && this.isWord(2, 'end'))) {
          this.pos += this.isWord(1, 'the') ? 3 : 2;
          this.acceptWord('of');
          this.acceptWord('the');
          this.acceptWord('row', 'round', 'rnd');
          item.around = true;
          if (kind === 'none') kind = 'around';
          continue;
        }
        if (this.isWord(1, 'last')) {
          this.pos += 2;
          const n = this.acceptNum() ?? 1;
          this.acceptStitchWord();
          item.around = true;
          item.leave = n;
          if (kind === 'none') kind = 'around';
          continue;
        }
        if (this.isWord(1, 'first', 'beg', 'beginning', 'top')) {
          // "sl st to first st" — a join when it's a slip stitch.
          if (item.st === 'slst') {
            this.pos += 2;
            this.acceptStitchWord();
            if (this.isWord(0, 'to') && this.isWord(1, 'join')) this.pos += 2;
            return 'join';
          }
        }
        return kind;
      }
      if (this.isWord(0, 'and') && (this.isWord(1, 'around', 'across') || (this.isWord(1, 'in') && this.isWord(2, 'each', 'every')))) {
        this.pos++;
        continue;
      }
      if (this.isWord(0, 'evenly')) {
        this.pos++;
        continue;
      }
      return kind;
    }
  }

  private acceptStitchWord(): boolean {
    let any = false;
    while (this.isWord(0, ...STITCH_WORDS)) {
      this.pos++;
      any = true;
    }
    if (this.isWord(0, 'from') && this.isWord(1, 'hook')) {
      this.pos += 2;
      any = true;
    }
    return any;
  }

  private finishChain(from: number, n: number, items: Item[]): boolean {
    const item: ChainItem = { kind: 'chain', n, from, to: this.prevEnd };
    this.acceptWord('loosely');
    // "ch 3 counts as dc" without brackets
    if (this.isWord(0, 'counts', 'count') && this.isWord(1, 'as')) {
      this.pos += 2;
      this.acceptWord('first', 'a', 'an', 'the', 'one', 'beg');
      const unit = this.parseUnit();
      if (unit) item.countsAs = unit.st;
    }
    // "ch 1 and turn", "ch 1, turn"
    item.to = this.prevEnd;
    items.push(item);
    if (this.isWord(0, 'and') && this.isWord(1, 'turn')) this.pos++;
    return true;
  }

  private skipJoinTail() {
    // "join with sl st to first sc", "join to form a ring", "join in 1st st"
    while (!this.done && !this.isPunct(0, ',', ';', '.', '(', '[', ')', ']')) {
      if (this.isWord(0, 'and', 'then') && this.isWord(1, 'ch', 'chain', 'turn')) return;
      this.pos++;
    }
  }
}

const KEYWORDS = new Set([
  ...Object.keys(BASIC_STITCHES), ...INC_WORDS, ...DEC_WORDS, ...CHAIN_WORDS, 'mr', 'magic', 'sl', 'slip',
  'with', 'color', 'colour', 'change', 'switch', 'using', 'join', 'turn', 'rep', 'repeat', 'around', 'across',
]);

/** True if the line is a heading such as "Head:" or "Body (make 1):". */
function isHeading(tokens: Token[]): boolean {
  if (tokens.length === 0) return false;
  const last = tokens[tokens.length - 1];
  if (!(last.type === 'punct' && last.text === ':')) return false;
  const first = tokens[0];
  if (first.type !== 'word') return false;
  if (first.text in HEADER_WORDS && tokens[1]?.type === 'num') return false;
  return !tokens.some((t) => t.type === 'word' && (KEYWORDS.has(t.text) || /^(sc|hdc|dc|tr)\dtog$/.test(t.text)));
}

export function parse(text: string): ParseResult {
  const statements: Statement[] = [];
  const diagnostics: Diagnostic[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    const { tokens } = tokenizeLine(line, offset);
    offset += line.length + 1;
    if (tokens.length === 0 || isHeading(tokens)) continue;

    const stmt: Statement = { items: [], from: tokens[0].from, to: tokens[tokens.length - 1].to };
    const p = new LineParser(tokens, diagnostics);
    p.parseHeader(stmt);
    stmt.items = p.parseSeq(stmt, () => false);
    if (stmt.items.length === 0 && !stmt.headerSpan && !stmt.count) continue;
    statements.push(stmt);
  }
  return { statements, diagnostics };
}
