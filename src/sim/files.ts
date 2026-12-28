import type { FilamentType, PrintFile, PrintObject, PrinterId } from "../logic/contract";
import { COLOURS, kindOf } from "../logic/filaments";
import { SHAPES, thumb } from "./thumb";

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s: string) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

// [name, family as a slicer writes it]
const BASES: [string, string][] = [
  ["Benchy", "PLA"], ["Phone stand", "PLA"], ["Cable clip", "PLA"], ["Raspberry Pi 4 case", "PETG"], ["Stealthburner fan duct", "ABS"],
  ["Keyhole hanger", "PLA"], ["Name tag", "PLA"], ["Spool holder", "PLA"], ["Gridfinity bin 3x2x6", "PLA"], ["Drawer organiser", "PLA"],
  ["Hex bit holder", "PETG"], ["Headphone hook", "PLA"], ["Plant pot", "PLA-S"], ["Pot saucer", "PLA"], ["Door stop", "PETG"],
  ["Soap dish", "PETG"], ["Wall bracket", "PETG"], ["Calibration cube", "PLA"], ["Temp tower", "PLA"], ["Belt clip", "PETG"],
  ["Bike light mount", "PETG"], ["Gear 24T", "PETG"], ["Planetary gearbox", "PETG"], ["Bearing holder", "PLA"], ["Servo mount", "PLA"],
  ["Arduino case", "PLA"], ["ESP32 box", "PLA"], ["Battery holder 18650", "PLA"], ["Drone arm", "PA-CF"], ["Camera mount", "ABS"],
  ["Tool tray", "PLA"], ["Screwdriver rack", "PLA"], ["Caliper stand", "PLA"], ["Filament guide", "PLA"], ["Spool adapter", "PLA"],
  ["Chess pawn", "PLA-S"], ["Dice tower", "PLA"], ["Card holder", "PLA"], ["Coaster", "PLA"], ["Keychain", "PLA"],
  ["Cookie cutter", "PLA"], ["Lid for jar", "PETG"], ["Coat hook", "PETG"], ["Laptop riser", "PETG"], ["Monitor foot", "ABS"],
  ["TPU gasket", "TPU"], ["Phone bumper", "TPU"], ["Flexi dragon", "PLA"], ["Vase twist", "PLA-S"], ["Lithophane lamp", "PLA"],
  ["Robot chassis", "PETG"], ["Wheel 60mm", "TPU"], ["Motor mount", "ABS"], ["Pulley GT2", "PA-CF"], ["Fan shroud", "ABS"],
  ["Hinge", "PLA"], ["Latch", "PLA"], ["Handle", "PETG"], ["Knob", "PLA"], ["Stand for tablet", "PLA"], ["Poster frame", "PLA"],
];
const TAGS = ["", " v2", " v3", " x2", " x4", " 0.2mm", " - Sam", " - Priya", " - Jordan", " - Mei", " final", " test", " (fast)", " big", " small"];
const FAMILY_TYPE: Record<string, FilamentType> = { PLA: "PLA+", "PLA-S": "PLA-Silk", ABS: "ABS+", PETG: "PETG", TPU: "eTPU-95A", PA: "PA-CF", "PA-CF": "PA-CF", ASA: "ABS+" };

function one(name: string, family: string | null, rand: () => number, now: number, opts: { thumb?: boolean; nozzle?: number } = {}): PrintFile {
  const type = FAMILY_TYPE[family ?? ""] ?? "PLA+";
  const kind = kindOf(type);
  const palette = COLOURS[type];
  const col = palette[Math.floor(rand() * palette.length)]!;
  const estimate = Math.round(Math.exp(Math.log(420) + rand() * (Math.log(30000) - Math.log(420))) / 10) * 10;
  return {
    path: name.replace(/[^\w.-]+/g, "_") + ".gcode", name, family, modified: now - Math.floor(rand() * 120 * 86400000),
    estimate, grams: Math.round((estimate / 3600) * (5 + rand() * 9) * 10) / 10, layers: Math.max(15, Math.min(900, Math.round(estimate / 55) + 8)),
    colour: family === null && rand() < 0.5 ? null : col.hex, nozzleTemp: opts.nozzle ?? (family === null ? 215 : kind.nozzle), bedTemp: family === null ? 60 : kind.bed,
    thumb: opts.thumb === false ? null : thumb(col.hex, SHAPES[Math.floor(rand() * SHAPES.length)]!),
  };
}

const NOVEMBER: [string, string | null][] = [
  ["Benchy", "PLA"], ["Phone stand", "PLA"], ["Cable clip x4", "PLA"], ["Gridfinity bin 3x2x6", "PLA"], ["Door stop", "PETG"], ["Fan duct", "ABS"], ["Mystery bracket", null],
];

export function makeFiles(id: PrinterId, count: number, now: number): PrintFile[] {
  const rand = mulberry32(id === "aden" ? 7 : 11);
  if (id === "november") return NOVEMBER.map(([n, f], i) => one(n, f, rand, now, { thumb: i !== 6 }));
  const out: PrintFile[] = [];
  const seen = new Set<string>();
  while (out.length < count - 4) {
    const [b, f] = BASES[Math.floor(rand() * BASES.length)]!;
    const name = b + TAGS[Math.floor(rand() * TAGS.length)]!;
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(one(name, f, rand, now));
  }
  // a file with no family, one with no thumbnail, one that wants more than the nozzle allows, and a many-object plate
  out.push(one("Unknown part (from a USB stick)", null, rand, now, { thumb: false }), one("Old bracket", null, rand, now), one("Hot ABS test", "ABS", rand, now, { nozzle: 280 }), one("Cable clip x6 plate", "PLA", rand, now));
  return out;
}

/** The objects on the plate for a file: the same every time, laid out inside a 350x350 bed. */
export function objectsFor(file: PrintFile): PrintObject[] {
  const h = hash(file.path);
  const x = /\bx(\d+)\b/.exec(file.name);
  const n = x ? Math.min(9, Math.max(1, Number(x[1]))) : [1, 1, 1, 1, 1, 1, 2, 3, 4, 6][h % 10]!;
  const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
  const cell = Math.min(110, 300 / Math.max(cols, rows));
  const rand = mulberry32(h);
  const base = file.name.replace(/\s*x\d+\b.*$/, "").replace(/\s*[-(].*$/, "");
  return Array.from({ length: n }, (_, i) => {
    const cx = 175 + ((i % cols) - (cols - 1) / 2) * cell, cy = 175 + (Math.floor(i / cols) - (rows - 1) / 2) * cell;
    const r = Math.max(10, cell * (0.28 + rand() * 0.14));
    const kind = Math.floor(rand() * 3);
    const outline: [number, number][] = kind === 0
      ? [[cx - r, cy - r * 0.8], [cx + r, cy - r * 0.8], [cx + r, cy + r * 0.8], [cx - r, cy + r * 0.8]]
      : Array.from({ length: kind === 1 ? 6 : 16 }, (_, k) => { const a = (k / (kind === 1 ? 6 : 16)) * Math.PI * 2; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as [number, number]; });
    return { name: n === 1 ? base : `${base} ${i + 1}`, outline: outline.map(([px, py]) => [Math.round(px * 10) / 10, Math.round(py * 10) / 10] as [number, number]), skipped: false, current: false };
  });
}
