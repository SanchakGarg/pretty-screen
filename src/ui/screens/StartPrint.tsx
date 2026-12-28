import { useState } from "preact/hooks";
import { checkStart } from "../../logic/checks";
import type { PrintFile } from "../../logic/contract";
import { duration, grams } from "../../logic/format";
import { Button, Confirm, Overlay, Thumb } from "../parts/controls";
import { act, go, nav, useNav, useP, usePrinter } from "../store";
import { SpoolFlow } from "./SpoolFlow";

/** Every print starts here. It asks for the filament only when none is saved, and otherwise uses what is loaded. */
export function StartPrint() {
  const file = useNav((n) => n.starting);
  return file && <Asking key={file.path} file={file} />;
}

function Asking({ file }: { file: PrintFile }) {
  const printer = usePrinter();
  const spool = useP((s) => s.spool);
  const [choosing, setChoosing] = useState(false), [busy, setBusy] = useState(false);
  const close = () => nav.set({ starting: null });
  const start = async () => {
    setBusy(true);
    if (await act(printer.print(file.path))) go("home"); else close();
  };
  if (choosing) return <SpoolFlow kind="edit" from={spool} onClose={() => setChoosing(false)} onSave={async (s) => { if (await act(printer.saveSpool(s))) setChoosing(false); }} />;
  if (!spool) {
    return (
      <Overlay label="Which filament is loaded?" onClose={close}>
        <h2>Which filament is loaded?</h2>
        <div class="sheet-text"><p>A print can only start once this is saved.{file.family ? ` This file is made for ${file.family}.` : ""}</p></div>
        <div class="answers"><Button big onPress={close}>Cancel</Button><Button big tone="main" onPress={() => setChoosing(true)}>Choose filament</Button></div>
      </Overlay>
    );
  }
  const facts = [file.estimate > 0 && duration(file.estimate), file.grams > 0 && grams(file.grams)].filter(Boolean).join(", ");
  return (
    <Confirm title="Is the plate clear?" yes={busy ? "Starting" : "Start print"} onNo={close} onYes={() => !busy && void start()}>
      <div class="ready">
        <Thumb src={file.thumb} />
        <div><b class="two-lines">{file.name}</b>{facts && <span>{facts}</span>}<span class="loaded"><i class="dot" style={{ background: spool.colour }} /><span class="one-line">{spool.type}, {spool.colourName}</span></span></div>
      </div>
      {checkStart(file, spool) === "mismatch" && <p>File made for {file.family}, {spool.type} is loaded.</p>}
    </Confirm>
  );
}
