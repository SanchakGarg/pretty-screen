import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import type { ConsoleLine, Macro } from "../../logic/contract";
import { browserStore } from "../../logic/store";
import { Button, Confirm, Failed, Segments, useDragScroll } from "../parts/controls";
import { Icon } from "../parts/Icon";
import { Page } from "../parts/Page";
import { TypeIn } from "../parts/TypeIn";
import { isPrinting, nav, useNav, useP, usePrinter, words } from "../store";

type Part = "macros" | "console";
/** Coming back opens the part that was last used. */
let last: Part = "macros";

export function CommandsPage() {
  const printer = usePrinter();
  const [part, setPart] = useState<Part>(last);
  const [asking, setAsking] = useState<string | null>(null);
  const working = useP((s) => isPrinting(s) || !!s.filament);
  const show = (p: Part) => { last = p; setPart(p); };
  // The answer appears in the console, so that is where every command leads.
  const send = (line: string) => {
    setAsking(null); remember(line); show("console");
    // Klipper answers in the console. Only a refusal that never got that far needs a notice.
    printer.send(line).catch((e) => { if (!printer.console().slice(-5).some((l) => l.kind === "error")) nav.set({ notice: words(e), stays: false }); });
  };
  const run = (line: string) => (working ? setAsking(line) : send(line));
  return (
    <Page title="Commands" fixed actions={<div class="parts"><Segments label="Part" options={[{ value: "macros", text: "Macros" }, { value: "console", text: "Console" }]} value={part} onPick={show} /></div>}>
      {part === "macros" ? <Macros onRun={run} /> : <Console onRun={run} />}
      {asking && <Confirm title="Run this while the printer works?" yes="Run it" danger onNo={() => setAsking(null)} onYes={() => send(asking)}><p class="line-preview">{asking}</p><p>It can spoil the print or the filament change that is going on.</p></Confirm>}
    </Page>
  );
}

/** Klipper's own stand-in for a macro without a description says nothing. */
const about = (m: Macro) => (/^g-?code macro$/i.test(m.description.trim()) ? "" : m.description.trim());

function Macros({ onRun }: { onRun: (line: string) => void }) {
  const printer = usePrinter();
  const list = useDragScroll();
  const [macros, setMacros] = useState<Macro[] | null>(null), [failed, setFailed] = useState<string | null>(null), [open, setOpen] = useState<Macro | null>(null);
  const read = () => { setFailed(null); printer.macros().then(setMacros, (e) => setFailed(words(e))); };
  useEffect(read, [printer]);
  if (failed) return <Failed text={failed} onAgain={read} />;
  return <>
    <div class="scroll" ref={list}>
      {!macros ? <p class="empty dim">Reading the macros</p> : macros.length === 0 ? <p class="empty dim">This printer has no macros</p> : (
        <div class="macros">{macros.map((m) => <button type="button" class="card" key={m.name} onClick={() => setOpen(m)}><b class="one-line">{m.name}</b><span class="one-line">{about(m) || (m.params.length ? m.params.map((p) => p.name).join(", ") : "No description")}</span></button>)}</div>
      )}
    </div>
    {open && <MacroSheet macro={open} onClose={() => setOpen(null)} onRun={(line) => { setOpen(null); onRun(line); }} />}
  </>;
}

/** Only changed values go into the line; the macro fills in its own defaults for the rest. */
function MacroSheet({ macro, onRun, onClose }: { macro: Macro; onRun: (line: string) => void; onClose: () => void }) {
  const [values, setValues] = useState<Record<string, string>>({}), [editing, setEditing] = useState<string | null>(null);
  const list = useDragScroll();
  const value = (p: { name: string; value: string }) => values[p.name] ?? p.value;
  const line = [macro.name, ...macro.params.filter((p) => value(p) !== p.value && value(p) !== "").map((p) => `${p.name}=${/[\s"]/.test(value(p)) ? `"${value(p).replace(/"/g, "")}"` : value(p)}`)].join(" ");
  const edited = macro.params.find((p) => p.name === editing);
  return (
    <div class="full" role="dialog" aria-label={macro.name}>
      <header class="full-head"><Button icon="back" tone="quiet" label="Back" onPress={onClose} /><h2 class="one-line">{macro.name}</h2></header>
      <div class="macro">
        <div class="scroll" ref={list}>
          {about(macro) && <p class="macro-about">{about(macro)}</p>}
          {macro.params.length > 0 ? <div class="card ruled lines">{macro.params.map((p) => <button type="button" class="line" key={p.name} onClick={() => setEditing(p.name)}><span class="line-name"><b>{p.name}</b></span><span class={`macro-value ${value(p) === p.value ? "" : "changed"}`}>{value(p) || "Not set"}</span><Icon name="edit" size={20} /></button>)}</div>
            : <p class="dim">It has nothing to set.</p>}
        </div>
        <div class="macro-run"><p class="line-preview two-lines">{line}</p><Button big tone="main" icon="play" onPress={() => onRun(line)}>Run</Button></div>
      </div>
      {edited && <TypeIn title={edited.name} start={value(edited)} caps="lock" max={80} onClose={() => setEditing(null)} note={edited.value ? `Normally ${edited.value}` : "Leave it empty to not set it"} onDone={(text) => { setValues({ ...values, [edited.name]: text.trim() || edited.value }); setEditing(null); }} />}
    </div>
  );
}

/** The commands given at this screen, newest first. The console itself also holds what other programs send. */
const RECENT = "pretty-screen.commands";
const recentCommands = (): string[] => { try { const v: unknown = JSON.parse(browserStore().get(RECENT) ?? "[]"); return Array.isArray(v) ? v.filter((c) => typeof c === "string") : []; } catch { return []; } };
const remember = (line: string) => browserStore().set(RECENT, JSON.stringify([line, ...recentCommands().filter((c) => c !== line)].slice(0, 8)));

/** Every line as it comes in, whoever sent it. While someone reads further up, the list holds still under them. */
function useConsole(held: boolean): { lines: ConsoleLine[]; missed: boolean } {
  const printer = usePrinter(), awake = useNav((n) => !n.asleep);
  const [lines, setLines] = useState(() => printer.console()), [missed, setMissed] = useState(false);
  useEffect(() => {
    if (!awake) return;
    // A chatty macro sends many lines at once; draw them together.
    let t: ReturnType<typeof setTimeout> | null = null;
    const read = () => { t = null; if (held) setMissed(true); else { setMissed(false); setLines([...printer.console()]); } };
    if (!held) read();
    const off = printer.onConsole(() => { t ??= setTimeout(read, 400); });
    return () => { off(); if (t) clearTimeout(t); };
  }, [printer, held, awake]);
  return { lines, missed };
}

/** Without the marks Klipper puts before its replies ("//") and errors ("!!"). */
const plain = (text: string) => text.replace(/^(\/\/|!!) ?/gm, "");

function Console({ onRun }: { onRun: (line: string) => void }) {
  const list = useDragScroll();
  const [held, setHeld] = useState(false), [typing, setTyping] = useState<string | null>(null);
  const { lines, missed } = useConsole(held);
  const printing = useP(isPrinting);
  const recent = recentCommands();
  const toEnd = () => { const el = list.current!; el.scrollTop = el.scrollHeight; };
  useLayoutEffect(() => { if (!held) toEnd(); }, [lines, held]);
  return (
    <div class="console">
      <div class="console-top">
        <div class="card said-box">
          <div class="scroll" ref={list} onScroll={(e) => { const el = e.currentTarget; setHeld(el.scrollHeight - el.scrollTop - el.clientHeight > 30); }}>
            {lines.length === 0 ? <p class="empty dim">Nothing sent yet</p> : lines.map((l) => <p key={l.id} class={`said ${l.kind}`}>{plain(l.text)}</p>)}
          </div>
          {held && <Button class="to-end" tone={missed ? "main" : "plain"} icon="down" onPress={() => setHeld(false)}>{missed ? "New lines" : "Newest"}</Button>}
        </div>
        {printing && <LiveCode />}
      </div>
      {recent.length > 0 && <div class="recent" aria-label="Recent commands">{recent.map((r) => <Button key={r} onPress={() => setTyping(r)}>{r}</Button>)}</div>}
      <button type="button" class="search" onClick={() => setTyping("")}><Icon name="code" /><span class="dim">Type a command</span></button>
      {typing !== null && <TypeIn title="Command" start={typing} caps="lock" max={200} min={1} doneText="Send" note="One line of G-code or a macro" onClose={() => setTyping(null)} onDone={(text) => { setTyping(null); if (text.trim()) { setHeld(false); onRun(text.trim()); } }} />}
    </div>
  );
}

const AROUND = 3;
/** Where the print is in its file. Always the same rows with the current line in the middle; only their text changes. */
function LiveCode() {
  const printer = usePrinter(), awake = useNav((n) => !n.asleep);
  const [at, setAt] = useState<{ lines: string[]; now: number } | null>(null);
  useEffect(() => {
    if (!awake) return;
    let t: ReturnType<typeof setTimeout>, here = true;
    // The next question waits for the last answer, so a slow printer is never asked twice at once.
    const ask = () => void printer.running().then((r) => { if (here) setAt(r); }, () => {}).then(() => { if (here) t = setTimeout(ask, 1000); });
    ask();
    return () => { here = false; clearTimeout(t); };
  }, [printer, awake]);
  return (
    <div class="card live">
      <b>{at ? "Printing about here" : "The file has not started yet"}</b>
      <div class="live-rows">{at && Array.from({ length: AROUND * 2 + 1 }, (_, i) => <p key={i} class={i === AROUND ? "now" : ""}>{at.lines[at.now - AROUND + i] ?? ""}</p>)}</div>
    </div>
  );
}
