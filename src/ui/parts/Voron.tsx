import { useEffect, useState } from "preact/hooks";
import type { PrinterState } from "../../logic/contract";
import { useNav, useP, usePrinter } from "../store";

/*
 * A Voron 2.4 seen from slightly above and to the left of its front doors, projected from real
 * proportions in mm (460 frame, 350 bed). The bed never moves; the gantry climbs. Every move is
 * linear on the drawing too, so it is one transform for Z, one for Y and one for X.
 */
const YAW = 0.5, PITCH = 0.3;
const cy = Math.cos(YAW), sy = Math.sin(YAW), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
type P3 = [x: number, y: number, z: number];
const flat = ([x, y, z]: P3): [number, number] => [x * cy + y * sy, -((y * cy - x * sy) * sp + z * cp)];
const line = (...p: P3[]) => `M${p.map((q) => flat(q).map((n) => n.toFixed(1)).join(" ")).join("L")}`;
const poly = (...p: P3[]) => `${line(...p)}Z`;
/** a circle drawn on a face that looks to the front */
const disc = (x: number, y: number, z: number, r: number) => poly(...Array.from({ length: 24 }, (_, i): P3 => [x + r * Math.cos((i * Math.PI) / 12), y, z + r * Math.sin((i * Math.PI) / 12)]));
const shift = (p: P3) => { const [x, y] = flat(p); return `translate(${x.toFixed(1)} ${y.toFixed(1)})`; };

type Tones = [top: string, front: string, right: string];
const FRAME: Tones = ["#686e76", "#454a51", "#2f3338"];
const METAL: Tones = ["#c9cdd2", "#9ba1a8", "#71777e"];
const DARK: Tones = ["#4a4f55", "#33373c", "#25282c"];

/** the three faces of a box that this view can see */
function Box({ at: [x, y, z], size: [w, d, h], tones }: { at: P3; size: P3; tones: Tones }) {
  const X = x + w, Y = y + d, Z = z + h;
  return <>
    <path d={poly([x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z])} fill={tones[0]} />
    <path d={poly([x, y, z], [X, y, z], [X, y, Z], [x, y, Z])} fill={tones[1]} />
    <path d={poly([X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z])} fill={tones[2]} />
  </>;
}

const W = 460, T = 20, DECK = 62, TOP = 520, BED = 104;
const post = (x: number, y: number) => <Box at={[x, y, DECK]} size={[T, T, TOP - DECK - T]} tones={FRAME} />;
const belt = (x: number, y: number) => <path d={line([x, y, DECK], [x, y, TOP - T])} stroke="#8b9198" stroke-width="3" />;

const BACK = <>
  <path d={poly([T, W - T, DECK], [W - T, W - T, DECK], [W - T, W - T, TOP - T], [T, W - T, TOP - T])} fill="#1d1f22" />
  <path d={poly([T, T, DECK], [T, W - T, DECK], [T, W - T, TOP - T], [T, T, TOP - T])} fill="#191b1d" />
  <path d={poly([T, T, DECK], [W - T, T, DECK], [W - T, W - T, DECK], [T, W - T, DECK])} fill="#26292c" />
</>;
const LIT = <>
  <path d={poly([T, W - T, DECK], [W - T, W - T, DECK], [W - T, W - T, TOP - T], [T, W - T, TOP - T])} fill="#6d7174" />
  <path d={poly([T, T, DECK], [T, W - T, DECK], [T, W - T, TOP - T], [T, T, TOP - T])} fill="#5b5f62" />
  <path d={poly([T, T, DECK], [W - T, T, DECK], [W - T, W - T, DECK], [T, W - T, DECK])} fill="#80858a" />
  <path d={line([40, W - T, TOP - T - 14], [W - 40, W - T, TOP - T - 14])} stroke="#fff" stroke-width="7" stroke-linecap="round" />
</>;
const INSIDE = <>
  {post(0, W - T)}{post(W - T, W - T)}{belt(40, W - 45)}{belt(W - 40, W - 45)}{belt(40, 45)}
  <Box at={[55, 55, BED - 14]} size={[350, 350, 14]} tones={["#b98a34", "#5a5f65", "#43474c"]} />
  <path d={[90, 180, 270].map((n) => line([55 + n, 55, BED], [55 + n, 405, BED]) + line([55, 55 + n, BED], [405, 55 + n, BED])).join("")} stroke="#8d6722" stroke-width="2" />
</>;
const OUTSIDE = <>
  {belt(W - 40, 45)}
  <path class="glass" d={poly([W, T, DECK], [W, W - T, DECK], [W, W - T, TOP - T], [W, T, TOP - T])} />
  {post(W - T, 0)}{post(0, 0)}
  <path class="glass" d={poly([T, 0, DECK], [W - T, 0, DECK], [W - T, 0, TOP - T], [T, 0, TOP - T])} />
  <path class="glint" d={poly([60, 0, DECK], [120, 0, DECK], [210, 0, TOP - T], [150, 0, TOP - T]) + poly([285, 0, DECK], [310, 0, DECK], [400, 0, TOP - T], [375, 0, TOP - T])} />
  <path d={line([W / 2, 0, DECK], [W / 2, 0, TOP - T])} stroke="#16181a" stroke-width="4" />
  <Box at={[W / 2 - 22, -8, 270]} size={[12, 8, 70]} tones={["var(--accent-text)", "var(--accent-text)", "var(--accent-text)"]} />
  <Box at={[W / 2 + 10, -8, 270]} size={[12, 8, 70]} tones={["var(--accent-text)", "var(--accent-text)", "var(--accent-text)"]} />
  {/* top frame, open in the middle so the gantry still shows at full height */}
  <path fill-rule="evenodd" fill={FRAME[0]} d={poly([0, 0, TOP], [W, 0, TOP], [W, W, TOP], [0, W, TOP]) + poly([T, T, TOP], [W - T, T, TOP], [W - T, W - T, TOP], [T, W - T, TOP])} />
  <path class="glass" d={poly([T, T, TOP], [W - T, T, TOP], [W - T, W - T, TOP], [T, W - T, TOP])} />
  <path d={poly([0, 0, TOP - T], [W, 0, TOP - T], [W, 0, TOP], [0, 0, TOP])} fill={FRAME[1]} />
  <path d={poly([W, 0, TOP - T], [W, W, TOP - T], [W, W, TOP], [W, 0, TOP])} fill={FRAME[2]} />
  {/* skirt, with this very screen in it */}
  <Box at={[0, 0, 6]} size={[W, W, DECK - 6]} tones={["none", "#3a3e44", "#282b2f"]} />
  <path d={poly([0, 0, DECK], [W, 0, DECK], [W, 0, DECK + 6], [0, 0, DECK + 6]) + poly([W, 0, DECK], [W, W, DECK], [W, W, DECK + 6], [W, 0, DECK + 6])} fill="#565c63" />
  <path d={poly([180, 0, 12], [280, 0, 12], [280, 0, 58], [180, 0, 58])} fill="#0e0f10" />
  <path d={poly([186, 0, 17], [194, 0, 17], [194, 0, 53], [186, 0, 53])} fill="#4a4f55" />
  <path d={poly([202, 0, 20], [272, 0, 20], [272, 0, 30], [202, 0, 30])} fill="var(--accent-text)" />
  <path d={[0, 1, 2, 3, 4, 5, 6].map((i) => line([W, 70 + i * 16, 18], [W, 70 + i * 16, 50]) + line([W, 280 + i * 16, 18], [W, 280 + i * 16, 50])).join("")} stroke="#15171a" stroke-width="6" />
</>;

const RAIL = [40, 45, BED + 38] as P3;
const HEAD = <>
  <Box at={[-30, -34, 12]} size={[60, 50, 78]} tones={["#4a4f55", "var(--accent-text)", "#25282c"]} />
  <path d={disc(0, -34, 40, 20)} fill="#1b1d1f" />
  <path d={disc(0, -34, 40, 7)} fill="#5a5f65" />
  <path d={poly([-20, -34, 70], [20, -34, 70], [14, -34, 82], [-14, -34, 82])} fill="#1b1d1f" />
</>;

/** Where to draw the toolhead: steps of 4 mm (under 3 px), kept inside the machine. Not homed yet means a neutral place. */
const spot = (s: PrinterState): string => {
  const step = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)) / 4) * 4;
  return s.position ? [step(s.position.x, 350), step(s.position.y, 350), step(s.position.z, 310)].join() : "90,130,190";
};

/**
 * Every move makes the browser paint the whole machine again, in software on the printer. So it looks at the
 * toolhead twice a second and draws only when that has changed; nothing glides in between.
 */
function useSpot(): number[] {
  const printer = usePrinter();
  const awake = useNav((n) => !n.asleep);
  const [at, setAt] = useState(() => spot(printer.get()));
  useEffect(() => { if (!awake) return; const look = () => setAt(spot(printer.get())); look(); const t = setInterval(look, 500); return () => clearInterval(t); }, [printer, awake]);
  return at.split(",").map(Number);
}

/** Follows the real toolhead: height, position, chamber light and a glowing nozzle when it is hot. */
export function Voron() {
  const [x, y, z] = useSpot();
  const lit = useP((s) => s.light);
  const hot = useP((s) => s.nozzle.now > 60);
  return (
    <svg class="voron" viewBox="-12 -628 648 700" aria-label="Voron 2.4" role="img">
      {lit ? LIT : BACK}
      {INSIDE}
      <g transform={shift([0, 0, z!])}>
        <Box at={RAIL} size={[14, 370, 18]} tones={METAL} />
        <g transform={shift([0, y!, 0])}>
          <Box at={[54, 75, BED + 38]} size={[352, 18, 20]} tones={DARK} />
          <path d={line([54, 75, BED + 50], [406, 75, BED + 50])} stroke="#b7bcc2" stroke-width="5" />
          <g transform={shift([x! + 55, 0, 0])}>
            <g transform={`translate(${flat([0, 55, BED]).map((n) => n.toFixed(1)).join(" ")})`}>
              {HEAD}
              <path d={poly([-9, -9, 12], [9, -9, 12], [3, -9, 0], [-3, -9, 0])} fill={hot ? "var(--hot)" : "#c9a45a"} />
            </g>
          </g>
        </g>
        <Box at={[406, 45, BED + 38]} size={[14, 370, 18]} tones={METAL} />
      </g>
      {OUTSIDE}
    </svg>
  );
}
