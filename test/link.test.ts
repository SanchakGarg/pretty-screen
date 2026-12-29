import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMoonraker } from "../src/link/moonraker";
import type { WebSocketLike } from "../src/link/moonraker";
import type { Spool } from "../src/logic/contract";

type J = any;
const SPOOL: Spool = { brand: "eSUN", type: "PLA+", colourName: "Black", colour: "#1c1c1e", nozzle: 220 };

class Srv {
  status: J = {
    webhooks: { state: "ready", state_message: "Printer is ready" },
    print_stats: { filename: "", print_duration: 0, state: "standby", message: "", info: { total_layer: null, current_layer: null } },
    display_status: { progress: 0, message: "Printer online." },
    toolhead: { homed_axes: "xyz", axis_maximum: [350, 350, 310, 0], position: [100, 100, 50, 0] },
    virtual_sdcard: { file_position: 0, file_size: 0, progress: 0 },
    pause_resume: { is_paused: false }, gcode_move: { speed_factor: 1, position: [100, 100, 50, 0], gcode_position: [100, 100, 50, 0] },
    exclude_object: { objects: [], excluded_objects: [], current_object: null },
    extruder: { temperature: 21, target: 0 }, heater_bed: { temperature: 21, target: 0 }, fan: { speed: 0 }, idle_timeout: { state: "Ready" },
    motion_report: { live_position: [100, 100, 50, 0], live_extruder_velocity: 0 },
  };
  macros = ["G32", "LOAD_FILAMENT", "UNLOAD_FILAMENT", "_PRETTY_BUCKET", "IDLE_CHAMBER_LIGHT", "PRINTING_CHAMBER_LIGHT", "PAUSE", "_HIDDEN"];
  db: Record<string, J> = {};
  calls: { method: string; params: J }[] = [];
  handlers: Record<string, (p: J) => J> = {};
  store: J[] = [];
  sockets: Sock[] = [];
  klippy = "ready"; silent = false;
  tree: Record<string, J> = {
    "": { dirs: [{ dirname: "sub" }, { dirname: ".thumbs" }], files: [{ filename: "a.gcode", gcode_start_byte: 1000, gcode_end_byte: 101000, modified: 100, estimated_time: 600, layer_count: 10, filament_type: "PLA", first_layer_extr_temp: 215, first_layer_bed_temp: 60, filament_weight_total: 5, filament_colors: ["#FF0000"], thumbnails: [{ width: 32, relative_path: ".thumbs/a-32.png" }, { width: 300, relative_path: ".thumbs/a-300.png" }, { width: 48, relative_path: ".thumbs/a-48.png" }] }, { filename: "notes.txt" }, { filename: ".hidden.gcode" }] },
    sub: { dirs: [], files: [{ filename: "b c.gcode", modified: 200, estimated_time: 60 }] },
  };
  sock() { return this.sockets[this.sockets.length - 1]!; }
  push(method: string, params: J[] = []) { this.sock().recv({ jsonrpc: "2.0", method, params }); }
  update(patch: J) { for (const [k, v] of Object.entries(patch)) this.status[k] = { ...this.status[k], ...(v as J) }; this.push("notify_status_update", [patch, 1]); }
  count(method: string) { return this.calls.filter((c) => c.method === method).length; }
  scripts() { return this.calls.filter((c) => c.method === "printer.gcode.script").map((c) => c.params.script as string); }
  handle(method: string, p: J): J {
    this.calls.push({ method, params: p });
    const h = this.handlers[method];
    if (h) return h(p);
    switch (method) {
      case "server.info": return { klippy_state: this.klippy, moonraker_version: "v0.11.0-37-gabc" };
      case "printer.info": return { state: this.klippy, hostname: "november", software_version: "v0.14.0-20-g57-dirty", state_message: "Printer is ready" };
      case "machine.system_info": return { system_info: { network: { lo: { ip_addresses: [{ family: "ipv4", address: "127.0.0.1", is_link_local: false }] }, wlan0: { ip_addresses: [{ family: "ipv6", address: "fe80::1", is_link_local: true }, { family: "ipv4", address: "192.168.30.117", is_link_local: false }] } } } };
      case "server.database.get_item": { const k = p.namespace + "/" + p.key; if (!(k in this.db)) throw new Error(`Key '${p.key}' in namespace '${p.namespace}' not found`); return { value: this.db[k] }; }
      case "server.database.post_item": this.db[p.namespace + "/" + p.key] = p.value; return {};
      case "server.database.delete_item": delete this.db[p.namespace + "/" + p.key]; return {};
      case "printer.objects.list": return { objects: ["webhooks", "print_stats", "display_status", "toolhead", "virtual_sdcard", "pause_resume", "gcode_move", "exclude_object", "extruder", "heater_bed", "fan", "idle_timeout", "motion_report", "bed_mesh", ...this.macros.map((m) => "gcode_macro " + m)] };
      case "printer.objects.query": return { status: { configfile: { settings: { extruder: { max_temp: 270 }, heater_bed: { max_temp: 120 }, "gcode_macro load_filament": { description: "Load it", gcode: '{% set temp = params.TEMP|default(hot if paused else 240)|float %}{% set x = params.X|default("hi") %}{% set y = params.Y|default(5) %}{% set z = params.Z %}' }, "gcode_macro g32": { gcode: "G28" } } }, "gcode_macro _PRETTY": { min_temp: 190, feed_len: 50, purge_len: 100, paused_purge_len: 25, unload_purge_len: 30 } } };
      case "printer.objects.subscribe": return { status: JSON.parse(JSON.stringify(this.status)) };
      case "server.gcode_store": return { gcode_store: this.store };
      case "server.files.get_directory": return this.tree[String(p.path).replace(/^gcodes\/?/, "")] ?? { dirs: [], files: [] };
      case "server.files.metadata": return { filename: p.filename, gcode_start_byte: 1000, gcode_end_byte: 101000, layer_height: 0.2, first_layer_height: 0.2, layer_count: 100, estimated_time: 1000 };
      default: return {};
    }
  }
}
class Sock implements WebSocketLike {
  readyState = 0; onopen: any = null; onmessage: any = null; onclose: any = null; onerror: any = null;
  constructor(public srv: Srv) { srv.sockets.push(this); queueMicrotask(() => { this.readyState = 1; this.onopen?.({}); }); }
  send(data: string) {
    if (this.srv.silent) return;
    const m = JSON.parse(data);
    let out: J;
    try { out = this.srv.handle(m.method, m.params); } catch (e) { void Promise.resolve().then(() => this.recv({ jsonrpc: "2.0", id: m.id, error: { code: 400, message: (e as Error).message } })); return; }
    Promise.resolve(out).then((result) => this.recv({ jsonrpc: "2.0", id: m.id, result }), (e) => this.recv({ jsonrpc: "2.0", id: m.id, error: { code: 400, message: e.message } }));
  }
  recv(m: J) { if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(m) }); }
  close() { this.readyState = 3; this.onclose?.({}); }
}

async function rig(setup?: (s: Srv) => void) {
  const srv = new Srv();
  setup?.(srv);
  const p = createMoonraker("http://pi:7125/", { socket: () => new Sock(srv) });
  const troubles: string[] = [];
  p.onTrouble!((m) => troubles.push(m));
  await vi.advanceTimersByTimeAsync(50);
  return { srv, p, troubles, tick: (ms: number) => vi.advanceTimersByTimeAsync(ms) };
}
/** Awaits an action that stays pending past the accept moment. */
const go = <T,>(f: Promise<T>) => { const r = f; void vi.advanceTimersByTimeAsync(700); return r; };
const err = async (f: Promise<unknown>) => f.then(() => "", (e: Error) => e.message);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("connecting and reading", () => {
  it("reads the printer's identity, limits, network and an empty spool", async () => {
    const { p } = await rig();
    const s = p.get();
    expect(s).toMatchObject({ id: "november", name: "November", code: "M-BK2A", link: "online", phase: "idle", homed: true, spool: null, versions: { klipper: "v0.14.0", moonraker: "v0.11.0" } });
    expect(s.limits).toEqual({ x: 350, y: 350, z: 310, nozzle: 270, bed: 120 });
    expect(s.network).toEqual({ ssid: "", ip: "192.168.30.117", bars: 4 });
    expect(s.position).toEqual({ x: 100, y: 100, z: 50 });
    p.dispose();
  });
  it("is aden for any other hostname and reads a valid spool, ignoring a broken one", async () => {
    const a = await rig((s) => { s.db["pretty_screen/spool"] = SPOOL; });
    expect(a.p.get().spool).toEqual(SPOOL);
    a.p.dispose();
    const b = await rig((s) => { s.db["pretty_screen/spool"] = { ...SPOOL, type: "Gold", nozzle: 9999 }; });
    expect(b.p.get().spool).toBeNull();
    b.p.dispose();
  });
  it("keeps identity when nothing changed and sends at most about four updates a second", async () => {
    const { p, srv, tick } = await rig();
    const seen: unknown[] = [];
    p.subscribe((s) => seen.push(s));
    const before = p.get();
    srv.update({ display_status: { message: "x" } });
    await tick(300);
    expect(seen.length).toBe(0);
    expect(p.get()).toBe(before);
    for (let i = 0; i < 40; i++) { srv.update({ extruder: { temperature: 30 + i } }); await tick(25); }
    await tick(300);
    expect(seen.length).toBeLessThanOrEqual(5);
    expect(p.get().nozzle.now).toBe(69);
    expect(p.get().bed).toBe(before.bed);
    p.dispose();
  });
  it("maps nearest speed and fan", async () => {
    const { p, srv } = await rig();
    srv.update({ gcode_move: { speed_factor: 1.3 }, fan: { speed: 0.4 } });
    await vi.advanceTimersByTimeAsync(300);
    expect(p.get().speed).toBe("sport"); expect(p.get().fan).toBe(40);
    p.dispose();
  });
});

describe("phases", () => {
  const start = (srv: Srv, extra: J = {}) => srv.update({ print_stats: { filename: "a.gcode", state: "printing", ...extra }, display_status: { message: "" }, virtual_sdcard: { file_position: 1200, file_size: 101000 } });
  it("stays preparing through PRINT_START and ends on its last message", async () => {
    const { p, srv, tick } = await rig();
    srv.update({ toolhead: { homed_axes: "" } });
    start(srv); await tick(300);
    expect(p.get()).toMatchObject({ phase: "preparing", stage: "Homing" });
    expect(p.get().job?.remaining).toBeNull();
    srv.update({ toolhead: { homed_axes: "xyz" }, heater_bed: { target: 60, temperature: 30 } }); await tick(300);
    expect(p.get().stage).toBe("Heating bed");
    srv.update({ display_status: { message: "Hotend: 150c" }, extruder: { temperature: 100 } }); await tick(300);
    expect(p.get().stage).toBe("Heating nozzle");
    srv.update({ display_status: { message: "QGL" } }); await tick(300);
    expect(p.get().stage).toBe("Levelling gantry");
    srv.update({ display_status: { message: "Bed mesh" } }); await tick(300);
    expect(p.get().stage).toBe("Bed mesh");
    srv.update({ display_status: { message: "Hotend: 220c" }, extruder: { temperature: 220 } }); await tick(300);
    expect(p.get()).toMatchObject({ phase: "preparing", stage: "Purging" });
    srv.update({ display_status: { message: "Printer goes brr" }, print_stats: { print_duration: 40 } }); await tick(300);
    expect(p.get()).toMatchObject({ phase: "printing", stage: null });
    srv.update({ print_stats: { print_duration: 100 }, virtual_sdcard: { file_position: 51000 } }); await tick(300);
    const j = p.get().job!;
    expect(j.elapsed).toBe(60); expect(j.progress).toBe(0.5); expect(j.layer).toBeGreaterThan(0);
    expect(j.remaining).toBeGreaterThan(0);
    p.dispose();
  });
  it("does not trust a stale 'Printer goes brr' left from the last print", async () => {
    const { p, srv, tick } = await rig();
    srv.update({ display_status: { message: "Printer goes brr" } });
    srv.update({ print_stats: { filename: "a.gcode", state: "printing" }, virtual_sdcard: { file_position: 1100 } }); await tick(300);
    expect(p.get().phase).toBe("preparing");
    p.dispose();
  });
  it("a file without PRINT_START does not hang in preparing", async () => {
    const { p, srv, tick } = await rig();
    srv.update({ print_stats: { filename: "a.gcode", state: "printing" }, display_status: { message: "Printer goes brr" }, virtual_sdcard: { file_position: 1100 } }); await tick(300);
    srv.update({ virtual_sdcard: { file_position: 2500 } }); await tick(300);
    expect(p.get().phase).toBe("preparing");
    srv.update({ virtual_sdcard: { file_position: 9000 } }); await tick(300);
    expect(p.get().phase).toBe("printing");
    p.dispose();
  });
  it("a screen that starts mid-print is printing, and a stall then movement also ends preparing", async () => {
    const m = await rig((s) => { s.status.print_stats.state = "printing"; s.status.print_stats.filename = "a.gcode"; s.status.display_status.message = "Printer goes brr"; s.status.virtual_sdcard.file_position = 60000; });
    expect(m.p.get().phase).toBe("printing");
    m.p.dispose();
    const { p, srv, tick } = await rig();
    start(srv); await tick(300);
    await tick(5000);
    srv.update({ virtual_sdcard: { file_position: 1260 } }); await tick(300);
    expect(p.get().phase).toBe("printing");
    p.dispose();
  });
  it("shows paused, done, cancelled, errors and Klipper's own message", async () => {
    const { p, srv, tick } = await rig((s) => { s.status.print_stats.filename = "a.gcode"; });
    srv.update({ print_stats: { state: "paused" } }); await tick(300);
    expect(p.get().phase).toBe("paused");
    srv.update({ print_stats: { state: "complete" } }); await tick(300);
    expect(p.get()).toMatchObject({ phase: "done" }); expect(p.get().job?.remaining).toBe(0); expect(p.get().job?.progress).toBe(1);
    srv.update({ print_stats: { state: "cancelled" } }); await tick(300);
    expect(p.get().phase).toBe("cancelled");
    srv.update({ webhooks: { state: "shutdown", state_message: "MCU shutdown: Timer too close" } }); await tick(300);
    expect(p.get()).toMatchObject({ phase: "error", error: "MCU shutdown: Timer too close" });
    expect(await err(p.setFan(10))).toMatch(/Restart/);
    p.dispose();
  });
  it("reads objects from exclude_object and skips only by a known safe name", async () => {
    const { p, srv, tick } = await rig();
    srv.update({ exclude_object: { objects: [{ name: "CUBE_1", polygon: [[0, 0], [10, 0], [10, 10]] }, { name: "BAD NAME\nM112", polygon: [[1, 1]] }, { name: "B", polygon: [[5, 5]] }], excluded_objects: [], current_object: "B" } });
    start(srv); await tick(300); srv.update({ display_status: { message: "Printer goes brr" } }); await tick(300);
    expect(p.get().job!.objects.map((o) => [o.name, o.current])).toEqual([["CUBE_1", false], ["BAD NAME\nM112", false], ["B", true]]);
    expect(await err(p.skipObject("BAD NAME\nM112"))).toMatch(/not in this print/);
    expect(await err(p.skipObject("NOPE"))).toMatch(/not in this print/);
    await p.skipObject("CUBE_1");
    expect(srv.scripts()).toEqual(["EXCLUDE_OBJECT NAME=CUBE_1"]);
    p.dispose();
  });
});

describe("files", () => {
  it("walks folders, skips hidden and non-gcode, picks the 300 px thumbnail, and caches until the list changes", async () => {
    const { p, srv } = await rig();
    const f = await p.files();
    expect(f.map((x) => x.path)).toEqual(["sub/b c.gcode", "a.gcode"]);
    expect(f[1]).toMatchObject({ name: "a", modified: 100000, estimate: 600, layers: 10, family: "PLA", colour: "#FF0000", nozzleTemp: 215, bedTemp: 60, grams: 5, thumb: "http://pi:7125/server/files/gcodes/.thumbs/a-300.png" });
    expect(f[0]).toMatchObject({ name: "b c", thumb: null, colour: null, family: null });
    const n = srv.count("server.files.get_directory");
    await p.files();
    expect(srv.count("server.files.get_directory")).toBe(n);
    srv.push("notify_filelist_changed", [{}]);
    await p.files();
    expect(srv.count("server.files.get_directory")).toBe(n + 2);
    p.dispose();
  });
});

describe("print", () => {
  it("refuses without a saved spool, even if the screen thinks there is one", async () => {
    const { p, srv } = await rig((s) => { s.db["pretty_screen/spool"] = SPOOL; });
    expect(p.get().spool).toEqual(SPOOL);
    delete srv.db["pretty_screen/spool"];
    expect(await err(p.print("a.gcode"))).toBe("Set the filament first.");
    expect(srv.count("printer.print.start")).toBe(0);
    expect(p.get().spool).toBeNull();
    p.dispose();
  });
  it("refuses when the database can't be read, and says why", async () => {
    const { p, srv } = await rig();
    srv.handlers["server.database.get_item"] = () => { throw new Error("database is locked"); };
    expect(await err(p.print("a.gcode"))).toMatch(/can't read the saved filament: database is locked/);
    expect(srv.count("printer.print.start")).toBe(0);
    p.dispose();
  });
  it("starts a listed file with the spool saved, refuses unknown files and hot files, and not twice", async () => {
    const { p, srv, tick } = await rig((s) => { s.db["pretty_screen/spool"] = SPOOL; });
    expect(await err(p.print("../../etc/passwd"))).toMatch(/not on this printer/);
    await p.print("sub/b c.gcode");
    expect(srv.calls.find((c) => c.method === "printer.print.start")!.params).toEqual({ filename: "sub/b c.gcode" });
    srv.update({ print_stats: { filename: "sub/b c.gcode", state: "printing" } }); await tick(300);
    expect(await err(p.print("a.gcode"))).toMatch(/already running/);
    expect(await err(p.restart())).toMatch(/print is running/);
    p.dispose();
  });
  it("pause, resume and stop use the print endpoints with the sim's refusals", async () => {
    const { p, srv, tick } = await rig();
    expect(await err(p.pause())).toMatch(/no print/);
    srv.update({ print_stats: { filename: "a.gcode", state: "printing" } }); await tick(300);
    expect(await err(p.pause())).toMatch(/Wait for the print to start/);
    srv.update({ display_status: { message: "Printer goes brr" } }); await tick(300);
    await p.pause();
    srv.update({ print_stats: { state: "paused" } }); await tick(300);
    expect(await err(p.pause())).toMatch(/already paused/);
    await p.resume();
    await p.stop();
    expect(srv.calls.map((c) => c.method).filter((m) => m.startsWith("printer.print"))).toEqual(["printer.print.pause", "printer.print.resume", "printer.print.cancel"]);
    p.dispose();
  });
  it("a slow pause is accepted after a moment, shows Pausing, and a late failure reaches onTrouble", async () => {
    let fail!: (e: Error) => void;
    const { p, srv, troubles, tick } = await rig();
    srv.update({ print_stats: { filename: "a.gcode", state: "printing" }, display_status: { message: "" } }); await tick(300);
    srv.update({ display_status: { message: "Printer goes brr" } }); await tick(300);
    srv.handlers["printer.print.pause"] = () => new Promise((_, rej) => { fail = rej; });
    await go(p.pause());
    expect(p.get().stage).toBe("Pausing");
    expect(await err(p.stop().then(() => p.pause()))).toMatch(/finish moving/);
    fail(new Error("Move out of range"));
    await tick(300);
    expect(troubles).toContain("Move out of range");
    expect(p.get().stage).toBeNull();
    p.dispose();
  });
  it("a refusal inside the first moment rejects, and '!!' lines reach onTrouble once", async () => {
    const { p, srv, troubles, tick } = await rig();
    srv.handlers["printer.gcode.script"] = () => { throw new Error("Unknown command"); };
    expect(await err(p.setFan(50))).toBe("Unknown command");
    srv.push("notify_gcode_response", ["!! Heater extruder not heating at expected rate"]);
    srv.push("notify_gcode_response", ["!! Heater extruder not heating at expected rate"]);
    await tick(100);
    expect(troubles).toEqual(["Heater extruder not heating at expected rate"]);
    p.dispose();
  });
});

describe("moving", () => {
  it("jogs relatively inside a saved state, clamps to limits, refuses when unhomed or at a limit", async () => {
    const { p, srv, tick } = await rig();
    await p.jog("x", 10);
    expect(srv.scripts()[0]).toBe("SAVE_GCODE_STATE NAME=PRETTY_JOG\nG91\nG1 X10 F9000\nRESTORE_GCODE_STATE NAME=PRETTY_JOG");
    await p.jog("z", -5);
    expect(srv.scripts()[1]).toContain("G1 Z-5 F900");
    srv.update({ toolhead: { position: [345, 100, 305, 0] } }); await tick(300);
    await p.jog("x", 20);
    expect(srv.scripts()[2]).toContain("G1 X5 ");
    srv.update({ toolhead: { position: [350, 100, 305, 0] } }); await tick(300);
    expect(await err(p.jog("x", 20))).toMatch(/limit/);
    srv.update({ toolhead: { homed_axes: "x" } }); await tick(300);
    expect(await err(p.jog("x", 1))).toMatch(/Home the printer/);
    expect(await err(p.home("z"))).toMatch(/Home X and Y/);
    p.dispose();
  });
  it("counts jogs still queued when checking the limit", async () => {
    const { p, srv } = await rig();
    srv.update({ toolhead: { position: [100, 340, 50, 0] } });
    srv.handlers["printer.gcode.script"] = () => new Promise(() => {});
    await go(p.jog("y", 6));
    expect(p.get().moving).toBe(true);
    await go(p.jog("y", 6));
    expect(srv.scripts()[1]).toContain("G1 Y4 ");
    expect(await err(p.jog("y", 5))).toMatch(/limit/);
    expect(await err(p.level())).toMatch(/finish moving/);
    p.dispose();
  });
  it("restores the gcode state after a failed jog", async () => {
    const { p, srv, tick } = await rig();
    let n = 0;
    srv.handlers["printer.gcode.script"] = () => { if (n++ === 0) throw new Error("Move out of range"); return {}; };
    expect(await err(p.jog("x", 5))).toBe("Move out of range");
    await tick(50);
    expect(srv.scripts()[1]).toBe("RESTORE_GCODE_STATE NAME=PRETTY_JOG");
    p.dispose();
  });
  it("refuses moves during a print and a non-finite distance", async () => {
    const { p, srv, tick } = await rig();
    expect(await err(p.jog("x", NaN))).toMatch(/not a distance/);
    srv.update({ print_stats: { filename: "a.gcode", state: "printing" } }); await tick(300);
    expect(await err(p.jog("x", 1))).toMatch(/print is running/);
    expect(await err(p.home())).toMatch(/print is running/);
    p.dispose();
  });
  it("home and level send the right lines", async () => {
    const { p, srv, tick } = await rig();
    await p.home("xy"); await tick(700); await p.home("z"); await p.home(); await tick(700); await p.level();
    expect(srv.scripts()).toEqual(["G28 X Y", "G28 Z", "G28", "G32"]);
    p.dispose();
  });
});

describe("simple controls", () => {
  it("sends checked numbers for temperatures, fan and speed", async () => {
    const { p, srv } = await rig();
    await p.setNozzle(215.4); await p.setBed(60); await p.setFan(100); await p.setFan(0); await p.setSpeed("silent");
    expect(srv.scripts()).toEqual(["M104 S215", "M140 S60", "M106 S255", "M107", "M220 S50"]);
    expect(await err(p.setNozzle(300))).toMatch(/270/);
    expect(await err(p.setBed(121))).toMatch(/120/);
    expect(await err(p.setNozzle(NaN))).toMatch(/0 °C or more/);
    expect(await err(p.setFan(NaN))).toMatch(/not a fan/);
    expect(await err(p.setSpeed("warp" as never))).toMatch(/not a speed/);
    expect(srv.scripts().length).toBe(5);
    p.dispose();
  });
  it("light: macro on, wled off by RPC (tolerating the broken read-back), local state", async () => {
    const { p, srv } = await rig();
    await p.setLight(false);
    expect(srv.calls.find((c) => c.method === "machine.wled.off")!.params).toEqual({ chamber: "" });
    expect(p.get().light).toBe(false);
    srv.handlers["machine.wled.off"] = () => { throw new Error("'StripHttp' object has no attribute 'brightness'"); };
    await p.setLight(false);
    await p.setLight(true);
    expect(srv.scripts()).toEqual(["IDLE_CHAMBER_LIGHT"]);
    expect(p.get().light).toBe(true);
    srv.handlers["machine.wled.off"] = () => { throw new Error("no such strip"); };
    expect(await err(p.setLight(false))).toMatch(/no such strip/);
    expect(p.get().light).toBe(true);
    p.dispose();
  });
  it("follows the light and the spool when something else changes them", async () => {
    const { p, srv } = await rig((s) => { s.handlers["server.config"] = () => ({ config: { "wled chamber": { address: "strip.test", port: 80, protocol: "http" } } }); });
    let answers = true;
    vi.stubGlobal("fetch", async (url: string) => { expect(url).toBe("http://strip.test:80/json/state"); if (!answers) throw new Error("gone"); return { json: async () => ({ on: false }) }; });
    srv.db["pretty_screen/spool"] = { brand: "eSUN", type: "PETG", colourName: "Blue", colour: "#2f74d0", nozzle: 245 };
    await vi.waitFor(() => { expect(p.get().light).toBe(false); expect(p.get().spool?.type).toBe("PETG"); }, { timeout: 4500 });
    answers = false;
    expect(await err(p.setLight(true))).toMatch(/does not answer/);
    expect(srv.scripts()).toEqual([]);
    vi.unstubAllGlobals();
    p.dispose();
  });
  it("light without the chamber macro uses the nozzle LED macros, and is refused with neither", async () => {
    const a = await rig((s) => { s.macros = ["set_nozzle_leds_on", "set_nozzle_leds_off"]; });
    await a.p.setLight(false); await a.p.setLight(true);
    expect(a.srv.scripts()).toEqual(["set_nozzle_leds_off", "set_nozzle_leds_on"]);
    a.p.dispose();
    const b = await rig((s) => { s.macros = []; });
    expect(await err(b.p.setLight(true))).toMatch(/no light/);
    b.p.dispose();
  });
  it("clear sends SDCARD_RESET_FILE only after a finished print; restart is FIRMWARE_RESTART", async () => {
    const { p, srv, tick } = await rig();
    await p.clear();
    expect(srv.scripts()).toEqual([]);
    srv.update({ print_stats: { filename: "a.gcode", state: "complete" } }); await tick(300);
    await p.clear();
    expect(srv.scripts()).toEqual(["SDCARD_RESET_FILE"]);
    await p.restart();
    expect(srv.count("printer.firmware_restart")).toBe(1);
    p.dispose();
  });
});

describe("filament", () => {
  it("load: heats to the hotter spool, follows the steps forward, saves the spool only after success", async () => {
    let done!: () => void;
    const { p, srv, tick } = await rig((s) => { s.db["pretty_screen/spool"] = { ...SPOOL, type: "PLA+", nozzle: 220 }; s.status.toolhead.homed_axes = ""; });
    srv.handlers["printer.gcode.script"] = () => new Promise<J>((r) => { done = () => r({}); });
    const next: Spool = { ...SPOOL, type: "PETG", nozzle: 255, colourName: "Blue" };
    await go(p.load(next));
    expect(srv.scripts()).toEqual(["LOAD_FILAMENT TEMP=255"]);
    expect(p.get().filament).toMatchObject({ kind: "load", heatTo: 255, step: "home", steps: ["home", "heat", "feed", "purge", "wipe", "done"] });
    srv.update({ toolhead: { homed_axes: "xyz" } }); await tick(300);
    expect(p.get().filament!.step).toBe("heat");
    srv.update({ extruder: { temperature: 255, target: 255 }, gcode_move: { position: [0, 0, 0, 20] }, motion_report: { live_extruder_velocity: 5 } }); await tick(300);
    expect(p.get().filament!.step).toBe("feed");
    srv.update({ gcode_move: { position: [0, 0, 0, 90] } }); await tick(300);
    expect(p.get().filament!.step).toBe("purge");
    srv.update({ gcode_move: { position: [0, 0, 0, 150] } }); await tick(300);
    expect(p.get().filament!.step).toBe("wipe");
    srv.update({ gcode_move: { position: [0, 0, 0, 140] } }); await tick(300);
    expect(p.get().filament!.step).toBe("done");
    expect(srv.db["pretty_screen/spool"].type).toBe("PLA+");
    expect(await err(p.unload())).toMatch(/finish/);
    done(); await tick(300);
    expect(srv.db["pretty_screen/spool"]).toEqual(next);
    expect(p.get().spool).toEqual(next); expect(p.get().filament).toBeNull();
    p.dispose();
  });
  it("load failure keeps the old spool and tells the person", async () => {
    const { p, srv, troubles, tick } = await rig((s) => { s.db["pretty_screen/spool"] = SPOOL; });
    let fail!: (e: Error) => void;
    srv.handlers["printer.gcode.script"] = () => new Promise((_, rej) => { fail = rej; });
    await go(p.load({ ...SPOOL, colourName: "Blue" }));
    fail(new Error("Pick a TEMP from 190 to 270.")); await tick(300);
    expect(troubles).toEqual(["Loading failed: Pick a TEMP from 190 to 270."]);
    expect(p.get().spool).toEqual(SPOOL); expect(srv.db["pretty_screen/spool"]).toEqual(SPOOL);
    expect(p.get().filament).toBeNull();
    p.dispose();
  });
  it("unload uses the spool's nozzle temperature (240 without one), saves null on success; refuses while printing", async () => {
    const { p, srv, tick } = await rig((s) => { s.db["pretty_screen/spool"] = SPOOL; });
    await p.unload(); await tick(300);
    expect(srv.scripts()).toEqual(["UNLOAD_FILAMENT TEMP=220"]);
    expect(p.get().spool).toBeNull(); expect("pretty_screen/spool" in srv.db).toBe(false);
    await p.unload();
    expect(srv.scripts()[1]).toBe("UNLOAD_FILAMENT TEMP=240");
    srv.update({ print_stats: { filename: "a.gcode", state: "printing" } }); await tick(300);
    expect(await err(p.unload())).toMatch(/Pause the print/);
    expect(await err(p.load(SPOOL))).toMatch(/Pause the print/);
    p.dispose();
  });
  it("checks temperatures like the macro does", async () => {
    const { p } = await rig();
    expect(await err(p.load({ ...SPOOL, nozzle: 180 }))).toMatch(/at least 190/);
    expect(await err(p.load({ ...SPOOL, nozzle: 280 }))).toMatch(/270/);
    expect(await err(p.load({ ...SPOOL, type: "Gold" as never }))).toMatch(/not valid/);
    p.dispose();
  });
  it("paused: the list has no wipe and loading works from the paused state", async () => {
    const { p, srv } = await rig((s) => { s.status.print_stats.state = "paused"; s.status.print_stats.filename = "a.gcode"; s.status.pause_resume.is_paused = true; });
    srv.handlers["printer.gcode.script"] = () => new Promise(() => {});
    await go(p.load(SPOOL));
    expect(p.get().filament!.steps).toEqual(["heat", "feed", "purge", "done"]);
    p.dispose();
  });
  it("a screen that reloads during a load picks it up from the console history and the saved run, and saves the spool when it ends", async () => {
    const { p, srv, tick } = await rig((s) => {
      s.store = [{ message: "LOAD_FILAMENT TEMP=255", type: "command", time: 1 }];
      s.db["pretty_screen/run"] = { kind: "load", spool: { ...SPOOL, colourName: "Blue" }, e0: 10, at: 1 };
      s.status.extruder.target = 255; s.status.extruder.temperature = 255; s.status.gcode_move.position = [0, 0, 0, 70]; s.status.motion_report.live_extruder_velocity = 3.5;
    });
    expect(p.get().filament).toMatchObject({ kind: "load", step: "purge", heatTo: 255, spool: { colourName: "Blue" } });
    srv.push("notify_gcode_response", ["Filament loaded."]); await tick(300);
    expect(p.get().filament).toBeNull();
    expect(p.get().spool?.colourName).toBe("Blue");
    p.dispose();
  });
  it("a load that already ended while the screen was off is not shown, and one that failed is not saved", async () => {
    const a = await rig((s) => { s.store = [{ message: "LOAD_FILAMENT TEMP=255", type: "command", time: 1 }, { message: "Filament loaded.", type: "response", time: 2 }]; s.status.extruder.target = 255; });
    expect(a.p.get().filament).toBeNull(); a.p.dispose();
    const b = await rig((s) => { s.store = [{ message: "UNLOAD_FILAMENT TEMP=255", type: "command", time: 1 }]; s.status.extruder.target = 255; s.status.motion_report.live_extruder_velocity = -3; });
    expect(b.p.get().filament).toMatchObject({ kind: "unload", step: "pull" });
    b.srv.push("notify_gcode_response", ["!! Pick a TEMP from 190 to 270."]); await b.tick(300);
    expect(b.p.get().filament).toBeNull(); expect(b.troubles[0]).toMatch(/Unloading failed/);
    b.p.dispose();
  });
  it("a finished one whose macro says so with echo: is not picked up, nor an old one during a print (November, 2026-12-29)", async () => {
    const a = await rig((s) => { s.store = [{ message: "UNLOAD_FILAMENT TEMP=205", type: "command", time: 1 }, { message: "echo: Filament unloaded. Pull it out of the extruder.", type: "response", time: 2 }]; s.status.extruder.target = 205; });
    expect(a.p.get().filament).toBeNull(); a.p.dispose();
    const b = await rig((s) => { s.store = [{ message: "LOAD_FILAMENT TEMP=220", type: "command", time: 1 }]; s.status.extruder.target = 220; s.status.print_stats.state = "printing"; });
    expect(b.p.get().filament).toBeNull(); b.p.dispose();
  });
});

describe("spool database", () => {
  it("saveSpool validates, writes, and null deletes", async () => {
    const { p, srv } = await rig();
    expect(await err(p.saveSpool({ ...SPOOL, colour: "red" }))).toMatch(/not valid/);
    await p.saveSpool(SPOOL);
    expect(srv.db["pretty_screen/spool"]).toEqual(SPOOL);
    await p.saveSpool(null);
    expect(p.get().spool).toBeNull();
    p.dispose();
  });
});

describe("connection", () => {
  it("resubscribes and re-reads the spool after Klipper restarts", async () => {
    const { p, srv, tick } = await rig();
    srv.push("notify_klippy_disconnected"); await tick(100);
    expect(p.get().link).toBe("connecting");
    srv.db["pretty_screen/spool"] = SPOOL;
    srv.push("notify_klippy_ready"); await tick(300);
    expect(srv.count("printer.objects.subscribe")).toBe(2);
    expect(p.get().link).toBe("online");
    p.dispose();
  });
  it("starts while Klipper is still starting, then comes up", async () => {
    const { p, srv, tick } = await rig((s) => { s.klippy = "startup"; });
    expect(p.get()).toMatchObject({ link: "connecting", phase: "idle" });
    expect(await err(p.setFan(5))).toMatch(/restarting/);
    srv.klippy = "ready";
    await tick(3500);
    expect(p.get()).toMatchObject({ link: "online" });
    expect(srv.count("printer.objects.subscribe")).toBe(1);
    p.dispose();
  });
  it("goes offline when the socket closes and reconnects with backoff", async () => {
    const { p, srv, tick } = await rig();
    srv.sock().close();
    expect(p.get().link).toBe("offline");
    expect(await err(p.setFan(5))).toMatch(/not connected/);
    await tick(1100);
    expect(srv.sockets.length).toBe(2); expect(p.get().link).toBe("online");
    p.dispose();
  });
  it("notices a half-dead socket that never answers a ping", async () => {
    const { p, srv, tick } = await rig();
    srv.silent = true;
    await tick(10_000 + 8_100);
    expect(p.get().link).toBe("offline");
    srv.silent = false;
    await tick(1100);
    expect(srv.sockets.length).toBe(2); expect(p.get().link).toBe("online");
    p.dispose();
  });
  it("takes wifi details from the kiosk event", async () => {
    const target = new EventTarget();
    vi.stubGlobal("addEventListener", target.addEventListener.bind(target));
    vi.stubGlobal("removeEventListener", target.removeEventListener.bind(target));
    const { p, tick } = await rig();
    target.dispatchEvent(new CustomEvent("host-wifi", { detail: { ssid: "Makerspace", bars: 9 } })); await tick(300);
    expect(p.get().network).toMatchObject({ ssid: "Makerspace", bars: 4 });
    p.dispose();
    vi.unstubAllGlobals();
  });
});

describe("commands page", () => {
  it("lists macros without hidden ones, with descriptions and plain defaults only", async () => {
    const { p } = await rig();
    const m = await p.macros();
    expect(m.map((x) => x.name)).toEqual(["G32", "IDLE_CHAMBER_LIGHT", "LOAD_FILAMENT", "PAUSE", "PRINTING_CHAMBER_LIGHT", "UNLOAD_FILAMENT"]);
    expect(m.find((x) => x.name === "LOAD_FILAMENT")).toEqual({ name: "LOAD_FILAMENT", description: "Load it", params: [{ name: "TEMP", value: "" }, { name: "X", value: "hi" }, { name: "Y", value: "5" }, { name: "Z", value: "" }] });
    p.dispose();
  });
  it("send takes one line, refuses others, and works while Klipper is in error only for restarts", async () => {
    const { p, srv, tick } = await rig();
    expect(await err(p.send("  "))).toMatch(/Type a command/);
    expect(await err(p.send("M105\nM112"))).toMatch(/one line/);
    await p.send("M117 hi");
    expect(srv.scripts()).toEqual(["M117 hi"]);
    expect(p.console().at(-1)).toMatchObject({ kind: "sent", text: "M117 hi" });
    srv.update({ webhooks: { state: "shutdown", state_message: "boom" } }); await tick(300);
    expect(await err(p.send("G28"))).toMatch(/not ready/);
    await p.send("firmware_restart");
    expect(srv.count("printer.firmware_restart")).toBe(1);
    p.dispose();
  });
  it("an emergency stop never goes as G-code, which would wait behind a running macro", async () => {
    const { p, srv } = await rig();
    await go(p.send("M112"));
    expect(srv.count("printer.emergency_stop")).toBe(1);
    expect(srv.scripts()).toEqual([]);
    p.dispose();
  });
  it("a print typed into the console needs a saved filament too", async () => {
    const { p, srv } = await rig();
    await go(p.saveSpool(null));
    for (const line of ["SDCARD_PRINT_FILE FILENAME=a.gcode", "M24"]) expect(await err(go(p.send(line)))).toMatch(/Set the filament first/);
    expect(srv.scripts()).toEqual([]);
    p.dispose();
  });
  it("console shows replies, errors, drops temperature reports, and merges commands from other programs while listened to", async () => {
    const { p, srv, tick } = await rig((s) => { s.store = [{ message: "G28", type: "command", time: 1 }, { message: "ok", type: "response", time: 2 }, { message: "// homed", type: "response", time: 3 }]; });
    const seen = vi.fn();
    const off = p.onConsole(seen);
    await tick(100);
    expect(p.console().map((l) => [l.kind, l.text])).toEqual([["sent", "G28"], ["reply", "// homed"]]);
    srv.push("notify_gcode_response", ["ok T:21.0 /0.0 B:21.0 /0.0"]);
    srv.push("notify_gcode_response", ["!! bad"]);
    srv.store.push({ message: "M117 from fluidd", type: "command", time: 4 });
    await tick(2100);
    expect(p.console().map((l) => l.text)).toEqual(["G28", "// homed", "M117 from fluidd", "bad"]);
    const calls = srv.count("server.gcode_store");
    off(); await tick(5000);
    expect(srv.count("server.gcode_store")).toBe(calls);
    p.dispose();
  });
  it("running() reads a small window by Range, drops partial lines, and gives up if Range is ignored", async () => {
    const text = Array.from({ length: 400 }, (_, i) => `G1 X${i}`).join("\n") + "\n";
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: J) => {
      calls.push(url);
      const m = /bytes=(\d+)-(\d+)/.exec(init.headers.Range)!;
      const body = new TextEncoder().encode(text.slice(Number(m[1]), Number(m[2]) + 1));
      return new Response(body, { status: 206 });
    });
    const pos = text.indexOf("G1 X200");
    const { p, srv, tick } = await rig((s) => { s.status.virtual_sdcard.file_size = text.length; s.status.virtual_sdcard.file_position = pos; s.status.print_stats.filename = "sub/b c.gcode"; s.status.print_stats.state = "printing"; s.status.display_status.message = "Printer goes brr"; });
    const r = (await p.running())!;
    expect(calls[0]).toBe("http://pi:7125/server/files/gcodes/sub/b%20c.gcode");
    expect(r.lines[r.now]).toBe("G1 X200");
    expect(r.lines.every((l) => /^G1 X\d+$/.test(l))).toBe(true);
    srv.update({ print_stats: { state: "paused" } }); await tick(300);
    expect(await p.running()).not.toBeNull();
    vi.stubGlobal("fetch", async () => new Response(text, { status: 200 }));
    expect(await p.running()).toBeNull();
    srv.update({ print_stats: { state: "complete" } }); await tick(300);
    expect(await p.running()).toBeNull();
    p.dispose();
    vi.unstubAllGlobals();
  });
});
