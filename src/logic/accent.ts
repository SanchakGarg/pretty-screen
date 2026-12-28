import { DEFAULT_SETTINGS } from "./contract";

const PAGE = [0x16, 0x18, 0x1b];
const MIN = 4.6; // a little over 4.5 so rounding can't dip under

export function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = [...h].map((ch) => ch + ch).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export const toHex = (rgb: number[]) => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();

export function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: number[], b: number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function toHsl(rgb: number[]): [number, number, number] {
  const [r, g, b] = rgb.map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function fromHsl(h: number, s: number, l: number): number[] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
}

/** Colours for the whole screen from one accent. Any input colour gives readable ink and text. */
export function accentVars(hex: string): Record<`--${string}`, string> {
  const rgb = parseHex(hex) ?? parseHex(DEFAULT_SETTINGS.accent)!;
  const ink = contrast(rgb, [0, 0, 0]) >= contrast(rgb, [255, 255, 255]) ? [0, 0, 0] : [255, 255, 255];
  let text: number[] = rgb;
  if (contrast(text, PAGE) < MIN) {
    const [h, s, l] = toHsl(rgb);
    for (let step = 1; step <= 100; step++) {
      text = fromHsl(h, s, Math.min(1, l + (1 - l) * (step / 100)));
      if (contrast(text, PAGE) >= MIN) break;
    }
  }
  return {
    "--accent": toHex(rgb),
    "--accent-ink": toHex(ink),
    "--accent-soft": `rgba(${rgb.join(", ")}, 0.16)`,
    "--accent-text": toHex(text),
  };
}
