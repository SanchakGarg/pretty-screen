import "./device.css";
import type { JSX } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Printer } from "../../logic/contract";
import { accentVars } from "../../logic/accent";
import { duration } from "../../logic/format";
import { Icon, WifiBars, type IconName } from "../parts/Icon";
import { TempPad } from "../parts/TempPad";
import { ControlScreen } from "../screens/Control";
import { FilamentScreen } from "../screens/Filament";
import { FilesScreen } from "../screens/Files";
import { HomeScreen } from "../screens/Home";
import { SettingsScreen } from "../screens/Settings";
import { StartPrint } from "../screens/StartPrint";
import { canHeat, go, isPrinting, nav, PrinterContext, resetNav, useNav, useP, usePrinter, useSettings, type ScreenName } from "../store";

const SCREENS: Record<ScreenName, { text: string; icon: IconName; show: () => JSX.Element }> = {
  home: { text: "Home", icon: "home", show: HomeScreen },
  files: { text: "Files", icon: "files", show: FilesScreen },
  control: { text: "Control", icon: "control", show: ControlScreen },
  filament: { text: "Filament", icon: "filament", show: FilamentScreen },
  settings: { text: "Settings", icon: "settings", show: SettingsScreen },
};

/** The 800x480 screen, everything the printer shows and nothing else. */
export function Device({ printer }: { printer: Printer }) {
  const [settings] = useSettings();
  useLayoutEffect(resetNav, [printer]);
  return (
    <PrinterContext.Provider value={printer}>
      <div class="device" style={accentVars(settings.accent) as Record<string, string>}>
        <Rail />
        <Status />
        <Current />
        <Notice />
        <StartPrint />
        {settings.brightness < 100 && <div class="dimmer" style={{ opacity: (100 - settings.brightness) * 0.0085 }} />}
        <Sleep after={settings.sleepAfter} />
      </div>
    </PrinterContext.Provider>
  );
}

function Rail() {
  const screen = useNav((n) => n.screen);
  return (
    <nav class="rail">
      {(Object.keys(SCREENS) as ScreenName[]).map((name) => (
        <button type="button" key={name} aria-current={screen === name ? "page" : undefined} onClick={() => go(name)}>
          <Icon name={SCREENS[name].icon} size={32} /><span>{SCREENS[name].text}</span>
        </button>
      ))}
    </nav>
  );
}

function Current() {
  const screen = useNav((n) => n.screen);
  const Show = SCREENS[screen].show;
  return <main class="page" key={screen}><Show /></main>;
}

function Temp({ which }: { which: "nozzle" | "bed" }) {
  const now = useP((s) => Math.round(s[which].now)), target = useP((s) => Math.round(s[which].target));
  const usable = useP(canHeat);
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" class={`temp ${target > now + 2 ? "heating" : ""}`} aria-label={`${which} temperature`} disabled={!usable} onClick={() => setOpen(true)}>
      <Icon name={which} size={26} /><b>{now}</b>{target > 0 && <span>/ {target}</span>}<i>°C</i>
    </button>
    {open && <TempPad which={which} onClose={() => setOpen(false)} />}
  </>;
}

function Status() {
  const name = useP((s) => s.name), bars = useP((s) => s.network.bars), link = useP((s) => s.link);
  return (
    <header class="status">
      <b class="status-name">{name}</b>
      <RunningNow />
      <Temp which="nozzle" /><Temp which="bed" />
      <span class="status-wifi" aria-label={link === "online" ? `Wi-Fi ${bars} of 4` : "Not connected"}>{link === "online" ? <WifiBars bars={bars} /> : <Icon name="plug" />}</span>
    </header>
  );
}

/** Away from Home, the running print stays in sight and one tap away. */
function RunningNow() {
  const away = useNav((n) => n.screen !== "home");
  const percent = useP((s) => (s.job && isPrinting(s) ? Math.floor(s.job.progress * 100) : null));
  const words = useP((s) => (s.phase === "paused" ? "Paused" : s.phase === "preparing" ? (s.stage ?? "Preparing") : s.job?.remaining != null ? `${duration(s.job.remaining)} left` : ""));
  const stopped = useP((s) => s.phase === "error"), starting = useP((s) => s.phase === "preparing");
  if (!away || (percent === null && !stopped)) return <span class="grow" />;
  return <button type="button" class={`running ${stopped ? "stopped-pill" : ""}`} onClick={() => go("home")}>{stopped ? <><Icon name="warn" size={24} /><b>Printer stopped</b></> : <>{!starting && <b>{percent}%</b>}<span>{words}</span></>}</button>;
}

function Notice() {
  const notice = useNav((n) => n.notice);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => nav.set({ notice: null }), 9000); return () => clearTimeout(t); }, [notice]);
  if (!notice) return null;
  return <button type="button" class="notice" aria-live="assertive" onClick={() => nav.set({ notice: null })}><Icon name="warn" /><span>{notice}</span><Icon name="close" size={24} /></button>;
}

/** Goes dark after a while without a touch. The touch that wakes it does nothing else; so does a print that ends. */
function Sleep({ after }: { after: number }) {
  const printer = usePrinter();
  const [asleep, setAsleep] = useState(false);
  const phase = useP((s) => s.phase);
  const last = useRef(0);
  useEffect(() => { last.current = Date.now(); setAsleep(false); }, [phase, printer, after]);
  useEffect(() => {
    if (!after) return;
    const touched = () => { last.current = Date.now(); };
    window.addEventListener("pointerdown", touched, true);
    const t = setInterval(() => { if (Date.now() - last.current > after * 60_000) setAsleep(true); }, 5000);
    return () => { clearInterval(t); window.removeEventListener("pointerdown", touched, true); };
  }, [after]);
  return asleep ? <button type="button" class="asleep" aria-label="Wake the screen" onClick={() => setAsleep(false)} /> : null;
}
