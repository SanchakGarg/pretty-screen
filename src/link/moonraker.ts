import { SPEED_PERCENT } from "../logic/contract";
import type { ConsoleLine, FilamentRun, FilamentStep, Heat, Job, Macro, Phase, PrintFile, PrintObject, Printer, PrinterState, SpeedMode, Spool, Stage } from "../logic/contract";
import { FILAMENTS, loadTemp } from "../logic/filaments";

type J = any;
export interface MoonrakerOptions { socket?: (url: string) => WebSocketLike }
export interface WebSocketLike {
  readyState: number; send(data: string): void; close(): void;
  onopen: ((e: any) => void) | null; onmessage: ((e: { data: any }) => void) | null; onclose: ((e: any) => void) | null; onerror: ((e: any) => void) | null;
}

const DEFAULT_LIMITS = { x: 350, y: 350, z: 310, nozzle: 270, bed: 120 };
const SCREEN_VERSION = "0.1.0";
const ACCEPT_MS = 600, PING_MS = 10_000, PING_WAIT_MS = 8_000, RPC_MS = 15_000, MIN_GAP = 250;
const JOG_XY = 150, JOG_Z = 15, MIN_LOAD = 190, DEFAULT_LOAD = 240;
const WATCH = ["webhooks", "print_stats", "display_status", "toolhead", "virtual_sdcard", "pause_resume", "gcode_move", "exclude_object", "extruder", "heater_bed", "fan", "idle_timeout"];
const ORDER: FilamentStep[] = ["home", "heat", "feed", "purge", "wipe", "pull", "done"];

class LinkError extends Error {}
const r1 = (v: number) => Math.round(v * 10) / 10;
const n = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const obj = (v: unknown): J => (v && typeof v === "object" ? v : {});
/** The only way a number reaches a G-code line. */
function g(v: number): string {
  if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 100000) throw new Error("That is not a valid number.");
  return String(Number(v.toFixed(3)));
}
const say = (e: unknown) => String((e as Error)?.message ?? e).replace(/^(Error: |!! )+/, "").split("\n")[0]!.trim().slice(0, 160) || "The printer refused that.";
const safeName = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_.\-]{1,100}$/.test(s);

/** Reuse every part of `next` that equals the same part of `prev`, so the UI can compare by identity. */
function stable<T>(prev: unknown, next: T): T {
  if (prev === next || typeof next !== "object" || next === null || typeof prev !== "object" || prev === null) return next;
  if (Array.isArray(next)) {
    if (!Array.isArray(prev)) return next;
    const out = next.map((v, i) => stable(prev[i], v));
    return (out.length === prev.length && out.every((v, i) => v === prev[i]) ? prev : out) as T;
  }
  const p = prev as Record<string, unknown>, q = next as Record<string, unknown>, out: Record<string, unknown> = {};
  let same = Object.keys(q).length === Object.keys(p).length;
  for (const k of Object.keys(q)) { out[k] = stable(p[k], q[k]); if (out[k] !== p[k]) same = false; }
  return (same ? prev : out) as T;
}

export function validSpool(v: unknown): Spool | null {
  const s = obj(v);
  const str = (x: unknown) => typeof x === "string" && x.length > 0 && x.length <= 60;
  if (!FILAMENTS.some((k) => k.type === s.type) || !str(s.brand) || !str(s.colourName) || typeof s.colour !== "string" || !/^#[0-9a-fA-F]{6}$/.test(s.colour)) return null;
  if (typeof s.nozzle !== "number" || !Number.isFinite(s.nozzle) || s.nozzle < 150 || s.nozzle > 400) return null;
  return { brand: s.brand, type: s.type, colourName: s.colourName, colour: s.colour, nozzle: Math.round(s.nozzle) };
}

interface Extra { startByte: number; endByte: number; layerH: number; firstH: number; height: number }
interface Meta { file: PrintFile; x: Extra }
interface Run { kind: "load" | "unload"; spool: Spool | null; heatTo: number; steps: FilamentStep[]; e0: number; peak: number | null; idx: number; paused: boolean; bucket: boolean; adopted: boolean }

export function createMoonraker(base: string, opts: MoonrakerOptions = {}): Printer & { dispose(): void } {
  base = base.replace(/\/+$/, "");
  const wsUrl = base.replace(/^http/i, "ws") + "/websocket";
  const makeSocket = opts.socket ?? ((u: string) => new WebSocket(u) as unknown as WebSocketLike);

  // ---- what we know ----
  let st: Record<string, J> = {};
  let link: PrinterState["link"] = "connecting";
  let objects = new Set<string>(), cfg: J = {}, hostname = "", klipperV = "", moonrakerV = "", ip = "", klippy = "startup", klippyMsg = "";
  let spool: Spool | null = null, lightOn = true, lastFile: PrintFile | null = null;
  let wifi = { ssid: "", bars: 4 };
  let run: Run | null = null, runWatch = false;
  let filesCache: PrintFile[] | null = null, filesStale = true, filesJob: Promise<PrintFile[]> | null = null;
  const metas = new Map<string, Meta>(), asked = new Set<string>();
  let prep = { on: false, ended: true, lastMsg: "", sawOther: false, lastFp: -1, lastChange: 0, durBase: 0, lastPs: "" };
  let mesh = false, macroCache: Macro[] | null = null;
  const pending = new Set<{ kind: string }>();
  let jogGoal: { x: number; y: number; z: number } | null = null, jogs = 0;
  const trouble = new Set<(m: string) => void>(), consoleL = new Set<() => void>();
  let lines: ConsoleLine[] = [], lineId = 0, lastTrouble = { m: "", t: 0 };

  // ---- transport ----
  let sock: WebSocketLike | null = null, gen = 0, nextId = 0, backoff = 1000, disposed = false, everOpen = false;
  let pingTimer: ReturnType<typeof setInterval> | null = null, retryTimer: ReturnType<typeof setTimeout> | null = null, poll: ReturnType<typeof setInterval> | null = null, shared: ReturnType<typeof setInterval> | null = null;
  const calls = new Map<number, { ok: (v: J) => void; bad: (e: Error) => void; timer: ReturnType<typeof setTimeout> | null }>();

  function rpc(method: string, params?: J, timeout: number | null = RPC_MS): Promise<J> {
    const ws = sock;
    if (!ws || ws.readyState !== 1) return Promise.reject(new LinkError("The printer is not connected."));
    return new Promise((ok, bad) => {
      const id = ++nextId;
      const timer = timeout === null ? null : setTimeout(() => { calls.delete(id); bad(new LinkError("The printer did not answer.")); }, timeout);
      calls.set(id, { ok, bad, timer });
      try { ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) })); } catch (e) { calls.delete(id); if (timer) clearTimeout(timer); bad(new LinkError("The printer is not connected.")); }
    });
  }
  const failAll = () => { for (const c of calls.values()) { if (c.timer) clearTimeout(c.timer); c.bad(new LinkError("Lost the connection to the printer.")); } calls.clear(); };

  function open() {
    if (disposed) return;
    const my = ++gen;
    let ws: WebSocketLike;
    try { ws = makeSocket(wsUrl); } catch { lost(my); return; }
    sock = ws;
    ws.onopen = () => {
      if (gen !== my) return;
      backoff = 1000; everOpen = true; startPing(my);
      void connect(my);
    };
    ws.onmessage = (e) => { if (gen === my) receive(e.data); };
    ws.onclose = () => lost(my);
    ws.onerror = () => { /* a close follows */ };
  }
  function lost(my: number) {
    if (gen !== my || disposed) return;
    gen++;
    const ws = sock; sock = null;
    if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch { /* already closed */ } }
    if (pingTimer) clearInterval(pingTimer); pingTimer = null;
    if (poll) clearInterval(poll); poll = null;
    if (shared) clearInterval(shared); shared = null;
    failAll();
    jogGoal = null; jogs = 0; pending.clear(); run = null; runWatch = false;
    link = "offline"; touch();
    retryTimer = setTimeout(open, backoff); backoff = Math.min(backoff * 2, 10_000);
  }
  function startPing(my: number) {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(() => { rpc("server.info", undefined, PING_WAIT_MS).catch(() => { if (gen === my) lost(my); }); }, PING_MS);
  }

  // ---- connecting and loading ----
  async function connect(my: number) {
    try {
      const info = await rpc("server.info");
      if (gen !== my) return;
      moonrakerV = String(info.moonraker_version ?? "").match(/^v?[\d.]+/)?.[0] ?? "";
      klippy = info.klippy_state ?? "startup";
      link = "online"; touch();
      rpc("machine.system_info").then((r) => { ip = pickIp(r?.system_info?.network); touch(); }, () => {});
      void readSpool().then((s) => { spool = s; touch(); }, () => {});
      if (klippy === "ready") await loadPrinter(my); else await waitKlippy(my);
      void files().catch(() => {});
    } catch (e) { if (gen === my) lost(my); }
  }
  function pickIp(net: J): string {
    for (const [k, v] of Object.entries(obj(net))) if (k !== "lo") for (const a of obj(v).ip_addresses ?? []) if (a.family === "ipv4" && !a.is_link_local && typeof a.address === "string") return a.address;
    return "";
  }
  async function waitKlippy(my: number) {
    try { const p = await rpc("printer.info"); hostname = p.hostname ?? hostname; klippyMsg = p.state_message ?? ""; st.webhooks = { state: p.state, state_message: klippyMsg }; } catch { st.webhooks = { state: klippy, state_message: "" }; }
    touch();
    if (poll) clearInterval(poll);
    poll = setInterval(() => {
      rpc("server.info").then((i) => { if (gen === my && i.klippy_state === "ready") { clearInterval(poll!); poll = null; void loadPrinter(my).catch(() => lost(my)); } }, () => {});
    }, 3000);
  }
  async function loadPrinter(my: number) {
    const p = await rpc("printer.info");
    if (gen !== my) return;
    hostname = p.hostname ?? hostname; klipperV = String(p.software_version ?? "").match(/^v?[\d.]+/)?.[0] ?? "";
    objects = new Set(((await rpc("printer.objects.list")).objects ?? []) as string[]);
    const want: Record<string, null | string[]> = { configfile: ["settings"] };
    if (objects.has("gcode_macro _PRETTY")) want["gcode_macro _PRETTY"] = null;
    const q = (await rpc("printer.objects.query", { objects: want })).status ?? {};
    cfg = obj(q.configfile?.settings); pretty = obj(q["gcode_macro _PRETTY"]);
    const sub: Record<string, null | string[]> = {};
    for (const k of WATCH) if (objects.has(k)) sub[k] = null;
    if (objects.has("motion_report")) sub.motion_report = ["live_position", "live_extruder_velocity"];
    if (objects.has("bed_mesh")) sub.bed_mesh = ["mesh_matrix"];
    const sr = await rpc("printer.objects.subscribe", { objects: sub });
    if (gen !== my) return;
    klippy = "ready"; macroCache = null; st = {}; prep.lastPs = ""; applyStatus(sr.status ?? {});
    void primeConsole(); void adopt();
    if (shared) clearInterval(shared);
    void readShared(my); shared = setInterval(() => void readShared(my), 3000);
  }
  let pretty: J = {};
  /** The light and the spool can be changed from elsewhere (the portal over MQTT, a print's own macros), and Moonraker does not announce either. */
  let touchedLight = 0, touchedSpool = 0, stripUrl: string | null | undefined;
  /** What the chamber strip's own controller says: Moonraker only remembers what it last sent. null: no answer; undefined: no strip we can ask. */
  async function askStrip(): Promise<boolean | null | undefined> {
    if (stripUrl === undefined) {
      try { const c = obj(obj((await rpc("server.config")).config)["wled chamber"]); stripUrl = typeof c.address === "string" ? `${c.protocol ?? "http"}://${c.address}:${c.port ?? 80}/json/state` : null; }
      catch { return undefined; }
    }
    if (!stripUrl) return undefined;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 2000);
    try { const on = (await (await fetch(stripUrl, { signal: ctl.signal })).json()).on; return typeof on === "boolean" ? on : null; } catch { return null; } finally { clearTimeout(timer); }
  }
  async function readShared(my: number) {
    if (gen !== my || link !== "online" || klippy !== "ready") return;
    const t = Date.now();
    const [strip, saved] = await Promise.allSettled([askStrip(), readSpool()]);
    if (gen !== my) return;
    let changed = false;
    if (strip.status === "fulfilled" && typeof strip.value === "boolean" && touchedLight < t && strip.value !== lightOn) { lightOn = strip.value; changed = true; }
    if (saved.status === "fulfilled" && !run && touchedSpool < t && JSON.stringify(saved.value) !== JSON.stringify(spool)) { spool = saved.value; changed = true; }
    if (changed) touch();
  }

  // ---- incoming ----
  function receive(raw: unknown) {
    let m: J;
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (m.id !== undefined && (m.result !== undefined || m.error)) {
      const c = calls.get(m.id);
      if (!c) return;
      calls.delete(m.id); if (c.timer) clearTimeout(c.timer);
      if (m.error) { const e = new Error(String(m.error.message ?? "Refused.")); (e as J).code = m.error.code; c.bad(e); } else c.ok(m.result);
      return;
    }
    const p = m.params ?? [];
    switch (m.method) {
      case "notify_status_update": applyStatus(obj(p[0])); break;
      case "notify_gcode_response": reply(String(p[0] ?? "")); break;
      case "notify_filelist_changed": filesStale = true; break;
      case "notify_klippy_ready": { const my = gen; poll && clearInterval(poll); poll = null; void loadPrinter(my).catch(() => lost(my)); break; }
      case "notify_klippy_shutdown": case "notify_klippy_disconnected": {
        const down = m.method === "notify_klippy_shutdown";
        klippy = down ? "shutdown" : "disconnected"; run = null; runWatch = false;
        st.webhooks = { state: klippy, state_message: down ? "The printer shut down. Restart it to carry on." : "" };
        touch();
        if (down) void rpc("printer.info").then((i) => { st.webhooks = { state: i.state, state_message: i.state_message ?? "" }; touch(); }, () => {});
        if (!poll && !down) void waitKlippy(gen);
        break;
      }
    }
  }
  function applyStatus(patch: J) {
    for (const [k, v] of Object.entries(patch)) st[k] = { ...st[k], ...obj(v) };
    track(); runStep(); touch();
  }

  // ---- print preparation: when has PRINT_START finished ----
  function track() {
    const ps: string = st.print_stats?.state ?? "", now = Date.now();
    const msg: string = st.display_status?.message ?? "", fp = n(st.virtual_sdcard?.file_position, -1), layer = n(st.print_stats?.info?.current_layer);
    const meshM = st.bed_mesh?.mesh_matrix; mesh = Array.isArray(meshM) && meshM.length > 0 && Array.isArray(meshM[0]) && meshM[0].length > 0;
    const active = ps === "printing" || ps === "paused";
    if (!active) { prep.on = false; prep.ended = true; prep.lastPs = ps; return; }
    const limit = (meta(st.print_stats?.filename)?.x.startByte ?? 20000) + 3000;
    if (!prep.on) {
      const first = prep.lastPs === "" ;
      prep = { on: true, ended: false, lastMsg: msg, sawOther: msg !== "Printer goes brr", lastFp: fp, lastChange: now, durBase: 0, lastPs: ps };
      if (first && (msg === "Printer goes brr" || layer >= 1 || fp > limit)) prep.ended = true;
    }
    prep.lastPs = ps;
    if (prep.ended) return;
    let end = false;
    if (msg !== prep.lastMsg) { if (msg === "Printer goes brr" && prep.sawOther) end = true; if (msg !== "Printer goes brr") prep.sawOther = true; prep.lastMsg = msg; }
    if (fp !== prep.lastFp) { if (prep.lastFp >= 0 && now - prep.lastChange >= 3000) end = true; prep.lastFp = fp; prep.lastChange = now; }
    if (fp > limit || layer >= 1) end = true;
    if (end) { prep.ended = true; prep.durBase = n(st.print_stats?.print_duration); }
  }

  // ---- state ----
  const homed = () => st.toolhead?.homed_axes === "xyz";
  const limits = () => ({
    x: n(st.toolhead?.axis_maximum?.[0], DEFAULT_LIMITS.x), y: n(st.toolhead?.axis_maximum?.[1], DEFAULT_LIMITS.y), z: n(st.toolhead?.axis_maximum?.[2], DEFAULT_LIMITS.z),
    nozzle: n(cfg.extruder?.max_temp, DEFAULT_LIMITS.nozzle), bed: n(cfg.heater_bed?.max_temp, DEFAULT_LIMITS.bed),
  });
  function phase(): Phase {
    const wh = st.webhooks?.state;
    if (wh === "shutdown" || wh === "error") return "error";
    if (!st.print_stats || wh === "startup" || wh === "disconnected" || klippy !== "ready") return "idle";
    const ps = st.print_stats.state, paused = !!st.pause_resume?.is_paused;
    switch (ps) {
      case "printing": return paused ? "paused" : prep.ended ? "printing" : "preparing";
      case "paused": return "paused";
      case "complete": return "done";
      case "cancelled": return "cancelled";
      case "error": return "error";
      default: return "idle";
    }
  }
  const running = (p = phase()) => p === "preparing" || p === "printing" || p === "paused";
  const has = (kind: string) => [...pending].some((p) => p.kind === kind);

  function stage(p: Phase): Stage {
    if (has("stop")) return "Cancelling";
    if (has("pause")) return "Pausing";
    if (has("resume")) return "Resuming";
    if (has("home")) return "Homing";
    if (has("level")) return "Levelling gantry";
    if (p !== "preparing") return null;
    const msg: string = st.display_status?.message ?? "", nz = n(st.extruder?.temperature), bed = n(st.heater_bed?.temperature), bt = n(st.heater_bed?.target);
    if (!homed()) return "Homing";
    if (msg === "QGL") return "Levelling gantry";
    if (msg === "Bed mesh") return mesh ? "Cleaning nozzle" : "Bed mesh";
    const h = /^Hotend: (\d+)c$/.exec(msg);
    if (h) { const t = Number(h[1]); return nz < t - 2 || t <= 150 ? "Heating nozzle" : "Purging"; }
    return bt > 0 && bed < bt - 2 ? "Heating bed" : "Cleaning nozzle";
  }
  function speedMode(): SpeedMode {
    const pct = n(st.gcode_move?.speed_factor, 1) * 100;
    return (Object.keys(SPEED_PERCENT) as SpeedMode[]).reduce((a, b) => (Math.abs(SPEED_PERCENT[b] - pct) < Math.abs(SPEED_PERCENT[a] - pct) ? b : a));
  }
  const heat = (o: J): Heat => ({ now: r1(n(o?.temperature)), target: Math.round(n(o?.target)) });

  function job(p: Phase): Job | null {
    const fn: string = st.print_stats?.filename ?? "";
    if (!fn || !(running(p) || p === "done" || p === "cancelled")) return null;
    const m = meta(fn)!, f = m.file, x = m.x, ps = st.print_stats;
    const fp = n(st.virtual_sdcard?.file_position), vp = n(st.virtual_sdcard?.progress);
    let progress = x.endByte > x.startByte ? (fp - x.startByte) / (x.endByte - x.startByte) : vp;
    progress = p === "done" ? 1 : p === "preparing" ? 0 : Math.min(1, Math.max(0, progress));
    const elapsed = p === "preparing" ? 0 : Math.max(0, n(ps.print_duration) - prep.durBase);
    const layers = Math.max(n(ps.info?.total_layer) || f.layers, 0);
    let layer = n(ps.info?.current_layer);
    if (!layer && p !== "preparing" && x.layerH > 0) layer = Math.round((n(st.gcode_move?.gcode_position?.[2]) - x.firstH) / x.layerH) + 1;
    layer = p === "preparing" ? 0 : p === "done" ? layers : Math.min(layers || layer, Math.max(1, layer));
    let remaining: number | null = null;
    if (p === "done") remaining = 0;
    else if (p !== "preparing") {
      const byFile = f.estimate > 0 ? f.estimate * (1 - progress) : null;
      const seen = elapsed >= 60 && progress >= 0.02 ? (elapsed * (1 - progress)) / progress : null;
      const w = Math.min(1, progress * 2);
      remaining = byFile !== null && seen !== null ? byFile * (1 - w) + seen * w : (seen ?? byFile);
      if (remaining !== null) remaining = Math.max(0, Math.round(remaining));
    }
    const eo = st.exclude_object, cur = eo?.current_object, out: PrintObject[] = [];
    for (const o of eo?.objects ?? []) {
      if (!Array.isArray(o.polygon)) continue;
      out.push({ name: String(o.name), outline: o.polygon.map((q: J) => [n(q[0]), n(q[1])] as [number, number]), skipped: (eo.excluded_objects ?? []).includes(o.name), current: o.name === cur });
    }
    return { file: f, progress: Math.round(progress * 1000) / 1000, layer, layers, elapsed: Math.round(elapsed), remaining, objects: out };
  }

  function filament(): FilamentRun | null {
    if (!run) return null;
    return { kind: run.kind, spool: run.spool, steps: run.steps, step: run.steps[run.idx] ?? "done", heatTo: run.heatTo };
  }
  function build(): PrinterState {
    const p = phase(), id = hostname.toLowerCase() === "november" ? "november" : "aden";
    const pos = st.motion_report?.live_position ?? st.toolhead?.position;
    const wh = st.webhooks;
    return {
      id, name: hostname ? hostname[0]!.toUpperCase() + hostname.slice(1) : "Printer", code: id === "november" ? "M-BK2A" : "M-M0XP", link: link === "online" && starting() ? "connecting" : link, phase: p, stage: stage(p),
      error: p === "error" ? (wh?.state === "shutdown" || wh?.state === "error" ? String(wh.state_message || klippyMsg || "The printer has an error.") : String(st.print_stats?.message || "The print stopped with an error.")) : null,
      nozzle: heat(st.extruder), bed: heat(st.heater_bed), fan: Math.round(n(st.fan?.speed) * 100), light: lightOn, speed: speedMode(), zOffset: Math.round(n(st.gcode_move?.homing_origin?.[2]) * 1000) / 1000,
      homed: homed(), position: homed() && pos ? { x: r1(n(pos[0])), y: r1(n(pos[1])), z: r1(n(pos[2])) } : null, limits: limits(), moving: has("home") || has("level") || has("jog"),
      job: job(p), lastFile: (() => { const fn = st.print_stats?.filename; if (fn) lastFile = meta(fn)!.file; return lastFile; })(), spool, filament: filament(),
      network: { ssid: wifi.ssid, ip, bars: wifi.bars }, versions: { klipper: klipperV, moonraker: moonrakerV, screen: SCREEN_VERSION },
    };
  }
  let snap = build(), sent = snap, lastSent = -1e9, flushTimer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<(s: PrinterState) => void>();
  function touch() {
    if (disposed) return;
    snap = stable(snap, build());
    if (snap === sent || flushTimer) return;
    const wait = Math.max(0, lastSent + MIN_GAP - Date.now());
    flushTimer = setTimeout(() => { flushTimer = null; if (snap !== sent) { sent = snap; lastSent = Date.now(); listeners.forEach((l) => l(snap)); } }, wait);
  }

  // ---- files and metadata ----
  const thumbUrl = (dir: string, rel: string) => base + "/server/files/gcodes/" + [...(dir ? dir.split("/") : []), ...rel.split("/")].map(encodeURIComponent).join("/");
  function fromMeta(path: string, m: J): Meta {
    const slash = path.lastIndexOf("/"), dir = slash < 0 ? "" : path.slice(0, slash), leaf = path.slice(slash + 1);
    const thumbs = (Array.isArray(m.thumbnails) ? m.thumbnails : []).filter((t: J) => typeof t?.relative_path === "string");
    thumbs.sort((a: J, b: J) => Math.abs(n(a.width) - 300) - Math.abs(n(b.width) - 300));
    const type = typeof m.filament_type === "string" ? (/^[A-Za-z]+/.exec(m.filament_type)?.[0] ?? "").toUpperCase() : "";
    const colour = Array.isArray(m.filament_colors) && typeof m.filament_colors[0] === "string" && /^#[0-9a-fA-F]{6}$/.test(m.filament_colors[0]) ? m.filament_colors[0] : null;
    const lh = n(m.layer_height), fh = n(m.first_layer_height, lh), oh = n(m.object_height);
    const layers = n(m.layer_count) || (lh > 0 && oh > 0 ? Math.round((oh - fh) / lh) + 1 : 0);
    return {
      file: {
        path, name: leaf.replace(/\.gcode$/i, ""), modified: Math.round(n(m.modified) * 1000), estimate: n(m.estimated_time), grams: n(m.filament_weight_total), layers,
        family: type || null, colour, nozzleTemp: n(m.first_layer_extr_temp) || n(m.filament_temps?.[0]), bedTemp: n(m.first_layer_bed_temp), thumb: thumbs[0] ? thumbUrl(dir, thumbs[0].relative_path) : null,
      },
      x: { startByte: n(m.gcode_start_byte), endByte: n(m.gcode_end_byte), layerH: lh, firstH: fh, height: oh },
    };
  }
  function meta(path: unknown): Meta | null {
    if (typeof path !== "string" || !path) return null;
    let m = metas.get(path);
    if (!m) {
      m = fromMeta(path, {}); metas.set(path, m);
      if (!asked.has(path)) { asked.add(path); rpc("server.files.metadata", { filename: path }).then((r) => { metas.set(path, fromMeta(path, r)); touch(); }, () => asked.delete(path)); }
    }
    return m;
  }
  async function walk(dir: string, out: PrintFile[]) {
    const r = await rpc("server.files.get_directory", { path: "gcodes" + (dir ? "/" + dir : ""), extended: true });
    for (const f of r.files ?? []) {
      if (typeof f.filename !== "string" || f.filename.startsWith(".") || !/\.gcode$/i.test(f.filename)) continue;
      const path = dir ? dir + "/" + f.filename : f.filename, m = fromMeta(path, f);
      metas.set(path, m); out.push(m.file);
    }
    for (const d of r.dirs ?? []) if (typeof d.dirname === "string" && !d.dirname.startsWith(".")) await walk(dir ? dir + "/" + d.dirname : d.dirname, out);
  }
  function files(): Promise<PrintFile[]> {
    if (filesCache && !filesStale) return Promise.resolve(filesCache);
    if (filesJob) return filesJob;
    filesStale = false;
    filesJob = (async () => {
      const out: PrintFile[] = [];
      try { await walk("", out); } catch (e) { filesStale = true; throw new Error("Could not read the files from the printer."); } finally { filesJob = null; }
      out.sort((a, b) => b.modified - a.modified);
      filesCache = out; if (!lastFile && out[0]) { lastFile = out[0]; touch(); }
      return out;
    })();
    return filesJob;
  }

  // ---- the saved spool ----
  const NS = "pretty_screen";
  async function readSpool(): Promise<Spool | null> {
    try { return validSpool((await rpc("server.database.get_item", { namespace: NS, key: "spool" })).value); }
    catch (e) { if (/not found/i.test(say(e))) return null; throw e; }
  }

  // ---- sending things ----
  function ready() {
    if (disposed) throw new Error("The link is switched off.");
    if (link !== "online" || !sock) throw new Error("The printer is not connected.");
    if (down()) throw new Error(klippy === "shutdown" || /^(shutdown|error)$/.test(st.webhooks?.state) ? "The printer has an error. Restart it first." : "The printer is restarting.");
  }
  function starting() { const w = st.webhooks?.state; return klippy === "startup" || klippy === "disconnected" || w === "startup" || w === "disconnected" || (klippy === "ready" && !st.print_stats); }
  function down() { const w = st.webhooks?.state; return klippy !== "ready" || !st.print_stats || w === "shutdown" || w === "error" || w === "startup" || w === "disconnected"; }
  function report(m: string) {
    const t = Date.now();
    if (m === lastTrouble.m && t - lastTrouble.t < 3000) return;
    lastTrouble = { m, t };
    trouble.forEach((l) => l(m));
  }
  /** Resolves once sent and not refused within a moment; a later failure goes to onTrouble. */
  function fire(kind: string, method: string, params: J, done?: (ok: boolean, msg: string) => void): Promise<void> {
    const entry = { kind }; pending.add(entry); touch();
    let call: Promise<J>;
    try { call = rpc(method, params, null); } catch (e) { pending.delete(entry); return Promise.reject(e); }
    return new Promise((resolve, reject) => {
      let early = true;
      const timer = setTimeout(() => { early = false; resolve(); }, ACCEPT_MS);
      call.then(() => {
        pending.delete(entry); touch(); done?.(true, "");
        if (early) { clearTimeout(timer); resolve(); }
      }, (e) => {
        pending.delete(entry); touch();
        const m = say(e); done?.(false, m);
        if (early) { clearTimeout(timer); reject(new Error(m)); } else if (!(e instanceof LinkError) && kind !== "filament") report(m);
      });
    });
  }
  const script = (kind: string, text: string, done?: (ok: boolean, msg: string) => void) => fire(kind, "printer.gcode.script", { script: text }, done);
  function reply(line: string) {
    line = line.replace(/\s+$/, "");
    if (!line || line === "ok" || /^(ok )?(T\d?|B):\s?-?\d/.test(line)) return;
    const err = line.startsWith("!!");
    pushLine(err ? "error" : "reply", err ? line.replace(/^!!\s*/, "") : line);
    if (err && !run) report(say(line));
    if (run && runWatch) {
      if (/^Filament (loaded|unloaded)\b/.test(line)) finishRun(true, "");
      else if (err) finishRun(false, say(line));
    }
  }

  // ---- console ----
  function pushLine(kind: ConsoleLine["kind"], text: string, at = Date.now()) {
    lines = [...lines, { id: ++lineId, at, kind, text }].slice(-200);
    consoleL.forEach((l) => l());
  }
  /** gcode_store is the record; lines of ours it has not stored yet stay at the end. */
  let consoleTimer: ReturnType<typeof setInterval> | null = null;
  async function primeConsole() {
    try {
      const r = await rpc("server.gcode_store", { count: 200 });
      const out: ConsoleLine[] = [];
      for (const e of r.gcode_store ?? []) {
        const text = String(e.message ?? "").split("\n")[0]!;
        if (!text || text === "ok" || /^(ok )?(T\d?|B):\s?-?\d/.test(text)) continue;
        const kind = e.type === "command" ? "sent" : text.startsWith("!!") ? "error" : "reply";
        out.push({ id: 0, at: Math.round(n(e.time) * 1000), kind, text: kind === "error" ? text.replace(/^!!\s*/, "") : text });
      }
      const tail = out.slice(-40).map((l) => l.kind + "\0" + l.text), now = Date.now();
      const keep = lines.filter((l) => now - l.at < 6000 && !tail.includes(l.kind + "\0" + l.text));
      const next = [...out, ...keep].slice(-200);
      if (next.length === lines.length && next.every((l, i) => l.text === lines[i]!.text && l.kind === lines[i]!.kind)) return;
      const old = new Map(lines.map((l) => [l.kind + "\0" + l.text + "\0" + l.at, l.id]));
      lines = next.map((l) => (l.id ? l : { ...l, id: old.get(l.kind + "\0" + l.text + "\0" + l.at) ?? ++lineId }));
      consoleL.forEach((l) => l());
    } catch { /* the console stays as it was */ }
  }
  function watchConsole() {
    if (consoleL.size && !consoleTimer) consoleTimer = setInterval(() => { if (link === "online") void primeConsole(); }, 2000);
    else if (!consoleL.size && consoleTimer) { clearInterval(consoleTimer); consoleTimer = null; }
  }

  // ---- filament runs ----
  const pv = (k: string, d: number) => n(pretty[k], d);
  const E = () => n(st.gcode_move?.position?.[3]);
  function infer() {
    const r = run!, e = E() - r.e0, v = n(st.motion_report?.live_extruder_velocity);
    const feed = pv("feed_len", 50), pl = r.kind === "load" ? (r.paused ? pv("paused_purge_len", 25) : pv("purge_len", 100)) : r.bucket ? pv("unload_purge_len", 30) : 5;
    if (r.peak === null) {
      const exp = r.kind === "load" ? feed + pl : pl;
      r.peak = v > 0.5 ? e : v < -0.5 ? exp : e >= exp - 15 ? exp : Math.max(e, 0);
    }
    r.peak = Math.max(r.peak, e);
    const peak = r.peak;
    let want: FilamentStep;
    if (r.steps.includes("home") && !homed() && peak <= 0.1) want = "home";
    else if (r.kind === "load") {
      if (peak < 0.1) want = "heat";
      else if (peak < feed - 0.2) want = "feed";
      else if (peak < feed + pl - 0.2) want = "purge";
      else if (r.paused) want = "done";
      else want = e < peak - 5 ? "done" : "wipe";
    } else {
      if (e < peak - 2) want = e <= peak - 79 ? "done" : "pull";
      else if (peak < (r.bucket ? pl - 0.2 : 4.8)) want = peak < 0.1 || !r.bucket ? "heat" : "purge";
      else want = r.bucket ? "wipe" : "heat";
    }
    const i = r.steps.indexOf(want);
    if (i > r.idx) r.idx = i;
  }
  function runStep() { if (run) infer(); }
  function makeRun(kind: "load" | "unload", sp: Spool | null, heatTo: number, adopted: boolean): Run {
    const paused = phase() === "paused", bucket = objects.has("gcode_macro _PRETTY_BUCKET") && !paused;
    const steps: FilamentStep[] = [];
    if (!homed() && !adopted) steps.push("home");
    steps.push("heat");
    if (kind === "load") steps.push("feed", "purge", ...(bucket ? (["wipe"] as const) : []));
    else steps.push(...(bucket ? (["purge", "wipe"] as const) : []), "pull");
    steps.push("done");
    return { kind, spool: sp, heatTo, steps: steps.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)), e0: E(), peak: adopted ? null : 0, idx: 0, paused, bucket, adopted };
  }
  async function finishRun(ok: boolean, msg: string) {
    const r = run;
    if (!r) return;
    run = null; runWatch = false; touch();
    void rpc("server.database.delete_item", { namespace: NS, key: "run" }).catch(() => {});
    if (ok) {
      if (r.kind === "unload" || r.spool) {
        try { await saveSpoolDb(r.kind === "unload" ? null : r.spool); } catch (e) { report("The filament changed, but I could not save its details: " + say(e)); }
      } else report("The filament changed. Check its details.");
    } else report(`${r.kind === "load" ? "Loading" : "Unloading"} failed: ${msg}`);
  }
  async function saveSpoolDb(s: Spool | null) {
    if (s) await rpc("server.database.post_item", { namespace: NS, key: "spool", value: s });
    else await rpc("server.database.delete_item", { namespace: NS, key: "spool" }).catch((e) => { if (!/not found/i.test(say(e))) throw e; });
    spool = s; touchedSpool = Date.now(); touch();
  }
  /** A screen that reloaded during a load or unload: find the macro in the console history and pick the run up again. */
  async function adopt() {
    try {
      const store: J[] = (await rpc("server.gcode_store", { count: 200 })).gcode_store ?? [];
      let at = -1;
      store.forEach((e, i) => { if (e.type === "command" && /^(LOAD|UNLOAD)_FILAMENT\b/i.test(String(e.message))) at = i; });
      if (at < 0 || run) return;
      // A load or unload during a print only happens while it is paused: anything older in the history is long over.
      if (st.print_stats?.state === "printing" && !st.pause_resume?.is_paused) return;
      for (const e of store.slice(at + 1)) if (e.type === "response" && /^(?:echo:\s*|\/\/\s*)?(Filament (loaded|unloaded)|!!|Klipper state)/i.test(String(e.message))) return;
      const cmd = String(store[at]!.message), kind = /^LOAD/i.test(cmd) ? "load" : "unload", heatTo = n(Number(/TEMP=(\d+)/i.exec(cmd)?.[1]), DEFAULT_LOAD);
      if (!(n(st.extruder?.target) > 0 || st.idle_timeout?.state === "Printing" || Math.abs(n(st.motion_report?.live_extruder_velocity)) > 0)) return;
      let rec: J = null;
      try { rec = (await rpc("server.database.get_item", { namespace: NS, key: "run" })).value; } catch { /* none */ }
      const r = makeRun(kind, kind === "load" ? validSpool(rec?.spool) : null, heatTo, true);
      if (rec && rec.kind === kind && Number.isFinite(rec.e0)) r.e0 = rec.e0;
      run = r; runWatch = true; infer(); touch();
    } catch { /* nothing to pick up */ }
  }

  // ---- limits and checks for people ----
  const checkTemp = (c: number, max: number, what: string) => {
    if (!Number.isFinite(c) || c < 0) throw new Error(`Pick a ${what} temperature of 0 °C or more.`);
    if (c > max) throw new Error(`The ${what} can't go above ${max} °C.`);
  };
  function idleMoves(jog = false) {
    ready();
    if (running()) throw new Error("Not while a print is running.");
    if (run) throw new Error("Wait for the filament change to finish.");
    if (jog ? [...pending].some((p) => p.kind !== "jog") : pending.size) throw new Error("Wait for the printer to finish moving.");
  }
  function filamentOk() {
    ready();
    const p = phase();
    if (p === "preparing" || p === "printing") throw new Error("Pause the print first.");
    if (run || pending.size) throw new Error("Wait for the printer to finish moving.");
  }
  const macro = (name: string) => objects.has("gcode_macro " + name);

  async function startRun(kind: "load" | "unload", name: string, temp: number, sp: Spool | null) {
    const min = pv("min_temp", MIN_LOAD), top = limits().nozzle;
    if (!macro(name)) throw new Error("This printer has no " + name + " macro.");
    if (temp < min) throw new Error(`${kind === "load" ? "Loading" : "Unloading"} needs at least ${min} °C.`);
    if (temp > top) throw new Error(`The nozzle can't go above ${top} °C.`);
    const r = makeRun(kind, sp, Math.round(temp), false);
    await rpc("server.database.post_item", { namespace: NS, key: "run", value: { kind, spool: sp, e0: r.e0, at: Date.now() } }).catch(() => {});
    run = r; runWatch = false; touch();
    return script("filament", `${name} TEMP=${g(Math.round(temp))}`, (ok, msg) => { void finishRun(ok, msg); }).catch((e) => { run = null; touch(); throw e; });
  }

  const api: Printer & { dispose(): void } = {
    get: () => snap,
    subscribe(l) { listeners.add(l); return () => void listeners.delete(l); },
    files,
    onTrouble(l) { trouble.add(l); return () => void trouble.delete(l); },
    macros,
    console: () => lines,
    onConsole(l) { consoleL.add(l); watchConsole(); void primeConsole(); return () => { consoleL.delete(l); watchConsole(); }; },
    running: filePeek,

    async send(line) {
      if (typeof line !== "string") throw new Error("Type a command first.");
      const text = line.trim();
      if (!text) throw new Error("Type a command first.");
      if (/[\r\n\0]/.test(text)) throw new Error("Send one line at a time.");
      if (text.length > 200) throw new Error("That line is too long.");
      if (disposed || link !== "online" || !sock) throw new Error("The printer is not connected.");
      const word = /^(FIRMWARE_RESTART|RESTART|M112)$/i.exec(text)?.[1]?.toUpperCase();
      if (word) {
        // Never as G-code: that waits behind a running macro, and an emergency stop can't wait.
        pushLine("sent", text);
        await fire("other", word === "M112" ? "printer.emergency_stop" : word === "RESTART" ? "printer.restart" : "printer.firmware_restart", undefined);
        return;
      }
      if (down()) throw new Error("The printer is not ready.");
      if (/^(SDCARD_PRINT_FILE|M23|M24)\b/i.test(text) && !running() && !(await readSpool())) throw new Error("Set the filament first.");
      pushLine("sent", text);
      await script("other", text);
    },

    async print(path) {
      ready();
      if (running()) throw new Error("A print is already running.");
      if (run) throw new Error("Wait for the filament change to finish.");
      if (pending.size) throw new Error("Wait for the printer to finish moving.");
      let saved: Spool | null;
      try { saved = await readSpool(); } catch (e) { throw new Error("I can't read the saved filament: " + say(e)); }
      spool = saved; touch();
      if (!saved) throw new Error("Set the filament first.");
      const f = (await files().catch(() => filesCache ?? [])).find((x) => x.path === path);
      if (!f) throw new Error("That file is not on this printer.");
      const lim = limits();
      if (f.nozzleTemp > lim.nozzle) throw new Error(`This file needs ${f.nozzleTemp} °C. The nozzle stops at ${lim.nozzle} °C.`);
      if (f.bedTemp > lim.bed) throw new Error(`This file needs a ${f.bedTemp} °C bed. The bed stops at ${lim.bed} °C.`);
      ready();
      await fire("start", "printer.print.start", { filename: f.path });
    },
    async pause() {
      ready();
      const p = phase();
      if (p === "preparing") throw new Error("Wait for the print to start.");
      if (p !== "printing") throw new Error(p === "paused" ? "The print is already paused." : "There is no print to pause.");
      if (pending.size) throw new Error("Wait for the printer to finish moving.");
      await fire("pause", "printer.print.pause", undefined);
    },
    async resume() {
      ready();
      if (phase() !== "paused") throw new Error("The print is not paused.");
      if (run || pending.size) throw new Error("Wait for the printer to finish moving.");
      await fire("resume", "printer.print.resume", undefined);
    },
    async stop() {
      ready();
      if (!running()) throw new Error("There is no print to stop.");
      if (run) throw new Error("Wait for the filament change to finish.");
      if (has("stop")) throw new Error("The print is already stopping.");
      await fire("stop", "printer.print.cancel", undefined);
    },
    async clear() {
      ready();
      const p = phase();
      if (p === "done" || p === "cancelled" || (p === "error" && st.print_stats?.state === "error")) await script("other", "SDCARD_RESET_FILE");
    },
    async skipObject(name) {
      ready();
      if (!running()) throw new Error("There is no print to skip an object in.");
      const eo = st.exclude_object, list: J[] = eo?.objects ?? [];
      const o = list.find((x) => x.name === name);
      if (!o || !safeName(name)) throw new Error("That object is not in this print.");
      if ((eo.excluded_objects ?? []).includes(name)) throw new Error("That object is already skipped.");
      if (list.filter((x) => !(eo.excluded_objects ?? []).includes(x.name)).length < 2) throw new Error("That is the last object. Stop the print instead.");
      await script("other", `EXCLUDE_OBJECT NAME=${name}`);
    },

    async home(axes) {
      idleMoves();
      if (axes !== undefined && axes !== "xy" && axes !== "z") throw new Error("That is not an axis.");
      const h: string = st.toolhead?.homed_axes ?? "";
      if (axes === "z" && !(h.includes("x") && h.includes("y"))) throw new Error("Home X and Y first.");
      await script("home", axes === "xy" ? "G28 X Y" : axes === "z" ? "G28 Z" : "G28");
    },
    async jog(axis, mm) {
      idleMoves(true);
      if (!homed()) throw new Error("Home the printer first.");
      if (!["x", "y", "z"].includes(axis) || !Number.isFinite(mm) || Math.abs(mm) > 400) throw new Error("That is not a distance.");
      const lim = limits(), tp = st.toolhead?.position ?? [0, 0, 0];
      const from = jogGoal ?? { x: n(tp[0]), y: n(tp[1]), z: n(tp[2]) };
      const to = Math.min(lim[axis], Math.max(0, from[axis] + mm)), d = Math.round((to - from[axis]) * 100) / 100;
      if (d === 0) throw new Error(`The ${axis.toUpperCase()} axis is at its limit.`);
      jogGoal = { ...from, [axis]: from[axis] + d }; jogs++;
      const end = () => { if (--jogs <= 0) { jogs = 0; jogGoal = null; } };
      const text = `SAVE_GCODE_STATE NAME=PRETTY_JOG\nG91\nG1 ${axis.toUpperCase()}${g(d)} F${g((axis === "z" ? JOG_Z : JOG_XY) * 60)}\nRESTORE_GCODE_STATE NAME=PRETTY_JOG`;
      await script("jog", text, (ok) => { end(); if (!ok) void rpc("printer.gcode.script", { script: "RESTORE_GCODE_STATE NAME=PRETTY_JOG" }, null).catch(() => {}); });
    },
    async level() {
      idleMoves();
      if (!macro("G32")) throw new Error("This printer has no levelling macro.");
      await script("level", "G32");
    },

    async setNozzle(c) {
      ready();
      if (run) throw new Error("Wait for the filament change to finish.");
      checkTemp(c, limits().nozzle, "nozzle");
      await script("other", `M104 S${g(Math.round(c))}`);
    },
    async setBed(c) { ready(); checkTemp(c, limits().bed, "bed"); await script("other", `M140 S${g(Math.round(c))}`); },
    async setFan(p) {
      ready();
      if (!Number.isFinite(p)) throw new Error("That is not a fan speed.");
      const pct = Math.min(100, Math.max(0, Math.round(p)));
      await script("other", pct === 0 ? "M107" : `M106 S${g(Math.round((pct * 255) / 100))}`);
    },
    async setLight(on) {
      ready();
      const printing = running();
      if (macro("IDLE_CHAMBER_LIGHT")) {
        if ((await askStrip()) === null) throw new Error("The chamber light does not answer. Check that its controller has power.");
        if (on) await script("other", printing && macro("PRINTING_CHAMBER_LIGHT") ? "PRINTING_CHAMBER_LIGHT" : "IDLE_CHAMBER_LIGHT");
        else {
          try { const r = await rpc("machine.wled.off", { chamber: "" }); if (obj(r).chamber?.error) throw new Error("The light strip was not found."); }
          catch (e) { if (!/brightness/.test(String((e as Error).message))) throw new Error(say(e)); } // this printer's strip read-back is broken; the strip is off by then
        }
      } else if (macro("set_nozzle_leds_on") && macro("set_nozzle_leds_off")) await script("other", on ? "set_nozzle_leds_on" : "set_nozzle_leds_off");
      else throw new Error("This printer has no light I can switch.");
      lightOn = on; touchedLight = Date.now(); touch();
    },
    async nudgeZ(mm) {
      ready();
      if (mm === null) return void (await script("other", "SET_GCODE_OFFSET Z=0 MOVE=1"));
      if (!Number.isFinite(mm) || Math.abs(mm) > 0.5) throw new Error("That is not a Z step.");
      const now = n(st.gcode_move?.homing_origin?.[2]);
      if (Math.abs(now + mm) > 2) throw new Error("The Z offset cannot go past 2 mm either way.");
      await script("other", `SET_GCODE_OFFSET Z_ADJUST=${g(Math.round(mm * 1000) / 1000)} MOVE=1`);
    },
    async setSpeed(mode) {
      ready();
      if (!(mode in SPEED_PERCENT)) throw new Error("That is not a speed.");
      await script("other", `M220 S${g(SPEED_PERCENT[mode])}`);
    },

    async load(next) {
      filamentOk();
      const sp = validSpool(next);
      if (!sp) throw new Error("Those filament details are not valid.");
      await startRun("load", "LOAD_FILAMENT", loadTemp(spool, sp), sp);
    },
    async unload() { filamentOk(); await startRun("unload", "UNLOAD_FILAMENT", spool?.nozzle ?? DEFAULT_LOAD, null); },
    async saveSpool(s) {
      ready();
      if (run) throw new Error("Wait for the filament change to finish.");
      const v = s === null ? null : validSpool(s);
      if (s !== null && !v) throw new Error("Those filament details are not valid.");
      try { await saveSpoolDb(v); } catch (e) { throw new Error("I could not save the filament: " + say(e)); }
    },
    async restart() {
      if (disposed || link !== "online" || !sock) throw new Error("The printer is not connected.");
      if (running()) throw new Error("Not while a print is running.");
      if (run || pending.size) throw new Error("Wait for the printer to finish moving.");
      await fire("other", "printer.firmware_restart", undefined);
    },
    dispose() {
      disposed = true; gen++;
      for (const t of [retryTimer, flushTimer]) if (t) clearTimeout(t);
      if (pingTimer) clearInterval(pingTimer);
      if (consoleTimer) clearInterval(consoleTimer);
      if (poll) clearInterval(poll);
      if (shared) clearInterval(shared);
      failAll(); listeners.clear(); trouble.clear(); consoleL.clear();
      const ws = sock; sock = null;
      if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch { /* closed */ } }
      globalThis.removeEventListener?.("host-wifi", onWifi);
    },
  };

  // ---- what the file is at ----
  async function filePeek(): Promise<{ lines: string[]; now: number } | null> {
    const fn: unknown = st.print_stats?.filename, p = phase();
    if (typeof fn !== "string" || !fn || !(p === "preparing" || p === "printing" || p === "paused" || has("stop"))) return null;
    const pos = Math.max(0, Math.floor(n(st.virtual_sdcard?.file_position))), size = n(st.virtual_sdcard?.file_size);
    const BEFORE = 1200, AFTER = 1800, from = Math.max(0, pos - BEFORE), to = size > 0 ? Math.min(size - 1, pos + AFTER) : pos + AFTER;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 5000);
    try {
      const url = base + "/server/files/gcodes/" + fn.split("/").map(encodeURIComponent).join("/");
      const res = await fetch(url, { headers: { Range: `bytes=${from}-${to}` }, signal: ctl.signal });
      if (res.status !== 206 || !res.body) { ctl.abort(); return null; }
      const reader = res.body.getReader(), parts: Uint8Array[] = [];
      let got = 0;
      while (got < to - from + 1) { const c = await reader.read(); if (c.done) break; parts.push(c.value); got += c.value.length; if (got > 8192) { ctl.abort(); break; } }
      const buf = new Uint8Array(Math.min(got, to - from + 1)); let o = 0;
      for (const c of parts) { const k = Math.min(c.length, buf.length - o); buf.set(c.subarray(0, k), o); o += k; if (o >= buf.length) break; }
      const text = new TextDecoder().decode(buf);
      const raw: { t: string; at: number }[] = []; let at = from;
      for (const l of text.split("\n")) { raw.push({ t: l.replace(/\r$/, ""), at }); at += new TextEncoder().encode(l).length + 1; }
      if (from > 0) raw.shift();
      if (to < size - 1 || size === 0) raw.pop();
      const keep = raw.filter((l) => l.t.trim() && !/^;\s*(thumbnail|[A-Za-z0-9+/=]{40,})/.test(l.t) && !/^;\s?[A-Za-z0-9+/=]{60,}$/.test(l.t)).slice(0, 400);
      if (!keep.length) return null;
      let now = 0;
      keep.forEach((l, i) => { if (l.at <= pos) now = i; });
      const lo = Math.max(0, now - 12), hi = Math.min(keep.length, now + 13);
      return { lines: keep.slice(lo, hi).map((l) => l.t.slice(0, 200)), now: now - lo };
    } catch { return null; } finally { clearTimeout(timer); ctl.abort(); }
  }

  // ---- macros for the commands page ----
  async function macros(): Promise<Macro[]> {
    if (!Object.keys(cfg).length) {
      if (link !== "online") return [];
      cfg = obj((await rpc("printer.objects.query", { objects: { configfile: ["settings"] } })).status?.configfile?.settings);
    }
    if (macroCache) return macroCache;
    const out: Macro[] = [];
    for (const key of objects) {
      if (!key.startsWith("gcode_macro ")) continue;
      const name = key.slice(12);
      if (name.startsWith("_") || /_BASE$/i.test(name)) continue;
      const c = obj(cfg[key.toLowerCase()]);
      out.push({ name, description: typeof c.description === "string" ? c.description.trim() : "", params: paramsOf(String(c.gcode ?? "")) });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return (macroCache = out);
  }
  const plainDefault = (d: string) => {
    const t = d.trim();
    if (/^-?\d+(\.\d+)?$/.test(t)) return t;
    const q = /^(["'])([^"']*)\1$/.exec(t);
    return q ? q[2]! : "";
  };
  function paramsOf(code: string) {
    const out: { name: string; value: string }[] = [], re = /params\.([A-Za-z_]\w*)(\s*\|\s*default\(([^)]*)\))?/g;
    for (let m = re.exec(code); m; m = re.exec(code)) if (!out.some((p) => p.name === m![1])) out.push({ name: m[1]!, value: m[3] !== undefined ? plainDefault(m[3]) : "" });
    return out;
  }

  // ---- wifi shown by the kiosk ----
  function onWifi(e: Event) {
    const d = obj((e as CustomEvent).detail);
    wifi = { ssid: typeof d.ssid === "string" ? d.ssid.slice(0, 64) : "", bars: Math.min(4, Math.max(0, Math.round(n(d.bars, 4)))) };
    touch();
  }
  globalThis.addEventListener?.("host-wifi", onWifi);

  open();
  return api;
}
