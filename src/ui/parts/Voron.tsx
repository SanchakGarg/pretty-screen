import type { ComponentChildren } from "preact";
import { useP } from "../store";
import { Icon } from "./Icon";

/*
 * A Voron 2.4 in ink: pale pen lines on the dark page, with hatching for the shade. It stands still; the toolhead
 * and the bed are buttons. Points are in mm (460 frame, 350 bed) seen from a little above and to one side.
 * All of it is worked out once, when the file loads, so showing it costs the printer next to nothing.
 */
const YAW = 0.5, PITCH = 0.3;
const cy = Math.cos(YAW), sy = Math.sin(YAW), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
type P3 = [x: number, y: number, z: number];
type P2 = [x: number, y: number];
const flat = ([x, y, z]: P3): P2 => [x * cy + y * sy, -((y * cy - x * sy) * sp + z * cp)];
const mix = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** the same "hand" every time, so the drawing never changes between two loads */
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const wob = (by: number) => (rnd() - 0.5) * 2 * by;
const at = (p: P2) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;

/** a pen line: not quite straight */
const pen = (a: P3, b: P3, off = 0.9): string => {
  const p = flat(a), q = flat(b);
  return `M${at(p)}Q${at([(p[0] + q[0]) / 2 + wob(off), (p[1] + q[1]) / 2 + wob(off)])} ${at(q)}`;
};
const pens = (...p: P3[]) => p.slice(1).map((q, i) => pen(p[i]!, q)).join("");
const shape = (p: P3[]) => `M${p.map((q) => at(flat(q))).join("L")}Z`;
/** a circle standing in a plane: `u` and `v` are its two directions */
const ring = (c: P3, r: number, u: P3 = [1, 0, 0], v: P3 = [0, 0, 1], n = 26) =>
  shape(Array.from({ length: n }, (_, i): P3 => { const a = (i / n) * 2 * Math.PI, s = Math.sin(a) * r, t = Math.cos(a) * r; return [c[0] + u[0] * t + v[0] * s, c[1] + u[1] * t + v[1] * s, c[2] + u[2] * t + v[2] * s]; }));

/** shading across a four-cornered face: lines from side a-b to side d-c, slanted, of uneven length */
const hatch = ([a, b, c, d]: [P3, P3, P3, P3], lines: number, { from = 0, to = 1, slant = 0.06, reach = 1 } = {}) =>
  Array.from({ length: lines }, (_, i) => {
    const t = from + ((i + 0.5) / lines) * (to - from) + wob(0.12 / lines), s = Math.min(1, Math.max(0, t + slant));
    return pen(mix(mix(a, b, t), mix(d, c, s), 0.02 + rnd() * 0.05), mix(mix(a, b, t), mix(d, c, s), reach * (0.82 + rnd() * 0.16)), 0.5);
  }).join("");

const Fill = ({ d, tone }: { d: string; tone: string }) => <path class={tone} d={d} />;
const Ink = ({ d, w = "" }: { d: string; w?: "thick" | "fine" | "faint" | "" }) => <path class={`ink ${w}`} d={d} />;

type Box3 = { x: [number, number]; y: [number, number]; z: [number, number] };
const faces = ({ x: [x0, x1], y: [y0, y1], z: [z0, z1] }: Box3) => ({
  front: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]] as [P3, P3, P3, P3],
  right: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]] as [P3, P3, P3, P3],
  top: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] as [P3, P3, P3, P3],
});
/** a block with its three faces in sight; `shade` lines on the right one */
function Block({ box, tone = "t", shade = 0, w = "" }: { box: Box3; tone?: "t" | "p" | "m"; shade?: number; w?: "" | "fine" }) {
  const f = faces(box);
  return <>
    <Fill tone={`${tone}2`} d={shape(f.front)} /><Fill tone={`${tone}1`} d={shape(f.right)} /><Fill tone={`${tone}3`} d={shape(f.top)} />
    {shade > 0 && <Ink w="faint" d={hatch(f.right, shade)} />}
    <Ink w={w} d={shape(f.front) + shape(f.right) + shape(f.top)} />
  </>;
}
/** an aluminium extrusion: a block with a slot down the middle of each long face */
function Beam({ box, tone = "t" }: { box: Box3; tone?: "t" | "m" }) {
  const { x: [x0, x1], y: [y0, y1], z: [z0, z1] } = box, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, mz = (z0 + z1) / 2;
  const long = x1 - x0 > 60 ? "x" : y1 - y0 > 60 ? "y" : "z";
  const slots = (o: number) => long === "x" ? pen([x0, y0, mz + o], [x1, y0, mz + o]) + pen([x0, my + o, z1], [x1, my + o, z1])
    : long === "y" ? pen([x1, y0, mz + o], [x1, y1, mz + o]) + pen([mx + o, y0, z1], [mx + o, y1, z1])
      : pen([mx + o, y0, z0], [mx + o, y0, z1]) + pen([x1, my + o, z0], [x1, my + o, z1]);
  return <><Block box={box} tone={tone} /><Ink w="fine" d={slots(-2.6) + slots(2.6)} /></>;
}
const screws = (points: P3[], u?: P3, v?: P3) => points.map((p) => ring(p, 3.4, u, v, 10)).join("");

const S = 460, B = 20, LOW = 88, TOP = 530, BED = 124;
const back = S - B;

/** the walls and what hangs on them */
const ROOM = <>
  <Fill tone="wall" d={shape([[0, S, LOW], [S, S, LOW], [S, S, TOP], [0, S, TOP]])} />
  <Fill tone="wall side" d={shape([[0, 0, LOW], [0, S, LOW], [0, S, TOP], [0, 0, TOP]])} />
  <Fill tone="wall floor" d={shape([[0, 0, LOW], [S, 0, LOW], [S, S, LOW], [0, S, LOW]])} />
  <Ink w="faint" d={hatch([[0, 30, LOW], [0, back, LOW], [0, back, TOP - 24], [0, 30, TOP - 24]], 30, { slant: 0, reach: 0.98 })
    + hatch([[0, back, LOW + 10], [0, back, 330], [90, back, 330], [90, back, LOW + 10]], 22, { slant: 0.1, reach: 0.85 })
    + hatch([[S - 24, back, LOW + 10], [S - 24, back, 260], [360, back, 260], [360, back, LOW + 10]], 14, { slant: 0.1, reach: 0.8 })} />
  {/* exhaust filter on the back wall */}
  <Block box={{ x: [160, 300], y: [418, back], z: [418, 492] }} tone="p" />
  <Ink w="fine" d={[0, 1, 2, 3, 4, 5].map((i) => pen([174, 418, 430 + i * 10], [286, 418, 430 + i * 10])).join("")} />
  {/* light strip under the top beam */}
  <Fill tone="strip" d={shape([[60, 436, 502], [400, 436, 502], [400, 436, 509], [60, 436, 509]])} />
  <Ink w="fine" d={shape([[60, 436, 502], [400, 436, 502], [400, 436, 509], [60, 436, 509]])} />
</>;
const RAYS = <path class="rays" d={Array.from({ length: 15 }, (_, i) => { const x = 74 + i * 22.3; return pen([x, 436, 494], [x + (x - 230) * 0.12, 436, 474 - (i % 2) * 14], 0.3); }).join("")} />;

/** a post with its rail and carriage; the belt runs beside it */
const post = (x: number, y: number) => <Beam box={{ x: [x, x + B], y: [y, y + B], z: [LOW - 12, TOP] }} />;
const FRAME_BACK = <>
  {post(0, back)}{post(back, back)}
  <Ink w="fine" d={[[6, back - 1], [14, back - 1], [back + 6, back - 1], [back + 14, back - 1]].map(([x, y]) => pen([x!, y!, LOW + 20], [x!, y!, TOP - 20])).join("")} />
  <Beam box={{ x: [B, back], y: [back, S], z: [TOP - B, TOP] }} />
  <Beam box={{ x: [0, B], y: [B, back], z: [TOP - B, TOP] }} />
  <Beam box={{ x: [0, B], y: [B, back], z: [LOW - 12, LOW + 8] }} />
  <Beam box={{ x: [B, back], y: [back, S], z: [LOW - 12, LOW + 8] }} />
</>;

const chain = (from: P3, to: P3, links: number) => Array.from({ length: links }, (_, i) => {
  const a = mix(from, to, i / links), b = mix(from, to, (i + 0.8) / links), h = 13;
  return shape([a, b, [b[0], b[1], b[2] + h], [a[0], a[1], a[2] + h]]);
}).join("");

const HX = 226, HY = 168, HZ = 238, XZ = HZ + 62; // the toolhead, and the height of the gantry behind it
const GANTRY = <>
  <Beam box={{ x: [28, 48], y: [34, 424], z: [XZ - 10, XZ + 10] }} tone="m" />
  <Block box={{ x: [22, 62], y: [398, 438], z: [XZ - 34, XZ + 16] }} tone="p" shade={5} />
  <Block box={{ x: [398, 438], y: [398, 438], z: [XZ - 34, XZ + 16] }} tone="p" shade={5} />
  {/* belts to the two motors at the back */}
  <Ink w="fine" d={pen([54, 60, XZ + 4], [54, 400, XZ + 4]) + pen([54, 60, XZ - 3], [54, 400, XZ - 3]) + pen([406, 60, XZ + 4], [406, 400, XZ + 4])} />
  <Block box={{ x: [22, 60], y: [HY + 2, HY + 62], z: [XZ - 14, XZ + 20] }} tone="p" />
  <Beam box={{ x: [56, 408], y: [HY + 22, HY + 42], z: [XZ - 10, XZ + 10] }} tone="m" />
  {/* rail on the front of the beam, with its screw holes */}
  <Fill tone="m3" d={shape([[64, HY + 18, XZ - 5], [400, HY + 18, XZ - 5], [400, HY + 18, XZ + 5], [64, HY + 18, XZ + 5]])} />
  <Ink w="fine" d={shape([[64, HY + 18, XZ - 5], [400, HY + 18, XZ - 5], [400, HY + 18, XZ + 5], [64, HY + 18, XZ + 5]]) + Array.from({ length: 13 }, (_, i) => ring([78 + i * 26, HY + 17, XZ], 2.2, undefined, undefined, 8)).join("")} />
  <Fill tone="t1" d={chain([240, HY + 36, XZ + 11], [404, HY + 36, XZ + 11], 13)} />
  <Ink w="fine" d={chain([240, HY + 36, XZ + 11], [404, HY + 36, XZ + 11], 13)} />
  <Beam box={{ x: [412, 432], y: [34, 424], z: [XZ - 10, XZ + 10] }} tone="m" />
  <Fill tone="t1" d={chain([438, HY + 50, XZ + 6], [438, 420, XZ + 6], 14)} />
  <Ink w="fine" d={chain([438, HY + 50, XZ + 6], [438, 420, XZ + 6], 14)} />
  <Block box={{ x: [400, 438], y: [HY + 2, HY + 62], z: [XZ - 14, XZ + 20] }} tone="p" shade={5} />
  <Ink w="fine" d={screws([[410, HY + 2, XZ + 10], [428, HY + 2, XZ + 10], [410, HY + 2, XZ - 6], [428, HY + 2, XZ - 6], [32, HY + 2, XZ + 10], [50, HY + 2, XZ + 10], [32, HY + 2, XZ - 6], [50, HY + 2, XZ - 6]])} />
  {/* front idlers */}
  <Block box={{ x: [22, 58], y: [22, 58], z: [XZ - 16, XZ + 16] }} tone="p" />
  <Block box={{ x: [402, 438], y: [22, 58], z: [XZ - 16, XZ + 16] }} tone="p" shade={5} />
  <Ink w="fine" d={[40, 420].map((x) => ring([x, 22, XZ], 9) + ring([x, 22, XZ], 3, undefined, undefined, 10)).join("")} />
</>;

/* the bed: two rails, the plate, the magnet and the sheet on it */
const b0 = 56, b1 = 404;
const sheet: [P3, P3, P3, P3] = [[b0 + 4, b0 + 4, BED + 5], [b1 - 4, b0 + 4, BED + 5], [b1 - 4, b1 - 4, BED + 5], [b0 + 4, b1 - 4, BED + 5]];
const specks = Array.from({ length: 90 }, () => { const p = flat([b0 + 18 + rnd() * 312, b0 + 18 + rnd() * 312, BED + 5]); return `M${at(p)}h.1`; }).join("");
const BED_RAILS = <><Beam box={{ x: [B, back], y: [110, 130], z: [LOW, LOW + 18] }} /><Beam box={{ x: [B, back], y: [330, 350], z: [LOW, LOW + 18] }} /></>;
const PLATE = <>
  <Block box={{ x: [b0, b1], y: [b0, b1], z: [BED - 10, BED] }} tone="m" shade={34} />
  <Ink w="fine" d={hatch([[b0, b0, BED - 10], [b1, b0, BED - 10], [b1, b0, BED], [b0, b0, BED]], 40, { slant: 0.01 })} />
  <path class="sheet-top" d={shape([sheet[0], [190, b0 + 4, BED + 5], [196, b0 - 10, BED + 5], [264, b0 - 10, BED + 5], [270, b0 + 4, BED + 5], sheet[1], sheet[2], sheet[3]])} />
  <Ink w="faint" d={[1, 2, 3, 4, 5, 6].map((i) => pen(mix(sheet[0], sheet[1], i / 7), mix(sheet[3], sheet[2], i / 7)) + pen(mix(sheet[0], sheet[3], i / 7), mix(sheet[1], sheet[2], i / 7))).join("")} />
  <path class="ink specks" d={specks} />
  <Ink d={shape([sheet[0], [190, b0 + 4, BED + 5], [196, b0 - 10, BED + 5], [264, b0 - 10, BED + 5], [270, b0 + 4, BED + 5], sheet[1], sheet[2], sheet[3]])} />
</>;

const h = (x: number, y: number, z: number): P3 => [HX + x, HY + y, HZ + z];
const blades = Array.from({ length: 7 }, (_, i) => {
  const a = (i / 7) * 2 * Math.PI, p = (r: number, t: number) => at(flat(h(Math.cos(a + t) * r, -46, 62 + Math.sin(a + t) * r)));
  return `M${p(8, 0)}Q${p(17, 0.1)} ${p(24, 0.62)}`;
}).join("");
const face: P3[] = [h(-20, -46, 6), h(20, -46, 6), h(36, -46, 26), h(36, -46, 92), h(27, -46, 106), h(-27, -46, 106), h(-36, -46, 92), h(-36, -46, 26)];
const cheek: [P3, P3, P3, P3] = [h(36, -46, 26), h(36, 0, 26), h(36, 0, 92), h(36, -46, 92)];
const tube = (lift: number) => { const a = flat(h(6, -12, 152)), b = flat([300, 436, 452]); return `M${at(a)}C${a[0] - 4} ${a[1] - 92 - lift} ${b[0] - 70} ${b[1] - 70 - lift} ${at(b)}`; };
const HEAD_BACK = <><path class="tube" d={tube(0)} /><path class="ink fine" d={tube(5)} /><path class="ink fine" d={tube(-5)} /></>;
const HEAD = <>
  {/* heater block; the nozzle under it is drawn apart, as it can glow */}
  <Block box={{ x: [HX - 13, HX + 13], y: [HY - 34, HY - 10], z: [HZ - 10, HZ + 8] }} tone="m" w="fine" />
  {/* extruder on top: motor, body, gear, latch */}
  <Block box={{ x: [HX - 26, HX + 26], y: [HY - 34, HY + 2], z: [HZ + 104, HZ + 148] }} tone="t" shade={7} />
  <Fill tone="p2" d={ring(h(-4, -35, 126), 16)} />
  <Ink d={ring(h(-4, -35, 126), 16)} />
  <Ink w="fine" d={ring(h(-4, -35, 126), 11) + ring(h(-4, -35, 126), 4, undefined, undefined, 10) + screws([h(20, -35, 142), h(20, -35, 111), h(-21, -35, 143)]) + pen(h(14, -35, 112), h(14, -35, 142))} />
  <Block box={{ x: [HX - 2, HX + 14], y: [HY - 20, HY - 4], z: [HZ + 148, HZ + 156] }} tone="p" w="fine" />
  {/* the shroud */}
  <Fill tone="p1" d={shape(cheek) + shape([h(20, -46, 6), h(20, -6, 6), h(36, 0, 26), h(36, -46, 26)])} />
  <Fill tone="p1" d={shape([h(36, -46, 92), h(36, 0, 92), h(27, 0, 106), h(27, -46, 106)])} />
  <Fill tone="p3" d={shape([h(-27, -46, 106), h(27, -46, 106), h(27, 0, 106), h(-27, 0, 106)])} />
  <Fill tone="p2" d={shape(face)} />
  <Ink w="faint" d={hatch(cheek, 9) + hatch([h(20, -46, 6), h(36, -46, 26), h(36, 0, 26), h(20, -6, 6)], 5)} />
  <Ink w="fine" d={hatch([h(-34, -46, 28), h(-34, -46, 60), h(-27, -46, 60), h(-27, -46, 28)], 8, { slant: 0.12 }) + hatch([h(27, -46, 28), h(27, -46, 50), h(35, -46, 50), h(35, -46, 28)], 6, { slant: 0.12 })
    + pens(h(-15, -46, 11), h(-9, -46, 27), h(9, -46, 27), h(15, -46, 11)) + pen(h(-18, -46, 97), h(18, -46, 97)) + pen(h(-13, -46, 101), h(13, -46, 101))} />
  <Ink w="thick" d={shape(face)} />
  <Ink d={shape(cheek) + shape([h(-27, -46, 106), h(27, -46, 106), h(27, 0, 106), h(-27, 0, 106)]) + pens(h(27, 0, 106), h(36, 0, 92)) + pens(h(20, -46, 6), h(20, -6, 6), h(36, 0, 26))} />
  {/* the fan in it */}
  <Fill tone="t0" d={ring(h(0, -46, 62), 27)} />
  <Ink d={ring(h(0, -46, 62), 27)} />
  <Ink w="fine" d={blades + ring(h(0, -46, 62), 7, undefined, undefined, 14) + ring(h(0, -46, 62), 30)} />
</>;
const NOZZLE = shape([h(-8, -24, -10), h(8, -24, -10), h(8, -24, -15), h(2.5, -24, -25), h(-2.5, -24, -25), h(-8, -24, -15)]);

const vents = (at: (across: number, z: number) => P3, from: number, to: number) => {
  let d = "";
  for (let a = from, i = 0; a <= to; a += 15, i++) d += shape(i % 2 ? [at(a - 9, 30), at(a + 9, 30), at(a, 46)] : [at(a - 9, 46), at(a + 9, 46), at(a, 30)]) + shape(i % 2 ? [at(a - 9, 66), at(a + 9, 66), at(a, 50)] : [at(a - 9, 50), at(a + 9, 50), at(a, 66)]);
  return d;
};
const skirt = faces({ x: [0, S], y: [0, S], z: [14, LOW - 12] });
const FRONT = <>
  {/* feet */}
  {([[24, 6], [S - 44, 6], [S - 30, S - 50]] as P2[]).map(([x, y]) => <Block key={`${x}${y}`} box={{ x: [x, x + 26], y: [y, y + 26], z: [0, 16] }} />)}
  {/* skirts */}
  <Fill tone="t1" d={shape(skirt.right)} /><Fill tone="t2" d={shape(skirt.front)} />
  <Ink w="faint" d={hatch(skirt.right, 46, { slant: 0.01 })} />
  <Fill tone="t0" d={vents((a, z) => [a, 0, z], 34, 142) + vents((a, z) => [a, 0, z], 320, 430) + vents((a, z) => [S, a, z], 40, 425)} />
  <Ink w="fine" d={vents((a, z) => [a, 0, z], 34, 142) + vents((a, z) => [a, 0, z], 320, 430) + vents((a, z) => [S, a, z], 40, 425)} />
  <Ink d={shape(skirt.right) + shape(skirt.front)} />
  {/* this very screen */}
  <Block box={{ x: [164, 296], y: [-26, 0], z: [8, 86] }} tone="p" shade={5} />
  <Fill tone="t0" d={shape([[172, -27, 16], [288, -27, 16], [288, -27, 78], [172, -27, 78]])} />
  <Ink d={shape([[172, -27, 16], [288, -27, 16], [288, -27, 78], [172, -27, 78]])} />
  <Ink w="fine" d={shape([[188, -27, 32], [216, -27, 32], [216, -27, 62], [188, -27, 62]]) + pen([228, -27, 62], [274, -27, 62]) + pen([228, -27, 50], [260, -27, 50]) + pen([228, -27, 33], [274, -27, 33]) + pen([180, -27, 71], [212, -27, 71])} />
  {/* frame nearest to you */}
  <Beam box={{ x: [back, S], y: [B, back], z: [LOW - 12, LOW + 8] }} />
  <Beam box={{ x: [B, back], y: [0, B], z: [LOW - 12, LOW + 8] }} />
  {post(0, 0)}{post(back, 0)}
  <Beam box={{ x: [back, S], y: [B, back], z: [TOP - B, TOP] }} />
  <Beam box={{ x: [B, back], y: [0, B], z: [TOP - B, TOP] }} />
  {/* corner pieces, belt covers and door hinges */}
  <Block box={{ x: [-3, 36], y: [-5, 24], z: [TOP - 42, TOP + 5] }} tone="p" />
  <Block box={{ x: [S - 36, S + 3], y: [-5, 24], z: [TOP - 42, TOP + 5] }} tone="p" shade={5} />
  <Block box={{ x: [S - 36, S + 3], y: [S - 24, S + 3], z: [TOP - 42, TOP + 5] }} tone="p" shade={5} />
  <Block box={{ x: [-3, 26], y: [-5, 24], z: [LOW - 12, LOW + 34] }} tone="p" />
  <Block box={{ x: [S - 26, S + 3], y: [-5, 24], z: [LOW - 12, LOW + 34] }} tone="p" shade={5} />
  <Ink w="fine" d={screws([[8, -5, TOP - 6], [26, -5, TOP - 6], [8, -5, TOP - 32], [S - 8, -5, TOP - 6], [S - 26, -5, TOP - 6], [S - 8, -5, TOP - 32], [11, -5, LOW + 22], [11, -5, LOW], [S - 11, -5, LOW + 22], [S - 11, -5, LOW]])} />
  <Ink w="thick" d={pens([-3, -5, TOP + 5], [-3, -5, LOW - 12]) + pens([0, 0, LOW - 12], [0, 0, 14], [S, 0, 14], [S, S, 14], [S, S, TOP - 42])} />
</>;

export type Part = "nozzle" | "bed";
/** A part you can tap. Its mark is the same as on its reading beside the drawing. */
function Tap({ part, label, area, mark, line, onPress, children }: { part: Part; label: string; area: string; mark: P2; line: string; onPress: () => void; children: ComponentChildren }) {
  return (
    <g class={`tap ${part}`} role="button" tabIndex={0} aria-label={label} onClick={onPress} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPress(); } }}>
      {children}
      <path class="tap-area" d={area} />
      <path class="tap-line" d={line} />
      <g transform={`translate(${at(mark)})`}><circle class="tap-mark" r="34" /><g transform="translate(-24 -24) scale(2)"><Icon name={part} /></g></g>
    </g>
  );
}

const headAt = flat(h(0, -46, 62)), headMark: P2 = [headAt[0] - 128, headAt[1] - 60];
const bedMark = flat([346, 96, BED + 5]);

/** The chamber light, a hot nozzle and a warm bed show; nothing in it moves. */
export function Voron({ onPart }: { onPart: (part: Part) => void }) {
  const lit = useP((s) => s.light), hot = useP((s) => s.nozzle.now > 60), warm = useP((s) => s.bed.now > 45);
  const nozzle = useP((s) => Math.round(s.nozzle.now)), bed = useP((s) => Math.round(s.bed.now));
  return (
    <svg class={`voron ${lit ? "lit" : ""} ${hot ? "hot" : ""} ${warm ? "warm" : ""}`} viewBox="-22 -646 672 718" role="group" aria-label={`Voron 2.4, light ${lit ? "on" : "off"}`}>
      {ROOM}{lit && RAYS}{FRAME_BACK}{BED_RAILS}
      <Tap part="bed" label={`Bed, ${bed} °C`} area={shape(sheet)} mark={bedMark} line="" onPress={() => onPart("bed")}>{PLATE}</Tap>
      {HEAD_BACK}{GANTRY}
      <Tap part="nozzle" label={`Toolhead, ${nozzle} °C`} area={`M${headAt[0] - 62} ${headAt[1] - 100}h124v190h-124z`} mark={headMark} line={`M${headMark[0] + 34} ${headMark[1] + 14}L${headAt[0] - 40} ${headAt[1] - 16}`} onPress={() => onPart("nozzle")}>
        <path class="nozzle-tip" d={NOZZLE} />{HEAD}
      </Tap>
      {FRONT}
    </svg>
  );
}
