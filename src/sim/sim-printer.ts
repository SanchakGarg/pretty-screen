import { SPEED_PERCENT } from "../logic/contract";
import type { ConsoleLine, FilamentRun, FilamentStep, Heat, Job, Phase, PrintFile, PrintObject, PrinterId, PrinterState, SimPrinter, SpeedMode, Spool, Stage } from "../logic/contract";
import { COLOURS, FILAMENTS, kindOf, loadTemp } from "../logic/filaments";
import { browserStore, type Store } from "../logic/store";
import { NOVEMBER_MACROS } from "./macros";
import { makeFiles, mulberry32, objectsFor } from "./files";

export interface Clock { now(): number; setInterval(fn: () => void, ms: number): unknown; clearInterval(h: unknown): void }
export const realClock: Clock = { now: () => Date.now(), setInterval: (f, ms) => setInterval(f, ms), clearInterval: (h) => clearInterval(h as number) };
export interface SimOptions { clock?: Clock; store?: Store }

const LIM = { x: 350, y: 350, z: 310, nozzle: 270, bed: 120 };
const AMBIENT = 22, TICK = 100, MIN_LOAD = 190, DEFAULT_LOAD = 240, HOME = { x: 175, y: 175, z: 10 };
const REAR = 340, FRONT = 30, LIFT = 10;
const BUCKET = { x: 110, y: 350, z: 25 };

const CFG = {
  aden: { name: "Aden", code: "M-M0XP", ip: "192.168.30.126", klipper: "v0.13.0", bars: 3, bucket: false, files: 307, spool: null },
  november: { name: "November", code: "M-BK2A", ip: "192.168.30.117", klipper: "v0.14.0", bars: 4, bucket: true, files: 7,
    spool: { brand: "eSUN", type: "PLA+", colourName: COLOURS["PLA+"][0]!.name, colour: COLOURS["PLA+"][0]!.hex, nozzle: kindOf("PLA+").nozzle } as Spool | null },
} as const;

type Wait = number | (() => boolean);
type Act = Generator<Wait, void, void>;
interface Obj { name: string; outline: [number, number][]; skipped: boolean }
interface JobModel { file: PrintFile; progress: number; elapsed: number; objs: Obj[] }

/** Reuse every part of `next` that equals the same part of `prev`, so the UI can compare by identity. */
function stable<T>(prev: unknown, next: T): T {
  if (prev === next || typeof next !== "object" || next === null || typeof prev !== "object" || prev === null) return next;
  if (Array.isArray(next)) {
    if (!Array.isArray(prev)) return next;
    const out = next.map((v, i) => stable(prev[i], v));
    return (out.length === prev.length && out.every((v, i) => v === prev[i]) ? prev : out) as T;
  }
  const p = prev as Record<string, unknown>, n = next as Record<string, unknown>, out: Record<string, unknown> = {};
  let same = Object.keys(n).length === Object.keys(p).length;
  for (const k of Object.keys(n)) { out[k] = stable(p[k], n[k]); if (out[k] !== p[k]) same = false; }
  return (same ? prev : out) as T;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const validSpool = (v: unknown): v is Spool => {
  const s = v as Spool;
  return !!s && typeof s === "object" && FILAMENTS.some((k) => k.type === s.type) && typeof s.brand === "string" && typeof s.colourName === "string" && typeof s.colour === "string" && typeof s.nozzle === "number";
};

export function createSim(id: PrinterId, opts: SimOptions = {}): SimPrinter {
  const cfg = CFG[id];
  const clock = opts.clock ?? realClock;
  const store = opts.store ?? browserStore();
  const spoolKey = `pretty-screen.spool.${id}`;
  const rand = mulberry32(id === "aden" ? 3 : 5);
  const files = makeFiles(id, cfg.files, clock.now());

  // ---- the model ----
  let phase: Phase, stage: Stage, error: string | null, homedXY: boolean, homedZ: boolean, moving: boolean;
  let pos = { ...HOME }, goal = { ...HOME };
  let nozzle: Heat, bed: Heat, fan: number, light: boolean, speed: SpeedMode, zOffset = 0;
  let jm: JobModel | null, lastFile: PrintFile | null, spool: Spool | null, filament: FilamentRun | null;
  let saved = { x: 0, y: 0, z: 0, nozzle: 0, bed: 0 };
  let act: Act | null, waitT: number, waitFn: (() => boolean) | null, lock: boolean;
  let linkLeft: number, booting: boolean, angle: number;
  let scale = 1;

  function readSpool(): Spool | null {
    const raw = store.get(spoolKey);
    if (raw === null) return cfg.spool;
    try { const v: unknown = JSON.parse(raw); return v === null ? null : validSpool(v) ? v : cfg.spool; } catch { return cfg.spool; }
  }
  function init(forgetSpool: boolean) {
    if (forgetSpool) store.remove(spoolKey);
    phase = "idle"; stage = null; error = null; homedXY = false; homedZ = false; moving = false;
    pos = { ...HOME }; goal = { ...HOME };
    nozzle = { now: AMBIENT, target: 0 }; bed = { now: AMBIENT, target: 0 }; fan = 0; light = false; speed = "standard"; zOffset = 0;
    jm = null; lastFile = files[0] ?? null; spool = readSpool(); filament = null;
    act = null; waitT = 0; waitFn = null; lock = false; linkLeft = 1; booting = false; angle = 0;
  }
  init(false);

  // ---- snapshot and notifying ----
  const homed = () => homedXY && homedZ;
  function current(): [Obj, number] | null {
    if (!jm) return null;
    const n = jm.objs.length;
    let i = Math.min(n - 1, Math.floor(jm.progress * n));
    for (let j = i; j < n; j++) if (!jm.objs[j]!.skipped) return [jm.objs[j]!, j];
    for (let j = i; j >= 0; j--) if (!jm.objs[j]!.skipped) return [jm.objs[j]!, j];
    return null;
  }
  const rate = () => SPEED_PERCENT[speed] / 100;
  function build(): PrinterState {
    let job: Job | null = null;
    if (jm) {
      const live = (phase === "printing" || phase === "paused") && !!current();
      const cur = live ? current()![0] : null;
      const f = jm.file, p = Math.min(1, jm.progress);
      const objects: PrintObject[] = jm.objs.map((o) => ({ name: o.name, outline: o.outline, skipped: o.skipped, current: o === cur }));
      job = {
        file: f, progress: Math.round(p * 1000) / 1000, layer: phase === "preparing" ? 0 : Math.min(f.layers, Math.floor(p * f.layers) + 1), layers: f.layers,
        elapsed: Math.round(jm.elapsed), remaining: phase === "preparing" ? null : Math.round((1 - p) * f.estimate / rate()), objects,
      };
      if (phase === "done") { job.layer = f.layers; job.remaining = 0; }
    }
    return {
      id, name: cfg.name, code: cfg.code, link: booting || linkLeft > 0 ? "connecting" : "online", phase, stage, error,
      nozzle: { now: r1(nozzle.now), target: nozzle.target }, bed: { now: r1(bed.now), target: bed.target }, fan, light, speed, zOffset,
      homed: homed(), position: homed() ? { x: r1(pos.x), y: r1(pos.y), z: r1(pos.z) } : null, limits: LIM, moving,
      job, lastFile, spool, filament, network: { ssid: "Makerspace", ip: cfg.ip, bars: cfg.bars },
      versions: { klipper: cfg.klipper, moonraker: "v0.9.3", screen: "0.1.0" },
    };
  }
  let snap = build(), sent = snap, lastSent = -1e9;
  const listeners = new Set<(s: PrinterState) => void>();
  let timer: unknown = null, disposed = false;
  function refresh() { snap = stable(snap, build()); }
  function flush() {
    const t = clock.now();
    if (snap !== sent && t - lastSent >= 250) { sent = snap; lastSent = t; listeners.forEach((l) => l(snap)); }
  }
  const touch = () => { refresh(); flush(); };

  // ---- physics ----
  function heat(h: Heat, dt: number, cap: number, k: number, tau: number) {
    const aim = h.target > 0 ? h.target : AMBIENT, err = aim - h.now;
    if (h.target > 0 && err > 0) h.now += Math.min(cap, k * err) * dt;
    else h.now += err * (1 - Math.exp(-dt / tau));
    if (h.target > 0 && Math.abs(h.target - h.now) < 1.5) h.now = h.target + (rand() - 0.5) * 0.6;
    if (h.target === 0 && h.now - AMBIENT < 0.05) h.now = AMBIENT;
  }
  function move(dt: number) {
    for (const [a, v] of [["x", 150], ["y", 150], ["z", 15]] as const) {
      const d = goal[a] - pos[a], m = v * dt;
      pos[a] = Math.abs(d) <= m ? goal[a] : pos[a] + Math.sign(d) * m;
    }
  }
  const arrived = () => Math.abs(pos.x - goal.x) < 0.05 && Math.abs(pos.y - goal.y) < 0.05 && Math.abs(pos.z - goal.z) < 0.05;
  const heated = () => nozzle.now >= nozzle.target - 2 && bed.now >= bed.target - 2;

  function runAct(dt: number) {
    let left = dt;
    while (act) {
      if (waitFn) { if (!waitFn()) return; waitFn = null; }
      else if (waitT > 0) { if (left <= waitT) { waitT -= left; return; } left -= waitT; waitT = 0; }
      const r = act.next();
      if (r.done) { act = null; return; }
      if (typeof r.value === "number") waitT = r.value; else waitFn = r.value;
    }
  }
  function startAct(g: Act) { act = g; waitT = 0; waitFn = null; runAct(0); }

  function printStep(dt: number) {
    const j = jm!, f = j.file;
    j.progress += (dt * rate()) / f.estimate; j.elapsed += dt;
    if (j.progress >= 1) {
      j.progress = 1; phase = "done"; stage = null; nozzle.target = 0; bed.target = 0; fan = 0;
      goal = { x: 175, y: REAR, z: Math.min(pos.z + LIFT, LIM.z - 2) };
      return;
    }
    angle += dt * 3;
    const c = current();
    const mid = c ? c[0].outline.reduce((a, [x, y]) => ({ x: a.x + x / c[0].outline.length, y: a.y + y / c[0].outline.length }), { x: 175, y: 175 }) : { x: 175, y: 175 };
    const layer = Math.floor(j.progress * f.layers) + 1;
    pos = { x: mid.x + Math.cos(angle) * 12, y: mid.y + Math.sin(angle) * 12, z: Math.min(LIM.z - 2, layer * 0.2) };
    goal = { ...pos };
  }

  function advance(dtSim: number) {
    for (let left = dtSim; left > 0; ) {
      const dt = Math.min(left, 0.5); left -= dt;
      heat(nozzle, dt, 3, 0.12, 70); heat(bed, dt, 0.45, 0.03, 400);
      move(dt); runAct(dt);
      if (phase === "printing" && !act) printStep(dt);
    }
  }
  function tick() {
    const t = clock.now();
    const real = Math.min(5, Math.max(0, (t - lastT) / 1000));
    lastT = t;
    linkLeft = Math.max(0, linkLeft - real);
    if (booting && linkLeft === 0) booting = false;
    if (phase !== "error") advance(real * scale);
    touch();
  }
  let lastT = clock.now();
  timer = clock.setInterval(tick, TICK);

  // ---- scripts: each yields seconds to wait, or a condition to wait for ----
  function* travel(x = pos.x, y = pos.y, z = pos.z): Act { goal = { x, y, z }; yield arrived; }
  function* doHome(parts: "xy" | "z" | "all", set: (s: Stage) => void): Act {
    set("Homing"); moving = true;
    if (parts !== "z") homedXY = false;
    if (parts !== "xy") homedZ = false;
    yield parts === "all" ? 12 : parts === "xy" ? 7 : 5;
    if (parts !== "z") { homedXY = true; pos.x = goal.x = HOME.x; pos.y = goal.y = HOME.y; }
    if (parts !== "xy") { homedZ = true; pos.z = goal.z = HOME.z; }
    moving = false; set(null);
  }
  function* levelGantry(): Act {
    for (const [x, y] of [[30, 30], [320, 30], [320, 320], [30, 320]] as const) { yield* travel(x, y, 12); yield 4.5; }
  }
  function* bedMesh(): Act {
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) { yield* travel(35 + (r % 2 ? 4 - c : c) * 70, 35 + r * 70, 5); yield 1.8; }
  }
  function* cleanNozzle(): Act {
    stage = "Cleaning nozzle";
    yield* travel(pos.x, pos.y, Math.max(pos.z, BUCKET.z));
    yield* travel(BUCKET.x, BUCKET.y, BUCKET.z);
    for (let i = 0; i < 6; i++) { yield* travel(BUCKET.x + 20, BUCKET.y, 5); yield* travel(BUCKET.x - 20, BUCKET.y, 5); }
    yield* travel(pos.x, pos.y, BUCKET.z);
  }
  function* wait(s: Stage, what: () => boolean): Act { stage = s; yield what; }

  function* prepare(f: PrintFile): Act {
    bed.target = f.bedTemp;
    yield* doHome("all", (s) => { stage = s; });
    stage = "Heating bed"; yield () => bed.now >= bed.target - 2;
    if (cfg.bucket) yield* cleanNozzle();
    nozzle.target = 150; yield* wait("Heating nozzle", heated);
    stage = "Levelling gantry"; yield* levelGantry();
    stage = "Bed mesh"; yield* bedMesh();
    if (cfg.bucket) yield* cleanNozzle();
    nozzle.target = f.nozzleTemp; yield* wait("Heating nozzle", heated);
    stage = "Purging"; yield* travel(60, FRONT, 5); yield 8;
    stage = null; phase = "printing"; angle = 0;
    fan = ["ABS", "PA"].includes(f.family?.toUpperCase().match(/^[A-Z]+/)?.[0] ?? "") ? 0 : 40;
  }

  function* pausing(): Act {
    lock = true; stage = "Pausing";
    saved = { x: pos.x, y: pos.y, z: pos.z, nozzle: nozzle.target, bed: bed.target };
    yield* travel(pos.x, pos.y, Math.min(LIM.z - 2, pos.z + LIFT));
    yield* travel(175, REAR, pos.z);
    stage = null; phase = "paused"; lock = false;
  }
  function* resuming(): Act {
    lock = true; stage = "Resuming";
    nozzle.target = saved.nozzle; bed.target = saved.bed;
    yield heated;
    yield* travel(saved.x, saved.y, pos.z);
    yield* travel(saved.x, saved.y, saved.z);
    stage = null; phase = "printing"; lock = false;
  }
  function* cancelling(): Act {
    lock = true; stage = "Cancelling";
    if (homed()) { yield* travel(pos.x, pos.y, Math.min(LIM.z - 2, pos.z + LIFT)); yield* travel(175, REAR, pos.z); }
    nozzle.target = 0; bed.target = 0; fan = 0;
    stage = null; phase = "cancelled"; lock = false;
  }

  function* filamentRun(kind: "load" | "unload", next: Spool | null, heatTo: number): Act {
    lock = true;
    const paused = phase === "paused", bucket = cfg.bucket && !paused;
    const steps: FilamentStep[] = [];
    if (!homed()) steps.push("home");
    steps.push("heat");
    if (kind === "load") steps.push("feed", "purge", ...(bucket ? (["wipe"] as const) : []));
    else steps.push(...(bucket ? (["purge", "wipe"] as const) : []), "pull");
    steps.push("done");
    const at = (step: FilamentStep) => { filament = { kind, spool: next, steps, step, heatTo }; };
    for (const s of steps) {
      at(s);
      if (s === "home") yield* doHome("all", () => {});
      else if (s === "heat") {
        const front = { x: 175, y: FRONT, z: Math.min(LIM.z - 2, Math.max(pos.z, 80)) };
        goal = bucket ? { ...BUCKET } : front;
        nozzle.target = heatTo;
        yield () => arrived() && nozzle.now >= heatTo - 2;
      }
      else if (s === "feed") yield 10;
      else if (s === "purge") yield kind === "load" ? (paused ? 25 : 100) / 3.5 : 30 / 3.5;
      else if (s === "wipe") { yield* travel(BUCKET.x + 20, BUCKET.y, 5); yield* travel(BUCKET.x - 20, BUCKET.y, 5); yield 3; }
      else if (s === "pull") yield 7;
      else {
        spool = next; store.set(spoolKey, JSON.stringify(next));
        if (!paused) nozzle.target = 0;
        yield 1.5;
      }
    }
    filament = null; lock = false;
  }

  // ---- what people can ask for ----
  function ok() {
    if (disposed) throw new Error("The pretend printer is switched off.");
    if (booting) throw new Error("The printer is restarting.");
    if (phase === "error") throw new Error("The printer has an error. Restart it first.");
  }
  const running = () => phase === "preparing" || phase === "printing" || phase === "paused";
  function idleMoves() {
    ok();
    if (running()) throw new Error("Not while a print is running.");
    if (act || filament) throw new Error("Wait for the printer to finish moving.");
  }
  function filamentOk() {
    ok();
    if (phase === "preparing" || phase === "printing") throw new Error("Pause the print first.");
    if (act || filament) throw new Error("Wait for the printer to finish moving.");
  }
  const checkTemp = (c: number, max: number, what: string) => {
    if (!Number.isFinite(c) || c < 0) throw new Error(`Pick a ${what} temperature of 0 °C or more.`);
    if (c > max) throw new Error(`The ${what} can't go above ${max} °C.`);
  };
  const done = <T,>(v?: T) => { touch(); return Promise.resolve(v as T); };
  const wrap = (f: () => void) => async () => { f(); await done(); };

  // ---- console, macros and the file view ----
  let lines: ConsoleLine[] = [], lineId = 0;
  const consoleL = new Set<() => void>();
  const say = (kind: ConsoleLine["kind"], text: string) => { lines = [...lines, { id: ++lineId, at: clock.now(), kind, text }].slice(-200); consoleL.forEach((l) => l()); };
  const hash = (n: number) => { let x = (n * 2654435761) >>> 0; x ^= x >>> 15; return x; };
  function fileLine(i: number, layers: number): string {
    const h = hash(i), layer = Math.floor(i / 40);
    if (i % 40 === 0) return `;LAYER_CHANGE`;
    if (i % 40 === 1) return `G1 Z${(0.2 + layer * 0.2).toFixed(2)} F1200`;
    if (i % 40 === 2) return `;TYPE:${layer < 3 ? "Bottom surface" : layer > layers - 4 ? "Top surface" : "Internal infill"}`;
    return `G1 X${(60 + (h % 2300) / 10).toFixed(3)} Y${(60 + ((h >>> 12) % 2300) / 10).toFixed(3)} E${(((h >>> 5) % 90) / 100).toFixed(5)}`;
  }
  const PREP = ["M140 S60", "M104 S0", "PRINT_START BED=60 EXTRUDER=220", "G92 E0", "M83", "G1 Z0.2 F600", "G1 X60 Y40 E4 F900"];

  const sim: SimPrinter = {
    get: () => snap,
    macros: () => Promise.resolve(id === "november" ? NOVEMBER_MACROS : NOVEMBER_MACROS.filter((m) => !/^(clean_nozzle|(UN)?LOAD_FILAMENT)$/.test(m.name))),
    console: () => lines,
    onConsole(l) { consoleL.add(l); return () => void consoleL.delete(l); },
    running() {
      if (!jm || !running()) return Promise.resolve(null);
      if (phase === "preparing") return Promise.resolve({ lines: PREP, now: Math.min(PREP.length - 1, 2) });
      const f = jm.file, total = Math.max(200, f.layers * 40), at = Math.min(total - 8, Math.floor(jm.progress * total) + 7);
      return Promise.resolve({ lines: Array.from({ length: 15 }, (_, k) => fileLine(at - 7 + k, f.layers)), now: 7 });
    },
    async send(line) {
      const text = typeof line === "string" ? line.trim() : "";
      if (!text) throw new Error("Type a command first.");
      if (/[\r\n]/.test(text)) throw new Error("Send one line at a time.");
      if (disposed) throw new Error("The pretend printer is switched off.");
      const [cmd = "", ...rest] = text.split(/\s+/), word = cmd.toUpperCase();
      const arg = (k: string) => { const m = rest.find((x) => x.toUpperCase().startsWith(k)); return m ? Number(m.slice(k.length).replace(/^=/, "")) : NaN; };
      if (booting || (phase === "error" && !/^(FIRMWARE_RESTART|RESTART|M112)$/.test(word))) throw new Error("The printer is not ready.");
      say("sent", text);
      const fail = (e: unknown) => { say("error", (e as Error).message); throw e; };
      try {
        switch (word) {
          case "G28": { const a = rest.map((x) => x.toUpperCase()).join(""); await sim.home(a === "Z" ? "z" : a === "XY" ? "xy" : undefined); break; }
          case "G32": await sim.level(); break;
          case "M104": await sim.setNozzle(arg("S")); break;
          case "M140": await sim.setBed(arg("S")); break;
          case "M106": await sim.setFan(Math.round((arg("S") * 100) / 255)); break;
          case "M107": await sim.setFan(0); break;
          case "M220": { const p = arg("S"); await sim.setSpeed((Object.keys(SPEED_PERCENT) as SpeedMode[]).reduce((a, b) => (Math.abs(SPEED_PERCENT[b] - p) < Math.abs(SPEED_PERCENT[a] - p) ? b : a))); break; }
          case "M117": break;
          case "PAUSE": await sim.pause(); break;
          case "RESUME": await sim.resume(); break;
          case "CANCEL_PRINT": await sim.stop(); break;
          case "FIRMWARE_RESTART": case "RESTART": await sim.restart(); break;
          case "M112": sim.fail("Emergency stop: the firmware is shut down. Restart it to carry on."); break;
          default:
            if (NOVEMBER_MACROS.some((m) => m.name.toLowerCase() === word.toLowerCase())) say("reply", `// ${cmd} ran`);
            else say("reply", `// Unknown command:"${cmd}"`);
        }
      } catch (e) { fail(e); }
    },
    subscribe(l) { listeners.add(l); return () => void listeners.delete(l); },
    files: () => Promise.resolve(files),

    async print(path) {
      ok();
      if (running()) throw new Error("A print is already running.");
      if (filament) throw new Error("Wait for the filament change to finish.");
      if (act) throw new Error("Wait for the printer to finish moving.");
      const f = files.find((x) => x.path === path);
      if (!f) throw new Error("That file is not on this printer.");
      if (f.nozzleTemp > LIM.nozzle) throw new Error(`This file needs ${f.nozzleTemp} °C. The nozzle stops at ${LIM.nozzle} °C.`);
      if (f.bedTemp > LIM.bed) throw new Error(`This file needs a ${f.bedTemp} °C bed. The bed stops at ${LIM.bed} °C.`);
      if (!spool) throw new Error("Set the filament first.");
      jm = { file: f, progress: 0, elapsed: 0, objs: objectsFor(f).map((o) => ({ name: o.name, outline: o.outline, skipped: false })) };
      lastFile = f; phase = "preparing"; error = null;
      startAct(prepare(f));
      await done();
    },
    async pause() {
      ok();
      if (phase === "preparing") throw new Error("Wait for the print to start.");
      if (phase !== "printing" || act) throw new Error(phase === "paused" ? "The print is already paused." : "There is no print to pause.");
      startAct(pausing()); await done();
    },
    async resume() {
      ok();
      if (phase !== "paused") throw new Error("The print is not paused.");
      if (act || filament) throw new Error("Wait for the printer to finish moving.");
      startAct(resuming()); await done();
    },
    async stop() {
      ok();
      if (!running()) throw new Error("There is no print to stop.");
      if (filament) throw new Error("Wait for the filament change to finish.");
      if (lock) throw new Error("Wait for the printer to finish moving.");
      startAct(cancelling()); await done();
    },
    clear: wrap(() => {
      ok();
      if (phase === "done" || phase === "cancelled") { phase = "idle"; jm = null; stage = null; }
    }),
    async skipObject(name) {
      ok();
      if (!jm || !running()) throw new Error("There is no print to skip an object in.");
      const o = jm.objs.find((x) => x.name === name);
      if (!o) throw new Error("That object is not in this print.");
      if (o.skipped) throw new Error("That object is already skipped.");
      if (jm.objs.filter((x) => !x.skipped).length < 2) throw new Error("That is the last object. Stop the print instead.");
      o.skipped = true; await done();
    },

    async home(axes) {
      idleMoves();
      if (axes === "z" && !homedXY) throw new Error("Home X and Y first.");
      startAct(doHome(axes ?? "all", (s) => { stage = s; })); await done();
    },
    async jog(axis, mm) {
      idleMoves();
      if (!homed()) throw new Error("Home the printer first.");
      if (!Number.isFinite(mm)) throw new Error("That is not a distance.");
      const to = Math.min(LIM[axis], Math.max(0, goal[axis] + mm));
      if (to === goal[axis]) throw new Error(`The ${axis.toUpperCase()} axis is at its limit.`);
      moving = true;
      startAct((function* (): Act { goal = { ...goal, [axis]: to }; yield arrived; moving = false; })());
      await done();
    },
    async level() {
      idleMoves();
      startAct((function* (): Act {
        if (!homed()) yield* doHome("all", (s) => { stage = s; });
        moving = true; stage = "Levelling gantry";
        yield* levelGantry();
        yield* travel(HOME.x, HOME.y, HOME.z);
        moving = false; stage = null;
      })());
      await done();
    },

    async setNozzle(c) {
      ok();
      if (filament) throw new Error("Wait for the filament change to finish.");
      checkTemp(c, LIM.nozzle, "nozzle");
      nozzle.target = Math.round(c); await done();
    },
    async setBed(c) { ok(); checkTemp(c, LIM.bed, "bed"); bed.target = Math.round(c); await done(); },
    async setFan(p) { ok(); fan = Math.min(100, Math.max(0, Math.round(p))); await done(); },
    async setLight(on) { ok(); light = on; await done(); },
    async setSpeed(m) { ok(); speed = m; await done(); },
    async nudgeZ(mm) { ok(); zOffset = mm === null ? 0 : Math.round((zOffset + mm) * 1000) / 1000; await done(); },

    async load(next) {
      filamentOk();
      const t = loadTemp(spool, next);
      if (t < MIN_LOAD) throw new Error(`Loading needs at least ${MIN_LOAD} °C.`);
      if (t > LIM.nozzle) throw new Error(`The nozzle can't go above ${LIM.nozzle} °C.`);
      startAct(filamentRun("load", next, t)); await done();
    },
    async unload() {
      filamentOk();
      const t = spool?.nozzle ?? DEFAULT_LOAD;
      if (t < MIN_LOAD) throw new Error(`Unloading needs at least ${MIN_LOAD} °C.`);
      if (t > LIM.nozzle) throw new Error(`The nozzle can't go above ${LIM.nozzle} °C.`);
      startAct(filamentRun("unload", null, t)); await done();
    },
    async saveSpool(s) {
      ok();
      if (filament) throw new Error("Wait for the filament change to finish.");
      if (s && !validSpool(s)) throw new Error("Those filament details are not valid.");
      spool = s; store.set(spoolKey, JSON.stringify(s)); await done();
    },
    async restart() {
      if (disposed) throw new Error("The pretend printer is switched off.");
      const keep = spool;
      init(false); spool = keep; booting = true; linkLeft = 3;
      await done();
    },

    setTimeScale(x) { scale = Math.min(5000, Math.max(0.01, Number.isFinite(x) ? x : 1)); },
    fail(message) {
      act = null; waitFn = null; waitT = 0; lock = false; filament = null; moving = false; stage = null;
      phase = "error"; error = message; nozzle.target = 0; bed.target = 0; fan = 0; touch();
    },
    finishSoon() {
      if (!jm) return;
      if (phase === "preparing") {
        act = null; waitFn = null; waitT = 0; lock = false; stage = null; phase = "printing";
        homedXY = homedZ = true; nozzle.target = nozzle.now = jm.file.nozzleTemp; bed.target = bed.now = jm.file.bedTemp;
      }
      if (phase === "printing" || phase === "paused") jm.progress = Math.max(jm.progress, 1 - Math.min(0.5, 8 / jm.file.estimate));
      touch();
    },
    reset() { init(true); touch(); },
    dispose() {
      disposed = true; listeners.clear();
      if (timer !== null) clock.clearInterval(timer);
      timer = null;
    },
  };
  return sim;
}
