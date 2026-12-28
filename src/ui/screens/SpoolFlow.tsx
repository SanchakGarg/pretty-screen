import { useState } from "preact/hooks";
import type { FilamentType, Spool } from "../../logic/contract";
import { BRANDS, COLOURS, FILAMENTS, kindOf, loadTemp } from "../../logic/filaments";
import { ColourPicker } from "../parts/ColourPicker";
import { Button, Keyboard, useDragScroll } from "../parts/controls";
import { Icon } from "../parts/Icon";
import { SpoolArt } from "../parts/Spool";
import { useP } from "../store";

type Step = "type" | "brand" | "brand-name" | "colour" | "mix" | "mix-name" | "check";
const TITLES: Record<Step, string> = { type: "Which filament?", brand: "Which brand?", "brand-name": "Brand name", colour: "Which colour?", mix: "Mix a colour", "mix-name": "Name this colour", check: "" };
const BACK: Record<Step, Step | null> = { type: null, brand: "type", "brand-name": "brand", colour: "type", mix: "colour", "mix-name": "mix", check: "colour" };

/** Type, then colour, then a last look with the temperature already filled in. Loading and correcting ask the same questions. */
export function SpoolFlow({ kind, from, onSave, onClose }: { kind: "load" | "edit"; from: Spool | null; onSave: (s: Spool | null) => void; onClose: () => void }) {
  const old = useP((s) => s.spool), max = useP((s) => s.limits.nozzle);
  const [step, setStep] = useState<Step>("type");
  const [brand, setBrand] = useState(from?.brand ?? "eSUN");
  const [type, setType] = useState<FilamentType | null>(from?.type ?? null);
  const [colour, setColour] = useState(from ? { name: from.colourName, hex: from.colour } : null);
  const [nozzle, setNozzle] = useState(from?.nozzle ?? 0);
  const [mix, setMix] = useState({ name: "", hex: "#3D8BFF" });
  const [name, setName] = useState("");
  const list = useDragScroll();
  const back = BACK[step];
  const spool: Spool | null = type && colour && { brand, type, colourName: colour.name, colour: colour.hex, nozzle };
  const pickType = (t: FilamentType) => { if (t !== type) { setType(t); setNozzle(kindOf(t).nozzle); setColour(null); } setStep("colour"); };
  const pickColour = (c: { name: string; hex: string }) => { setColour(c); setStep("check"); };

  return (
    <div class="full" role="dialog" aria-label={kind === "load" ? "Load filament" : "Edit filament"}>
      <header class="full-head">
        <Button icon={back ? "back" : "close"} tone="quiet" label={back ? "Back" : "Close"} onPress={() => (back ? setStep(back) : onClose())} />
        <h2>{step === "check" ? (kind === "load" ? "Ready to load" : "Save these details?") : TITLES[step]}</h2>
        {step === "type" && <Button onPress={() => setStep("brand")} class="brand-button">Brand: {brand}</Button>}
        {back && <Button icon="close" tone="quiet" label="Close" onPress={onClose} />}
      </header>

      {step === "type" && <div class="choices types">
        {FILAMENTS.map((f) => <button type="button" key={f.type} aria-pressed={f.type === type} onClick={() => pickType(f.type)}><b>{f.type}</b><span>{f.nozzle} °C</span></button>)}
        {kind === "edit" && <button type="button" class="none" onClick={() => onSave(null)}><b>Nothing loaded</b></button>}
      </div>}

      {step === "brand" && <div class="choices types">
        {[...new Set([...BRANDS, brand])].map((b) => <button type="button" key={b} aria-pressed={b === brand} onClick={() => { setBrand(b); setStep("type"); }}><b>{b}</b></button>)}
        <button type="button" onClick={() => { setName(""); setStep("brand-name"); }}><b>Other brand</b></button>
      </div>}

      {step === "colour" && type && <div class="scroll" ref={list}><div class="choices colours">
        {COLOURS[type].map((c) => <button type="button" key={c.name} aria-pressed={c.hex === colour?.hex} onClick={() => pickColour(c)}><i style={{ background: c.hex }} /><span>{c.name}</span></button>)}
        <button type="button" onClick={() => setStep("mix")}><i class="other"><Icon name="edit" /></i><span>Other colour</span></button>
      </div></div>}

      {step === "mix" && <div class="mix">
        <ColourPicker colour={mix.hex} onChange={(hex) => setMix({ ...mix, hex })} />
        <div class="mix-side">
          <SpoolArt colour={mix.hex} size={150} />
          <Button icon="edit" onPress={() => { setName(mix.name); setStep("mix-name"); }}>{mix.name || "Give it a name"}</Button>
          <Button big tone="main" onPress={() => pickColour({ name: mix.name || "Custom", hex: mix.hex })}>Use this colour</Button>
        </div>
      </div>}

      {(step === "brand-name" || step === "mix-name") && <div class="naming">
        <p class="field">{name || <span class="dim">Type a name</span>}</p>
        <Keyboard capital value={name} onChange={setName} onDone={() => {
          const text = name.trim();
          if (step === "mix-name") { setMix({ ...mix, name: text }); setStep("mix"); } else { if (text) setBrand(text); setStep("type"); }
        }} />
      </div>}

      {step === "check" && spool && <div class="check">
        <SpoolArt colour={spool.colour} size={230} />
        <div class="check-text">
          <h1>{spool.type}</h1>
          <p>{spool.colourName}, {spool.brand}</p>
          <Degrees value={nozzle} min={kindOf(spool.type).nozzleMin} max={Math.min(max, kindOf(spool.type).nozzleMax)} onChange={setNozzle} />
          {kind === "load" && <p class="note">{old && loadTemp(old, spool) > spool.nozzle ? `Heats to ${loadTemp(old, spool)} °C first, so the ${old.type} still in the nozzle melts out. ` : ""}Put the filament into the tube now. Once this starts it can't be stopped until it is done.</p>}
          <div class="answers"><Button big onPress={onClose}>Cancel</Button><Button big tone="main" icon={kind === "load" ? "load" : "check"} onPress={() => onSave(spool)}>{kind === "load" ? "Start loading" : "Save"}</Button></div>
        </div>
      </div>}
    </div>
  );
}

function Degrees({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div class="degrees">
      <button type="button" aria-label="Cooler" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 5))}>−</button>
      <span><b>{value}</b> °C nozzle</span>
      <button type="button" aria-label="Hotter" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 5))}>+</button>
    </div>
  );
}
