import type { Clock } from "../src/sim/sim-printer";
import { memoryStore } from "../src/logic/store";
import { createSim } from "../src/sim/sim-printer";
import type { PrinterId, SimPrinter } from "../src/logic/contract";

export class FakeClock implements Clock {
  t = 1_700_000_000_000;
  private timers = new Map<number, { fn: () => void; ms: number; next: number }>();
  private n = 0;
  now() { return this.t; }
  setInterval(fn: () => void, ms: number) { const id = ++this.n; this.timers.set(id, { fn, ms, next: this.t + ms }); return id; }
  clearInterval(h: unknown) { this.timers.delete(h as number); }
  get timerCount() { return this.timers.size; }
  /** Move real time forward, firing timers on the way. */
  advance(ms: number) {
    const end = this.t + ms;
    while (true) {
      const due = [...this.timers.values()].reduce<number>((m, x) => Math.min(m, x.next), Infinity);
      if (due > end) break;
      this.t = due;
      for (const x of [...this.timers.values()]) if (x.next <= this.t) { x.next += x.ms; x.fn(); }
    }
    this.t = end;
  }
  seconds(s: number) { this.advance(s * 1000); }
}

export function rig(id: PrinterId = "aden") {
  const clock = new FakeClock(), store = memoryStore();
  const sim: SimPrinter = createSim(id, { clock, store });
  clock.seconds(2); // past the first connecting second
  /** advance until the condition holds, in simulated time at the current scale */
  const until = (cond: () => boolean, maxSeconds = 3600) => { for (let i = 0; i < maxSeconds * 2 && !cond(); i++) clock.advance(500); if (!cond()) throw new Error("timed out: " + JSON.stringify({ ...sim.get(), job: undefined })); };
  return { clock, store, sim, until, s: () => sim.get() };
}
