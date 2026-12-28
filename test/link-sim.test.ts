import { describe, expect, it } from "vitest";
import { rig } from "./helpers";

describe("the pretend printer's commands page", () => {
  it("lists November's macros, runs real commands and answers unknown ones like Klipper", async () => {
    const { sim, clock } = rig("november");
    const m = await sim.macros();
    expect(m.some((x) => x.name === "LOAD_FILAMENT" && x.params[0]?.name === "TEMP")).toBe(true);
    expect(m.some((x) => x.name.startsWith("_"))).toBe(false);
    let n = 0;
    const off = sim.onConsole(() => n++);
    await sim.send("M104 S200"); await sim.send("m140 S50"); await sim.send("M106 S255");
    expect(sim.get().nozzle.target).toBe(200); expect(sim.get().bed.target).toBe(50); expect(sim.get().fan).toBe(100);
    await sim.send("FOO_BAR");
    expect(sim.console().at(-1)).toMatchObject({ kind: "reply", text: '// Unknown command:"FOO_BAR"' });
    await expect(sim.send("M104 S999")).rejects.toThrow(/270/);
    expect(sim.console().at(-1)!.kind).toBe("error");
    await expect(sim.send("G28\nG28")).rejects.toThrow(/one line/);
    await expect(sim.send(" ")).rejects.toThrow();
    expect(n).toBeGreaterThan(4);
    off(); clock.seconds(1); sim.dispose();
  });
  it("running() answers only while a print is on", async () => {
    const { sim, until, clock } = rig("aden");
    expect(await sim.running()).toBeNull();
    sim.setTimeScale(50);
    await sim.saveSpool({ brand: "eSUN", type: "PLA+", colourName: "Black", colour: "#1c1c1e", nozzle: 220 });
    await sim.print((await sim.files())[0]!.path);
    expect((await sim.running())!.lines.length).toBeGreaterThan(0);
    until(() => sim.get().phase === "printing");
    const r = (await sim.running())!;
    expect(r.lines[r.now]).toBeTruthy();
    sim.dispose(); void clock;
  });
});
