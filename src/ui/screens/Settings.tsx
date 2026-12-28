import { useState } from "preact/hooks";
import { DEFAULT_SETTINGS } from "../../logic/contract";
import { ColourPicker } from "../parts/ColourPicker";
import { Button, Confirm, Segments, Slider } from "../parts/controls";
import { Icon } from "../parts/Icon";
import { act, isFree, isPrinting, useP, usePrinter, useSettings } from "../store";

const ACCENTS = [
  { name: "Green", hex: DEFAULT_SETTINGS.accent }, { name: "Teal", hex: "#14B8A6" }, { name: "Sky", hex: "#38BDF8" }, { name: "Blue", hex: "#3B82F6" }, { name: "Violet", hex: "#8B5CF6" }, { name: "Pink", hex: "#EC4899" },
  { name: "Red", hex: "#E5322D" }, { name: "Orange", hex: "#F97316" }, { name: "Yellow", hex: "#FACC15" }, { name: "Lime", hex: "#A3E635" }, { name: "Sand", hex: "#D8C3A5" }, { name: "White", hex: "#F1F3F5" },
];
const SLEEPS = [{ value: 10, text: "10 min" }, { value: 30, text: "30 min" }, { value: 60, text: "1 hour" }, { value: 0, text: "Never" }];

export function SettingsScreen() {
  const [settings, save] = useSettings();
  const [picking, setPicking] = useState(false);
  if (picking) return <AccentPicker accent={settings.accent} onChange={(accent) => save({ accent })} onBack={() => setPicking(false)} />;
  return (
    <div class="settings">
      <section class="card">
        <h2>Screen</h2>
        <button type="button" class="row accent-row" onClick={() => setPicking(true)}><span>Accent colour</span><i class="accent-dot" /><Icon name="next" /></button>
        <div class="setting"><p><span>Brightness</span><b>{settings.brightness}%</b></p><Slider label="Brightness" min={20} step={5} value={settings.brightness} onChange={(brightness) => save({ brightness })} /></div>
        <div class="setting"><p><span>Sleep after</span></p><Segments label="Sleep after" options={SLEEPS} value={settings.sleepAfter} onPick={(sleepAfter) => save({ sleepAfter })} /></div>
      </section>
      <PrinterCard />
    </div>
  );
}

function PrinterCard() {
  const printer = usePrinter();
  const name = useP((s) => s.name), code = useP((s) => s.code), net = useP((s) => s.network), v = useP((s) => s.versions);
  const free = useP(isFree), printing = useP((s) => isPrinting(s) || !!s.filament), levelling = useP((s) => s.stage === "Levelling gantry");
  const [asking, setAsking] = useState(false);
  return (
    <section class="card">
      <h2>{name}{code && <span class="dim">{code}</span>}</h2>
      <dl class="pairs">
        <dt>Wi-Fi</dt><dd>{net.ssid}</dd><dt>Address</dt><dd>{net.ip}</dd>
        <dt>Klipper</dt><dd>{v.klipper}</dd><dt>Moonraker</dt><dd>{v.moonraker}</dd><dt>Screen</dt><dd>{v.screen}</dd>
      </dl>
      <div class="setting-buttons">
        <Button big icon="level" off={!free} onPress={() => act(printer.level())}>{levelling ? "Levelling" : "Level gantry"}</Button>
        <Button big icon="restart" off={printing} onPress={() => setAsking(true)}>Restart</Button>
      </div>
      {printing && <p class="why">Off until the printer is free</p>}
      {asking && <Confirm title="Restart Klipper?" yes="Restart" onNo={() => setAsking(false)} onYes={() => { setAsking(false); void act(printer.restart()); }}><p>The heaters turn off, and the printer needs homing again afterwards.</p></Confirm>}
    </section>
  );
}

function AccentPicker({ accent, onChange, onBack }: { accent: string; onChange: (hex: string) => void; onBack: () => void }) {
  return (
    <section class="card accent-page">
      <header class="full-head"><Button icon="back" tone="quiet" label="Back to settings" onPress={onBack} /><h2>Accent colour</h2><code>{accent}</code></header>
      <div class="accent-body">
        <div class="swatches">{ACCENTS.map((a) => <button type="button" key={a.hex} aria-label={a.name} aria-pressed={a.hex === accent} onClick={() => onChange(a.hex)}><i style={{ background: a.hex }} /></button>)}</div>
        <ColourPicker colour={accent} onChange={onChange} />
      </div>
    </section>
  );
}
