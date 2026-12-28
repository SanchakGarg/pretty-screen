import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon, type IconName } from "./Icon";

export type Tone = "plain" | "main" | "danger" | "quiet";
export function Button({ icon, children, onPress, tone = "plain", off, big, class: more = "", label }: {
  icon?: IconName; children?: ComponentChildren; onPress: () => void; tone?: Tone; off?: boolean; big?: boolean; class?: string; label?: string;
}) {
  return (
    <button type="button" class={`btn ${tone} ${big ? "big" : ""} ${children ? "" : "square"} ${more}`} disabled={off} aria-label={label} onClick={onPress}>
      {icon && <Icon name={icon} size={big ? 30 : 26} />}{children && <span>{children}</span>}
    </button>
  );
}

export function Overlay({ children, onClose, class: more = "", label }: { children: ComponentChildren; onClose?: () => void; class?: string; label: string }) {
  return (
    <div class="scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div class={`sheet ${more}`} role="dialog" aria-label={label}>{children}</div>
    </div>
  );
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
export function Keypad({ title, unit = "°C", max, start, presets, onSet, onClose, zeroText = "Turn off" }: {
  title: string; unit?: string; max: number; min?: number; start: number; presets: { text: string; value: number }[]; onSet: (v: number) => void; onClose: () => void; zeroText?: string | null;
}) {
  const [typed, setTyped] = useState("");
  const value = typed === "" ? start : Number(typed);
  const over = value > max;
  const key = (d: string) => setTyped((t) => (t.length >= 3 ? t : t === "0" ? d : t + d));
  return (
    <Overlay label={title} class="keypad" onClose={onClose}>
      <div class="keypad-side">
        <h2>{title}</h2>
        <p class={`keypad-value ${typed === "" ? "untouched" : ""} ${over ? "over" : ""}`}>{value}<small>{unit}</small></p>
        <p class={over ? "bad" : "dim"}>{over ? `The most it can do is ${max}` : `Up to ${max}`}</p>
        <div class="presets">{presets.map((p) => <Button key={p.text} onPress={() => onSet(p.value)}>{p.text}</Button>)}</div>
        <div class="answers"><Button big onPress={onClose}>Cancel</Button><Button big tone="main" off={over} onPress={() => onSet(value)}>Set</Button></div>
      </div>
      <div class="keys-pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button type="button" class="key" key={d} onClick={() => key(d)}>{d}</button>)}
        {zeroText ? <button type="button" class="key small" onClick={() => onSet(0)}>{zeroText}</button> : <span />}
        <button type="button" class="key" onClick={() => key("0")}>0</button>
        <button type="button" class="key" aria-label="Delete" onClick={() => setTyped((t) => t.slice(0, -1))}><Icon name="erase" /></button>
      </div>
    </Overlay>
  );
}

const LETTERS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"], DIGITS = ["1234567890", "-_+.()&#", "/,:'%@"];
/** The printer has no keyboard, so this is it. */
export function Keyboard({ value, onChange, onDone, doneText = "Done", capital }: { value: string; onChange: (v: string) => void; onDone: () => void; doneText?: string; capital?: boolean }) {
  const [digits, setDigits] = useState(false);
  const rows = digits ? DIGITS : LETTERS;
  const up = capital && !digits && (value === "" || value.endsWith(" "));
  const type = (c: string) => onChange((value + (up ? c.toUpperCase() : c)).slice(0, 40));
  return (
    <div class="keyboard">
      {rows.map((row, i) => (
        <div class="keyrow" key={i}>
          {i === 2 && <button type="button" class="key wide small" onClick={() => setDigits(!digits)}>{digits ? "abc" : "123"}</button>}
          {[...row].map((c) => <button type="button" class="key" key={c} onClick={() => type(c)}>{up ? c.toUpperCase() : c}</button>)}
          {i === 2 && <button type="button" class="key wide" aria-label="Delete" onClick={() => onChange(value.slice(0, -1))}><Icon name="erase" /></button>}
        </div>
      ))}
      <div class="keyrow">
        <button type="button" class="key wide small" onClick={() => onChange("")}>Clear</button>
        <button type="button" class="key space small" onClick={() => value && !value.endsWith(" ") && onChange(value + " ")}>space</button>
        <button type="button" class="key wide small go" onClick={onDone}>{doneText}</button>
      </div>
    </div>
  );
}

/** Finger scrolling is the browser's own. This adds the same drag for a mouse, so it feels the same in the simulation. */
export function useDragScroll() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let from: { y: number; top: number } | null = null, dragged = false;
    const down = (e: PointerEvent) => { dragged = false; if (e.pointerType === "mouse") from = { y: e.clientY, top: el.scrollTop }; };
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

export function Thumb({ src, alt = "" }: { src: string | null; alt?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  return <div class="thumb">{src && !broken ? <img src={src} alt={alt} loading="lazy" decoding="async" draggable={false} onError={() => setBroken(true)} /> : <Icon name="files" size={48} />}</div>;
}
