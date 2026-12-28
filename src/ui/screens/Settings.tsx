import { useState } from "preact/hooks";
import { DEFAULT_SETTINGS } from "../../logic/contract";
import { ColourPicker } from "../parts/ColourPicker";
import { Button, Confirm, Segments, Slider } from "../parts/controls";
import { Line, Page } from "../parts/Page";
import { act, isFree, isPrinting, openPage, useNav, useP, usePrinter, useSettings } from "../store";
import { AccessPage, Code, useAccess } from "./Access";
import { CommandsPage } from "./Commands";
import { WifiPage } from "./Wifi";

export function SettingsScreen() {
  const page = useNav((n) => n.page);
  switch (page) {
    case "wifi": return <WifiPage />;
    case "commands": return <CommandsPage />;
    case "access": return <AccessPage />;
    case "screen": return <ScreenPage />;
    case "accent": return <AccentPage />;
    case "machine": return <MachinePage />;
    case "about": return <AboutPage />;
    default: return <List />;
  }
}

/** With no network name to show, the address says enough. */
const useNetwork = () => useP((s) => s.network.ssid || s.network.ip || "Not connected");

function List() {
  const network = useNetwork(), name = useP((s) => s.name), code = useP((s) => s.code);
  const [settings] = useSettings();
  const { access } = useAccess();
  return (
    <div class="lines whole">
      <Line icon="wifi" name="Wi-Fi" onPress={() => openPage("wifi")}>{network}</Line>
      <Line icon="code" name="Commands" onPress={() => openPage("commands")}>Macros and console</Line>
      <Line icon="key" name="Access code" onPress={() => openPage("access")}>{access && <Code code={access.code} />}</Line>
      <Line icon="screen" name="Screen" onPress={() => openPage("screen")}>Brightness {settings.brightness}%<i class="accent-dot" /></Line>
      <Line icon="machine" name="Machine" onPress={() => openPage("machine")}>Level, restart, emergency stop</Line>
      <Line icon="info" name="About" onPress={() => openPage("about")}>{name}{code && `, ${code}`}</Line>
    </div>
  );
}

const SLEEPS = [{ value: 10, text: "10 min" }, { value: 30, text: "30 min" }, { value: 60, text: "1 hour" }, { value: 0, text: "Never" }];

function ScreenPage() {
  const [settings, save] = useSettings();
  return (
    <Page title="Screen">
      <div class="lines">
        <Line name="Accent colour" onPress={() => openPage("accent")}>{settings.accent}<i class="accent-dot" /></Line>
        <div class="card setting"><p><span>Brightness</span><b>{settings.brightness}%</b></p><Slider label="Brightness" min={20} step={5} value={settings.brightness} onChange={(brightness) => save({ brightness })} /></div>
        <div class="card setting"><p><span>Sleep after</span></p><Segments label="Sleep after" options={SLEEPS} value={settings.sleepAfter} onPick={(sleepAfter) => save({ sleepAfter })} /></div>
      </div>
    </Page>
  );
}

const ACCENTS = [
  { name: "Grey", hex: DEFAULT_SETTINGS.accent }, { name: "White", hex: "#F1F3F5" }, { name: "Green", hex: "#22C55E" }, { name: "Teal", hex: "#14B8A6" }, { name: "Sky", hex: "#38BDF8" }, { name: "Blue", hex: "#3B82F6" },
  { name: "Violet", hex: "#8B5CF6" }, { name: "Pink", hex: "#EC4899" }, { name: "Red", hex: "#E5322D" }, { name: "Orange", hex: "#F97316" }, { name: "Yellow", hex: "#FACC15" }, { name: "Lime", hex: "#A3E635" },
];

function AccentPage() {
  const [{ accent }, save] = useSettings();
  return (
    <Page title="Accent colour" back="screen" fixed actions={<code>{accent}</code>}>
      <div class="card accent-body">
        <div class="swatches">{ACCENTS.map((a) => <button type="button" key={a.hex} aria-label={a.name} aria-pressed={a.hex === accent} onClick={() => save({ accent: a.hex })}><i style={{ background: a.hex }} /></button>)}</div>
        <ColourPicker colour={accent} onChange={(hex) => save({ accent: hex })} />
      </div>
    </Page>
  );
}

function MachinePage() {
  const printer = usePrinter();
  const free = useP(isFree), running = useP((s) => isPrinting(s) || !!s.filament), online = useP((s) => s.link === "online"), stopped = useP((s) => s.phase === "error");
  const levelling = useP((s) => s.stage === "Levelling gantry");
  const [asking, setAsking] = useState<"motors" | "restart" | "halt" | null>(null);
  const close = () => setAsking(null);
  const then = (action: () => Promise<void>) => () => { close(); void act(action()); };
  return (
    <Page title="Machine">
      <div class="lines">
        <Line icon="level" name="Level the gantry" about="Squares it to the bed, homing first if needed"><Button off={!free} onPress={() => act(printer.level())}>{levelling ? "Levelling" : "Level"}</Button></Line>
        <Line icon="motor" name="Motors off" about={running ? "Not while the printer is working" : "Lets go of every axis, to move them by hand"}><Button off={!free} onPress={() => setAsking("motors")}>Turn off</Button></Line>
        <Line icon="restart" name="Restart Klipper" about={running ? "Not while the printer is working" : "Heaters go off and it needs homing again"}><Button off={running} onPress={() => setAsking("restart")}>Restart</Button></Line>
        <Line icon="halt" name="Emergency stop" about="Cuts heaters and motors at once"><Button tone="danger" off={!online || stopped} onPress={() => setAsking("halt")}>Stop now</Button></Line>
      </div>
      {asking === "motors" && <Confirm title="Turn the motors off?" yes="Turn off" danger onNo={close} onYes={then(() => printer.send("M84"))}><p>The gantry can drop, because only the motors hold it up. Keep hands and parts out from under it.</p></Confirm>}
      {asking === "restart" && <Confirm title="Restart Klipper?" yes="Restart" onNo={close} onYes={then(() => printer.restart())}><p>The heaters turn off, and the printer needs homing again afterwards.</p></Confirm>}
      {asking === "halt" && <Confirm title="Stop everything now?" yes="Stop now" danger onNo={close} onYes={then(() => printer.send("M112"))}><p>{running ? "This print is lost. " : ""}The gantry can drop, and Klipper needs a restart afterwards.</p></Confirm>}
    </Page>
  );
}

function AboutPage() {
  const name = useP((s) => s.name), code = useP((s) => s.code), net = useP((s) => s.network), v = useP((s) => s.versions), max = useP((s) => s.limits);
  const rows: [string, string][] = [["Name", code ? `${name}, ${code}` : name], ["Wi-Fi", net.ssid], ["Address", net.ip], ["Build space", `${max.x} x ${max.y} x ${max.z} mm`], ["Hottest", `nozzle ${max.nozzle} °C, bed ${max.bed} °C`], ["Klipper", v.klipper], ["Moonraker", v.moonraker], ["Screen", v.screen]];
  return <Page title="About"><dl class="card pairs about">{rows.filter(([, value]) => value).map(([key, value]) => <><dt>{key}</dt><dd>{value}</dd></>)}</dl></Page>;
}
