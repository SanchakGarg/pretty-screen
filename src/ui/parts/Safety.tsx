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
  const [state, setState] = useState<"rest" | "holding" | "hint" | "sent">("rest");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const after = (ms: number, then: () => void) => { clearTimeout(timer.current); timer.current = setTimeout(then, ms); };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (off) { clearTimeout(timer.current); setState("rest"); } }, [off]);
  const fire = () => { setState("sent"); void act(printer.send("M112")).then(() => after(3000, () => setState("rest"))); };
  const hint = () => { setState("hint"); after(2500, () => setState("rest")); };
  const down = (e: PointerEvent) => {
    if (off || state === "sent") return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setState("holding"); after(HOLD, fire);
  };
  const up = () => { if (state === "holding") hint(); };
  // The system may cancel a long touch (it reads it as a long-press): that is not letting go, so the hold carries on.
  const cancelled = () => {};
  const move = (e: PointerEvent) => {
    if (state !== "holding") return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), slack = 40;
    if (e.clientX < r.left - slack || e.clientX > r.right + slack || e.clientY < r.top - slack || e.clientY > r.bottom + slack) hint();
  };
  return (
    <button type="button" class={`halt ${state}`} disabled={off} aria-label="Emergency stop, hold to use" onPointerDown={down} onPointerUp={up} onPointerCancel={cancelled} onLostPointerCapture={cancelled} onPointerMove={move} onContextMenu={(e) => e.preventDefault()}>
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
