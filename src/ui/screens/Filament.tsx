import { useState } from "preact/hooks";
import type { FilamentStep } from "../../logic/contract";
import { Button, Confirm } from "../parts/controls";
import { Icon } from "../parts/Icon";
import { SpoolArt } from "../parts/Spool";
import { act, canFeed, useBeat, useP, usePrinter, whyBusy } from "../store";
import { SpoolFlow } from "./SpoolFlow";

export function FilamentScreen() {
  const running = useP((s) => !!s.filament);
  return running ? <Running /> : <Resting />;
}

function Resting() {
  const printer = usePrinter();
  const spool = useP((s) => s.spool), busy = useP((s) => (canFeed(s) ? null : s.phase === "printing" && !s.stage ? "Pause the print to change filament" : whyBusy(s)));
  const fixable = useP((s) => s.link === "online" && s.phase !== "error");
  const [open, setOpen] = useState<"load" | "edit" | "unload" | null>(null);
  const close = () => setOpen(null);
  return (
    <section class="card reel">
      <SpoolArt colour={spool?.colour ?? null} size={280} />
      <div class="reel-text">
        {spool ? <>
          <h1>{spool.type}</h1>
          <p class="reel-colour"><i style={{ background: spool.colour }} />{spool.colourName}</p>
          <dl class="pairs"><dt>Brand</dt><dd>{spool.brand}</dd><dt>Nozzle</dt><dd>{spool.nozzle} °C</dd></dl>
        </> : <>
          <h1>Nothing saved</h1>
          <p class="dim">Load a filament, or choose the one that is already in.</p>
        </>}
        <div class="reel-buttons">
          <Button big tone={spool ? "plain" : "main"} icon="load" off={!!busy} onPress={() => setOpen("load")}>Load</Button>
          <Button big icon="unload" off={!!busy} onPress={() => setOpen("unload")}>Unload</Button>
          <Button big class="wide" icon="edit" off={!fixable} onPress={() => setOpen("edit")}>{spool ? "Edit details" : "Choose what is loaded"}</Button>
        </div>
        {busy && <p class="why">{busy}</p>}
      </div>
      {open === "load" && <SpoolFlow kind="load" from={null} onClose={close} onSave={(s) => { close(); if (s) void act(printer.load(s)); }} />}
      {open === "edit" && <SpoolFlow kind="edit" from={spool} onClose={close} onSave={(s) => { close(); void act(printer.saveSpool(s)); }} />}
      {open === "unload" && (
        <Confirm title={spool ? `Unload the ${spool.type}?` : "Unload the filament?"} yes="Unload" onNo={close} onYes={() => { close(); void act(printer.unload()); }}>
          <p>{spool ? `The nozzle heats to ${spool.nozzle} °C` : "Nothing is saved, so the nozzle heats to 240 °C"} and the filament is pulled out. Once this starts it can't be stopped until it is done.</p>
        </Confirm>
      )}
    </section>
  );
}

const STEPS: Record<FilamentStep, string> = { home: "Home the toolhead", heat: "Heat nozzle", feed: "Feed the filament", purge: "Purge the old colour", wipe: "Wipe the nozzle", pull: "Pull the filament out", done: "Done" };

function Running() {
  const run = useP((s) => s.filament), spool = useP((s) => s.filament?.spool ?? s.spool), now = useP((s) => (s.filament?.step === "heat" ? Math.round(s.nozzle.now) : 0));
  const beat = useBeat(!!run, 1000);
  if (!run) return null;
  const at = run.steps.indexOf(run.step);
  const moving = run.step === "feed" || run.step === "purge" ? "in" : run.step === "pull" ? "out" : null;
  return (
    <section class="card reel">
      <SpoolArt colour={spool?.colour ?? null} size={280} turning={moving} />
      <div class="reel-text">
        <h1>{run.kind === "load" ? "Loading" : "Unloading"} {spool?.type}</h1>
        <ol class="steps">
          {run.steps.map((s, i) => (
            <li key={s} class={i < at || run.step === "done" ? "past" : i === at ? "now" : ""}>
              <span class="step-mark">{i < at || run.step === "done" ? <Icon name="check" size={20} /> : i === at ? <i style={{ opacity: beat % 2 ? 0.4 : 1 }} /> : null}</span>
              <span>{STEPS[s]}</span>{s === "heat" && i === at && <b>{now} of {run.heatTo} °C</b>}
            </li>
          ))}
        </ol>
        <p class="why">It can't be stopped part-way.</p>
      </div>
    </section>
  );
}
