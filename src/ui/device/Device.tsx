import "./device.css";
import type { JSX } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Host, Printer } from "../../logic/contract";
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
import { canHeat, go, isPrinting, HostContext, nav, openPage, PrinterContext, resetNav, useHost, useNav, useP, usePrinter, useSettings, type ScreenName } from "../store";

const SCREENS: Record<ScreenName, { text: string; icon: IconName; show: () => JSX.Element }> = {
  home: { text: "Home", icon: "home", show: HomeScreen },
  files: { text: "Files", icon: "files", show: FilesScreen },
  control: { text: "Control", icon: "control", show: ControlScreen },
  filament: { text: "Filament", icon: "filament", show: FilamentScreen },
  settings: { text: "Settings", icon: "settings", show: SettingsScreen },
};

/** The screen, everything the printer shows and nothing else. */
export function Device({ printer, host }: { printer: Printer; host: Host }) {
  const [settings] = useSettings();
  useLayoutEffect(resetNav, [printer]);
  // The real link reports what goes wrong after an action was accepted.
  useEffect(() => printer.onTrouble?.((notice) => nav.set({ notice, stays: true })), [printer]);
  return (
    <HostContext.Provider value={host}><PrinterContext.Provider value={printer}>
      <div class="device" style={accentVars(settings.accent) as Record<string, string>}>
        <Rail />
        <Status />
        <Current />
        <Notice />
        <StartPrint />
        <Light brightness={settings.brightness} after={settings.sleepAfter} />
      </div>
    </PrinterContext.Provider></HostContext.Provider>
  );
}

function Rail() {
  const screen = useNav((n) => n.screen);
  return (
    <nav class="rail">
      {(Object.keys(SCREENS) as ScreenName[]).map((name) => (
        <button type="button" key={name} aria-current={screen === name ? "page" : undefined} onClick={() => go(name)}>
          <Icon name={SCREENS[name].icon} size={28} /><span>{SCREENS[name].text}</span>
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
      <Icon name={which} size={22} /><b>{now}</b><span>{target > 0 && `/ ${target} `}°C</span>
    </button>
    {open && <TempPad which={which} onClose={() => setOpen(false)} />}
  </>;
}

function Status() {
  const name = useP((s) => s.name), bars = useP((s) => s.network.bars), link = useP((s) => s.link);
  const home = useNav((n) => n.screen === "home"); // which shows them larger itself
  return (
    <header class="status">
      <b class="status-name">{name}</b>
      <RunningNow />
      {!home && <><Temp which="nozzle" /><Temp which="bed" /></>}
      <button type="button" class="status-wifi" onClick={() => openPage("wifi")} aria-label={link === "online" ? `Wi-Fi ${bars} of 4` : "Not connected"}>{link === "online" ? <WifiBars bars={bars} /> : <Icon name="plug" />}</button>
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
  return <button type="button" class={`running ${stopped ? "stopped-pill" : ""}`} onClick={() => go("home")}>{stopped ? <><Icon name="warn" size={22} />Printer stopped</> : <><i class="live-dot" />{!starting && `${percent}%`}<span>{words}</span></>}</button>;
}

function Notice() {
  const notice = useNav((n) => n.notice), stays = useNav((n) => n.stays);
  useEffect(() => { if (!notice || stays) return; const t = setTimeout(() => nav.set({ notice: null }), 9000); return () => clearTimeout(t); }, [notice, stays]);
  if (!notice) return null;
  return <button type="button" class="notice" aria-live="assertive" onClick={() => nav.set({ notice: null })}><Icon name="warn" /><span>{notice}</span><Icon name="close" size={24} /></button>;
}

/**
 * Brightness, and going dark after a while without a touch. A real backlight does both; without one the picture is darkened.
 * The touch that wakes it does nothing else. A print that ends wakes it too.
 */
function Light({ brightness, after }: { brightness: number; after: number }) {
  const printer = usePrinter(), host = useHost();
  const asleep = useNav((n) => n.asleep), setAsleep = (asleep: boolean) => { if (nav.get().asleep !== asleep) nav.set({ asleep }); };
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
  // A finger on the slider changes this many times a second; the backlight only needs the latest.
  useEffect(() => { const t = setTimeout(() => host.backlight?.(brightness, !asleep), 60); return () => clearTimeout(t); }, [host, brightness, asleep]);
  if (asleep) return <button type="button" class="asleep" aria-label="Wake the screen" onClick={() => setAsleep(false)} />;
  return !host.backlight && brightness < 100 ? <div class="dimmer" style={{ opacity: (100 - brightness) * 0.0085 }} /> : null;
}
