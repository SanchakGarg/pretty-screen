import "./bench.css";
import { useEffect, useState } from "preact/hooks";
import { checkStart } from "../../logic/checks";
import type { PrinterId, SimPrinter } from "../../logic/contract";
import { createSimHost } from "../../sim/sim-host";
import { createSim } from "../../sim/sim-printer";
import { Device } from "../device/Device";
import { useFit } from "../parts/useFit";
import { useStore } from "../store";

const FAULT = "Heater extruder not heating at expected rate\nSee the 'verify_heater' section in docs/Config_Reference.md for the parameters that control this check.";
const PANEL = 300, EDGE = 28, WIDE = 860;

/** The page for trying the screen out in a browser, in the proportions it has on the printer. None of this goes to the printer. */
export function Bench({ first }: { first: PrinterId }) {
  const [id, setId] = useState(first), [speed, setSpeed] = useState(1), [fit, setFit] = useState(false), [said, setSaid] = useState("");
  const [printer, setPrinter] = useState<SimPrinter>(() => createSim(first));
  const [host] = useState(createSimHost);
  useEffect(() => { printer.setTimeScale(speed); }, [printer, speed]);
  const room = useFit(() => Math.min((innerWidth - (innerWidth > 900 ? PANEL : 0) - 64 - EDGE * 2) / WIDE, (innerHeight - 64 - EDGE * 2) / 480));
  const scale = fit ? Math.max(0.3, room) : 1;
  const phase = useStore(printer, (s) => s.phase);
  const running = phase === "preparing" || phase === "printing" || phase === "paused";

  const change = (next: PrinterId) => { if (next === id) return; printer.dispose(); setId(next); setSaid(""); setPrinter(createSim(next)); };
  const start = async () => {
    const files = await printer.files(), spool = printer.get().spool;
    const right = files.filter((f) => !spool || checkStart(f, spool) === "ok");
    const file = right.find((f) => / x[4-9]\b/.test(f.name)) ?? right[0];
    try { setSaid(""); if (file) await printer.print(file.path); } catch (e) { setSaid((e as Error).message); }
  };
  return (
    <div class="bench">
      <div class="stand">
        <div class="bezel" style={{ width: `${WIDE * scale + EDGE * 2}px`, height: `${480 * scale + EDGE * 2}px` }}>
          <div class="bezel-screen" style={scale === 1 ? undefined : { transform: `scale(${scale})` }}><Device key={id} printer={printer} host={host} /></div>
        </div>
      </div>
      <aside class="panel">
        <h1>Pretend printer</h1>
        <Choice name="Printer" value={id} options={[["aden", "Aden"], ["november", "November"]]} onPick={change} />
        <Choice name="Time" value={speed} options={[[1, "1x"], [10, "10x"], [60, "60x"]]} onPick={setSpeed} />
        <Choice name="Screen size" value={fit} options={[[false, "100%"], [true, "Fit"]]} onPick={setFit} />
        <div class="panel-buttons">
          <button type="button" disabled={running} onClick={start}>Start a print</button>
          <button type="button" disabled={!running} onClick={() => printer.finishSoon()}>Finish soon</button>
          <button type="button" onClick={() => printer.fail(FAULT)}>Cause an error</button>
          <button type="button" onClick={() => { setSaid(""); printer.reset(); }}>Reset the printer</button>
        </div>
        {said && <p class="panel-said">{said}</p>}
        <p class="panel-note">Reset also forgets the saved filament. <a href={`?device=1&printer=${id}`} target="_blank" rel="noreferrer">Open the screen on its own</a></p>
      </aside>
    </div>
  );
}

function Choice<T extends string | number | boolean>({ name, value, options, onPick }: { name: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return <fieldset><legend>{name}</legend><div>{options.map(([v, text]) => <button type="button" key={text} aria-pressed={v === value} onClick={() => onPick(v)}>{text}</button>)}</div></fieldset>;
}
