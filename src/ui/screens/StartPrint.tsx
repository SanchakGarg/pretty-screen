import { useState } from "preact/hooks";
import { checkStart } from "../../logic/checks";
import type { PrintFile } from "../../logic/contract";
import { duration, grams } from "../../logic/format";
import { Button, Confirm, Overlay, Thumb } from "../parts/controls";
import { act, go, nav, useNav, useP, usePrinter } from "../store";
import { SpoolFlow } from "./SpoolFlow";

/** Every print starts here. Without a saved filament there is no way past; a different one can be printed anyway. */
export function StartPrint() {
  const file = useNav((n) => n.starting);
  return file && <Asking key={file.path} file={file} />;
}

function Asking({ file }: { file: PrintFile }) {
  const printer = usePrinter();
  const spool = useP((s) => s.spool);
  const [choosing, setChoosing] = useState(false), [anyway, setAnyway] = useState(false), [busy, setBusy] = useState(false);
  const close = () => nav.set({ starting: null });
  const start = async () => {
    setBusy(true);
    if (await act(printer.print(file.path))) go("home"); else close();
  };
  if (choosing) return <SpoolFlow kind="edit" from={spool} onClose={() => setChoosing(false)} onSave={async (s) => { if (await act(printer.saveSpool(s))) { setAnyway(false); setChoosing(false); } }} />;

  const check = checkStart(file, spool);
  if (check === "no-spool" || !spool) {
    return (
      <Overlay label="Which filament is loaded?" onClose={close}>
        <h2>Which filament is loaded?</h2>
        <div class="sheet-text"><p>A print can only start once this is saved.{file.family ? ` This file is made for ${file.family}.` : ""}</p></div>
        <div class="answers"><Button big onPress={close}>Cancel</Button><Button big tone="main" onPress={() => setChoosing(true)}>Choose filament</Button></div>
      </Overlay>
    );
  }
  if (check === "mismatch" && !anyway) {
    return (
      <Overlay label="Wrong filament" onClose={close}>
        <h2>This file is made for {file.family}</h2>
        <div class="sheet-text">
          <div class="versus"><span><i>File</i><b>{file.family}</b><em>{file.nozzleTemp} °C</em></span><span class="wrong"><i>Loaded</i><b>{spool.type}</b><em>{spool.nozzle} °C</em></span></div>
          <p>Printing with the wrong filament can fail or block the nozzle.</p>
        </div>
        <div class="answers"><Button big onPress={close}>Cancel</Button><Button big onPress={() => setAnyway(true)}>Print anyway</Button><Button big tone="main" onPress={() => go("filament")}>Change filament</Button></div>
      </Overlay>
    );
  }
  return (
    <Confirm title="Is the plate clear?" yes={busy ? "Starting" : "Start print"} onNo={close} onYes={() => !busy && void start()}>
      <div class="ready"><Thumb src={file.thumb} /><div><b class="two-lines">{file.name}</b><span>{file.estimate > 0 ? `${duration(file.estimate)}, ` : ""}{file.grams > 0 ? `${grams(file.grams)} of ` : ""}{spool.colourName} {spool.type}</span></div></div>
    </Confirm>
  );
}
