import { describe, expect, it, vi, afterEach } from "vitest";
import { DEFAULT_SETTINGS } from "../src/logic/contract";
import type { PrintFile, Spool } from "../src/logic/contract";
import { BRANDS, COLOURS, FILAMENTS, kindOf, loadTemp } from "../src/logic/filaments";
import { checkStart } from "../src/logic/checks";
import { accentVars, contrast, parseHex } from "../src/logic/accent";
import { loadSettings, onSettings, saveSettings } from "../src/logic/settings";
import { ago, duration, grams } from "../src/logic/format";

const spool = (type: Spool["type"]): Spool => ({ brand: "eSUN", type, colourName: "Black", colour: "#000000", nozzle: kindOf(type).nozzle });
const file = (family: string | null): PrintFile => ({ path: "a.gcode", name: "a", modified: 0, estimate: 60, grams: 1, layers: 10, family, colour: null, nozzleTemp: 220, bedTemp: 55, thumb: null });

describe("filaments", () => {
  it("has all 11 types within the Voron limits", () => {
    expect(FILAMENTS).toHaveLength(11);
    for (const k of FILAMENTS) {
      expect(k.nozzleMax).toBeLessThanOrEqual(270);
      expect(k.bed).toBeLessThanOrEqual(120);
      expect(k.nozzleMin).toBeLessThanOrEqual(k.nozzle);
      expect(k.nozzle).toBeLessThanOrEqual(k.nozzleMax);
      expect(COLOURS[k.type].length).toBeGreaterThan(0);
    }
    expect(BRANDS[0]).toBe("eSUN");
  });
  it("uses the portal's Voron temperatures, short of the 270 °C shutdown", () => {
    expect(kindOf("PLA+")).toMatchObject({ nozzle: 205, nozzleMin: 190, nozzleMax: 240, bed: 65 });
    expect(kindOf("ABS+")).toMatchObject({ nozzle: 260, nozzleMax: 270, bed: 100 });
    expect(kindOf("PA-CF").nozzle).toBe(265);
  });
  it("loads at the hotter of the old and new spool", () => {
    expect(loadTemp(null, spool("PLA+"))).toBe(205);
    expect(loadTemp(spool("PETG"), spool("PLA+"))).toBe(240);
    expect(loadTemp(spool("PLA+"), spool("PETG"))).toBe(240);
  });
});

describe("checkStart", () => {
  it("compares by family and ignores case and variants", () => {
    expect(checkStart(file("PLA"), spool("PLA+"))).toBe("ok");
    expect(checkStart(file("pla-s"), spool("PLA-Silk"))).toBe("ok");
    expect(checkStart(file("TPU 95A"), spool("eFlex TPU 87A"))).toBe("ok");
    expect(checkStart(file("PA-CF"), spool("ePA12-CF"))).toBe("ok");
    expect(checkStart(file("ABS+"), spool("ABS+"))).toBe("ok");
    expect(checkStart(file("PETG"), spool("PLA+"))).toBe("mismatch");
    expect(checkStart(file("ABS"), spool("PETG"))).toBe("mismatch");
  });
  it("handles no spool and no family", () => {
    expect(checkStart(file("PLA"), null)).toBe("no-spool");
    expect(checkStart(file(null), null)).toBe("no-spool");
    expect(checkStart(file(null), spool("PETG"))).toBe("ok");
    expect(checkStart(file(""), spool("PETG"))).toBe("ok");
  });
});

describe("accent", () => {
  const PAGE = [0x16, 0x18, 0x1b];
  const check = (hex: string) => {
    const v = accentVars(hex);
    expect(contrast(parseHex(v["--accent-ink"]!)!, parseHex(v["--accent"]!)!), hex + " ink").toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseHex(v["--accent-text"]!)!, PAGE), hex + " text").toBeGreaterThanOrEqual(4.5);
    expect(v["--accent-soft"]).toMatch(/^rgba\(/);
  };
  it("is readable for every kind of colour", () => {
    ["#000000", "#FFFFFF", "#050505", "#FAFAFA", "#16181B", "#0000FF", "#FF0000", "#00FF00", "#808080", "#22C55E", "#1E3A8A", "#FDE047", "#4B0082"].forEach(check);
    for (let r = 0; r <= 255; r += 51) for (let g = 0; g <= 255; g += 51) for (let b = 0; b <= 255; b += 51) check("#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join(""));
    let seed = 1;
    for (let i = 0; i < 2000; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; check("#" + (seed & 0xffffff).toString(16).padStart(6, "0")); }
  });
  it("keeps a colour that already reads well", () => {
    expect(accentVars("#22C55E")["--accent-text"]).toBe("#22C55E");
    expect(accentVars("#22c55e")["--accent"]).toBe("#22C55E");
  });
  it("lightens a dark colour for text and leaves the accent alone", () => {
    const v = accentVars("#1E3A8A");
    expect(v["--accent"]).toBe("#1E3A8A");
    expect(v["--accent-text"]).not.toBe("#1E3A8A");
  });
  it("falls back to green on rubbish", () => {
    expect(accentVars("banana")["--accent"]).toBe(DEFAULT_SETTINGS.accent);
    expect(accentVars("#abc")["--accent"]).toBe("#AABBCC");
  });
});

describe("settings", () => {
  afterEach(() => vi.unstubAllGlobals());
  const stub = (store: Record<string, string>) => vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k] });
  it("gives defaults when nothing is saved or storage is missing", () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
  it("round-trips and tells listeners", () => {
    stub({});
    const seen: string[] = [];
    const off = onSettings((s) => seen.push(s.accent));
    saveSettings({ accent: "#ff8800", brightness: 55, sleepAfter: 5 });
    expect(loadSettings()).toEqual({ accent: "#FF8800", brightness: 55, sleepAfter: 5 });
    expect(seen).toEqual(["#FF8800"]);
    off();
    saveSettings({ ...DEFAULT_SETTINGS });
    expect(seen).toHaveLength(1);
  });
  it("survives broken stored data and clamps values", () => {
    stub({ "pretty-screen.settings": "{not json" });
    expect(loadSettings()).toEqual(expect.objectContaining({ accent: expect.any(String) }));
    stub({ "pretty-screen.settings": JSON.stringify({ accent: "red", brightness: 5000, sleepAfter: -3 }) });
    expect(loadSettings()).toEqual({ accent: DEFAULT_SETTINGS.accent, brightness: 100, sleepAfter: 0 });
    stub({ "pretty-screen.settings": JSON.stringify({ accent: "#123456", brightness: "x" }) });
    expect(loadSettings().brightness).toBe(100);
  });
  it("survives blocked storage and still remembers within the session", () => {
    const boom = () => { throw new Error("SecurityError"); };
    vi.stubGlobal("localStorage", { getItem: boom, setItem: boom, removeItem: boom });
    expect(() => loadSettings()).not.toThrow();
    expect(() => saveSettings({ accent: "#112233", brightness: 70, sleepAfter: 10 })).not.toThrow();
    expect(loadSettings().accent).toBe("#112233");
  });
  it("copes when localStorage itself is a throwing getter", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(() => loadSettings()).not.toThrow();
    expect(() => saveSettings(DEFAULT_SETTINGS)).not.toThrow();
  });
});

describe("format", () => {
  it("formats durations, grams and ages", () => {
    expect(duration(5040)).toBe("1h 24m");
    expect(duration(45)).toBe("45s");
    expect(duration(600)).toBe("10m");
    expect(duration(7200)).toBe("2h 0m");
    expect(grams(14.25)).toBe("14.3 g");
    expect(ago(2 * 86400000 + 5000)).toBe("2 days ago");
    expect(ago(1000)).toBe("just now");
    expect(ago(3600_000)).toBe("1 hour ago");
  });
});
