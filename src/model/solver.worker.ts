/// <reference lib="webworker" />
import type { Graph } from './graph';
import { Solver } from './solver';

export interface SolveRequest {
  job: number;
  graph: Graph;
  stuffed: boolean;
  animate: boolean;
}

export type SolveResponse =
  | { job: number; type: 'frame'; pos: Float32Array }
  | { job: number; type: 'done'; pos: Float32Array; steps: number };

let current = 0;

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

self.onmessage = async (e: MessageEvent<SolveRequest | { cancel: true }>) => {
  if ('cancel' in e.data) {
    current++;
    return;
  }
  const { job, graph, stuffed, animate } = e.data;
  current = job;
  const solver = new Solver(graph, { stuffed });

  if (animate) {
    (self as unknown as Worker).postMessage({ job, type: 'frame', pos: solver.pos.slice() } satisfies SolveResponse);
    await tick(250);
  }
  for (;;) {
    if (current !== job) return;
    const done = solver.run(animate ? 2 : 60);
    if (done) break;
    if (animate) {
      (self as unknown as Worker).postMessage({ job, type: 'frame', pos: solver.pos.slice() } satisfies SolveResponse);
      await tick(16);
    } else {
      // Let newer requests in.
      await tick(0);
    }
  }
  if (current !== job) return;
  const pos = solver.pos.slice();
  (self as unknown as Worker).postMessage({ job, type: 'done', pos, steps: solver.stepCount } satisfies SolveResponse, [pos.buffer]);
};
