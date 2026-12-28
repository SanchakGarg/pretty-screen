import { useRef, useState } from "preact/hooks";
import { useDrag } from "./controls";

type Hsv = [h: number, s: number, v: number];
const toHex = ([h, s, v]: Hsv) => {
  const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, "0"); };
  return `#${f(5)}${f(3)}${f(1)}`.toUpperCase();
};
const toHsv = (hex: string): Hsv => {
  const n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const v = Math.max(r, g, b), c = v - Math.min(r, g, b);
  const h = c === 0 ? 0 : v === r ? ((g - b) / c + 6) % 6 : v === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return [h * 60, v === 0 ? 0 : c / v, v];
};

/** A field for how strong and how light, and a bar for the hue. Both are big enough for a thumb. */
export function ColourPicker({ colour, onChange }: { colour: string; onChange: (hex: string) => void }) {
  const [hsv, setHsv] = useState<Hsv>(() => toHsv(colour));
  const now = useRef(hsv);
  // A colour chosen elsewhere (a swatch) moves the picker; our own changes keep the hue that grey would lose.
  if (toHex(now.current) !== colour.toUpperCase()) now.current = toHsv(colour);
  const [h, s, v] = now.current;
  const set = (next: Hsv) => { now.current = next; setHsv(next); onChange(toHex(next)); };
  const field = useDrag((x, y) => set([now.current[0], x, 1 - y]));
  const bar = useDrag((x) => set([Math.min(359, x * 360), now.current[1], now.current[2]]));
  return (
    <div class="picker">
      <div class="picker-field" role="slider" aria-label="Strength and lightness" aria-valuetext={toHex([h, s, v])} style={{ backgroundColor: toHex([h, 1, 1]) }} {...field}>
        <div class="picker-dot" style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, backgroundColor: toHex([h, s, v]) }} />
      </div>
      <div class="picker-hue" role="slider" aria-label="Hue" aria-valuenow={Math.round(h)} {...bar}>
        <div class="picker-dot" style={{ left: `${(h / 360) * 100}%`, top: "50%", backgroundColor: toHex([h, 1, 1]) }} />
      </div>
    </div>
  );
}
