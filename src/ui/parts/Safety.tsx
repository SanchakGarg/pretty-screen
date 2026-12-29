import { useEffect, useRef, useState } from "preact/hooks";
import { act, isFree, useP, usePrinter } from "../store";
import { Button, Confirm } from "./controls";
import { Icon } from "./Icon";

const HOLD = 800;

/**
 * Cuts everything at once (M112). It has to be quick but not go off by a sleeve, so it wants a finger held on it
 * for a moment, and fills up meanwhile. A tap only says so.
 */
export function EmergencyStop() {
  const printer = usePrinter();
  const off = useP((s) => s.link !== "online" || s.phase === "error");
  const [state, setStateView] = useState<"rest" | "holding" | "hint" | "sent">("rest");
  // The handlers read this, not the render's copy: a press and a release can come in before the screen redraws.
  const now = useRef<"rest" | "holding" | "hint" | "sent">("rest");
  const setState = (v: typeof now.current) => { now.current = v; setStateView(v); };
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const downAt = useRef(0), lastTouch = useRef(0);
  const after = (ms: number, then: () => void) => { clearTimeout(timer.current); timer.current = setTimeout(then, ms); };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (off) { clearTimeout(timer.current); setState("rest"); } }, [off]);
  const fire = () => { if (now.current !== "holding") return; setState("sent"); void act(printer.send("M112")).then(() => after(3000, () => setState("rest"))); };
  const hint = () => { setState("hint"); after(2500, () => setState("rest")); };
  const press = () => {
    if (off || now.current === "sent" || now.current === "holding") return;
    downAt.current = Date.now();
    setState("holding"); after(HOLD, fire);
  };
  // Lifting the finger before the bar fills is never a stop. A press and release that arrive together (a browser
  // that only reports the touch once it is over) are a tap.
  const release = () => { if (now.current === "holding") hint(); };
  const outside = (x: number, y: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect(), slack = 40;
    return x < r.left - slack || x > r.right + slack || y < r.top - slack || y > r.bottom + slack;
  };

  // Touch: WebKit on the Pi sends these as they happen, but its pointer events for a touch only once the finger is up.
  const touchStart = (e: TouchEvent) => { e.preventDefault(); lastTouch.current = Date.now(); press(); };
  const touchEnd = (e: TouchEvent) => { e.preventDefault(); lastTouch.current = Date.now(); release(); };
  const touchMove = (e: TouchEvent) => { const t = e.touches[0]; if (t && now.current === "holding" && outside(t.clientX, t.clientY, e.currentTarget as HTMLElement)) hint(); };
  // A mouse (the simulation on a computer): pointer events, but never the copies a browser makes of a touch.
  const fromMouse = (e: PointerEvent) => e.pointerType === "mouse" && Date.now() - lastTouch.current > 1500;
  const pointerDown = (e: PointerEvent) => { if (!fromMouse(e)) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); press(); };
  const pointerUp = (e: PointerEvent) => {
    if (!fromMouse(e)) return;
    if (Date.now() - downAt.current < 150) { clearTimeout(timer.current); return hint(); }
    release();
  };
  const pointerMove = (e: PointerEvent) => { if (fromMouse(e) && now.current === "holding" && outside(e.clientX, e.clientY, e.currentTarget as HTMLElement)) hint(); };
  return (
    <button type="button" class={`halt ${state}`} disabled={off} aria-label="Emergency stop, hold to use"
      onTouchStart={touchStart} onTouchEnd={touchEnd} onTouchCancel={touchEnd} onTouchMove={touchMove}
      onPointerDown={pointerDown} onPointerUp={pointerUp} onPointerCancel={pointerUp} onPointerMove={pointerMove}
      onContextMenu={(e) => e.preventDefault()}>
      <i class="halt-fill" /><Icon name="halt" /><span aria-live="polite">{state === "hint" || state === "holding" ? "Hold to stop" : state === "sent" ? "Stopping" : "Emergency stop"}</span>
    </button>
  );
}

/** Lets go of every axis. The gantry of a 2.4 is held up by its motors alone, so this asks first. */
export function MotorsOff({ children = "Motors off" }: { children?: string }) {
  const printer = usePrinter();
  const free = useP(isFree);
  const [asking, setAsking] = useState(false);
  return <>
    <Button icon="motor" big off={!free} onPress={() => setAsking(true)}>{children}</Button>
    {asking && <Confirm title="Turn the motors off?" yes="Turn off" danger onNo={() => setAsking(false)} onYes={() => { setAsking(false); void act(printer.send("M84")); }}><p>The gantry can drop, because only the motors hold it up. Keep hands and parts out from under it.</p></Confirm>}
  </>;
}
