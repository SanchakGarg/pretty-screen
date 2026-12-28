import { useState } from "preact/hooks";
import type { PrintObject } from "../../logic/contract";
import { Button, Confirm, useDragScroll } from "../parts/controls";
import { act, isPrinting, useP, usePrinter } from "../store";

const middle = (o: PrintObject): [number, number] => [o.outline.reduce((n, p) => n + p[0], 0) / o.outline.length, o.outline.reduce((n, p) => n + p[1], 0) / o.outline.length];

/** The bed from above with every object on it. Pick one on the bed or in the list, then say yes. */
export function SkipObject({ onClose }: { onClose: () => void }) {
  const printer = usePrinter();
  const objects = useP((s) => s.job?.objects ?? []), w = useP((s) => s.limits.x), h = useP((s) => s.limits.y);
  const printing = useP(isPrinting);
  const [picked, setPicked] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const list = useDragScroll();
  const left = objects.filter((o) => !o.skipped);
  const chosen = left.find((o) => o.name === picked);
  if (!printing || left.length < 2) return null;
  return (
    <div class="full" role="dialog" aria-label="Skip an object">
      <header class="full-head"><Button icon="back" tone="quiet" label="Back" onPress={onClose} /><h2>Skip an object</h2></header>
      <div class="skip">
        <svg class="bedmap" viewBox={`-6 -6 ${w + 12} ${h + 12}`} aria-label="Bed from above">
          <rect x="-3" y="-3" width={w + 6} height={h + 6} rx="16" fill="#17191a" stroke="#474c51" stroke-width="1.2" />
          <path d={[1, 2, 3, 4, 5, 6].map((i) => `M${(w * i) / 7} 0V${h}M0 ${(h * i) / 7}H${w}`).join("")} stroke="#25282b" stroke-width="1" />
          {objects.map((o, i) => {
            if (!o.outline.length) return null; // still in the list
            const [x, y] = middle(o);
            return (
              <g key={o.name} class={`object ${o.skipped ? "gone" : ""} ${o.name === picked ? "picked" : ""}`} onClick={() => !o.skipped && setPicked(o.name)}>
                <circle cx={x} cy={h - y} r="32" fill="transparent" />
                <polygon points={o.outline.map(([a, b]) => `${a},${h - b}`).join(" ")} />
                <text x={x} y={h - y + 7} text-anchor="middle">{i + 1}</text>
              </g>
            );
          })}
        </svg>
        <div class="skip-side">
          <div class="scroll" ref={list}><div class="card ruled">
            {objects.map((o, i) => (
              <button type="button" class="row" key={o.name} disabled={o.skipped} aria-pressed={o.name === picked} onClick={() => setPicked(o.name)}>
                <b>{i + 1}</b><span class="two-lines">{o.name}</span>{(o.skipped || o.current) && <span class="dim">{o.skipped ? "Skipped" : "Now"}</span>}
              </button>
            ))}
          </div></div>
          <Button big tone="danger" icon="skip" off={!chosen} onPress={() => setAsking(true)}>{chosen ? "Skip this object" : "Pick an object"}</Button>
        </div>
      </div>
      {asking && chosen && (
        <Confirm title={`Skip ${chosen.name}?`} yes="Skip it" no="Keep it" danger onNo={() => setAsking(false)} onYes={async () => { setAsking(false); setPicked(null); if (await act(printer.skipObject(chosen.name))) onClose(); }}>
          <p>The printer leaves it unfinished and carries on with the rest. This can't be undone.</p>
        </Confirm>
      )}
    </div>
  );
}
