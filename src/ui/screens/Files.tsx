import { useEffect, useLayoutEffect, useMemo, useState } from "preact/hooks";
import type { Printer, PrintFile } from "../../logic/contract";
import { checkStart } from "../../logic/checks";
import { ago, duration, grams } from "../../logic/format";
import { Button, Failed, Thumb, useDragScroll } from "../parts/controls";
import { Keyboard } from "../parts/Keyboard";
import { Icon } from "../parts/Icon";
import { isFree, nav, useNav, useP, usePrinter, whyBusy } from "../store";

/** The last list and search are kept, so coming back to Files shows them at once. */
const kept: { printer: Printer | null; files: PrintFile[] | null; search: string; top: number } = { printer: null, files: null, search: "", top: 0 };

export function FilesScreen() {
  const printer = usePrinter();
  if (kept.printer !== printer) Object.assign(kept, { printer, files: null, search: "", top: 0 });
  const [files, setFiles] = useState(kept.files), [failed, setFailed] = useState(false), [again, setAgain] = useState(0);
  const online = useP((s) => s.link === "online");
  const open = useNav((n) => n.file);
  useEffect(() => {
    if (!online) return;
    let here = true;
    setFailed(false);
    printer.files().then((all) => { const sorted = [...all].sort((a, b) => b.modified - a.modified); kept.files = sorted; if (here) setFiles(sorted); }, () => { if (here) setFailed(true); });
    return () => { here = false; };
  }, [printer, online, again]);
  if (open) return <FileDetail file={open} />;
  if (!files && failed) return <Failed text="Could not read the files" onAgain={() => setAgain(again + 1)} />;
  return <FileList files={files} />;
}

function FileList({ files }: { files: PrintFile[] | null }) {
  const [search, setSearch] = useState(kept.search), [typing, setTyping] = useState(false);
  kept.search = search;
  const found = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return (files ?? []).filter((f) => { const text = `${f.name} ${f.family ?? ""}`.toLowerCase(); return words.every((w) => text.includes(w)); });
  }, [files, search]);
  return (
    <div class="files">
      <div class="files-head">
        <button type="button" aria-label="Search files" class={`search ${typing ? "typing" : ""}`} onClick={() => setTyping(true)}><Icon name="search" /><span class={search ? "" : "dim"}>{search || "Search files"}</span></button>
        {search && <Button icon="close" label="Clear the search" onPress={() => { kept.top = 0; setSearch(""); }} />}
        <span class="dim count">{files ? `${found.length} ${found.length === 1 ? "file" : "files"}` : ""}</span>
      </div>
      {files === null ? <p class="empty dim">Reading the files</p> : found.length === 0 ? <p class="empty dim">{search ? `No file matches "${search.trim()}"` : "No files on this printer yet"}</p> : <Window key={typing ? "rows" : "grid"} files={found} rows={typing} />}
      {typing && <Keyboard value={search} doneText="Hide" onChange={(v) => { kept.top = 0; setSearch(v); }} onDone={() => setTyping(false)} />}
    </div>
  );
}

/** Only the files in view, and a row either side, are on the page. Aden has about 300. */
function Window({ files, rows }: { files: PrintFile[]; rows: boolean }) {
  const list = useDragScroll();
  const across = rows ? 1 : 4, tall = rows ? 63 : 194;
  const [first, setFirst] = useState(Math.max(0, Math.floor(kept.top / tall) - 1));
  useLayoutEffect(() => { const el = list.current!; el.scrollTop = kept.top; setFirst(Math.max(0, Math.floor(el.scrollTop / tall) - 1)); }, [files]);
  const from = first * across, shown = files.slice(from, from + (rows ? 6 : 5) * across);
  return (
    <div class={`scroll ${rows ? "over-keys" : ""}`} ref={list} onScroll={(e) => { const top = e.currentTarget.scrollTop; if (!rows) kept.top = top; const next = Math.max(0, Math.floor(top / tall) - 1); if (next !== first) setFirst(next); }}>
      <div style={{ height: `${Math.ceil(files.length / across) * tall}px`, position: "relative" }}>
        <div class={rows ? "file-rows" : "file-grid"} style={{ transform: `translateY(${first * tall}px)` }}>
          {shown.map((f) => (
            <button type="button" class="file" key={f.path} onClick={() => nav.set({ file: f })}>
              <Thumb src={f.thumb} /><b class={rows ? "one-line" : "two-lines"}>{f.name}</b><span>{f.estimate > 0 ? duration(f.estimate) : ""}{f.family ? <em>{f.family}</em> : null}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function FileDetail({ file }: { file: PrintFile }) {
  const free = useP(isFree), why = useP(whyBusy);
  const spool = useP((s) => s.spool);
  return (
    <section class="card detail">
      <div class="detail-art"><Button icon="back" label="Back to the files" onPress={() => nav.set({ file: null })} /><Thumb src={file.thumb} /></div>
      <div class="detail-text">
        <h1 class="two-lines">{file.name}</h1>
        <p class="dim">Added {ago(Date.now() - file.modified)}</p>
        <div class="facts big-facts">
          {file.estimate > 0 && <span><Icon name="clock" /><b>{duration(file.estimate)}</b></span>}{file.grams > 0 && <span><Icon name="weight" /><b>{grams(file.grams)}</b></span>}
        </div>
        <dl class="pairs">
          <dt>Made for</dt><dd>{file.colour && <i class="dot" style={{ background: file.colour }} />}{file.family ?? "Not in the file"}</dd>
          <dt>Loaded</dt><dd class={checkStart(file, spool) === "mismatch" ? "mismatch" : ""}>{spool ? <><i class="dot" style={{ background: spool.colour }} />{spool.type}</> : "Nothing saved"}</dd>
          {file.nozzleTemp > 0 && <><dt>Heat</dt><dd>{file.nozzleTemp} °C, bed {file.bedTemp} °C</dd></>}
          {file.layers > 0 && <><dt>Layers</dt><dd>{file.layers}</dd></>}
        </dl>
        {!free && why && <p class="why">{why}</p>}
        <Button big tone="main" icon="play" off={!free} onPress={() => nav.set({ starting: file })}>Print</Button>
      </div>
    </section>
  );
}
