import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { PrinterState } from "../../logic/contract";
import { useNav, useP, usePrinter } from "../store";

/*
 * A drawing of a Voron 2.4: an open frame of round-ended bars, a bed that never moves and a gantry that climbs.
 * Points are in mm (460 frame, 350 bed) seen from a little above and to one side. Every move is a straight
 * line on the drawing too, so the toolhead needs one transform for each axis.
 */
const YAW = 0.5, PITCH = 0.3;
const cy = Math.cos(YAW), sy = Math.sin(YAW), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
type P3 = [x: number, y: number, z: number];
const flat = ([x, y, z]: P3): [number, number] => [x * cy + y * sy, -((y * cy - x * sy) * sp + z * cp)];
const line = (...p: P3[]) => `M${p.map((q) => flat(q).map((n) => n.toFixed(1)).join(" ")).join("L")}`;
const shift = (p: P3) => `translate(${flat(p).map((n) => n.toFixed(1)).join(" ")})`;

/** a flat shape with soft corners: the same colour runs round its edge, so draw it `soft / 2` smaller than it should look */
const Face = ({ p, fill, soft = 14 }: { p: P3[]; fill: string; soft?: number }) => <path d={`${line(...p)}Z`} fill={fill} stroke={fill} stroke-width={soft} stroke-linejoin="round" />;
const Bars = ({ d, colour, width }: { d: string; colour: string; width: number }) => <path d={d} fill="none" stroke={colour} stroke-width={width} stroke-linecap="round" stroke-linejoin="round" />;
/** dots on the front (`y` 0) or on the right side (`x` 460) of the skirt */
const Dots = ({ at }: { at: P3[] }) => <>{at.map((p) => { const [x, y] = flat(p); return <circle key={p.join()} cx={x.toFixed(1)} cy={y.toFixed(1)} r="7" fill="#1d2023" />; })}</>;

const S = 460, LOW = 84, TOP = 530, BED = 118;
const DARK = { back: "#24282c", side: "#1d2023", floor: "#2b2f34", strip: "#59606a", plate: "#c99c48", shine: "#d9b36a" };
const LIT = { back: "#c3bba8", side: "#a39c8c", floor: "#8a8578", strip: "#fffaf0", plate: "#f0bd5a", shine: "#ffd98c" };

const Room = ({ c }: { c: typeof DARK }) => <>
  <Face p={[[0, S, LOW], [S, S, LOW], [S, S, TOP], [0, S, TOP]]} fill={c.back} />
  <Face p={[[0, 0, LOW], [0, S, LOW], [0, S, TOP], [0, 0, TOP]]} fill={c.side} />
  <Face p={[[0, 0, LOW], [S, 0, LOW], [S, S, LOW], [0, S, LOW]]} fill={c.floor} />
  <Bars d={line([70, S, TOP - 34], [S - 70, S, TOP - 34])} colour={c.strip} width={12} />
  <Bars d={line([0, S, LOW], [0, S, TOP], [S, S, TOP], [S, S, LOW])} colour="#3f454c" width={18} />
  <Face p={[[62, 62, BED - 16], [398, 62, BED - 16], [398, 398, BED - 16], [62, 398, BED - 16]]} fill="#3d434a" soft={22} />
  <Face p={[[62, 62, BED], [398, 62, BED], [398, 398, BED], [62, 398, BED]]} fill={c.plate} soft={18} />
  <Bars d={line([95, 230, BED], [95, 360, BED]) + line([130, 300, BED], [130, 360, BED])} colour={c.shine} width={9} />
</>;

const FRAME = <>
  <Bars d={line([0, 0, LOW], [0, 0, TOP], [0, S, TOP]) + line([S, 0, LOW], [S, 0, TOP], [S, S, TOP])} colour="#50575f" width={24} />
  <Bars d={line([0, 0, TOP], [S, 0, TOP])} colour="#5d656e" width={24} />
  <Bars d={line([14, 0, TOP + 4], [S - 14, 0, TOP + 4])} colour="#7d858e" width={5} />
  <Bars d={line([0, 0, TOP - 40], [0, 0, TOP], [44, 0, TOP]) + line([S, 0, TOP - 40], [S, 0, TOP], [S - 44, 0, TOP])} colour="var(--accent-text)" width={26} />
  {/* skirt, with this very screen in it */}
  <Face p={[[S, 8, 14], [S, S, 14], [S, S, LOW - 8], [S, 8, LOW - 8]]} fill="#2d3136" soft={20} />
  <Face p={[[0, 0, 14], [S, 0, 14], [S, 0, LOW - 8], [0, 0, LOW - 8]]} fill="#434951" soft={24} />
  <Dots at={[30, 62, 94, 126].flatMap((x): P3[] => [[x, 0, 58], [x + 16, 0, 32], [S - x, 0, 58], [S - x - 16, 0, 32]])} />
  <Dots at={[70, 120, 170, 220, 270, 320, 370].flatMap((y): P3[] => [[S, y, 58], [S, y + 25, 32]])} />
  <Face p={[[166, -30, 8], [294, -30, 8], [294, -14, 84], [166, -14, 84]]} fill="#6b737c" soft={22} />
  <Face p={[[170, -31, 13], [290, -31, 13], [290, -15, 79], [170, -15, 79]]} fill="#131517" soft={8} />
  <Face p={[[184, -31, 32], [214, -31, 32], [214, -20, 62], [184, -20, 62]]} fill="#434951" soft={10} />
  <Bars d={line([238, -22, 62], [276, -22, 62]) + line([238, -25, 47], [262, -25, 47])} colour="#7d858e" width={6} />
  <Bars d={line([240, -29, 29], [274, -29, 29])} colour="var(--accent-text)" width={10} />
</>;

const HEAD = <>
  <Face p={[[26, -30, 22], [26, 14, 22], [26, 14, 92], [26, -30, 92]]} fill="#2a2e33" soft={16} />
  <Face p={[[-26, -30, 92], [26, -30, 92], [26, 14, 92], [-26, 14, 92]]} fill="#5d656e" soft={16} />
  <Face p={[[-14, -34, 14], [14, -34, 14], [27, -34, 34], [27, -34, 90], [-27, -34, 90], [-27, -34, 34]]} fill="var(--accent-text)" soft={18} />
  <g transform={shift([0, -34, 58])}><circle r="25" fill="#24282c" /><circle r="8" fill="#8f969e" /><path d="M0-17v3M0 14v3M-17 0h3M14 0h3" stroke="#8f969e" stroke-width="5" stroke-linecap="round" /></g>
</>;

/** Where to draw the toolhead: steps of 5 mm (about 2 px), kept inside the machine. Not homed yet means a neutral place. */
const spot = (s: PrinterState): string => {
  const step = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)) / 5) * 5;
  return s.position ? [step(s.position.x, 350), step(s.position.y, 350), step(s.position.z, 310)].join() : "175,150,150";
};

/** Looks at the toolhead twice a second and draws only when it has moved; nothing glides in between, which is cheap on the printer. */
function useSpot(): P3 {
  const printer = usePrinter();
  const awake = useNav((n) => !n.asleep);
  const [at, setAt] = useState(() => spot(printer.get()));
  useEffect(() => { if (!awake) return; const look = () => setAt(spot(printer.get())); look(); const t = setInterval(look, 500); return () => clearInterval(t); }, [printer, awake]);
  return at.split(",").map(Number) as P3;
}

const Move = ({ by, children }: { by: P3; children: ComponentChildren }) => <g transform={shift(by)}>{children}</g>;

/** Follows the real toolhead, the chamber light and a hot nozzle. Printed parts are in the accent colour. */
export function Voron() {
  const [x, y, z] = useSpot();
  const lit = useP((s) => s.light), hot = useP((s) => s.nozzle.now > 60);
  const nozzle = hot ? "var(--hot)" : "#d8ab57";
  // the cable hangs from the back of the frame to the toolhead
  const [ax, ay] = flat([230, S - 20, TOP - 20]), [bx, by] = flat([x + 55, y + 60, BED + z + 96]);
  return (
    <svg class="voron" viewBox="-20 -644 664 712" role="img" aria-label={`Voron 2.4, light ${lit ? "on" : "off"}`}>
      <Room c={lit ? LIT : DARK} />
      <Move by={[0, 0, z]}>
        <Bars d={line([22, 40, BED + 62], [22, 420, BED + 62]) + line([438, 40, BED + 62], [438, 420, BED + 62])} colour="#6b737c" width={17} />
        <Move by={[0, y, 0]}>
          <Bars d={line([24, 78, BED + 62], [436, 78, BED + 62])} colour="#a7aeb6" width={20} />
          <Bars d={line([30, 78, BED + 66], [430, 78, BED + 66])} colour="#d5d9de" width={4} />
        </Move>
      </Move>
      <path d={`M${ax.toFixed(1)} ${ay.toFixed(1)}Q${bx.toFixed(1)} ${(ay + 10).toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`} fill="none" stroke={lit ? "#fff" : "#b4bac1"} stroke-width="8" stroke-linecap="round" />
      <Move by={[x + 55, y + 60, z + BED]}>
        <Face p={[[-7, -20, 12], [7, -20, 12], [2, -20, 3], [-2, -20, 3]]} fill={nozzle} soft={5} />
        {HEAD}
      </Move>
      {FRAME}
    </svg>
  );
}
