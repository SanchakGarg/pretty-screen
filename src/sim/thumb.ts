import { parseHex, toHex } from "../logic/accent";

const mix = (hex: string, to: number, f: number) => toHex((parseHex(hex) ?? [128, 128, 128]).map((v) => v + (to - v) * f));
export type Shape = "cube" | "cylinder" | "slab" | "cone" | "bracket";
export const SHAPES: Shape[] = ["cube", "cylinder", "slab", "cone", "bracket"];

/** A small isometric part in the given colour, as an SVG data URI. */
export function thumb(hex: string, shape: Shape): string {
  const top = mix(hex, 255, 0.22), left = hex, right = mix(hex, 0, 0.32), edge = mix(hex, 0, 0.5);
  const poly = (pts: string, fill: string) => `<polygon points="${pts}" fill="${fill}" stroke="${edge}" stroke-width="1" stroke-linejoin="round"/>`;
  // an isometric box from its top-front-left corner
  const box = (x: number, y: number, w: number, d: number, h: number) => {
    const a = w * 0.87, b = w * 0.5, c = d * 0.87, e = d * 0.5;
    return poly(`${x},${y} ${x + a},${y - b} ${x + a - c},${y - b - e} ${x - c},${y - e}`, top) +
      poly(`${x},${y} ${x},${y + h} ${x + a},${y + h - b} ${x + a},${y - b}`, right) +
      poly(`${x},${y} ${x},${y + h} ${x - c},${y + h - e} ${x - c},${y - e}`, left);
  };
  let body = "";
  if (shape === "cube") body = box(60, 56, 38, 38, 40);
  else if (shape === "slab") body = box(66, 66, 56, 46, 12) + `<ellipse cx="52" cy="52" rx="5" ry="2.6" fill="${edge}"/><ellipse cx="72" cy="46" rx="5" ry="2.6" fill="${edge}"/>`;
  else if (shape === "bracket") body = box(60, 84, 44, 18, 8) + box(60, 62, 44, 8, 30);
  else if (shape === "cylinder")
    body = `<path d="M26 44 V84 A34 14 0 0 0 94 84 V44 Z" fill="${left}" stroke="${edge}"/><path d="M60 98 A34 14 0 0 0 94 84 V44 H60 Z" fill="${right}"/><ellipse cx="60" cy="44" rx="34" ry="14" fill="${top}" stroke="${edge}"/>`;
  else body = `<path d="M24 88 A36 14 0 0 0 96 88 L60 20 Z" fill="${left}" stroke="${edge}" stroke-linejoin="round"/><path d="M60 102 A36 14 0 0 0 96 88 L60 20 Z" fill="${right}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><ellipse cx="60" cy="104" rx="42" ry="9" fill="#000" opacity=".25"/>${body}</svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}
