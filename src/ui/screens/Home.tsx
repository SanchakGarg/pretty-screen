import { useState } from "preact/hooks";
import { SPEED_PERCENT, type SpeedMode } from "../../logic/contract";
import { duration, grams } from "../../logic/format";
import { Button, Confirm, Overlay, Thumb } from "../parts/controls";
import { Icon } from "../parts/Icon";
import { SpoolArt } from "../parts/Spool";
import { Voron } from "../parts/Voron";
import { act, go, isFree, nav, useBeat, useP, usePrinter } from "../store";
import { SkipObject } from "./SkipObject";

export function HomeScreen() {
  const view = useP((s) => (s.link !== "online" ? "offline" : s.phase === "error" ? "error" : s.phase === "done" || s.phase === "cancelled" ? "over" : s.phase === "idle" ? "idle" : "printing"));
  return view === "offline" ? <Offline /> : view === "error" ? <Stopped /> : view === "over" ? <Over /> : view === "idle" ? <Idle /> : <Printing />;
}

function Offline() {
  const name = useP((s) => s.name), link = useP((s) => s.link);
  return <section class="card message"><Icon name="plug" size={64} /><h1>{link === "connecting" ? `Connecting to ${name}` : `Can't reach ${name}`}</h1><p>{link === "connecting" ? "This takes a few seconds." : "Trying again by itself. Check that the printer is on."}</p></section>;
}

/** Klipper's own words and a way to restart it, nothing more. */
function Stopped() {
  const printer = usePrinter();
  const error = useP((s) => s.error);
  const [busy, setBusy] = useState(false);
  return (
    <section class="card stopped">
      <div class="stopped-head"><Icon name="warn" size={48} /><h1>The printer stopped</h1></div>
      <p class="stopped-text">{error}</p>
      <Button big tone="main" icon="restart" off={busy} onPress={async () => { setBusy(true); await act(printer.restart()); setBusy(false); }}>{busy ? "Restarting" : "Restart"}</Button>
    </section>
  );
}

function Idle() {
  const printer = usePrinter();
  const light = useP((s) => s.light), last = useP((s) => s.lastFile), free = useP(isFree);
  const words = useP((s) => (s.filament ? (s.filament.kind === "load" ? "Loading filament" : "Unloading filament") : s.moving || s.stage ? (s.stage ?? "Moving") : "Ready"));
  return (
    <div class="idle">
      <section class="card machine">
        <Voron />
        <h1 class={words === "Ready" ? "" : "busy"}>{words}</h1>
        <Button class="lamp-switch" tone={light ? "main" : "plain"} icon="light" label={light ? "Turn the light off" : "Turn the light on"} onPress={() => act(printer.setLight(!light))} />
      </section>
      <FilamentCard />
      <section class="card last">
        <Thumb src={last?.thumb ?? null} />
        {last ? <div class="last-text"><span class="dim">Last print</span><b class="two-lines">{last.name}</b></div> : <div class="last-text"><b>Nothing printed yet</b></div>}
        {last && <Button icon="restart" off={!free} onPress={() => nav.set({ starting: last })}>Print again</Button>}
      </section>
      <Button class="print-files" big tone="main" icon="files" onPress={() => go("files")}>Print files</Button>
    </div>
  );
}

function FilamentCard() {
  const spool = useP((s) => s.filament?.spool ?? s.spool);
  const run = useP((s) => s.filament?.kind ?? null);
  return (
    <button type="button" class="card filament-card" onClick={() => go("filament")}>
      <SpoolArt colour={spool?.colour ?? null} size={84} />
      <span class="filament-card-text">
        {spool ? <><b>{spool.type}</b><span>{spool.colourName}</span><span class="dim">{run ? (run === "load" ? "Loading" : "Unloading") : spool.brand}</span></> : <><b>No filament saved</b><span class="dim">Tap to choose it</span></>}
      </span>
      <Icon name="next" />
    </button>
  );
}

/** The picture of the part fills in from the bed up as the layers go down. */
function Growing() {
  const thumb = useP((s) => s.job?.file.thumb ?? null);
  const grown = useP((s) => Math.round((s.phase === "preparing" ? 0 : (s.job?.progress ?? 0)) * 100));
  return <div class="growing"><div class="growing-ghost"><Thumb src={thumb} /></div><div class="growing-real" style={{ clipPath: `inset(${100 - grown}% 0 0 0)` }}><Thumb src={thumb} /></div></div>;
}

function Bar() {
  const at = useP((s) => Math.round((s.job?.progress ?? 0) * 500) / 500);
  const busy = useP((s) => s.phase === "preparing");
  const beat = useBeat(busy, 1000);
  return <div class="bar"><div style={busy ? { opacity: beat % 2 ? 0.55 : 0.25 } : { transform: `scaleX(${at})` }} /></div>;
}

function Big() {
  const preparing = useP((s) => s.phase === "preparing"), paused = useP((s) => s.phase === "paused"), stage = useP((s) => (s.filament ? (s.filament.kind === "load" ? "Loading filament" : "Unloading filament") : s.stage));
  const percent = useP((s) => Math.floor((s.job?.progress ?? 0) * 100));
  const heat = useP((s) => (s.stage === "Heating bed" ? [Math.round(s.bed.now), Math.round(s.bed.target)] : s.stage === "Heating nozzle" ? [Math.round(s.nozzle.now), Math.round(s.nozzle.target)] : null));
  if (preparing) return <div class="big-line"><h1 class="stage">{stage ?? "Preparing"}</h1><p class="stage-more">{heat ? `${heat[0]} of ${heat[1]} °C` : "Getting ready to print"}</p></div>;
  return <div class="big-line percent"><strong>{percent}<small>%</small></strong>{(stage ?? (paused ? "Paused" : null)) && <span class={`tag ${stage ? "" : "warn"}`}>{stage === "Cancelling" ? "Stopping" : (stage ?? "Paused")}</span>}</div>;
}

function Facts() {
  const left = useP((s) => (s.phase === "preparing" ? s.job?.file.estimate ?? null : s.job?.remaining ?? null));
  const words = useP((s) => (s.phase === "preparing" ? "print time" : "left"));
  const layer = useP((s) => (s.job && s.phase !== "preparing" ? (s.job.layers ? `${s.job.layer} / ${s.job.layers}` : s.job.layer ? String(s.job.layer) : "") : ""));
  return (
    <div class="facts">
      <span><Icon name="clock" /><b>{!left ? "Working it out" : duration(left)}</b>{!!left && <i>{words}</i>}</span>
      {layer && <span><Icon name="layers" /><b>{layer}</b><i>layers</i></span>}
    </div>
  );
}

const SPEEDS: { value: SpeedMode; text: string }[] = [{ value: "silent", text: "Silent" }, { value: "standard", text: "Standard" }, { value: "sport", text: "Sport" }, { value: "ludicrous", text: "Ludicrous" }];
export const speedText = (m: SpeedMode) => SPEEDS.find((s) => s.value === m)!.text;
export function SpeedSheet({ onClose }: { onClose: () => void }) {
  const printer = usePrinter();
  const speed = useP((s) => s.speed);
  return (
    <Overlay label="Speed" onClose={onClose}>
      <h2>Speed</h2>
      <div class="speeds">
        {SPEEDS.map((s) => <button type="button" key={s.value} aria-pressed={s.value === speed} onClick={() => { onClose(); void act(printer.setSpeed(s.value)); }}><b>{s.text}</b><span>{SPEED_PERCENT[s.value]}%</span></button>)}
      </div>
    </Overlay>
  );
}

function Printing() {
  const printer = usePrinter();
  const name = useP((s) => s.job?.file.name ?? "");
  const paused = useP((s) => s.phase === "paused"), preparing = useP((s) => s.phase === "preparing");
  const changing = useP((s) => !!s.filament || s.stage === "Pausing" || s.stage === "Resuming" || s.stage === "Cancelling");
  const light = useP((s) => s.light), speed = useP((s) => s.speed);
  const skippable = useP((s) => (s.job?.objects.filter((o) => !o.skipped).length ?? 0) > 1);
  const [open, setOpen] = useState<"stop" | "speed" | "skip" | null>(null);
  const close = () => setOpen(null);
  return (
    <div class="printing">
      <section class="card job">
        <Growing />
        <div class="job-text"><p class="job-name two-lines">{name}</p><Big /><Bar /><Facts /></div>
      </section>
      <div class="job-buttons">
        <Tile icon="speed" text={speedText(speed)} onPress={() => setOpen("speed")} />
        <Tile icon="light" text={light ? "Light on" : "Light off"} on={light} onPress={() => act(printer.setLight(!light))} />
        <Tile icon="skip" text="Skip object" off={!skippable || changing} onPress={() => setOpen("skip")} />
        <Tile icon={paused ? "play" : "pause"} text={paused ? "Resume" : "Pause"} tone={paused ? "main" : undefined} off={preparing || changing} onPress={() => act(paused ? printer.resume() : printer.pause())} />
        <Tile icon="stop" text="Stop" tone="danger" off={changing} onPress={() => setOpen("stop")} />
      </div>
      {open === "speed" && <SpeedSheet onClose={close} />}
      {open === "skip" && <SkipObject onClose={close} />}
      {open === "stop" && <Confirm title="Stop this print?" yes="Stop print" no="Keep printing" danger onNo={close} onYes={() => { close(); void act(printer.stop()); }}><p>It can't be picked up again afterwards.</p></Confirm>}
    </div>
  );
}

export function Tile({ icon, text, onPress, off, on, tone = "" }: { icon: Parameters<typeof Icon>[0]["name"]; text: string; onPress: () => void; off?: boolean; on?: boolean; tone?: "main" | "danger" | "" }) {
  return <button type="button" class={`tile ${tone} ${on ? "on" : ""}`} disabled={off} onClick={onPress}><i class="chip"><Icon name={icon} size={32} /></i><span>{text}</span></button>;
}

/** Finished or stopped: what came of it, then back to idle. */
function Over() {
  const printer = usePrinter();
  const done = useP((s) => s.phase === "done"), job = useP((s) => (s.job ? { file: s.job.file, elapsed: s.job.elapsed, at: Math.floor(s.job.progress * 100) } : null));
  const file = useP((s) => s.job?.file ?? s.lastFile);
  return (
    <div class="over">
      <section class="card job">
        <div class="growing"><div class={done ? "" : "growing-ghost"}><Thumb src={file?.thumb ?? null} /></div></div>
        <div class="job-text">
          <h1 class="over-title"><span class={done ? "badge-ok" : "badge-stop"}><Icon name={done ? "check" : "stop"} size={34} /></span>{done ? "Print finished" : "Print stopped"}</h1>
          <p class="job-name two-lines">{file?.name}</p>
          <div class="facts">
            {job && <span><Icon name="clock" /><b>{duration(job.elapsed)}</b></span>}
            {done && file ? file.grams > 0 && <span><Icon name="weight" /><b>{grams(file.grams)}</b></span> : job && <span><Icon name="layers" /><b>{job.at}%</b><i>printed</i></span>}
          </div>
        </div>
      </section>
      <div class="over-buttons">
        <Button big icon="restart" off={!file} onPress={() => file && nav.set({ starting: file })}>Print again</Button>
        <Button big tone="main" icon="check" onPress={() => act(printer.clear())}>{done ? "Plate is clear" : "Done"}</Button>
      </div>
    </div>
  );
}
