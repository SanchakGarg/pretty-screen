import type { FilamentKind, FilamentType, Spool } from "./contract";

// Vorons stop at nozzle 270 and bed 120.
const mk = (type: FilamentType, family: string, nozzle: number, nozzleMin: number, nozzleMax: number, bed: number): FilamentKind =>
  ({ type, family, nozzle, nozzleMin, nozzleMax: Math.min(nozzleMax, 270), bed: Math.min(bed, 120) });

export const FILAMENTS: FilamentKind[] = [
  // from the eSUN presets in presets/filament (P2S 0.4, TPU from H2C 0.4)
  mk("PLA+", "PLA", 220, 190, 240, 55),
  mk("ABS+", "ABS", 270, 240, 280, 90),
  mk("PETG", "PETG", 255, 220, 270, 70),
  mk("eTPU-95A", "TPU", 230, 200, 250, 35),
  // no preset: eSUN's published ranges
  mk("PLA-Silk", "PLA", 215, 190, 230, 55),
  mk("PLA Luminous", "PLA", 210, 190, 230, 55),
  mk("PLA-Marble", "PLA", 210, 190, 230, 55),
  mk("eFlex TPU 87A", "TPU", 220, 200, 240, 50),
  mk("eLastic TPU 83A", "TPU", 225, 210, 240, 50),
  mk("PA-CF", "PA", 265, 250, 290, 100),
  mk("ePA12-CF", "PA", 260, 250, 280, 90),
];

export const BRANDS = ["eSUN", "SUNLU", "Bambu Lab", "Polymaker", "Generic"];

const c = (name: string, hex: string) => ({ name, hex });
const PLA = [c("Black", "#1c1c1e"), c("White", "#f2f2f0"), c("Grey", "#8a8d91"), c("Red", "#d1342f"), c("Orange", "#f08a24"), c("Yellow", "#f4cf2e"),
  c("Green", "#2f9e57"), c("Blue", "#2b6fd6"), c("Purple", "#7a4fc4"), c("Pink", "#ee7fb0"), c("Beige", "#d9c7a3")];

export const COLOURS: Record<FilamentType, { name: string; hex: string }[]> = {
  "PLA+": PLA,
  "PLA-Silk": [c("Silk Gold", "#d4a73a"), c("Silk Silver", "#b9bec4"), c("Silk Copper", "#b86f3e"), c("Silk Blue", "#3d6fb8"), c("Silk Green", "#3b9a6a"), c("Silk Purple", "#8a58b8"), c("Silk Rose", "#d78298")],
  "PLA Luminous": [c("Luminous Green", "#b8e86c"), c("Luminous Blue", "#8fd3f0"), c("Luminous Aqua", "#8fe8d6"), c("Luminous Pink", "#f0a8cc")],
  "PLA-Marble": [c("Marble Grey", "#a3a5a8"), c("Marble White", "#e6e4df"), c("Marble Beige", "#cfc3ae"), c("Marble Black", "#3a3b3e")],
  "ABS+": [c("Black", "#1c1c1e"), c("White", "#f0f0ee"), c("Grey", "#8a8d91"), c("Red", "#c9302b"), c("Blue", "#2a62c4"), c("Natural", "#e4dccb")],
  PETG: [c("Black", "#1c1c1e"), c("White", "#f0f0ee"), c("Grey", "#8a8d91"), c("Clear", "#d3e4ea"), c("Red", "#cf3a35"), c("Blue", "#2f74d0"), c("Green", "#33a05f"), c("Orange", "#ee8a2b")],
  "eTPU-95A": [c("Black", "#1c1c1e"), c("White", "#f0f0ee"), c("Clear", "#d3e4ea"), c("Red", "#cf3a35"), c("Blue", "#2f74d0")],
  "eFlex TPU 87A": [c("Black", "#1c1c1e"), c("White", "#f0f0ee"), c("Clear", "#d3e4ea"), c("Orange", "#ee8a2b")],
  "eLastic TPU 83A": [c("Black", "#1c1c1e"), c("White", "#f0f0ee"), c("Clear", "#d3e4ea")],
  "PA-CF": [c("Black", "#26262a"), c("Grey", "#5c5f64")],
  "ePA12-CF": [c("Black", "#26262a"), c("Grey", "#5c5f64")],
};

export function kindOf(type: FilamentType): FilamentKind {
  return FILAMENTS.find((k) => k.type === type) ?? FILAMENTS[0]!;
}

/** What a load heats to: the hotter of the old and new filament, so the old one melts out. */
export function loadTemp(old: Spool | null, next: Spool): number {
  return Math.max(old?.nozzle ?? 0, next.nozzle);
}
