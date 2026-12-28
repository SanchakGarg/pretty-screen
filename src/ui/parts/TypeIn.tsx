import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { Button } from "./controls";
import { Icon } from "./Icon";
import { Keyboard, type Caps } from "./Keyboard";

/** One line of typing over the whole screen: a name, a password, a command. What was typed stays when `problem` comes back. */
export function TypeIn({ title, start = "", caps, secret, max, min = 0, doneText = "Done", busy, problem, note, onDone, onClose }: {
  title: string; start?: string; caps?: Caps; secret?: boolean; max?: number; min?: number; doneText?: string;
  /** what it is doing with the text right now */ busy?: string | null; problem?: string | null; note?: ComponentChildren; onDone: (text: string) => void; onClose: () => void;
}) {
  const [text, setText] = useState(start), [seen, setSeen] = useState(!secret);
  // the last letter shows for a moment's check, as on a phone
  const shown = seen ? text : "•".repeat(Math.max(0, text.length - 1)) + text.slice(-1);
  return (
    <div class="full typing-in" role="dialog" aria-label={title}>
      <header class="full-head"><Button icon="back" tone="quiet" label="Back" off={!!busy} onPress={onClose} /><h2 class="one-line">{title}</h2></header>
      <div class="field">
        <div class="field-text"><span>{shown}</span><u /></div>
        {secret && <button type="button" class={`eye ${seen ? "on" : ""}`} aria-label={seen ? "Hide the password" : "Show the password"} aria-pressed={seen} onClick={() => setSeen(!seen)}><i class="chip"><Icon name="eye" /></i></button>}
      </div>
      {(busy || problem || note) && <p class={`field-note ${!busy && problem ? "bad" : ""}`}>{busy ?? problem ?? note}</p>}
      <fieldset disabled={!!busy}><Keyboard numbers value={text} caps={caps} max={max} doneText={doneText} doneOff={!!busy || text.length < min} onChange={setText} onDone={() => onDone(text)} /></fieldset>
    </div>
  );
}
