import type { Graph } from './graph';

export interface SolverOptions {
  stuffed: boolean;
}

export const SOLVER_DEFAULTS = {
  iterations: 8,
  damping: 0.9,
  /** Outward push per unit area when stuffed. */
  pressure: 0.13,
  maxSteps: 1000,
  minSteps: 40,
  tolerance: 5e-4,
};

/**
 * Position-based dynamics relaxation of the stitch graph. Springs keep
 * stitches at their natural width/height; stuffing adds outward pressure.
 */
export class Solver {
  readonly pos: Float32Array;
  private prev: Float32Array;
  private force: Float32Array;
  private steps = 0;
  private calm = 0;
  private pressure: number;
  private sign = 1;
  done = false;

  constructor(
    private g: Graph,
    opts: SolverOptions,
    private params = SOLVER_DEFAULTS,
  ) {
    this.pos = Float32Array.from(g.initial);
    this.prev = Float32Array.from(g.initial);
    this.force = new Float32Array(g.initial.length);
    this.pressure = opts.stuffed && g.type === 'rounds' && g.triangles.length > 0 ? params.pressure : 0;
  }

  get stepCount(): number {
    return this.steps;
  }

  /** Runs up to `n` steps. Returns true once the model has settled. */
  run(n: number): boolean {
    for (let i = 0; i < n && !this.done; i++) this.step();
    return this.done;
  }

  step(): number {
    const { pos, prev, force, g } = this;
    const N = g.count;
    const damping = this.params.damping;

    if (this.pressure > 0) this.computePressure();

    for (let i = 0; i < N * 3; i++) {
      const p = pos[i];
      pos[i] += (p - prev[i]) * damping + force[i];
      prev[i] = p;
    }

    const A = g.springA;
    const B = g.springB;
    const R = g.springRest;
    const K = g.springK;
    const S = A.length;
    for (let it = 0; it < this.params.iterations; it++) {
      for (let s = 0; s < S; s++) {
        const a = A[s] * 3;
        const b = B[s] * 3;
        const dx = pos[b] - pos[a];
        const dy = pos[b + 1] - pos[a + 1];
        const dz = pos[b + 2] - pos[a + 2];
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len < 1e-9) continue;
        const c = ((len - R[s]) / len) * 0.5 * K[s];
        pos[a] += dx * c;
        pos[a + 1] += dy * c;
        pos[a + 2] += dz * c;
        pos[b] -= dx * c;
        pos[b + 1] -= dy * c;
        pos[b + 2] -= dz * c;
      }
    }

    this.removeRigidMotion();

    let maxMove = 0;
    for (let i = 0; i < N * 3; i++) {
      const d = Math.abs(pos[i] - prev[i]);
      if (d > maxMove) maxMove = d;
    }
    this.steps++;
    this.calm = maxMove < this.params.tolerance ? this.calm + 1 : 0;
    if ((this.steps >= this.params.minSteps && this.calm >= 10) || this.steps >= this.params.maxSteps) this.done = true;
    return maxMove;
  }

  /**
   * Pressure on an open or irregular mesh can make the whole piece drift or
   * spin. Remove the mean velocity and the rigid rotation.
   */
  private removeRigidMotion() {
    const { pos, prev, g } = this;
    const N = g.count;
    let cx = 0, cy = 0, cz = 0, vx = 0, vy = 0, vz = 0;
    for (let i = 0; i < N; i++) {
      const k = i * 3;
      cx += prev[k];
      cy += prev[k + 1];
      cz += prev[k + 2];
      vx += pos[k] - prev[k];
      vy += pos[k + 1] - prev[k + 1];
      vz += pos[k + 2] - prev[k + 2];
    }
    cx /= N; cy /= N; cz /= N; vx /= N; vy /= N; vz /= N;
    let lx = 0, ly = 0, lz = 0;
    let ixx = 0, iyy = 0, izz = 0, ixy = 0, ixz = 0, iyz = 0;
    for (let i = 0; i < N; i++) {
      const k = i * 3;
      const rx = prev[k] - cx, ry = prev[k + 1] - cy, rz = prev[k + 2] - cz;
      const ux = pos[k] - prev[k] - vx, uy = pos[k + 1] - prev[k + 1] - vy, uz = pos[k + 2] - prev[k + 2] - vz;
      lx += ry * uz - rz * uy;
      ly += rz * ux - rx * uz;
      lz += rx * uy - ry * ux;
      ixx += ry * ry + rz * rz;
      iyy += rx * rx + rz * rz;
      izz += rx * rx + ry * ry;
      ixy -= rx * ry;
      ixz -= rx * rz;
      iyz -= ry * rz;
    }
    // ω = I⁻¹ L
    const c00 = iyy * izz - iyz * iyz;
    const c01 = ixz * iyz - ixy * izz;
    const c02 = ixy * iyz - ixz * iyy;
    const det = ixx * c00 + ixy * c01 + ixz * c02;
    if (Math.abs(det) < 1e-9) return;
    const c11 = ixx * izz - ixz * ixz;
    const c12 = ixy * ixz - ixx * iyz;
    const c22 = ixx * iyy - ixy * ixy;
    const wx = (c00 * lx + c01 * ly + c02 * lz) / det;
    const wy = (c01 * lx + c11 * ly + c12 * lz) / det;
    const wz = (c02 * lx + c12 * ly + c22 * lz) / det;
    for (let i = 0; i < N; i++) {
      const k = i * 3;
      const rx = prev[k] - cx, ry = prev[k + 1] - cy, rz = prev[k + 2] - cz;
      pos[k] -= vx + (wy * rz - wz * ry);
      pos[k + 1] -= vy + (wz * rx - wx * rz);
      pos[k + 2] -= vz + (wx * ry - wy * rx);
    }
  }

  /** Area-weighted vertex normals, scaled by the pressure, as a per-step push. */
  private computePressure() {
    const { pos, force, g } = this;
    force.fill(0);
    const T = g.triangles;
    let vol = 0;
    for (let t = 0; t < T.length; t += 3) {
      const a = T[t] * 3;
      const b = T[t + 1] * 3;
      const c = T[t + 2] * 3;
      const ux = pos[b] - pos[a];
      const uy = pos[b + 1] - pos[a + 1];
      const uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a];
      const vy = pos[c + 1] - pos[a + 1];
      const vz = pos[c + 2] - pos[a + 2];
      // Cross product = 2 × area × normal
      const nx = (uy * vz - uz * vy) / 6;
      const ny = (uz * vx - ux * vz) / 6;
      const nz = (ux * vy - uy * vx) / 6;
      vol += pos[a] * nx * 2 + pos[a + 1] * ny * 2 + pos[a + 2] * nz * 2;
      for (const v of [a, b, c]) {
        force[v] += nx;
        force[v + 1] += ny;
        force[v + 2] += nz;
      }
    }
    // Triangles face outwards when the volume is positive.
    this.sign = vol >= 0 ? 1 : -1;
    const p = this.pressure * this.sign;
    // Remove the net push (open pieces would otherwise drift away).
    let mx = 0;
    let my = 0;
    let mz = 0;
    const N = g.count;
    for (let i = 0; i < N; i++) {
      mx += force[i * 3];
      my += force[i * 3 + 1];
      mz += force[i * 3 + 2];
    }
    mx /= N;
    my /= N;
    mz /= N;
    for (let i = 0; i < N; i++) {
      force[i * 3] = (force[i * 3] - mx) * p;
      force[i * 3 + 1] = (force[i * 3 + 1] - my) * p;
      force[i * 3 + 2] = (force[i * 3 + 2] - mz) * p;
    }
  }
}

/** Convenience: solve to completion. */
export function solve(g: Graph, opts: SolverOptions): Float32Array {
  const s = new Solver(g, opts);
  while (!s.run(50));
  return s.pos;
}
