import { useState } from "preact/hooks";
import { FanCell, HeatCell, LightCell, SpeedCell } from "../parts/Cells";
import { Segments } from "../parts/controls";
import { Icon } from "../parts/Icon";
import { act, isFree, useP, usePrinter, whyBusy } from "../store";

const STEPS = [{ value: 1, text: "1" }, { value: 10, text: "10" }, { value: 50, text: "50" }];

export function ControlScreen() {
  const [step, setStep] = useState(10);
  const free = useP(isFree), homed = useP((s) => s.homed), why = useP(whyBusy);
  return (
    <div class="control">
      <section class="card moves">
        <Pad step={step} />
        <Height step={step} />
        <div class="moves-foot">
          {!free ? <p class="why">{why}</p> : !homed ? <p class="why">Home it before moving</p> : <Where />}
          <Segments label="Step in millimetres" options={STEPS.map((s) => ({ ...s, text: `${s.text} mm` }))} value={step} onPick={setStep} off={!free || !homed} />
        </div>
      </section>
      <div class="card ruled cells down"><HeatCell which="nozzle" /><HeatCell which="bed" /><FanCell /><LightCell /><SpeedCell /></div>
    </div>
  );
}

const slice = (a: number, r0: number, r1: number) => {
  const p = (deg: number, r: number) => `${(150 + r * Math.cos((deg * Math.PI) / 180)).toFixed(1)} ${(150 + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)}`;
  // drawn 7 smaller all round, for the thick round-cornered edge; the gap between two quarters stays the same width from the hub to the rim
  const g0 = 8.2 * (66 / r0), g1 = 8.2 * (66 / r1);
  return `M${p(a - 45 + g0, r0)}L${p(a - 45 + g1, r1)}A${r1} ${r1} 0 0 1 ${p(a + 45 - g1, r1)}L${p(a + 45 - g0, r0)}A${r0} ${r0} 0 0 0 ${p(a - 45 + g0, r0)}Z`;
};
const WAYS = [
  { a: -90, axis: "y", way: 1, label: "Back" }, { a: 0, axis: "x", way: 1, label: "Right" }, { a: 90, axis: "y", way: -1, label: "Front" }, { a: 180, axis: "x", way: -1, label: "Left" },
] as const;

function useMoves() {
  const printer = usePrinter();
  const ready = useP((s) => isFree(s) && s.homed);
  const room = useP((s) => (s.position ? { "x-1": s.position.x > 0.01, x1: s.position.x < s.limits.x - 0.01, "y-1": s.position.y > 0.01, y1: s.position.y < s.limits.y - 0.01, "z-1": s.position.z > 0.01, z1: s.position.z < s.limits.z - 0.01 } : {}) as Record<string, boolean>);
  return { can: (axis: string, way: number) => ready && !!room[`${axis}${way}`], jog: (axis: "x" | "y" | "z", mm: number) => void act(printer.jog(axis, mm)) };
}

function Pad({ step }: { step: number }) {
  const printer = usePrinter();
  const { can, jog } = useMoves();
  const canHome = useP(isFree), homed = useP((s) => s.homed);
  return (
    <svg class="pad" viewBox="0 0 300 300" role="group" aria-label="Move the toolhead">
      {WAYS.map(({ a, axis, way, label }) => {
        const off = !can(axis, way);
        const at = (r: number) => [150 + r * Math.cos((a * Math.PI) / 180), 150 + r * Math.sin((a * Math.PI) / 180)] as const;
        const [x, y] = at(116), [tx, ty] = at(84);
        return (
          <g key={label} class={`pad-way ${off ? "off" : ""}`} role="button" aria-label={label} aria-disabled={off} onClick={() => !off && jog(axis, way * step)}>
            <path d={slice(a, 69, 139)} />
            <path class="pad-arrow" d="M-11 6 0-6 11 6" transform={`translate(${x} ${y}) rotate(${a + 90})`} />
            <text x={tx} y={ty + 6} text-anchor="middle">{label}</text>
          </g>
        );
      })}
      <g class={`pad-home ${!canHome ? "off" : ""} ${homed ? "" : "wanted"}`} role="button" aria-label="Home" aria-disabled={!canHome} onClick={() => canHome && void act(printer.home())}>
        <circle cx="150" cy="150" r="53" />
        <path d="M137 142 150 131l13 11v14h-26z" />
        <text x="150" y="179" text-anchor="middle">Home</text>
      </g>
    </svg>
  );
}

function Height({ step }: { step: number }) {
  const { can, jog } = useMoves();
  return (
    <div class="height">
      <span class="height-name">Toolhead</span>
      <button type="button" disabled={!can("z", 1)} onClick={() => jog("z", step)}><Icon name="up" size={26} /><span>Up</span></button>
      <button type="button" disabled={!can("z", -1)} onClick={() => jog("z", -step)}><Icon name="down" size={26} /><span>Down</span></button>
    </div>
  );
}

function Where() {
  const p = useP((s) => (s.position ? [s.position.x, s.position.y, s.position.z].map((n) => n.toFixed(0)) : ["", "", ""]));
  return <p class="where"><span>X<b>{p[0]}</b></span><span>Y<b>{p[1]}</b></span><span>Z<b>{p[2]}</b></span></p>;
}
