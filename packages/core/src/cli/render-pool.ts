/**
 * Renders in worker threads, each render under a time limit. A render is one
 * synchronous call, so nothing on its own thread can interrupt it: a source
 * that takes minutes would block every other request. Here only its worker is
 * busy, and that worker is stopped and replaced when the time is up.
 */
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { Result } from '../index.ts';
import type { Stats } from './report.ts';

/** what a response needs from a render: plain data, so it can cross threads */
export interface Rendered {
  svg: string;
  format: Result['format'];
  diagnostics: Result['diagnostics'];
  stats: Stats;
  title?: string;
  background: string;
}

export interface RenderRequest {
  source: string;
  theme?: string;
}

export type RenderReply =
  | { kind: 'ready' }
  | { kind: 'rendered'; rendered: Rendered }
  | { kind: 'failed'; message: string };

/** where a worker finds the plugins to load: the project folder and the `--plugin` names */
export interface PoolPlugins {
  cwd: string;
  plugins: string[];
}

export interface PoolOptions extends Partial<PoolPlugins> {
  /** how long one render may take, in milliseconds; 0 for no limit */
  timeout?: number;
  /** how many renders run at once */
  size?: number;
  /** how many renders may wait for a free worker */
  maxWaiting?: number;
}

/** the default for `timeout`; a dense graph near the size limit takes about 5 seconds */
export const RENDER_TIMEOUT = 10_000;

interface Job {
  request: RenderRequest;
  resolve: (rendered: Rendered) => void;
  reject: (error: Error) => void;
}

interface Slot {
  worker: Worker;
  ready: boolean;
  job?: Job;
  timer?: NodeJS.Timeout;
}

/** an error that knows its HTTP status */
export const failure = (status: number, message: string): Error & { status: number } =>
  Object.assign(new Error(message), { status });
const stopping = () => failure(503, 'the server is stopping');

// this file runs as source in the tests and from `dist` when published
const WORKER = new URL(import.meta.url.endsWith('.ts') ? './render-worker.ts' : './render-worker.js', import.meta.url);

export class RenderPool {
  private readonly slots = new Set<Slot>();
  private readonly waiting: Job[] = [];
  private readonly plugins: PoolPlugins;
  private readonly timeout: number;
  private readonly size: number;
  private readonly maxWaiting: number;
  private closed = false;

  constructor(options: PoolOptions = {}) {
    this.plugins = { cwd: options.cwd ?? process.cwd(), plugins: options.plugins ?? [] };
    this.timeout = options.timeout ?? RENDER_TIMEOUT;
    this.size = options.size ?? Math.max(2, Math.min(4, availableParallelism() - 1));
    this.maxWaiting = options.maxWaiting ?? 100;
  }

  /** `gone` aborts when nobody waits for the result any more: a render that has not started is dropped */
  render(request: RenderRequest, gone?: AbortSignal): Promise<Rendered> {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        return reject(stopping());
      }
      if (this.waiting.length >= this.maxWaiting) {
        return reject(failure(503, 'too many renders are waiting, try again later'));
      }
      const job: Job = { request, resolve, reject };
      this.waiting.push(job);
      gone?.addEventListener('abort', () => {
        const position = this.waiting.indexOf(job);
        if (position >= 0) {
          this.waiting.splice(position, 1);
          reject(failure(503, 'the client is gone'));
        }
      });
      this.dispatch();
    });
  }

  close(): void {
    this.closed = true;
    this.rejectWaiting(stopping());
    for (const slot of this.slots) {
      this.stop(slot, stopping());
    }
  }

  /** hands waiting jobs to free workers, and starts workers while there are more jobs than those */
  private dispatch(): void {
    for (const slot of this.slots) {
      if (slot.ready && !slot.job && this.waiting.length) {
        this.assign(slot, this.waiting.shift()!);
      }
    }
    let starting = [...this.slots].filter((slot) => !slot.ready).length;
    while (starting < this.waiting.length && this.slots.size < this.size) {
      this.start();
      starting++;
    }
  }

  private assign(slot: Slot, job: Job): void {
    slot.job = job;
    slot.worker.ref();
    if (this.timeout) {
      slot.timer = setTimeout(() => {
        this.stop(slot, failure(504, `the render took longer than ${this.timeout / 1000} seconds`));
        this.dispatch();
      }, this.timeout);
    }
    slot.worker.postMessage(job.request);
  }

  private start(): void {
    const worker = new Worker(WORKER, { workerData: this.plugins });
    const slot: Slot = { worker, ready: false };
    this.slots.add(slot);
    worker.on('message', (message: RenderReply) => {
      // a reply that was on its way when the time ran out
      if (!this.slots.has(slot)) {
        return;
      }
      if (message.kind === 'ready') {
        slot.ready = true;
      } else {
        const { job } = slot;
        clearTimeout(slot.timer);
        slot.job = undefined;
        if (message.kind === 'rendered') {
          job?.resolve(message.rendered);
        } else {
          job?.reject(failure(400, message.message));
        }
      }
      // an idle worker does not keep the process running
      worker.unref();
      this.dispatch();
    });
    worker.on('error', (error: Error) => this.lost(slot, error));
    worker.on('exit', () => this.lost(slot, new Error('it exited')));
  }

  /** a worker that ended by itself: out of memory, or a plugin that fails to load or exits */
  private lost(slot: Slot, error: Error): void {
    if (!this.slots.has(slot)) {
      return;
    }
    this.stop(slot, failure(500, `the render crashed: ${error.message}`));
    if (slot.ready) {
      this.dispatch();
    } else if (!this.slots.size) {
      // one that never got ready would fail again, forever: do not start the next
      this.rejectWaiting(failure(500, `cannot start a render worker: ${error.message}`));
    }
  }

  private stop(slot: Slot, error: Error): void {
    this.slots.delete(slot);
    clearTimeout(slot.timer);
    slot.job?.reject(error);
    void slot.worker.terminate();
  }

  private rejectWaiting(error: Error): void {
    for (const job of this.waiting.splice(0)) {
      job.reject(error);
    }
  }
}
