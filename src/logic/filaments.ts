import type { FilamentKind, FilamentType, Spool } from "./contract";

// Vorons stop at nozzle 270 and bed 120.
const mk = (type: FilamentType, family: string, nozzle: number, nozzleMin: number, nozzleMax: number, bed: number): FilamentKind =>
  ({ type, family, nozzle, nozzleMin, nozzleMax: Math.min(nozzleMax, 270), bed: Math.min(bed, 120) });

// The portal's own Voron profiles (2026-12-28), with the stock Orca value where a profile changes nothing.
export const FILAMENTS: FilamentKind[] = [
  mk("PLA+", "PLA", 205, 190, 240, 65),
  mk("PLA-Silk", "PLA", 207, 190, 240, 65),
  mk("PLA Luminous", "PLA", 220, 190, 240, 55),
  mk("PLA-Marble", "PLA", 220, 190, 240, 55),
  mk("ABS+", "ABS", 260, 240, 280, 100),
  mk("PETG", "PETG", 240, 230, 250, 65),
  mk("eTPU-95A", "TPU", 240, 200, 250, 35),
  mk("eFlex TPU 87A", "TPU", 240, 200, 250, 35),
  mk("eLastic TPU 83A", "TPU", 240, 200, 250, 35),
  // The profile says 280. Klipper shuts down past 270, so this leaves room for overshoot.
  mk("PA-CF", "PA", 265, 260, 300, 100),
  mk("ePA12-CF", "PA", 265, 260, 300, 100),
];

export const BRANDS = ["eSUN", "SUNLU", "Bambu Lab", "Polymaker", "Generic"];

const c = (name: string, hex: string) => ({ name, hex });
// The spools the makerspace has, as named on the portal.
export const COLOURS: Record<FilamentType, { name: string; hex: string }[]> = {
  "PLA+": [c("Black", "#2b2b2b"), c("Yellow", "#ffd02e"), c("White", "#f7f5ee"), c("Red", "#e5383b"), c("Orange", "#ff8c2b"), c("Green", "#37b24d"), c("Purple", "#8e5bd0"), c("Light Blue", "#7EC8E3"), c("Brown", "#7B4A2A"), c("Pink", "#F4A6C1")],
  "PLA-Silk": [c("Dragon Palace", "#1E5FB4"), c("Flaming Mountain", "#B3201E"), c("Magic Red Blue", "#C8102E"), c("Bronze", "#B08D57"), c("Violet", "#7F3FBF"), c("Gold Green Black", "#D4AF37"), c("Gold Red Green", "#CFA434")],
  "PLA Luminous": [c("Luminous Green", "#C6F36B"), c("Luminous Rainbow", "#7CFC9A")],
  "PLA-Marble": [c("Natural Grey", "#A8A49C")],
  "ABS+": [c("Black", "#2b2b2b"), c("Grey", "#9aa0a6"), c("Orange", "#ff8c2b"), c("Fire Engine Red", "#CE2029"), c("Silver", "#C0C0C0"), c("Light Blue", "#7EC8E3"), c("Purple", "#8e5bd0"), c("Brown", "#7B4A2A"), c("Natural", "#EDE4CF"), c("Blue", "#3b7dd8"), c("Yellow", "#ffd02e"), c("Pink", "#F4A6C1")],
  "PETG": [c("Yellow", "#ffd02e"), c("Red", "#e5383b"), c("Green", "#37b24d"), c("Translucent Grey", "#8C9094"), c("Blue", "#3b7dd8")],
  "eTPU-95A": [c("White", "#f7f5ee"), c("Black", "#2b2b2b"), c("Burgundy", "#800020")],
  "eFlex TPU 87A": [c("Natural", "#EDE4CF")],
  "eLastic TPU 83A": [c("Black", "#2b2b2b")],
  "PA-CF": [c("Black", "#2b2b2b")],
  "ePA12-CF": [c("Black", "#2b2b2b")],
};

export function kindOf(type: FilamentType): FilamentKind {
  return FILAMENTS.find((k) => k.type === type) ?? FILAMENTS[0]!;
}

/** What a load heats to: the hotter of the old and new filament, so the old one melts out. */
export function loadTemp(old: Spool | null, next: Spool): number {
  return Math.max(old?.nozzle ?? 0, next.nozzle);
}
