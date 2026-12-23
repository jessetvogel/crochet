/**
 * Loop subdivision as precomputed sparse weights, so the smoothed surface can
 * be recomputed cheaply every time the solver sends new positions.
 */
export interface SubdivisionLevel {
  inCount: number;
  outCount: number;
  rowStart: Uint32Array;
  cols: Uint32Array;
  weights: Float32Array;
  triangles: Uint32Array;
  /** Midpoint vertex for an input edge. */
  edgeMid: Map<number, number>;
}

const key = (a: number, b: number, n: number) => (a < b ? a * n + b : b * n + a);

export function buildLevel(inCount: number, tris: Uint32Array): SubdivisionLevel {
  const edgeIndex = new Map<number, number>();
  const edgeA: number[] = [];
  const edgeB: number[] = [];
  const edgeOpp: number[][] = [];
  const edgeOf = (a: number, b: number, opp: number) => {
    const k = key(a, b, inCount);
    let e = edgeIndex.get(k);
    if (e === undefined) {
      e = edgeA.length;
      edgeIndex.set(k, e);
      edgeA.push(a);
      edgeB.push(b);
      edgeOpp.push([]);
    }
    edgeOpp[e].push(opp);
    return e;
  };

  const outTris = new Uint32Array(tris.length * 4);
  for (let t = 0, o = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    const ab = inCount + edgeOf(a, b, c);
    const bc = inCount + edgeOf(b, c, a);
    const ca = inCount + edgeOf(c, a, b);
    outTris.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], o);
    o += 12;
  }

  const E = edgeA.length;
  const neighbours: Set<number>[] = Array.from({ length: inCount }, () => new Set());
  const boundary: number[][] = Array.from({ length: inCount }, () => []);
  for (let e = 0; e < E; e++) {
    const a = edgeA[e], b = edgeB[e];
    neighbours[a].add(b);
    neighbours[b].add(a);
    if (edgeOpp[e].length !== 2) {
      boundary[a].push(b);
      boundary[b].push(a);
    }
  }

  const rowStart = new Uint32Array(inCount + E + 1);
  const cols: number[] = [];
  const weights: number[] = [];
  for (let v = 0; v < inCount; v++) {
    rowStart[v] = cols.length;
    const nb = neighbours[v];
    if (nb.size === 0) {
      cols.push(v);
      weights.push(1);
    } else if (boundary[v].length === 0) {
      const n = nb.size;
      const beta = n === 3 ? 3 / 16 : 3 / (8 * n);
      cols.push(v);
      weights.push(1 - n * beta);
      for (const u of nb) {
        cols.push(u);
        weights.push(beta);
      }
    } else if (boundary[v].length === 2) {
      cols.push(v, boundary[v][0], boundary[v][1]);
      weights.push(0.75, 0.125, 0.125);
    } else {
      cols.push(v);
      weights.push(1);
    }
  }
  const edgeMid = new Map<number, number>();
  for (let e = 0; e < E; e++) {
    rowStart[inCount + e] = cols.length;
    const a = edgeA[e], b = edgeB[e];
    edgeMid.set(key(a, b, inCount), inCount + e);
    const opp = edgeOpp[e];
    if (opp.length === 2) {
      cols.push(a, b, opp[0], opp[1]);
      weights.push(0.375, 0.375, 0.125, 0.125);
    } else {
      cols.push(a, b);
      weights.push(0.5, 0.5);
    }
  }
  rowStart[inCount + E] = cols.length;
  return {
    inCount,
    outCount: inCount + E,
    rowStart,
    cols: Uint32Array.from(cols),
    weights: Float32Array.from(weights),
    triangles: outTris,
    edgeMid,
  };
}

export function applyLevel(level: SubdivisionLevel, input: Float32Array, stride: number, out?: Float32Array): Float32Array {
  const res = out ?? new Float32Array(level.outCount * stride);
  const { rowStart, cols, weights } = level;
  for (let v = 0; v < level.outCount; v++) {
    for (let c = 0; c < stride; c++) res[v * stride + c] = 0;
    for (let k = rowStart[v]; k < rowStart[v + 1]; k++) {
      const w = weights[k];
      const src = cols[k] * stride;
      for (let c = 0; c < stride; c++) res[v * stride + c] += w * input[src + c];
    }
  }
  return res;
}

/** Splits each edge of a polyline at its midpoint vertex in the next level. */
export function refinePath(level: SubdivisionLevel, path: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    out.push(path[i]);
    const m = level.edgeMid.get(key(path[i], path[i + 1], level.inCount));
    if (m !== undefined) out.push(m);
  }
  out.push(path[path.length - 1]);
  return out;
}
