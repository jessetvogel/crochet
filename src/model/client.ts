import type { Graph } from './graph';
import type { SolveRequest, SolveResponse } from './solver.worker';
import SolverWorker from './solver.worker?worker';

/**
 * Runs the solver for one piece in a Web Worker. A new request cancels the
 * one still running.
 */
export class SolveClient {
  private worker: Worker | null = null;
  private job = 0;
  private handlers: { onFrame: (pos: Float32Array) => void; onDone: (pos: Float32Array) => void } | null = null;

  solve(graph: Graph, opts: { stuffed: boolean; animate: boolean }, onFrame: (pos: Float32Array) => void, onDone: (pos: Float32Array) => void) {
    if (!this.worker) {
      this.worker = new SolverWorker();
      this.worker.onmessage = (e: MessageEvent<SolveResponse>) => {
        if (e.data.job !== this.job || !this.handlers) return;
        if (e.data.type === 'frame') this.handlers.onFrame(e.data.pos);
        else this.handlers.onDone(e.data.pos);
      };
    }
    this.job++;
    this.handlers = { onFrame, onDone };
    const req: SolveRequest = { job: this.job, graph, stuffed: opts.stuffed, animate: opts.animate };
    this.worker.postMessage(req);
  }

  cancel() {
    this.job++;
    this.worker?.postMessage({ cancel: true });
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.handlers = null;
  }
}
