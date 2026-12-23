import { describe, expect, it } from 'vitest';
import { analyze } from '../pattern';
import * as EX from '../pattern/examples';
import { buildGraph, type Graph } from './graph';
import { solve } from './solver';

function stats(g: Graph, p: Float32Array) {
  const n = g.count;
  const c = [0, 0, 0];
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const v = p[i * 3 + k];
      c[k] += v / n;
      min[k] = Math.min(min[k], v);
      max[k] = Math.max(max[k], v);
    }
  }
  const d: number[] = [];
  for (let i = 0; i < n; i++) d.push(Math.hypot(p[i * 3] - c[0], p[i * 3 + 1] - c[1], p[i * 3 + 2] - c[2]));
  const mean = d.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  return { cv: sd / mean, radius: mean, size: max.map((v, k) => v - min[k]) };
}

describe('model', () => {
  it('a standard stuffed ball comes out close to a sphere', () => {
    const g = buildGraph(analyze(EX.BALL).model!);
    const s = stats(g, solve(g, { stuffed: true }));
    expect(s.cv).toBeLessThan(0.05);
    const [w, h, d] = s.size;
    expect(h / w).toBeGreaterThan(0.9);
    expect(h / w).toBeLessThan(1.1);
    expect(d / w).toBeGreaterThan(0.9);
    // Circumference of 36 stitches → radius ≈ 36 / 2π ≈ 5.7
    expect(s.radius).toBeGreaterThan(5);
    expect(s.radius).toBeLessThan(6.5);
  });

  it('stuffing makes the ball rounder', () => {
    const g = buildGraph(analyze(EX.BALL).model!);
    const loose = stats(g, solve(g, { stuffed: false }));
    const stuffed = stats(g, solve(g, { stuffed: true }));
    expect(stuffed.cv).toBeLessThan(loose.cv);
  });

  it('a 10 × 10 sc swatch is flat and square', () => {
    const g = buildGraph(analyze(EX.SWATCH).model!);
    const [w, h, d] = stats(g, solve(g, { stuffed: true })).size;
    expect(w).toBeGreaterThan(9);
    expect(w).toBeLessThan(11);
    expect(h).toBeGreaterThan(9);
    expect(h).toBeLessThan(11);
    expect(d).toBeLessThan(0.5);
  });

  it('taller stitches make taller pieces', () => {
    const sc = buildGraph(analyze('Ch 11.\nRow 1: sc in 2nd ch from hook and across (10). Ch 1, turn.\nRows 2-4: sc across (10). Ch 1, turn.').model!);
    const dc = buildGraph(analyze('Ch 12.\nRow 1: dc in 3rd ch from hook and across (10). Ch 2, turn.\nRows 2-4: dc across (10). Ch 2, turn.').model!);
    const hSc = stats(sc, solve(sc, { stuffed: false })).size[1];
    const hDc = stats(dc, solve(dc, { stuffed: false })).size[1];
    expect(hDc / hSc).toBeGreaterThan(1.6);
  });

  it('builds a closed, consistently oriented surface for the ball', () => {
    const g = buildGraph(analyze(EX.BALL).model!);
    const edges = new Map<string, number>();
    for (let t = 0; t < g.triangles.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const a = g.triangles[t + e];
        const b = g.triangles[t + ((e + 1) % 3)];
        edges.set(`${a},${b}`, (edges.get(`${a},${b}`) ?? 0) + 1);
      }
    }
    // Every directed edge appears once and its reverse exists: closed and oriented.
    for (const [k, v] of edges) {
      expect(v).toBe(1);
      const [a, b] = k.split(',');
      expect(edges.has(`${b},${a}`)).toBe(true);
    }
  });

  it('never produces NaN for the examples, in either piece type', () => {
    for (const text of Object.values(EX)) {
      for (const type of ['rounds', 'rows'] as const) {
        const a = analyze(text, type);
        if (!a.model) continue;
        const g = buildGraph(a.model);
        for (const stuffed of [false, true]) {
          const p = solve(g, { stuffed });
          expect(p.some(Number.isNaN)).toBe(false);
        }
      }
    }
  });

  it('survives random input', () => {
    const words = ['R1:', 'Row', '2', 'sc', 'inc', 'dec', '(', ')', '[', ']', '*', 'x6', 'ch', '3', 'MR', 'around', 'across', 'turn', 'join', ',', ';', 'rep', 'from', 'times', 'in', 'next', 'st', 'sk', 'dc', 'hdc', 'tr', 'sl st', '(6)', 'with', 'B', 'color', '\n', '\n', 'R4-6:', 'more', 'same', '2nd', 'hook', 'last'];
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 300; i++) {
      const text = Array.from({ length: 5 + Math.floor(rnd() * 40) }, () => words[Math.floor(rnd() * words.length)]).join(' ');
      const a = analyze(text);
      if (a.model && a.model.stitches.length < 3000) {
        const p = solve(buildGraph(a.model), { stuffed: true });
        expect(p.some(Number.isNaN), text).toBe(false);
      }
    }
  });
});
