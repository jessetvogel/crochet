import { STITCH_HEIGHT, type PieceType } from '../pattern/types';
import type { Expanded, Round } from '../pattern/expand';

/** Stitch width; every length in the model is relative to this. */
export const W = 1;

export interface Graph {
  type: PieceType;
  count: number;
  /** Colour key per node. */
  colors: string[];
  springA: Uint32Array;
  springB: Uint32Array;
  springRest: Float32Array;
  springK: Float32Array;
  triangles: Uint32Array;
  /** Pairs of node indices drawn by the stitch grid overlay. */
  gridEdges: Uint32Array;
  initial: Float32Array;
}

const STRONG = 1;
const BEND = 0.12;
const SHEAR = 0.35;

class SpringSet {
  a: number[] = [];
  b: number[] = [];
  rest: number[] = [];
  k: number[] = [];
  private seen = new Set<number>();
  constructor(private n: number) {}

  add(a: number, b: number, rest: number, k: number): boolean {
    if (a === b) return false;
    const key = a < b ? a * this.n + b : b * this.n + a;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    this.a.push(a);
    this.b.push(b);
    this.rest.push(rest);
    this.k.push(k);
    return true;
  }

  has(a: number, b: number): boolean {
    return this.seen.has(a < b ? a * this.n + b : b * this.n + a);
  }
}

function heightOf(model: Expanded, id: number): number {
  return Math.max(STITCH_HEIGHT[model.stitches[id].type], 0.3);
}

/** Order of each stitch along its round, measured in positions of the round's base. */
function topParams(model: Expanded, round: Round, top: number[]): number[] {
  const t: number[] = top.map((id) => {
    const p = model.stitches[id].basePos;
    return p.length ? p.reduce((s, x) => s + x, 0) / p.length : NaN;
  });
  // Stitches without parents (chains in the middle of a round) follow their neighbours.
  for (let i = 0; i < t.length; i++) if (Number.isNaN(t[i])) t[i] = i > 0 ? t[i - 1] : 0;
  // Spread stitches that share the same parents so they sort around them.
  for (let i = 0; i < t.length; ) {
    let j = i;
    while (j + 1 < t.length && t[j + 1] === t[i]) j++;
    const k = j - i + 1;
    if (k > 1 && round.base.length > 1) for (let m = i; m <= j; m++) t[m] += ((m - i - (k - 1) / 2) * 0.9) / k;
    i = j + 1;
  }
  return t;
}

export function buildGraph(model: Expanded): Graph {
  const n = model.stitches.length;
  // One extra slot for a virtual node that closes the last round.
  const springs = new SpringSet(n + 1);
  const grid: number[] = [];
  const tris: number[] = [];
  const childCount = new Uint32Array(n);
  for (const s of model.stitches) for (const p of s.parents) childCount[p]++;

  const tri = (a: number, b: number, c: number) => {
    if (a !== b && b !== c && a !== c) tris.push(a, b, c);
  };
  const edge = (a: number, b: number, rest: number, k: number) => {
    if (springs.add(a, b, rest, k) && k === STRONG) grid.push(a, b);
  };

  const initial = initialPositions(model);
  for (const round of model.rounds) {
    const ids = round.stitches;
    if (round.kind === 'ring') continue;
    if (round.kind === 'foundation') {
      // Chains skipped at the hook end ("sc in 2nd ch from hook") bunch up at the corner.
      let skipped = ids.length;
      while (skipped > 0 && childCount[ids[skipped - 1]] === 0) skipped--;
      if (skipped === 0 || round.closed) skipped = ids.length;
      for (let i = 1; i < ids.length; i++) {
        if (i < skipped) edge(ids[i - 1], ids[i], W, STRONG);
        else springs.add(ids[i - 1], ids[i], 0.05, STRONG);
      }
      if (round.closed && ids.length > 2) edge(ids[ids.length - 1], ids[0], W, STRONG);
      continue;
    }

    // Along the yarn
    for (let i = 1; i < ids.length; i++) edge(ids[i - 1], ids[i], W, STRONG);
    const isLoop = model.type === 'rounds' && round.closed && ids.length >= 3;
    if (isLoop) edge(ids[ids.length - 1], ids[0], W, STRONG);

    // Down to the stitches worked into
    for (const id of ids) {
      const s = model.stitches[id];
      const h = heightOf(model, id);
      for (const p of s.parents) {
        const isRing = model.stitches[p].type === 'mr';
        const off = !isRing && (s.parents.length > 1 || childCount[p] > 1) ? W / 2 : 0;
        edge(id, p, Math.hypot(h, off), STRONG);
      }
    }

    // Bending: keep rounds round and rows straight.
    const m = ids.length;
    if (isLoop && m >= 5) {
      const R = (m * W) / (2 * Math.PI);
      const chord = 2 * R * Math.sin((2 * Math.PI) / m);
      for (let i = 0; i < m; i++) springs.add(ids[i], ids[(i + 2) % m], chord, BEND);
    } else if (model.type === 'rows') {
      for (let i = 0; i + 2 < m; i++) springs.add(ids[i], ids[i + 2], 2 * W, BEND);
      for (const id of ids) {
        const p = model.stitches[id].parents[0];
        const gp = p !== undefined ? model.stitches[p].parents[0] : undefined;
        if (gp !== undefined) springs.add(id, gp, heightOf(model, id) + heightOf(model, p), BEND);
      }
    }

    // Triangles between this round and the stitches it was worked into.
    const top = ids.filter((id) => !model.stitches[id].overflow);
    if (top.length === 0 || round.base.length === 0) continue;
    // Only the part of the base that was worked into (skipped stitches at either end are left out).
    let first = Infinity;
    let last = -Infinity;
    for (const id of top) {
      for (const p of model.stitches[id].basePos) {
        first = Math.min(first, p);
        last = Math.max(last, p);
      }
    }
    if (first === Infinity) continue;
    const bot = round.base.slice(first, last + 1);
    const order = topParams(model, round, top).map((t) => t - first);
    const ringBase = bot.length === 1;
    // Diagonal (shear) springs between a stitch and nearby stitches of the round below.
    const shear = (ti: number, bj: number) => {
      if (!ringBase) springs.add(top[ti], bot[bj], Math.hypot(heightOf(model, top[ti]), W), SHEAR);
    };
    let i = 0;
    let j = 0;
    shear(0, 0);
    while (i < top.length - 1 || j < bot.length - 1) {
      if (i < top.length - 1 && (j >= bot.length - 1 || order[i + 1] <= j + 1)) {
        tri(top[i], bot[j], top[i + 1]);
        i++;
      } else {
        tri(top[i], bot[j], bot[j + 1]);
        j++;
      }
      shear(i, j);
    }
    if (isLoop) {
      if (bot.length > 1) tri(top[top.length - 1], bot[bot.length - 1], bot[0]);
      tri(top[top.length - 1], bot[0], top[0]);
      shear(top.length - 1, 0);
    }
  }

  const colors = model.stitches.map((s, i) => (s.type === 'mr' ? (model.stitches[i + 1]?.color ?? s.color) : s.color));

  // A small last round is pulled closed when fastening off: add a centre node.
  let pos = initial;
  if (model.type === 'rounds') {
    const last = [...model.rounds].reverse().find((r) => r.kind === 'round');
    const ring = last?.stitches.filter((id) => !model.stitches[id].overflow) ?? [];
    if (last && last.closed && ring.length >= 3 && ring.length <= 8) {
      const c = n;
      const R = (ring.length * W) / (2 * Math.PI);
      let cx = 0, cy = 0, cz = 0;
      for (const id of ring) {
        cx += initial[id * 3];
        cy += initial[id * 3 + 1];
        cz += initial[id * 3 + 2];
      }
      pos = new Float32Array((n + 1) * 3);
      pos.set(initial);
      pos.set([cx / ring.length, cy / ring.length + 0.3, cz / ring.length], n * 3);
      colors.push(model.stitches[ring[0]].color);
      for (let i = 0; i < ring.length; i++) {
        springs.add(c, ring[i], R, STRONG);
        tri(c, ring[i], ring[(i + 1) % ring.length]);
      }
    }
  }
  const count = pos.length / 3;

  if (model.type === 'rows') orientRows(tris, pos);
  else orientOutwards(tris, pos);

  return {
    type: model.type,
    count,
    colors,
    springA: Uint32Array.from(springs.a),
    springB: Uint32Array.from(springs.b),
    springRest: Float32Array.from(springs.rest),
    springK: Float32Array.from(springs.k),
    triangles: Uint32Array.from(tris),
    gridEdges: Uint32Array.from(grid),
    initial: pos,
  };
}

/** Signed volume of a triangle mesh (positive when triangles face outwards). */
export function signedVolume(tris: ArrayLike<number>, p: ArrayLike<number>): number {
  let v = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3;
    const b = tris[t + 1] * 3;
    const c = tris[t + 2] * 3;
    v +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
      p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}

/** Round pieces: make triangles face out of the piece. */
function orientOutwards(tris: number[], p: Float32Array) {
  if (signedVolume(tris, p) >= 0) return;
  for (let t = 0; t < tris.length; t += 3) [tris[t + 1], tris[t + 2]] = [tris[t + 2], tris[t + 1]];
}

/** Flat pieces alternate direction every row; make all triangles face +z. */
function orientRows(tris: number[], p: Float32Array) {
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3;
    const b = tris[t + 1] * 3;
    const c = tris[t + 2] * 3;
    const z = (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a]);
    if (z < 0) [tris[t + 1], tris[t + 2]] = [tris[t + 2], tris[t + 1]];
  }
}

function hash(i: number): number {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x) - 0.5;
}

/** A first guess: rounds as stacked circles, rows as a flat grid. */
export function initialPositions(model: Expanded): Float32Array {
  const n = model.stitches.length;
  const pos = new Float32Array(n * 3);
  const set = (id: number, x: number, y: number, z: number) => {
    pos[id * 3] = x;
    pos[id * 3 + 1] = y;
    pos[id * 3 + 2] = z;
  };
  const roundY: number[] = [];
  const roundR: number[] = [];

  for (const round of model.rounds) {
    const ids = round.stitches;
    const m = ids.length;
    if (round.kind === 'ring') {
      set(ids[0], 0, 0, 0);
      roundY.push(0);
      roundR.push(0);
      continue;
    }
    if (round.kind === 'foundation') {
      if (round.closed) {
        const R = (m * W) / (2 * Math.PI);
        ids.forEach((id, i) => set(id, R * Math.cos((2 * Math.PI * i) / m), 0, R * Math.sin((2 * Math.PI * i) / m)));
        roundR.push(R);
      } else {
        ids.forEach((id, i) => set(id, (i - (m - 1) / 2) * W, 0, model.type === 'rows' ? hash(id) * 0.02 : 0));
        roundR.push(model.type === 'rows' ? 0 : (m * W) / 4);
      }
      roundY.push(0);
      continue;
    }

    const firstParent = model.stitches.find((s) => s.round === round.index && s.parents.length)?.parents[0];
    const baseRound = firstParent !== undefined ? model.stitches[firstParent].round : Math.max(0, round.index - 1);
    const h = ids.reduce((s, id) => s + Math.max(STITCH_HEIGHT[model.stitches[id].type], 0.3), 0) / Math.max(1, m);

    if (model.type === 'rows') {
      let sx = 0;
      let cnt = 0;
      for (const id of ids) {
        for (const p of model.stitches[id].parents) {
          sx += pos[p * 3];
          cnt++;
        }
      }
      const cx = cnt ? sx / cnt : 0;
      const firstP = model.stitches[ids[0]]?.parents[0];
      const lastP = model.stitches[ids[m - 1]]?.parents.at(-1);
      const dir = firstP !== undefined && lastP !== undefined ? Math.sign(pos[lastP * 3] - pos[firstP * 3]) || 1 : 1;
      const y = (roundY[baseRound] ?? 0) + h;
      ids.forEach((id, i) => set(id, cx + (i - (m - 1) / 2) * W * dir, y, hash(id) * 0.02));
      roundY.push(y);
      roundR.push(0);
      continue;
    }

    const R = Math.max((m * W) / (2 * Math.PI), 0.2);
    const prevR = roundR[baseRound] ?? 0;
    const dr = R - prevR;
    const dy = Math.sqrt(Math.max(h * h - dr * dr, 0.0625 * h * h));
    const y = (roundY[baseRound] ?? 0) + dy;
    let phase = 0;
    if (firstParent !== undefined) {
      const px = pos[firstParent * 3];
      const pz = pos[firstParent * 3 + 2];
      if (px * px + pz * pz > 1e-6) phase = Math.atan2(pz, px);
    }
    ids.forEach((id, i) => {
      const s = model.stitches[id];
      if (s.overflow && s.parents.length) {
        const p = s.parents[0];
        set(id, pos[p * 3] * 0.95, pos[p * 3 + 1] + h * 0.8, pos[p * 3 + 2] * 0.95);
        return;
      }
      const a = phase + (2 * Math.PI * i) / m;
      set(id, R * Math.cos(a), y, R * Math.sin(a));
    });
    roundY.push(y);
    roundR.push(R);
  }
  return pos;
}
