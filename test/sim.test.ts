import { describe, expect, it } from "vitest";
import type { PrintFile, PrinterState, Spool } from "../src/logic/contract";
import { COLOURS, kindOf } from "../src/logic/filaments";
import { createSim } from "../src/sim/sim-printer";
import { objectsFor } from "../src/sim/files";
import { FakeClock, rig } from "./helpers";

const spool = (type: Spool["type"] = "PETG", nozzle = kindOf(type).nozzle): Spool => ({ brand: "eSUN", type, colourName: "Grey", colour: COLOURS[type][0]!.hex, nozzle });
const pick = async (r: ReturnType<typeof rig>, f: (x: PrintFile) => boolean) => (await r.sim.files()).find(f)!;
const refuses = async (p: Promise<unknown>, re: RegExp) => { await expect(p).rejects.toThrow(re); await p.catch((e: Error) => expect(e.message).not.toMatch(/—|–/)); };

async function startPrint(r: ReturnType<typeof rig>, f?: (x: PrintFile) => boolean) {
  const file = await pick(r, f ?? ((x) => x.name === "Benchy" || x.family === "PLA"));
  if (!r.s().spool) await r.sim.saveSpool(spool());
  await r.sim.print(file.path);
  return file;
}
async function printing(r: ReturnType<typeof rig>) { await startPrint(r); r.until(() => r.s().phase === "printing"); }

describe("the two printers", () => {
  it("Aden and November have their own identity, files and starting spool", async () => {
    const a = rig("aden"), n = rig("november");
    expect(a.s()).toMatchObject({ id: "aden", code: "M-M0XP", network: { ip: "192.168.30.126" }, versions: { klipper: "v0.13.0" }, phase: "idle", spool: null, link: "online" });
    expect(n.s()).toMatchObject({ id: "november", code: "M-BK2A", network: { ip: "192.168.30.117" }, versions: { klipper: "v0.14.0" }, spool: { type: "PLA+" } });
    expect((await a.sim.files()).length).toBeGreaterThanOrEqual(300);
    expect((await n.sim.files()).length).toBeLessThan(12);
    expect(a.s().limits).toEqual({ x: 350, y: 350, z: 310, nozzle: 270, bed: 120 });
    expect(a.s().position).toBeNull();
  });
  it("starts connecting then goes online", () => {
    const clock = new FakeClock();
    const sim = createSim("aden", { clock });
    expect(sim.get().link).toBe("connecting");
    clock.seconds(2);
    expect(sim.get().link).toBe("online");
    sim.dispose();
  });
  it("has a mix of files, some with no family or thumbnail, and many-object plates", async () => {
    const { sim } = rig("aden");
    const fs = await sim.files();
    expect(new Set(fs.map((f) => f.path)).size).toBe(fs.length);
    expect(fs.some((f) => f.family === null)).toBe(true);
    expect(fs.some((f) => f.thumb === null)).toBe(true);
    expect(new Set(fs.map((f) => f.family)).size).toBeGreaterThan(4);
    expect(fs.filter((f) => f.thumb).every((f) => f.thumb!.startsWith("data:image/svg+xml"))).toBe(true);
    let many = 0;
    for (const f of fs) {
      const objs = objectsFor(f);
      if (objs.length > 1) many++;
      for (const o of objs) for (const [x, y] of o.outline) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(350); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(350); }
    }
    expect(many).toBeGreaterThan(10);
    expect(objectsFor(fs.find((f) => f.name === "Cable clip x6 plate")!)).toHaveLength(6);
    expect(objectsFor(fs[0]!)).toEqual(objectsFor(fs[0]!));
  });
});

describe("heating", () => {
  it("heats the nozzle to 240 in one to two minutes and the bed to 110 in several", async () => {
    const r = rig();
    await r.sim.setNozzle(240); await r.sim.setBed(110);
    const t0 = r.clock.t;
    r.until(() => r.s().nozzle.now >= 238);
    const nozzleSecs = (r.clock.t - t0) / 1000;
    expect(nozzleSecs).toBeGreaterThan(50); expect(nozzleSecs).toBeLessThan(150);
    r.until(() => r.s().bed.now >= 108);
    const bedSecs = (r.clock.t - t0) / 1000;
    expect(bedSecs).toBeGreaterThan(180); expect(bedSecs).toBeLessThan(600);
  });
  it("jitters slightly around the target, then cools toward 22", async () => {
    const r = rig();
    await r.sim.setNozzle(200);
    r.until(() => r.s().nozzle.now >= 198);
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) { r.clock.advance(500); seen.add(r.s().nozzle.now); expect(Math.abs(r.s().nozzle.now - 200)).toBeLessThan(2); }
    expect(seen.size).toBeGreaterThan(3);
    await r.sim.setNozzle(0);
    r.clock.seconds(600);
    expect(r.s().nozzle.now).toBeLessThan(40);
    r.clock.seconds(3000);
    expect(r.s().nozzle.now).toBeLessThan(23);
  });
  it("refuses temperatures over the limits", async () => {
    const { sim } = rig();
    await refuses(sim.setNozzle(271), /270/);
    await refuses(sim.setBed(121), /120/);
    await refuses(sim.setNozzle(-5), /0 °C or more/);
    await expect(sim.setNozzle(270)).resolves.toBeUndefined();
  });
});

describe("a print", () => {
  async function stagesOf(id: "aden" | "november") {
    const r = rig(id);
    await startPrint(r);
    const seen: string[] = [];
    for (let i = 0; i < 4000 && r.s().phase === "preparing"; i++) {
      r.clock.advance(500);
      const st = r.s().stage;
      if (st && seen.at(-1) !== st) seen.push(st);
    }
    return { r, seen };
  }
  it("Aden prepares in order: home, bed, nozzle 150, level, mesh, nozzle, purge", async () => {
    const { seen, r } = await stagesOf("aden");
    expect(seen).toEqual(["Homing", "Heating bed", "Heating nozzle", "Levelling gantry", "Bed mesh", "Heating nozzle", "Purging"]);
    expect(r.s().phase).toBe("printing");
    expect(r.s().stage).toBeNull();
  });
  it("November cleans the nozzle before and after the mesh", async () => {
    const { seen } = await stagesOf("november");
    expect(seen).toEqual(["Homing", "Heating bed", "Cleaning nozzle", "Heating nozzle", "Levelling gantry", "Bed mesh", "Cleaning nozzle", "Heating nozzle", "Purging"]);
  });
  it("heats the nozzle to 150 first, then to the file's temperature", async () => {
    const r = rig();
    const f = await startPrint(r);
    expect(r.s().phase).toBe("preparing");
    expect(r.s().bed.target).toBe(f.bedTemp);
    r.until(() => r.s().stage === "Heating nozzle");
    expect(r.s().nozzle.target).toBe(150);
    r.until(() => r.s().stage === "Purging");
    expect(r.s().nozzle.target).toBe(f.nozzleTemp);
    expect(r.s().nozzle.now).toBeGreaterThan(f.nozzleTemp - 3);
  });
  it("progresses, counts layers, moves the toolhead and ends done with heaters off", async () => {
    const r = rig();
    await printing(r);
    const j0 = r.s().job!;
    expect(j0.layer).toBe(1);
    r.clock.seconds(Math.min(120, j0.file.estimate / 4));
    const j1 = r.s().job!;
    expect(j1.progress).toBeGreaterThan(0);
    expect(j1.layer).toBeGreaterThan(1);
    expect(j1.remaining!).toBeLessThan(j0.remaining!);
    expect(j1.objects.filter((o) => o.current)).toHaveLength(1);
    const p1 = r.s().position!;
    r.clock.seconds(2);
    expect(r.s().position).not.toEqual(p1);
    await r.sim.setTimeScale(2000);
    r.until(() => r.s().phase === "done", 100000);
    expect(r.s()).toMatchObject({ phase: "done", nozzle: { target: 0 }, bed: { target: 0 }, homed: true });
    expect(r.s().job).toMatchObject({ progress: 1, remaining: 0 });
    await r.sim.clear();
    expect(r.s()).toMatchObject({ phase: "idle", job: null });
    expect(r.s().lastFile).not.toBeNull();
  });
  it("speed mode changes progress and the time left", async () => {
    const times: Record<string, number> = {};
    for (const mode of ["silent", "standard", "ludicrous"] as const) {
      const r = rig();
      await printing(r);
      await r.sim.setSpeed(mode);
      times[mode] = r.s().job!.remaining!;
      const p0 = r.s().job!.progress;
      r.clock.seconds(60);
      times[mode + "Gain"] = r.s().job!.progress - p0;
    }
    expect(times.silent!).toBeGreaterThan(times.standard! * 1.9);
    expect(times.ludicrous!).toBeLessThan(times.standard! * 0.65);
    expect(times.ludicrousGain!).toBeGreaterThan(times.standardGain! * 1.5);
    expect(times.silentGain!).toBeLessThan(times.standardGain! * 0.6);
  });
  it("time scale makes things happen faster", async () => {
    const r = rig();
    r.sim.setTimeScale(10);
    await r.sim.setNozzle(200);
    r.clock.seconds(15);
    expect(r.s().nozzle.now).toBeGreaterThan(190);
  });
  it("skips objects but never the last one", async () => {
    const r = rig();
    await printing(r); await r.sim.stop(); r.until(() => r.s().phase === "cancelled"); await r.sim.clear();
    const f = await pick(r, (x) => x.name === "Cable clip x6 plate");
    await r.sim.print(f.path);
    const names = r.s().job!.objects.map((o) => o.name);
    expect(names).toHaveLength(6);
    for (const n of names.slice(0, 5)) await r.sim.skipObject(n);
    await refuses(r.sim.skipObject(names[5]!), /last object/);
    await refuses(r.sim.skipObject(names[0]!), /already skipped/);
    await refuses(r.sim.skipObject("nope"), /not in this print/);
    r.until(() => r.s().phase === "printing");
    expect(r.s().job!.objects.find((o) => o.current)!.name).toBe(names[5]);
  });
  it("refuses a file that needs more than the nozzle can do, and unknown files", async () => {
    const r = rig();
    const hot = await pick(r, (x) => x.nozzleTemp > 270);
    await refuses(r.sim.print(hot.path), /280 °C.*270/);
    await refuses(r.sim.print("nothing.gcode"), /not on this printer/);
    expect(r.s().phase).toBe("idle");
  });
  it("refuses to print until a filament is saved", async () => {
    const r = rig("aden");
    const f = await pick(r, (x) => x.family === "PLA");
    await refuses(r.sim.print(f.path), /Set the filament first/);
    expect(r.s().phase).toBe("idle");
    await r.sim.saveSpool(spool("PLA+"));
    await r.sim.print(f.path);
    expect(r.s().phase).toBe("preparing");
  });
  it("finishSoon skips ahead, even from the preparing stage", async () => {
    const r = rig();
    await startPrint(r);
    r.sim.finishSoon();
    expect(r.s().phase).toBe("printing");
    r.until(() => r.s().phase === "done");
  });
});

describe("pause, resume, stop", () => {
  it("pause lifts and parks at the rear, resume goes back", async () => {
    const r = rig();
    await printing(r);
    r.clock.seconds(30);
    const before = r.s().position!, layerBefore = r.s().job!.layer;
    await r.sim.pause();
    expect(r.s().stage).toBe("Pausing");
    r.until(() => r.s().phase === "paused");
    const parked = r.s().position!;
    expect(parked.y).toBeGreaterThan(300);
    expect(parked.z).toBeGreaterThan(before.z + 5);
    expect(r.s().stage).toBeNull();
    const p = r.s().job!.progress;
    r.clock.seconds(30);
    expect(r.s().job!.progress).toBe(p);
    await r.sim.resume();
    expect(r.s().stage).toBe("Resuming");
    r.until(() => r.s().phase === "printing");
    expect(r.s().job!.layer).toBeGreaterThanOrEqual(layerBefore);
    expect(Math.abs(r.s().position!.z - before.z)).toBeLessThan(2);
  });
  it("stop turns heaters off, keeps it homed, and can start another print after clear", async () => {
    const r = rig();
    await printing(r);
    await r.sim.stop();
    expect(r.s().stage).toBe("Cancelling");
    r.until(() => r.s().phase === "cancelled");
    expect(r.s()).toMatchObject({ nozzle: { target: 0 }, bed: { target: 0 }, homed: true, fan: 0 });
    expect(r.s().position!.y).toBeGreaterThan(300);
    await r.sim.clear();
    await startPrint(r);
    expect(r.s().phase).toBe("preparing");
  });
  it("can be stopped while preparing", async () => {
    const r = rig();
    await startPrint(r);
    r.clock.seconds(5);
    await r.sim.stop();
    r.until(() => r.s().phase === "cancelled");
    expect(r.s().nozzle.target).toBe(0);
  });
  it("refuses sensible things", async () => {
    const r = rig();
    await refuses(r.sim.pause(), /no print/);
    await refuses(r.sim.resume(), /not paused/);
    await refuses(r.sim.stop(), /no print/);
    await startPrint(r);
    await refuses(r.sim.pause(), /Wait for the print to start/);
    await refuses(r.sim.print("x.gcode"), /already running/);
    r.until(() => r.s().phase === "printing");
    await refuses(r.sim.print("x.gcode"), /already running/);
    await r.sim.pause();
    await refuses(r.sim.stop(), /finish moving/);
    await refuses(r.sim.pause(), /no print|already/);
  });
});

describe("moving by hand", () => {
  it("homes, then jogs within limits", async () => {
    const r = rig();
    await refuses(r.sim.jog("x", 10), /Home the printer first/);
    await refuses(r.sim.home("z"), /Home X and Y first/);
    await r.sim.home();
    expect(r.s()).toMatchObject({ stage: "Homing", moving: true });
    r.until(() => r.s().homed);
    expect(r.s()).toMatchObject({ moving: false, stage: null, position: { x: 175, y: 175 } });
    await r.sim.jog("x", 50);
    expect(r.s().moving).toBe(true);
    await refuses(r.sim.jog("y", 10), /finish moving/);
    r.until(() => !r.s().moving);
    expect(r.s().position!.x).toBe(225);
    await r.sim.jog("x", 500);
    r.until(() => !r.s().moving);
    expect(r.s().position!.x).toBe(350);
    await refuses(r.sim.jog("x", 10), /limit/);
    await r.sim.jog("z", 1000); r.until(() => !r.s().moving);
    expect(r.s().position!.z).toBe(310);
    await r.sim.jog("y", -1000); r.until(() => !r.s().moving);
    expect(r.s().position!.y).toBe(0);
  });
  it("levels the gantry (homing first if needed)", async () => {
    const r = rig();
    await r.sim.level();
    r.until(() => r.s().stage === "Levelling gantry");
    expect(r.s().moving).toBe(true);
    r.until(() => r.s().stage === null);
    expect(r.s()).toMatchObject({ homed: true, moving: false });
  });
  it("won't jog or home while printing or paused", async () => {
    const r = rig();
    await printing(r);
    await refuses(r.sim.home(), /Not while a print/);
    await refuses(r.sim.jog("x", 1), /Not while a print/);
    await refuses(r.sim.level(), /Not while a print/);
    await r.sim.pause(); r.until(() => r.s().phase === "paused");
    await refuses(r.sim.jog("x", 1), /Not while a print/);
  });
});

describe("loading and unloading", () => {
  const stepsSeen = async (r: ReturnType<typeof rig>) => {
    const seen: string[] = [];
    for (let i = 0; i < 4000 && r.s().filament; i++) {
      r.clock.advance(500);
      const st = r.s().filament?.step;
      if (st && seen.at(-1) !== st) seen.push(st);
    }
    return seen;
  };
  it("Aden loads at the front with no bucket or wipe, heats to the hotter temperature, saves the spool and turns the heater off", async () => {
    const r = rig("aden");
    await r.sim.saveSpool(spool("PLA+"));
    await r.sim.load(spool("PETG"));
    expect(r.s().filament).toMatchObject({ kind: "load", step: "home", heatTo: 240 });
    expect(r.s().filament!.steps).toEqual(["home", "heat", "feed", "purge", "done"]);
    expect(r.s().spool!.type).toBe("PLA+");
    expect(await stepsSeen(r)).toEqual(["home", "heat", "feed", "purge", "done"]);
    expect(r.s().position).toMatchObject({ y: 30 });
    expect(r.s()).toMatchObject({ filament: null, nozzle: { target: 0 }, spool: { type: "PETG" } });
  });
  it("skips homing when already homed; November purges into the bucket and wipes", async () => {
    const r = rig("november");
    await r.sim.home(); r.until(() => r.s().homed);
    await r.sim.load(spool("PLA+"));
    expect(r.s().filament!.steps).toEqual(["heat", "feed", "purge", "wipe", "done"]);
    expect(r.s().position).toBeTruthy();
    expect(await stepsSeen(r)).toEqual(["heat", "feed", "purge", "wipe", "done"]);
    expect(r.s().position!.y).toBeGreaterThan(300);
    expect(r.s().nozzle.target).toBe(0);
  });
  it("unload ends with no spool, and it is saved", async () => {
    const r = rig("november");
    await r.sim.unload();
    expect(r.s().filament).toMatchObject({ kind: "unload", spool: null, heatTo: 205 });
    expect(await stepsSeen(r)).toEqual(["home", "heat", "purge", "wipe", "pull", "done"]);
    expect(r.s().spool).toBeNull();
    expect(JSON.parse(r.store.get("pretty-screen.spool.november")!)).toBeNull();
  });
  it("Aden unload has no purge or wipe", async () => {
    const r = rig("aden");
    await r.sim.saveSpool(spool("PETG"));
    await r.sim.unload();
    expect(r.s().filament!.steps).toEqual(["home", "heat", "pull", "done"]);
  });
  it("refuses a load during a print but allows it when paused, leaving the heater on", async () => {
    const r = rig("november");
    await printing(r);
    await refuses(r.sim.load(spool("PLA+")), /Pause the print first/);
    await refuses(r.sim.unload(), /Pause the print first/);
    await r.sim.pause(); r.until(() => r.s().phase === "paused");
    await r.sim.load(spool("PETG"));
    expect(r.s().filament!.steps).toEqual(["heat", "feed", "purge", "done"]);
    await refuses(r.sim.stop(), /filament change/);
    await refuses(r.sim.resume(), /finish moving/);
    await stepsSeen(r);
    expect(r.s().spool!.type).toBe("PETG");
    expect(r.s().nozzle.target).toBe(240);
    expect(r.s().phase).toBe("paused");
    await r.sim.resume();
    r.until(() => r.s().phase === "printing");
    expect(r.s().nozzle.target).toBe(kindOf("PLA+").nozzle);
  });
  it("refuses a temperature out of range", async () => {
    const r = rig();
    await refuses(r.sim.load(spool("PETG", 280)), /270/);
    await refuses(r.sim.load(spool("PLA+", 150)), /190/);
    await r.sim.saveSpool(spool("PETG", 255));
    await expect(r.sim.load(spool("PLA+", 150))).resolves.toBeUndefined();
  });
  it("won't start a print or a second load during a load", async () => {
    const r = rig("november");
    await r.sim.load(spool("PETG"));
    await refuses(r.sim.print("Benchy.gcode"), /filament change/);
    await refuses(r.sim.load(spool("PETG")), /finish moving/);
    await refuses(r.sim.setNozzle(200), /filament change/);
  });
  it("saveSpool changes details without moving anything", async () => {
    const r = rig("aden");
    await r.sim.saveSpool(spool("ABS+"));
    expect(r.s().spool!.type).toBe("ABS+");
    expect(r.s().filament).toBeNull();
    await r.sim.saveSpool(null);
    expect(r.s().spool).toBeNull();
  });
  it("keeps the saved spool per printer across a new simulator", async () => {
    const clock = new FakeClock(), r = rig("aden");
    await r.sim.saveSpool(spool("PETG"));
    const again = createSim("aden", { clock, store: r.store });
    expect(again.get().spool!.type).toBe("PETG");
    const other = createSim("november", { clock, store: r.store });
    expect(other.get().spool!.type).toBe("PLA+");
    again.dispose(); other.dispose();
  });
  it("works when localStorage is blocked", async () => {
    const clock = new FakeClock();
    const sim = createSim("november", { clock });
    expect(sim.get().spool).not.toBeNull();
    await expect(sim.saveSpool(null)).resolves.toBeUndefined();
    expect(sim.get().spool).toBeNull();
    sim.dispose();
  });
});

describe("errors, restart, reset", () => {
  it("fail shows Klipper's message and blocks actions until restart", async () => {
    const r = rig();
    await printing(r);
    r.sim.fail("Heater extruder not heating at expected rate");
    expect(r.s()).toMatchObject({ phase: "error", error: "Heater extruder not heating at expected rate", nozzle: { target: 0 } });
    await refuses(r.sim.pause(), /Restart/);
    await r.sim.restart();
    expect(r.s().link).toBe("connecting");
    await refuses(r.sim.setLight(true), /restarting/);
    r.clock.seconds(4);
    expect(r.s()).toMatchObject({ link: "online", phase: "idle", error: null, homed: false, job: null });
  });
  it("reset puts everything back, including the starting spool", async () => {
    const r = rig("november");
    await r.sim.saveSpool(null);
    await r.sim.setNozzle(200);
    r.sim.reset();
    expect(r.s()).toMatchObject({ spool: { type: "PLA+" }, nozzle: { target: 0 }, phase: "idle" });
  });
});

describe("state objects and notifications", () => {
  it("returns a new state on change but keeps unchanged parts identical", async () => {
    const r = rig();
    const a = r.s();
    r.clock.seconds(1);
    expect(r.s()).toBe(a); // nothing changed at all
    await r.sim.setNozzle(100);
    const b = r.s();
    expect(b).not.toBe(a);
    expect(b.bed).toBe(a.bed);
    expect(b.network).toBe(a.network);
    expect(b.limits).toBe(a.limits);
    expect(b.versions).toBe(a.versions);
    expect(b.nozzle).not.toBe(a.nozzle);
    await printing(r);
    const j1 = r.s().job!;
    r.clock.seconds(3);
    const j2 = r.s().job!;
    expect(j2.file).toBe(j1.file);
    expect(j2.objects[0]!.outline).toBe(j1.objects[0]!.outline);
  });
  it("notifies at most about 4 times a second, and stops after unsubscribe", async () => {
    const r = rig();
    let n = 0;
    const off = r.sim.subscribe(() => n++);
    await r.sim.setNozzle(240);
    r.clock.seconds(10);
    expect(n).toBeGreaterThan(5);
    expect(n).toBeLessThanOrEqual(42);
    off();
    const before = n;
    r.clock.seconds(5);
    expect(n).toBe(before);
  });
  it("sends the latest state to listeners", async () => {
    const r = rig();
    let last: PrinterState | null = null;
    r.sim.subscribe((s) => (last = s));
    await r.sim.setLight(true);
    r.clock.seconds(1);
    expect(last).toBe(r.s());
    expect(last!.light).toBe(true);
  });
});

describe("cleanup", () => {
  it("leaves no timers behind after dispose, and stops notifying", async () => {
    const clock = new FakeClock();
    const sim = createSim("aden", { clock });
    expect(clock.timerCount).toBe(1);
    let n = 0;
    sim.subscribe(() => n++);
    await sim.setNozzle(100);
    sim.dispose();
    expect(clock.timerCount).toBe(0);
    clock.seconds(30);
    expect(n).toBeLessThanOrEqual(1);
    await expect(sim.setNozzle(50)).rejects.toThrow();
  });
});
