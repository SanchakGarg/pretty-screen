import { useState } from "preact/hooks";
import { duration, grams } from "../../logic/format";
import { FanCell, HeatCell, LightCell, SpeedCell, ZOffsetCell } from "../parts/Cells";
import { Button, Confirm, Thumb } from "../parts/controls";
import { Icon } from "../parts/Icon";
import { EmergencyStop, MotorsOff } from "../parts/Safety";
import { SpoolArt } from "../parts/Spool";
import { TempPad } from "../parts/TempPad";
import { Voron, type Part } from "../parts/Voron";
import { act, go, isFree, nav, useBeat, useP, usePrinter } from "../store";
import { SkipObject } from "./SkipObject";

/** Emergency stop belongs to none of the views, so a finger on it survives a print ending under it. */
export function HomeScreen() {
  const view = useP((s) => (s.link !== "online" ? "offline" : s.phase === "error" ? "error" : s.phase === "done" || s.phase === "cancelled" ? "over" : s.phase === "idle" ? "idle" : "printing"));
  return <div class="home">{view === "offline" ? <Offline /> : view === "error" ? <Stopped /> : view === "over" ? <Over /> : view === "idle" ? <Idle /> : <Printing />}<EmergencyStop /></div>;
}

function Offline() {
  const name = useP((s) => s.name), link = useP((s) => s.link);
  return <section class="home-view message"><Icon name="plug" size={48} /><h1>{link === "connecting" ? `Connecting to ${name}` : `Can't reach ${name}`}</h1><p>{link === "connecting" ? "This takes a few seconds." : "Trying again by itself. Check that the printer is on."}</p></section>;
}

/** Klipper's own words and a way to restart it, nothing more. */
function Stopped() {
  const printer = usePrinter();
  const error = useP((s) => s.error);
  const [busy, setBusy] = useState(false);
  return (
    <section class="home-view stopped">
      <div class="stopped-head"><Icon name="warn" size={28} /><h1>The printer stopped</h1></div>
      <p class="card stopped-text">{error}</p>
      <Button big tone="main" icon="restart" off={busy} onPress={async () => { setBusy(true); await act(printer.restart()); setBusy(false); }}>{busy ? "Restarting" : "Restart"}</Button>
    </section>
  );
}

function Idle() {
  const last = useP((s) => s.lastFile), free = useP(isFree);
  const [part, setPart] = useState<Part | null>(null);
  const words = useP((s) => (s.filament ? (s.filament.kind === "load" ? "Loading filament" : "Unloading filament") : s.moving || s.stage ? (s.stage ?? "Moving") : "Ready"));
  return (
    <div class="home-view idle">
      <section class="hero"><h1>{words}</h1><Voron onPart={setPart} /></section>
      {part && <TempPad which={part} onClose={() => setPart(null)} />}
      <div class="under-hero"><MotorsOff /></div>
      <div class="idle-side">
        <div class="card ruled cells two"><HeatCell which="nozzle" /><HeatCell which="bed" /><FanCell /><LightCell /></div>
        <div class="card ruled idle-rows">
          <FilamentRow />
          <div class="idle-row">
            <Thumb src={last?.thumb ?? null} />
            <span class="idle-text">{last ? <><b class="one-line">{last.name}</b><span>Last print</span></> : <b>Nothing printed yet</b>}</span>
            {last && <Button off={!free} onPress={() => nav.set({ starting: last })}>Print again</Button>}
          </div>
        </div>
        <Button big tone="main" icon="files" onPress={() => go("files")}>Print files</Button>
      </div>
    </div>
  );
}

function FilamentRow() {
  const spool = useP((s) => s.filament?.spool ?? s.spool);
  const run = useP((s) => s.filament?.kind ?? null);
  return (
    <button type="button" class="idle-row" onClick={() => go("filament")}>
      <SpoolArt colour={spool?.colour ?? null} size={56} />
      <span class="idle-text">
        {spool ? <><b class="one-line">{spool.type}, {spool.colourName}</b><span>{run ? (run === "load" ? "Loading" : "Unloading") : spool.brand}</span></> : <><b>No filament saved</b><span>Tap to choose it</span></>}
      </span>
      <Icon name="next" size={22} />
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
  if (preparing) return <div class="big-line stage-line"><h1 class="stage">{stage ?? "Preparing"}</h1><p class="stage-more">{heat ? `${heat[0]} of ${heat[1]} °C` : "Getting ready to print"}</p></div>;
  return <div class="big-line"><strong>{percent}<small>%</small></strong>{(stage ?? (paused ? "Paused" : null)) && <span class={`tag ${stage ? "" : "warn"}`}>{stage === "Cancelling" ? "Stopping" : (stage ?? "Paused")}</span>}</div>;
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

function Printing() {
  const printer = usePrinter();
  const name = useP((s) => s.job?.file.name ?? "");
  const paused = useP((s) => s.phase === "paused"), preparing = useP((s) => s.phase === "preparing");
  const changing = useP((s) => !!s.filament || s.stage === "Pausing" || s.stage === "Resuming" || s.stage === "Cancelling");
  const skippable = useP((s) => (s.job?.objects.filter((o) => !o.skipped).length ?? 0) > 1);
  const [open, setOpen] = useState<"stop" | "skip" | null>(null);
  const close = () => setOpen(null);
  return (
    <div class="home-view printing">
      <section class="card job">
        <Growing />
        <div class="job-text"><p class="job-name two-lines">{name}</p><Big /><Bar /><Facts /></div>
      </section>
      <Readings />
      <div class="job-buttons">
        <Button big icon="skip" off={!skippable || changing} onPress={() => setOpen("skip")}>Skip object</Button>
        <Button big tone={paused ? "main" : "plain"} icon={paused ? "play" : "pause"} off={preparing || changing} onPress={() => act(paused ? printer.resume() : printer.pause())}>{paused ? "Resume" : "Pause"}</Button>
        <Button big class="red" icon="stop" off={changing} onPress={() => setOpen("stop")}>Stop print</Button>
      </div>
      {open === "skip" && <SkipObject onClose={close} />}
      {open === "stop" && <Confirm title="Stop this print?" yes="Stop print" no="Keep printing" danger onNo={close} onYes={() => { close(); void act(printer.stop()); }}><p>It can't be picked up again afterwards.</p></Confirm>}
    </div>
  );
}

const Readings = () => <div class="card ruled cells across"><HeatCell which="nozzle" /><HeatCell which="bed" /><FanCell /><LightCell /><SpeedCell /><ZOffsetCell /></div>;

/** Finished or stopped: what came of it, then back to idle. */
function Over() {
  const printer = usePrinter();
  const done = useP((s) => s.phase === "done"), job = useP((s) => (s.job ? { file: s.job.file, elapsed: s.job.elapsed, at: Math.floor(s.job.progress * 100) } : null));
  const file = useP((s) => s.job?.file ?? s.lastFile);
  return (
    <div class="home-view printing">
      <section class="card job">
        <div class="growing"><div class={done ? "" : "growing-ghost"}><Thumb src={file?.thumb ?? null} /></div></div>
        <div class="job-text">
          <h1 class="over-title"><span class={`badge ${done ? "" : "cut"}`}><Icon name={done ? "check" : "stop"} size={22} /></span>{done ? "Print finished" : "Print stopped"}</h1>
          <p class="job-name two-lines">{file?.name}</p>
          <div class="facts">
            {job && <span><Icon name="clock" /><b>{duration(job.elapsed)}</b></span>}
            {done && file ? file.grams > 0 && <span><Icon name="weight" /><b>{grams(file.grams)}</b></span> : job && <span><Icon name="layers" /><b>{job.at}%</b><i>printed</i></span>}
          </div>
        </div>
      </section>
      <Readings />
      <div class="job-buttons">
        <Button big icon="restart" off={!file} onPress={() => file && nav.set({ starting: file })}>Print again</Button>
        <Button big tone="main" icon="check" onPress={() => act(printer.clear())}>{done ? "Plate is clear" : "Done"}</Button>
      </div>
    </div>
  );
}
