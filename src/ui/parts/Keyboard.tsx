import { useState } from "preact/hooks";
import { Icon } from "./Icon";

/* Three pages. Between them they hold every character a Wi-Fi password or a line of G-code can. */
const LETTERS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const NUMBERS = ["1234567890", "-/:;()$&@\"", ".,?!'_="];
const SYMBOLS = ["[]{}#%^*+=", "\\|~<>`-_/@", ".,?!'\";"];
type Shift = "off" | "once" | "lock";
export type Caps = "none" | /** a capital to start each word */ "words" | /** capitals until told otherwise, for G-code */ "lock";

/** The printer has no keyboard, so this is it. `numbers` adds a row of digits above the letters where there is room. */
export function Keyboard({ value, onChange, onDone, doneText = "Done", doneOff, caps = "none", max = 60, numbers }: {
  value: string; onChange: (v: string) => void; onDone: () => void; doneText?: string; doneOff?: boolean; caps?: Caps; max?: number; numbers?: boolean;
}) {
  const [page, setPage] = useState<"letters" | "numbers" | "symbols">("letters");
  const starts = caps === "words" && (value === "" || value.endsWith(" "));
  const [shift, setShift] = useState<Shift>(caps === "lock" ? "lock" : "off");
  const up = shift !== "off" || starts;
  const type = (c: string) => { if (value.length < max) onChange(value + c); if (shift === "once") setShift("off"); };
  const rows = page === "letters" ? LETTERS : page === "numbers" ? NUMBERS : SYMBOLS;
  return (
    <div class="keyboard">
      {numbers && page === "letters" && <div class="keyrow">{[...NUMBERS[0]!].map((c) => <button type="button" class="key digit" key={c} onClick={() => type(c)}>{c}</button>)}</div>}
      {rows.map((row, i) => (
        <div class="keyrow" key={i}>
          {i === 2 && (page === "letters"
            ? <button type="button" class={`key wide ${shift === "off" ? "" : "held"}`} aria-label="Capitals" aria-pressed={shift !== "off"} onClick={() => setShift(shift === "off" ? "once" : shift === "once" ? "lock" : "off")}><Icon name="shift" />{shift === "lock" && <u />}</button>
            : <button type="button" class="key wide small" onClick={() => setPage(page === "numbers" ? "symbols" : "numbers")}>{page === "numbers" ? "#+=" : "123"}</button>)}
          {[...row].map((c) => { const k = up && page === "letters" ? c.toUpperCase() : c; return <button type="button" class="key" key={c} onClick={() => type(k)}>{k}</button>; })}
          {i === 2 && <button type="button" class="key wide" aria-label="Delete" onClick={() => onChange(value.slice(0, -1))}><Icon name="erase" /></button>}
        </div>
      ))}
      <div class="keyrow">
        <button type="button" class="key wide small" onClick={() => setPage(page === "letters" ? "numbers" : "letters")}>{page === "letters" ? (numbers ? "#+=" : "123") : "abc"}</button>
        <button type="button" class="key wide small" onClick={() => onChange("")}>Clear</button>
        <button type="button" class="key space small" onClick={() => type(" ")}>space</button>
        <button type="button" class="key wide small go" disabled={doneOff} onClick={onDone}>{doneText}</button>
      </div>
    </div>
  );
}
