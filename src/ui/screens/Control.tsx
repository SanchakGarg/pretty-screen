import { useState } from "preact/hooks";
import { Button, Overlay, Segments, Slider } from "../parts/controls";
import { Icon, type IconName } from "../parts/Icon";
import { TempPad } from "../parts/TempPad";
import { act, canHeat, isFree, useP, usePrinter, whyBusy } from "../store";
import { SpeedSheet, speedText } from "./Home";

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
      <div class="dials"><Heat which="nozzle" /><Heat which="bed" /><Fan /><LightDial /><Speed /></div>
    </div>
  );
}

const slice = (a: number, r0: number, r1: number) => {
  const p = (deg: number, r: number) => `${(150 + r * Math.cos((deg * Math.PI) / 180)).toFixed(1)} ${(150 + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)}`;
  // the gap between two quarters stays the same width from the hub to the rim
  const g0 = 3.4 * (66 / r0) + 0.6, g1 = 3.4 * (66 / r1);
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
            <path d={slice(a, 62, 146)} />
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
      <button type="button" disabled={!can("z", 1)} onClick={() => jog("z", step)}><Icon name="up" size={34} /><span>Up</span></button>
      <button type="button" disabled={!can("z", -1)} onClick={() => jog("z", -step)}><Icon name="down" size={34} /><span>Down</span></button>
    </div>
  );
}

function Where() {
  const p = useP((s) => (s.position ? [s.position.x, s.position.y, s.position.z].map((n) => n.toFixed(0)) : ["", "", ""]));
  return <p class="where"><span>X<b>{p[0]}</b></span><span>Y<b>{p[1]}</b></span><span>Z<b>{p[2]}</b></span></p>;
}

function Dial({ icon, name, off, on, hot, wide, onPress, children }: { icon: IconName; name: string; off?: boolean; on?: boolean; hot?: boolean; wide?: boolean; onPress: () => void; children: preact.ComponentChildren }) {
  return <button type="button" class={`dial card ${on ? "on" : ""} ${hot ? "hot" : ""} ${wide ? "wide" : ""}`} disabled={off} onClick={onPress}><span class="dial-name"><i class="chip"><Icon name={icon} /></i>{name}</span><span class="dial-value">{children}</span></button>;
}

function Heat({ which }: { which: "nozzle" | "bed" }) {
  const now = useP((s) => Math.round(s[which].now)), target = useP((s) => Math.round(s[which].target));
  const usable = useP(canHeat);
  const [open, setOpen] = useState(false);
  return <>
    <Dial wide icon={which} name={which === "nozzle" ? "Nozzle" : "Bed"} hot={target > now + 2} off={!usable} onPress={() => setOpen(true)}><b>{now}°</b><i>{target > 0 ? `/ ${target}°` : "off"}</i></Dial>
    {open && <TempPad which={which} onClose={() => setOpen(false)} />}
  </>;
}

function Fan() {
  const printer = usePrinter();
  const fan = useP((s) => Math.round(s.fan)), usable = useP((s) => s.link === "online" && s.phase !== "error");
  const [draft, setDraft] = useState<number | null>(null);
  const send = (v: number) => { setDraft(v); void act(printer.setFan(v)); };
  return <>
    <Dial icon="fan" name="Fan" off={!usable} onPress={() => setDraft(fan)}><b>{fan}%</b></Dial>
    {draft !== null && (
      <Overlay label="Part fan" onClose={() => setDraft(null)}>
        <div class="sheet-row"><h2>Part fan</h2><strong class="fan-value">{draft}%</strong></div>
        <Slider label="Part fan" value={draft} step={5} onChange={setDraft} onDone={() => setDraft((v) => { if (v !== null) void act(printer.setFan(v)); return v; })} />
        <Segments label="Part fan" options={[0, 25, 50, 75, 100].map((v) => ({ value: v, text: v ? `${v}%` : "Off" }))} value={draft} onPick={send} />
        <div class="answers"><Button big tone="main" onPress={() => setDraft(null)}>Done</Button></div>
      </Overlay>
    )}
  </>;
}

function LightDial() {
  const printer = usePrinter();
  const light = useP((s) => s.light), usable = useP((s) => s.link === "online" && s.phase !== "error");
  return <Dial icon="light" name="Light" on={light} off={!usable} onPress={() => act(printer.setLight(!light))}><b>{light ? "On" : "Off"}</b></Dial>;
}

function Speed() {
  const speed = useP((s) => s.speed), usable = useP((s) => s.link === "online" && s.phase !== "error");
  const [open, setOpen] = useState(false);
  return <>
    <Dial wide icon="speed" name="Speed" off={!usable} onPress={() => setOpen(true)}><b class="word">{speedText(speed)}</b></Dial>
    {open && <SpeedSheet onClose={() => setOpen(false)} />}
  </>;
}
