import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon, type IconName } from "./Icon";

export type Tone = "plain" | "main" | "danger" | "quiet";
export function Button({ icon, children, onPress, tone = "plain", off, big, class: more = "", label }: {
  icon?: IconName; children?: ComponentChildren; onPress: () => void; tone?: Tone; off?: boolean; big?: boolean; class?: string; label?: string;
}) {
  return (
    <button type="button" class={`btn ${tone} ${big ? "big" : ""} ${children ? "" : "square"} ${more}`} disabled={off} aria-label={label} onClick={onPress}>
      {icon && <Icon name={icon} size={24} />}{children && <span>{children}</span>}
    </button>
  );
}

/** `side` is a panel that comes in from the right, for setting one thing while the rest stays in sight. */
export function Overlay({ children, onClose, side, label }: { children: ComponentChildren; onClose?: () => void; side?: boolean; label: string }) {
  return (
    <div class="scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div class={`sheet ${side ? "side" : ""}`} role="dialog" aria-label={label}>{children}</div>
    </div>
  );
}

export function SideHead({ title, onClose, children }: { title: string; onClose: () => void; children?: ComponentChildren }) {
  return <header class="side-head"><Button icon="close" tone="quiet" label="Close" onPress={onClose} /><h2>{title}</h2>{children}</header>;
}

/** A question with the safe answer on the left. */
export function Confirm({ title, children, no = "Cancel", yes, onNo, onYes, danger, middle }: {
  title: string; children?: ComponentChildren; no?: string; yes: string; onNo: () => void; onYes: () => void; danger?: boolean; middle?: ComponentChildren;
}) {
  return (
    <Overlay label={title} onClose={onNo}>
      <h2>{title}</h2>
      <div class="sheet-text">{children}</div>
      <div class="answers"><Button big onPress={onNo}>{no}</Button>{middle}<Button big tone={danger ? "danger" : "main"} onPress={onYes}>{yes}</Button></div>
    </Overlay>
  );
}

/** A list that could not be read, and the way to ask again. */
export function Failed({ text, onAgain }: { text: string; onAgain: () => void }) {
  return <div class="failed"><p class="dim">{text}</p><Button big icon="restart" onPress={onAgain}>Try again</Button></div>;
}

export function Segments<T extends string | number>({ options, value, onPick, off, label }: { options: { value: T; text: string }[]; value: T; onPick: (v: T) => void; off?: boolean; label: string }) {
  return (
    <div class="segments" role="group" aria-label={label}>
      {options.map((o) => <button type="button" key={o.value} disabled={off} aria-pressed={o.value === value} onClick={() => onPick(o.value)}>{o.text}</button>)}
    </div>
  );
}

/** Follows the finger from the first touch; positions are fractions, so it works at any scale of the screen. */
export function useDrag(onMove: (x: number, y: number) => void, onEnd?: () => void) {
  const read = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    onMove(clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height));
  };
  const held = useRef(false);
  const end = () => { if (held.current) { held.current = false; onEnd?.(); } };
  return {
    onPointerDown: (e: PointerEvent) => { held.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); read(e); },
    onPointerMove: (e: PointerEvent) => { if (held.current) read(e); },
    onPointerUp: end, onPointerCancel: end,
  };
}

export function Slider({ value, min = 0, max = 100, step = 1, onChange, onDone, label }: { value: number; min?: number; max?: number; step?: number; onChange: (v: number) => void; onDone?: () => void; label: string }) {
  const drag = useDrag((x) => onChange(Math.round((min + x * (max - min)) / step) * step), onDone);
  const at = (value - min) / (max - min);
  return (
    <div class="slider" role="slider" aria-label={label} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} {...drag}>
      <div class="track"><div class="fill" style={{ transform: `scaleX(${at})` }} /></div>
      <div class="knob" style={{ left: `${at * 100}%` }} />
    </div>
  );
}

/** Asks for a whole number, for temperatures. */
export function Keypad({ title, unit = "°C", max, start, presets, onSet, onClose, zeroText = "Turn off", above, off }: {
  title: string; unit?: string; max: number; min?: number; start: number; presets: { text: string; value: number }[]; onSet: (v: number) => void; onClose: () => void; zeroText?: string | null;
  /** how things are now */ above?: ComponentChildren; /** nothing can be set at the moment */ off?: boolean;
}) {
  const [typed, setTyped] = useState("");
  const value = typed === "" ? start : Number(typed);
  const over = value > max;
  const key = (d: string) => setTyped((t) => (t.length >= 3 ? t : t === "0" ? d : t + d));
  return (
    <Overlay label={title} side onClose={onClose}>
      <SideHead title={title} onClose={onClose}><Button tone="main" off={over || off} onPress={() => onSet(value)}>Set</Button></SideHead>
      {above}
      <p class={`reading ${typed === "" ? "untouched" : ""} ${over ? "over" : ""}`}><b>{value}</b><i>{unit}</i><span class={over ? "bad" : "dim"}>{over ? `The most is ${max}` : `Up to ${max}`}</span></p>
      <div class="presets">{presets.map((p) => <Button key={p.text} off={off} onPress={() => onSet(p.value)}>{p.text}</Button>)}</div>
      <div class="keys-pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button type="button" class="key" key={d} onClick={() => key(d)}>{d}</button>)}
        {zeroText ? <button type="button" class="key small" disabled={off} onClick={() => onSet(0)}>{zeroText}</button> : <span />}
        <button type="button" class="key" onClick={() => key("0")}>0</button>
        <button type="button" class="key" aria-label="Delete" onClick={() => setTyped((t) => t.slice(0, -1))}><Icon name="erase" /></button>
      </div>
    </Overlay>
  );
}

/** Finger scrolling is the browser's own. This adds the same drag for a mouse, so it feels the same in the simulation. */
export function useDragScroll() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let from: { y: number; top: number } | null = null, dragged = false;
    const down = (e: PointerEvent) => { dragged = false; if (e.pointerType === "mouse" && !(e.target as Element).closest(".slider, .picker")) from = { y: e.clientY, top: el.scrollTop }; };
    const move = (e: PointerEvent) => {
      if (!from) return;
      const scale = el.getBoundingClientRect().height / el.offsetHeight || 1;
      const dy = (e.clientY - from.y) / scale;
      if (Math.abs(dy) > 6) dragged = true;
      if (dragged) el.scrollTop = from.top - dy;
    };
    const up = () => { from = null; };
    const click = (e: MouseEvent) => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } };
    el.addEventListener("pointerdown", down); el.addEventListener("click", click, true);
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
    return () => { el.removeEventListener("pointerdown", down); el.removeEventListener("click", click, true); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
  }, []);
  return ref;
}

/** A slicer's picture of the part. Our own icon holds the place until it has arrived, or when there is none. */
export function Thumb({ src }: { src: string | null }) {
  return <div class="thumb">{src ? <Picture key={src} src={src} /> : <Icon name="files" size={40} />}</div>;
}
function Picture({ src }: { src: string }) {
  const [state, setState] = useState<"waiting" | "here" | "broken">("waiting");
  return <>
    {state !== "here" && <Icon name="files" size={40} />}
    {state !== "broken" && <img src={src} alt="" loading="lazy" decoding="async" draggable={false} class={state === "here" ? "" : "waiting"} onLoad={() => setState("here")} onError={() => setState("broken")} />}
  </>;
}
