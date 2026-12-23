import type {
  Diagnostic,
  GroupItem,
  Item,
  PieceType,
  Span,
  Statement,
  StitchItem,
  StitchType,
} from './types';

export interface Stitch {
  id: number;
  type: StitchType;
  /** Index into `rounds`. */
  round: number;
  /** Colour key ("A", "B", "white", …). */
  color: string;
  /** Stitches this one is worked into. */
  parents: number[];
  /** Positions of the parents in the round's `base` sequence (used for meshing). */
  basePos: number[];
  /** Worked past the end of the previous round (spiral overflow). */
  overflow?: boolean;
}

export interface Round {
  index: number;
  label: string;
  kind: 'ring' | 'foundation' | 'round' | 'row';
  stitches: number[];
  /** Parent stitches in the order they were worked (including skipped ones). */
  base: number[];
  /** The round forms a full loop around the piece. */
  closed: boolean;
  /** Joined with a slip stitch instead of spiralling. */
  joined: boolean;
  span: Span;
}

export interface Expanded {
  type: PieceType;
  stitches: Stitch[];
  rounds: Round[];
}

interface WorkList {
  ids: number[];
  ptr: number;
  ring: number | null;
  /** A foundation chain worked on both sides (oval start). */
  oval: boolean;
  ovalExtended: boolean;
  /** Position of the first stitch actually worked into (stitches before it were skipped). */
  firstUsed: number | null;
  /** The work list goes all the way around. */
  loop: boolean;
}

/** Works out whether a pattern is made in rounds or rows. */
export function detectType(statements: Statement[]): PieceType {
  let rowHeaders = 0;
  let roundHeaders = 0;
  let hasMR = false;
  let hasTurn = false;
  let hasJoin = false;
  let firstWork: Item | undefined;
  const visit = (items: Item[]) => {
    for (const it of items) {
      if (!firstWork && (it.kind === 'chain' || it.kind === 'stitch' || it.kind === 'mr')) firstWork = it;
      if (it.kind === 'mr' || (it.kind === 'stitch' && it.target === 'ring')) hasMR = true;
      if (it.kind === 'turn') hasTurn = true;
      if (it.kind === 'join') hasJoin = true;
      if (it.kind === 'group') visit(it.items);
    }
  };
  for (const s of statements) {
    if (s.header === 'row') rowHeaders++;
    if (s.header === 'round') roundHeaders++;
    visit(s.items);
  }
  if (hasMR) return 'rounds';
  if ((rowHeaders > 0 || hasTurn) && roundHeaders === 0) return 'rows';
  if (roundHeaders > 0 || rowHeaders > 0) return roundHeaders >= rowHeaders ? 'rounds' : 'rows';
  if (firstWork?.kind === 'chain' && !hasJoin) return 'rows';
  return 'rounds';
}

const MAX_STITCHES = 20000;

class Expander {
  stitches: Stitch[] = [];
  rounds: Round[] = [];
  diagnostics: Diagnostic[] = [];
  private seen = new Set<string>();

  private color = 'A';
  private work: WorkList | null = null;
  private numbered = new Map<number, Statement>();
  private lastNumber = 0;
  private depth = 0;

  // Per-round state
  private round: Round | null = null;
  private made: number[] = [];
  private lastParents: number[] = [];
  private lastBasePos: number[] = [];
  private overflowIdx = 0;
  private overflowWarned = false;
  private stmt!: Statement;
  private label = '';
  private aborted = false;

  constructor(private type: PieceType) {}

  private diag(span: Span, severity: Diagnostic['severity'], message: string) {
    const key = `${span.from}:${span.to}:${message}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.diagnostics.push({ from: span.from, to: span.to, severity, message });
  }

  private get unit(): string {
    return this.type === 'rows' ? 'row' : 'round';
  }

  run(statements: Statement[]) {
    let expected = 1;
    for (const stmt of statements) {
      if (this.aborted) break;
      this.stmt = stmt;
      if (stmt.first !== undefined) {
        if (stmt.first !== expected && stmt.headerSpan) {
          const what = stmt.first > expected ? `${this.unit} ${expected} is missing` : `${this.unit} ${stmt.first} comes after ${this.unit} ${expected - 1}`;
          this.diag(stmt.headerSpan, 'warning', `Numbering: ${what}`);
        }
        for (let n = stmt.first; n <= stmt.last!; n++) this.numbered.set(n, stmt);
        for (let n = stmt.first; n <= stmt.last!; n++) {
          this.runRound(stmt, n);
          if (this.aborted) break;
        }
        expected = stmt.last! + 1;
      } else {
        const before = this.rounds.length;
        this.runRound(stmt, expected);
        // An unnumbered line that made a new round (not just a foundation) uses up a number.
        expected += this.rounds.slice(before).filter((r) => r.kind === 'round' || r.kind === 'row').length;
      }
    }
  }

  private runRound(stmt: Statement, n: number) {
    this.label = stmt.header === 'row' || (stmt.header === undefined && this.type === 'rows') ? `Row ${n}` : `R${n}`;
    this.lastNumber = n;
    this.round = null;
    this.made = [];
    this.lastParents = [];
    this.lastBasePos = [];
    this.overflowIdx = 0;
    this.overflowWarned = false;
    let foundationRound: Round | null = null;

    const before = this.rounds.length;
    this.execItems(stmt.items, true);
    if (this.rounds.length > before && this.rounds[before].kind === 'foundation') foundationRound = this.rounds[before];

    // Count check
    if (stmt.count) {
      const target = this.round ?? foundationRound;
      const actual = target ? target.stitches.length : 0;
      if (target && actual !== stmt.count.value) {
        this.diag(stmt.count, 'warning', `${this.label}: the pattern says ${stmt.count.value} stitches, but this makes ${actual}`);
      }
    }
    this.finishRound();
  }

  private finishRound() {
    const round = this.round;
    if (!round || !this.work) return;
    const work = this.work;
    round.base = work.ring !== null ? [work.ring] : work.ids.slice(0, work.ptr);

    if (this.type === 'rounds') {
      // A spiral stays a closed tube even when a round is a stitch short or long.
      round.closed = work.loop && (work.ring !== null || !work.oval || work.ovalExtended);
      if (work.ring === null && work.ptr < work.ids.length && !(work.oval && !work.ovalExtended)) {
        const left = work.ids.length - work.ptr;
        this.diag(this.stmt, 'warning', `${round.label}: ${left} stitch${left === 1 ? '' : 'es'} of the previous round left unworked`);
      }
    }

    const nextIds = this.type === 'rows' ? [...this.made].reverse() : [...this.made];
    this.work = {
      ids: nextIds,
      ptr: 0,
      ring: null,
      oval: false,
      ovalExtended: false,
      firstUsed: null,
      loop: this.type === 'rounds' && round.closed,
    };
    this.round = null;
  }

  private newRound(kind: Round['kind'], label: string): Round {
    const r: Round = {
      index: this.rounds.length,
      label,
      kind,
      stitches: [],
      base: [],
      closed: false,
      joined: false,
      span: { from: this.stmt.from, to: this.stmt.to },
    };
    this.rounds.push(r);
    return r;
  }

  private makeStitch(type: StitchType, parents: number[], basePos: number[], round: Round, overflow = false): number {
    if (this.stitches.length >= MAX_STITCHES) {
      if (!this.aborted) this.diag(this.stmt, 'error', `Too many stitches (over ${MAX_STITCHES})`);
      this.aborted = true;
      return -1;
    }
    const id = this.stitches.length;
    this.stitches.push({ id, type, round: round.index, color: this.color, parents, basePos, overflow: overflow || undefined });
    round.stitches.push(id);
    return id;
  }

  // ------------------------------------------------------------ foundation

  private startRing(span: Span): boolean {
    if (this.stitches.length > 0) {
      this.diag(span, 'warning', 'A magic ring can only start a piece; ignored');
      return false;
    }
    const r = this.newRound('ring', 'MR');
    const id = this.makeStitch('mr', [], [], r);
    r.closed = true;
    this.work = { ids: [id], ptr: 0, ring: id, oval: false, ovalExtended: false, firstUsed: null, loop: true };
    return true;
  }

  private startFoundation(n: number) {
    const r = this.newRound('foundation', 'Ch');
    const ids: number[] = [];
    for (let i = 0; i < n; i++) ids.push(this.makeStitch('ch', [], [], r));
    // Work back along the chain, starting from the hook. In rounds, carry on along the other side.
    this.work = { ids: [...ids].reverse(), ptr: 0, ring: null, oval: this.type === 'rounds', ovalExtended: false, firstUsed: null, loop: this.type === 'rounds' };
  }

  /** "Ch 12, join to form a ring": the chain becomes a closed loop that is worked forwards. */
  private joinFoundationToRing() {
    const r = this.rounds[this.rounds.length - 1];
    r.closed = true;
    r.joined = true;
    this.work = { ids: [...r.stitches], ptr: 0, ring: null, oval: false, ovalExtended: false, firstUsed: null, loop: true };
  }

  private ensureWork(span: Span): boolean {
    if (this.work) return true;
    if (this.stitches.length === 0 && this.type === 'rounds') return this.startRing(span);
    this.diag(span, 'error', this.type === 'rows' ? 'Start with a foundation chain, e.g. "Ch 11"' : 'Start with a magic ring or a chain');
    this.aborted = true;
    return false;
  }

  private ensureRound(): Round {
    if (!this.round) this.round = this.newRound(this.type === 'rows' ? 'row' : 'round', this.label);
    return this.round;
  }

  // ------------------------------------------------------------- consuming

  private remaining(): number {
    const w = this.work!;
    if (w.ring !== null) return Infinity;
    let rem = w.ids.length - w.ptr;
    if (w.oval && !w.ovalExtended) rem += Math.max(0, w.ids.length - (w.firstUsed ?? w.ptr) - 1);
    return rem;
  }

  private takeOne(span: Span, skipping: boolean): { id: number | null; pos: number | null } {
    const w = this.work!;
    if (w.ring !== null) return { id: w.ring, pos: 0 };
    if (w.ptr >= w.ids.length && w.oval && !w.ovalExtended) {
      // Oval start: continue on the other side of the foundation chain.
      const side1 = w.ids.slice(w.firstUsed ?? 0, w.ptr);
      w.ids.push(...side1.slice(0, -1).reverse());
      w.ovalExtended = true;
    }
    if (w.ptr < w.ids.length) {
      if (!skipping && w.firstUsed === null) w.firstUsed = w.ptr;
      const pos = w.ptr++;
      return { id: w.ids[pos], pos };
    }
    // Ran out of stitches.
    if (!this.overflowWarned) {
      this.overflowWarned = true;
      this.diag(span, 'warning', `${this.label}: not enough stitches in the previous ${this.unit}`);
    }
    if (this.type === 'rounds' && this.overflowIdx < this.made.length) {
      return { id: this.made[this.overflowIdx++], pos: null };
    }
    this.overflowIdx++;
    return { id: null, pos: null };
  }

  private take(m: number, span: Span, skipping = false): { parents: number[]; pos: number[]; overflow: boolean } {
    const parents: number[] = [];
    const pos: number[] = [];
    let overflow = false;
    const w = this.work!;
    const count = w.ring !== null ? 1 : m;
    for (let i = 0; i < count; i++) {
      const r = this.takeOne(span, skipping);
      if (r.id !== null) parents.push(r.id);
      if (r.pos !== null) pos.push(r.pos);
      else overflow = true;
    }
    return { parents, pos, overflow };
  }

  // ------------------------------------------------------------- executing

  private execItems(items: Item[], topLevel: boolean) {
    let lastWork = -1;
    if (topLevel) {
      items.forEach((it, i) => {
        if (it.kind === 'stitch' || it.kind === 'group' || it.kind === 'repeatRow' || it.kind === 'skip' || (it.kind === 'chain' && it.countsAs)) lastWork = i;
      });
    }
    for (let i = 0; i < items.length && !this.aborted; i++) {
      const it = items[i];
      switch (it.kind) {
        case 'mr':
          this.startRing(it);
          break;
        case 'color':
          this.color = it.color;
          break;
        case 'turn':
          break;
        case 'join':
          if (!this.round && this.rounds.length > 0 && this.rounds[this.rounds.length - 1].kind === 'foundation' && this.made.length === 0 && this.work && this.work.ptr === 0) {
            this.joinFoundationToRing();
          } else if (this.round) {
            this.round.joined = true;
          }
          break;
        case 'chain':
          this.execChain(it, topLevel, i > lastWork);
          break;
        case 'skip':
          if (this.ensureWork(it)) {
            for (let k = 0; k < it.n; k++) this.take(1, it, true);
          }
          break;
        case 'stitch':
          this.execStitch(it);
          break;
        case 'group':
          this.execGroup(it);
          break;
        case 'repeatRow':
          this.execRepeatRow(it);
          break;
      }
    }
  }

  private execChain(it: Extract<Item, { kind: 'chain' }>, topLevel: boolean, afterLastWork: boolean) {
    if (!this.work && this.stitches.length === 0 && !it.countsAs) {
      this.startFoundation(it.n);
      return;
    }
    if (it.countsAs) {
      if (!this.ensureWork(it)) return;
      const round = this.ensureRound();
      const { parents, pos, overflow } = this.take(1, it);
      const id = this.makeStitch(it.countsAs, parents, pos, round, overflow);
      this.made.push(id);
      this.lastParents = parents;
      this.lastBasePos = pos;
      return;
    }
    // Turning chains and beginning chains don't count as stitches.
    if (topLevel && (afterLastWork || this.made.length === 0)) return;
    if (!this.ensureWork(it)) return;
    const round = this.ensureRound();
    for (let k = 0; k < it.n; k++) this.made.push(this.makeStitch('ch', [], [], round));
  }

  private execStitch(it: StitchItem) {
    if (it.target === 'ring' && !this.work && this.stitches.length === 0) this.startRing(it);
    if (!this.ensureWork(it)) return;
    const w = this.work!;
    if (it.target === 'ring' && w.ring === null) {
      this.diag(it, 'error', 'There is no magic ring to work into here');
      this.aborted = true;
      return;
    }
    const round = this.ensureRound();
    for (let k = 0; k < it.skipFirst; k++) this.take(1, it, true);

    const consumes = it.target === 'next' ? it.parents : 0;
    let reps = it.times;
    if (it.around) {
      if (w.ring !== null) {
        this.diag(it, 'error', "'Around' doesn't work in a magic ring: give a number, e.g. 6 sc in MR");
        this.aborted = true;
        return;
      }
      if (consumes > 0) {
        const rem = this.remaining() - it.leave;
        reps = Math.max(0, Math.floor(rem / consumes));
        if (rem % consumes !== 0) this.diag(it, 'warning', `${this.label}: ${rem} stitches don't divide evenly into groups of ${consumes}`);
        if (reps === 0) this.diag(it, 'warning', `${this.label}: no stitches left to work into`);
      }
    }

    for (let r = 0; r < reps && !this.aborted; r++) {
      let parents: number[];
      let pos: number[];
      let overflow = false;
      if (it.target === 'same' && this.lastParents.length > 0) {
        parents = this.lastParents;
        pos = this.lastBasePos;
      } else {
        ({ parents, pos, overflow } = this.take(it.target === 'same' ? 1 : it.parents, it));
      }
      for (let k = 0; k < it.perParent; k++) {
        this.made.push(this.makeStitch(it.st, parents, pos, round, overflow));
      }
      this.lastParents = parents;
      this.lastBasePos = pos;
    }
  }

  private consumption(items: Item[]): number | null {
    let total = 0;
    for (const it of items) {
      if (it.kind === 'stitch') {
        if (it.around) return null;
        total += ((it.target === 'next' ? it.parents : 0) * it.times) + it.skipFirst;
      } else if (it.kind === 'skip') total += it.n;
      else if (it.kind === 'chain' && it.countsAs) total += 1;
      else if (it.kind === 'group') {
        if (it.around) return null;
        const c = this.consumption(it.items);
        if (c === null) return null;
        total += c * it.times;
      } else if (it.kind === 'repeatRow') return null;
    }
    return total;
  }

  private execGroup(g: GroupItem) {
    let reps = g.times;
    if (g.around) {
      if (!this.ensureWork(g)) return;
      const c = this.consumption(g.items);
      if (c === null || c === 0) {
        this.diag(g, 'error', "Can't tell how many times to repeat this 'around'");
        this.aborted = true;
        return;
      }
      if (this.work!.ring !== null) {
        this.diag(g, 'error', "'Around' doesn't work in a magic ring: give a number of repeats");
        this.aborted = true;
        return;
      }
      const rem = this.remaining();
      reps = Math.floor(rem / c);
      if (rem % c !== 0) this.diag(g, 'warning', `${this.label}: ${rem} stitches don't divide evenly into repeats of ${c}`);
    }
    for (let r = 0; r < reps && !this.aborted; r++) this.execItems(g.items, false);
  }

  private execRepeatRow(it: Extract<Item, { kind: 'repeatRow' }>) {
    const n = it.n === -1 ? this.lastNumber - 1 : it.n;
    const stmt = this.numbered.get(n);
    if (!stmt || stmt === this.stmt) {
      this.diag(it, 'error', `There is no ${this.unit} ${n} to repeat`);
      this.aborted = true;
      return;
    }
    if (this.depth > 8) {
      this.diag(it, 'error', 'Repeats are nested too deeply');
      this.aborted = true;
      return;
    }
    this.depth++;
    // Only the stitches are repeated, not the colour of that round.
    this.execItems(stmt.items.filter((x) => x.kind !== 'color'), true);
    this.depth--;
  }
}

export function expand(statements: Statement[], type: PieceType): { model: Expanded; diagnostics: Diagnostic[] } {
  const ex = new Expander(type);
  ex.run(statements);
  return { model: { type, stitches: ex.stitches, rounds: ex.rounds }, diagnostics: ex.diagnostics };
}
