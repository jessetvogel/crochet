import { describe, expect, it } from 'vitest';
import { analyze } from './index';
import { parse } from './parser';
import { BALL, HAT, OVAL, STRIPED_CUP, SWATCH } from './examples';

function counts(text: string, type?: 'rounds' | 'rows') {
  const a = analyze(text, type);
  expect(a.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  expect(a.model).not.toBeNull();
  return a.model!.rounds.filter((r) => r.kind === 'round' || r.kind === 'row').map((r) => r.stitches.length);
}

function problems(text: string) {
  return analyze(text).diagnostics.filter((d) => d.severity !== 'info');
}

describe('parser', () => {
  it('parses headers and ranges', () => {
    const { statements, diagnostics } = parse('R1: MR, 6 sc (6)\nRnds 4-8: sc around (18)\nRow 2 - 10: sc across\n3. sc around');
    expect(diagnostics).toEqual([]);
    expect(statements.map((s) => [s.header, s.first, s.last])).toEqual([
      ['round', 1, 1],
      ['round', 4, 8],
      ['row', 2, 10],
      [undefined, 3, 3],
    ]);
    expect(statements[0].count?.value).toBe(6);
  });

  it('understands repeat notations', () => {
    for (const r3 of ['(sc, inc) x6', '[sc, inc] * 6', '*sc, inc; rep from * 5 more times', '(sc, inc) 6 times', '*sc, inc* x6', '[sc, inc] around', '(sc, inc), repeat 6 times', '*sc, inc* rep from * around']) {
      expect(counts(`R1: 6 sc in MR\nR2: inc x6\nR3: ${r3} (18)`)).toEqual([6, 12, 18]);
    }
  });

  it('accepts counts before or after the stitch', () => {
    expect(counts('R1: MR, sc 6\nR2: 2 sc in each st around\nR3: 3 sc, sc 3, inc 6')).toEqual([6, 12, 18]);
  });

  it('accepts stitch name variants', () => {
    expect(counts('Rnd 1: 6 single crochet in magic ring\nRnd 2: increase in each st around\nRnd 3: sc2tog x3, invdec x3')).toEqual([6, 12, 6]);
  });

  it('reports unknown words as errors with a location', () => {
    const text = 'R1: MR, 6 sc (6)\nR2: inc x6, foo (12)';
    const a = analyze(text);
    expect(a.hasErrors).toBe(true);
    const err = a.diagnostics.find((d) => d.severity === 'error')!;
    expect(text.slice(err.from, err.to)).toBe('foo');
    expect(a.model).toBeNull();
  });

  it('keeps parsing after an error', () => {
    const a = analyze('R1: MR, 6 blah (6)\nR2: inc x6, bar (12)');
    expect(a.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(2);
  });

  it('ignores comments, headings and notes', () => {
    expect(problems('Head:\n// comment\nR1: 6 sc in MR (6) # trailing\nR2: inc around (12)\nStuff firmly.\nFasten off, leave a long tail.')).toEqual([]);
  });

  it('parses colour changes', () => {
    const a = analyze(STRIPED_CUP);
    const colors = new Set(a.model!.stitches.map((s) => s.color));
    expect(colors).toEqual(new Set(['A', 'B', 'white']));
  });
});

describe('expander', () => {
  it('expands the ball', () => {
    expect(counts(BALL)).toEqual([6, 12, 18, 24, 30, 36, 36, 36, 36, 36, 36, 36, 30, 24, 18, 12, 6]);
    expect(problems(BALL)).toEqual([]);
    const a = analyze(BALL);
    expect(a.type).toBe('rounds');
    expect(a.model!.rounds.every((r) => r.closed)).toBe(true);
  });

  it('links increases and decreases to their parents', () => {
    const m = analyze('R1: MR, 6 sc\nR2: inc x6\nR3: dec x6').model!;
    const r2 = m.rounds[2];
    const r3 = m.rounds[3];
    // Two stitches in R2 share each parent.
    expect(m.stitches[r2.stitches[0]].parents).toEqual(m.stitches[r2.stitches[1]].parents);
    // Each decrease has two parents.
    expect(m.stitches[r3.stitches[0]].parents).toEqual([r2.stitches[0], r2.stitches[1]]);
  });

  it('warns when the stitch count does not match', () => {
    const d = problems('R1: MR, 6 sc (6)\nR2: inc x5, sc (12)');
    expect(d.map((x) => x.severity)).toContain('warning');
    expect(d.some((x) => /says 12.*makes 11/.test(x.message))).toBe(true);
  });

  it('warns about missing round numbers', () => {
    expect(problems('R1: MR, 6 sc\nR3: sc around').some((d) => /round 2 is missing/.test(d.message))).toBe(true);
  });

  it('handles flat rows with turning chains', () => {
    const a = analyze(SWATCH);
    expect(a.type).toBe('rows');
    expect(problems(SWATCH)).toEqual([]);
    expect(counts(SWATCH)).toEqual(Array(10).fill(10));
    const m = a.model!;
    // Row 1 starts in the 2nd chain from the hook: the last chain made is skipped.
    const ch = m.rounds[0].stitches;
    expect(m.stitches[m.rounds[1].stitches[0]].parents).toEqual([ch[ch.length - 2]]);
    // Row 2 starts above the last stitch of row 1 (turned).
    const row1 = m.rounds[1].stitches;
    expect(m.stitches[m.rounds[2].stitches[0]].parents).toEqual([row1[row1.length - 1]]);
  });

  it('works both sides of a chain for an oval start', () => {
    expect(problems(OVAL)).toEqual([]);
    expect(counts(OVAL)).toEqual([12, 18, 18, 18, 18]);
    const m = analyze(OVAL).model!;
    expect(m.rounds[1].closed).toBe(true);
  });

  it('handles joined rounds and chains that count as stitches', () => {
    expect(problems(HAT)).toEqual([]);
    expect(counts(HAT)).toEqual([12, 24, 24, 24, 24, 24]);
    expect(analyze(HAT).model!.rounds[1].joined).toBe(true);
  });

  it('repeats an earlier round', () => {
    expect(counts('R1: MR, 6 sc\nR2: inc x6\nR3: sc around (12)\nR4: rep R3 (12)\nR5: repeat previous round')).toEqual([6, 12, 12, 12, 12]);
  });

  it('spirals into the current round when the previous one runs out', () => {
    const d = problems('R1: MR, 6 sc\nR2: sc 8');
    expect(d.some((x) => /not enough stitches/.test(x.message))).toBe(true);
  });

  it('requires a foundation for rows', () => {
    const a = analyze('Row 1: sc across\nRow 2: sc across, turn', 'rows');
    expect(a.hasErrors).toBe(true);
  });

  it('chain ring start', () => {
    expect(counts('Ch 12, join with sl st to form a ring.\nRnd 1: sc in each ch around (12)\nRnd 2: sc around (12)')).toEqual([12, 12]);
  });

  it('accepts the notations listed in the README', () => {
    const text = [
      'Head:',
      'R1: 6 sc in magic ring (6)',
      'Color white:',
      'R2: 2 sc in each st around (12)',
      'with light blue: R3: [sc, inc] * 6 (18)',
      'Change to CC1',
      'R4: sc 3, 3 sc in next st, sk 1, sc in next 3 sts, dc in same st, hdc2tog, dc dec, sc around (20)',
      'R5: rep R4',
      'Stuff firmly. Fasten off.',
    ].join('\n');
    expect(problems(text).filter((d) => d.severity === 'error')).toEqual([]);
    const m = analyze(text).model!;
    expect(new Set(m.stitches.map((s) => s.color))).toEqual(new Set(['A', 'white', 'light blue', 'B']));
    expect(m.stitches.some((s) => s.type === 'hdc')).toBe(true);
  });
});
