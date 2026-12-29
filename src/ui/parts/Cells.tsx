import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { SPEED_PERCENT, type SpeedMode } from "../../logic/contract";
import { act, canHeat, useP, usePrinter } from "../store";
import { Overlay, Segments, SideHead, Slider } from "./controls";
import { Icon, type IconName } from "./Icon";
import { TempPad } from "./TempPad";

/* The readings and what sets them. Home and Control show the same cells in different arrangements. */

function Cell({ icon, name, off, on, hot, onPress, children }: { icon: IconName; name: string; off?: boolean; on?: boolean; hot?: boolean; onPress: () => void; children: ComponentChildren }) {
  return <button type="button" class={`cell ${on ? "on" : ""} ${hot ? "hot" : ""}`} aria-label={name} disabled={off} onClick={onPress}><span class="cell-name"><Icon name={icon} size={22} />{name}</span><span class="cell-value">{children}</span></button>;
}

export function HeatCell({ which }: { which: "nozzle" | "bed" }) {
  const now = useP((s) => Math.round(s[which].now)), target = useP((s) => Math.round(s[which].target));
  const usable = useP(canHeat);
  const [open, setOpen] = useState(false);
  return <>
    <Cell icon={which} name={which === "nozzle" ? "Nozzle" : "Bed"} hot={target > now + 2} off={!usable} onPress={() => setOpen(true)}><b>{now}</b><i>{target > 0 ? `/ ${target} °C` : "°C"}</i></Cell>
    {open && <TempPad which={which} onClose={() => setOpen(false)} />}
  </>;
}

const useReach = () => useP((s) => s.link === "online" && s.phase !== "error");

export function FanCell() {
  const printer = usePrinter();
  const fan = useP((s) => Math.round(s.fan)), usable = useReach();
  const [draft, setDraft] = useState<number | null>(null);
  const send = (v: number) => { setDraft(v); void act(printer.setFan(v)); };
  const close = () => setDraft(null);
  return <>
    <Cell icon="fan" name="Fan" off={!usable} onPress={() => setDraft(fan)}><b>{fan}</b><i>%</i></Cell>
    {draft !== null && (
      <Overlay label="Part fan" side onClose={close}>
        <SideHead title="Part fan" onClose={close} />
        <p class="fan-value"><strong>{draft}</strong><i>%</i></p>
        <Slider label="Part fan" value={draft} step={5} onChange={setDraft} onDone={() => setDraft((v) => { if (v !== null) void act(printer.setFan(v)); return v; })} />
        <Segments label="Part fan" options={[0, 25, 50, 75, 100].map((v) => ({ value: v, text: v ? `${v}%` : "Off" }))} value={draft} onPick={send} />
      </Overlay>
    )}
  </>;
}

export function LightCell() {
  const printer = usePrinter();
  const light = useP((s) => s.light), usable = useReach();
  return <Cell icon="light" name="Light" on={light} off={!usable} onPress={() => act(printer.setLight(!light))}><i class="switch" role="img" aria-label={light ? "On" : "Off"} /></Cell>;
}

const Z_STEPS = [-0.05, -0.01, 0.01, 0.05];
const zWords = (z: number) => `${z > 0 ? "+" : z < 0 ? "−" : ""}${Math.abs(z).toFixed(3)}`;

/** The live Z offset: nudge the nozzle up or down while it prints, like the first-layer calibration. */
export function ZOffsetCell() {
  const printer = usePrinter();
  // During the start-up macro Klipper holds the command back until the macro ends, so it only works once printing.
  const z = useP((s) => s.zOffset), usable = useP((s) => s.link === "online" && (s.phase === "printing" || s.phase === "paused"));
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <>
    <Cell icon="nozzle" name="Z offset" off={!usable} onPress={() => setOpen(true)}><b class="word">{zWords(z)}</b><i>mm</i></Cell>
    {open && (
      <Overlay label="Z offset" side onClose={close}>
        <SideHead title="Z offset" onClose={close} />
        <p class="fan-value"><strong>{zWords(z)}</strong><i>mm</i></p>
        <p class="z-hint">Lower squashes the first layer more; higher if it scrapes. Works right away while printing.</p>
        <div class="z-steps" role="group" aria-label="Move the nozzle">
          {Z_STEPS.map((s) => <button type="button" class="btn plain" key={s} aria-label={`${s < 0 ? "Lower" : "Raise"} ${Math.abs(s)} mm`} onClick={() => void act(printer.nudgeZ(s))}>{s < 0 ? "−" : "+"}{Math.abs(s)}</button>)}
        </div>
        <p class="z-ends"><span>Lower</span><span>Raise</span></p>
        <button type="button" class="pick z-reset" disabled={z === 0} onClick={() => void act(printer.nudgeZ(null))}>Back to 0<span>{zWords(z)} mm now</span><i class="none" /></button>
      </Overlay>
    )}
  </>;
}

const SPEEDS: { value: SpeedMode; text: string }[] = [{ value: "silent", text: "Silent" }, { value: "standard", text: "Standard" }, { value: "sport", text: "Sport" }, { value: "ludicrous", text: "Ludicrous" }];

export function SpeedCell() {
  const printer = usePrinter();
  const speed = useP((s) => s.speed), usable = useReach();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <>
    <Cell icon="speed" name="Speed" off={!usable} onPress={() => setOpen(true)}><b class="word">{SPEEDS.find((s) => s.value === speed)!.text}</b></Cell>
    {open && (
      <Overlay label="Speed" side onClose={close}>
        <SideHead title="Speed" onClose={close} />
        <div class="card ruled">
          {SPEEDS.map((s) => <button type="button" class="pick" key={s.value} aria-pressed={s.value === speed} onClick={() => { close(); void act(printer.setSpeed(s.value)); }}>{s.text}<span>{SPEED_PERCENT[s.value]}%</span>{s.value === speed ? <Icon name="check" /> : <i class="none" />}</button>)}
        </div>
      </Overlay>
    )}
  </>;
}
