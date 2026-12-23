export type Severity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  from: number;
  to: number;
  severity: Severity;
  message: string;
}

/** Stitches that become nodes in the model. `mr` is the centre of a magic ring. */
export type StitchType = 'mr' | 'ch' | 'slst' | 'sc' | 'hdc' | 'dc' | 'tr';

/** Stitch height relative to a single crochet (sc = 1). Width is always 1. */
export const STITCH_HEIGHT: Record<StitchType, number> = {
  mr: 0,
  ch: 0,
  slst: 0.3,
  sc: 1,
  hdc: 1.5,
  dc: 2,
  tr: 3,
};

export type PieceType = 'rounds' | 'rows';
export type PieceTypeSetting = 'auto' | PieceType;

export interface Span {
  from: number;
  to: number;
}

/**
 * A unit of work: `perParent` stitches of type `st` worked together into
 * `parents` stitches of the previous round, repeated `times` times.
 *   sc            → perParent 1, parents 1
 *   inc           → perParent 2, parents 1
 *   dec / sc2tog  → perParent 1, parents 2
 *   3 sc in next  → perParent 3, parents 1
 */
export interface StitchItem extends Span {
  kind: 'stitch';
  st: Exclude<StitchType, 'mr' | 'ch'>;
  perParent: number;
  parents: number;
  times: number;
  /** Where the stitches go: the next unworked stitch(es), the stitch just used, or the magic ring. */
  target: 'next' | 'same' | 'ring';
  /** Repeat until the previous round/row is used up (minus `leave` stitches). */
  around: boolean;
  leave: number;
  /** "in 2nd ch from hook" → skip 1 first. */
  skipFirst: number;
}

export interface ChainItem extends Span {
  kind: 'chain';
  n: number;
  /** "ch 3 (counts as dc)" */
  countsAs?: Exclude<StitchType, 'mr' | 'ch'>;
}

export interface SkipItem extends Span {
  kind: 'skip';
  n: number;
}

export interface GroupItem extends Span {
  kind: 'group';
  items: Item[];
  times: number;
  around: boolean;
}

export interface MagicRingItem extends Span {
  kind: 'mr';
}

export interface JoinItem extends Span {
  kind: 'join';
}

export interface TurnItem extends Span {
  kind: 'turn';
}

export interface ColorItem extends Span {
  kind: 'color';
  /** Normalised colour key, e.g. "A", "B", "white". */
  color: string;
}

export interface RepeatRowItem extends Span {
  kind: 'repeatRow';
  n: number;
}

export type Item =
  | StitchItem
  | ChainItem
  | SkipItem
  | GroupItem
  | MagicRingItem
  | JoinItem
  | TurnItem
  | ColorItem
  | RepeatRowItem;

export interface Statement extends Span {
  /** Header kind, if the line starts with "R1:", "Row 2:", … */
  header?: 'round' | 'row';
  headerSpan?: Span;
  /** Round/row numbers covered: "R4-8" → 4..8. */
  first?: number;
  last?: number;
  items: Item[];
  count?: { value: number } & Span;
}

export interface ParseResult {
  statements: Statement[];
  diagnostics: Diagnostic[];
}
