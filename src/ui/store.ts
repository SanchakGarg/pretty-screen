import { createContext } from "preact";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { DEFAULT_SETTINGS, type PrintFile, type Printer, type PrinterState, type ScreenSettings } from "../logic/contract";
import { loadSettings, onSettings, saveSettings } from "../logic/settings";

/** A value that components can watch a part of. */
export interface Store<T> { get(): T; subscribe(listener: () => void): () => void }

export function createStore<T>(value: T): Store<T> & { set(next: Partial<T>): void } {
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) { value = { ...value, ...next }; for (const l of [...listeners]) l(); },
    subscribe(l) { listeners.add(l); return () => void listeners.delete(l); },
  };
}

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Redraws the component only when what `pick` returns has changed, so a temperature tick stays with the temperature. */
export function useStore<S, T>(store: Store<S>, pick: (s: S) => T): T {
  const [, bump] = useState(0);
  const picked = pick(store.get());
  const last = useRef({ pick, picked });
  last.current = { pick, picked };
  useLayoutEffect(() => {
    const check = () => { if (!same(last.current.pick(store.get()), last.current.picked)) bump((n) => n + 1); };
    check();
    return store.subscribe(check);
  }, [store]);
  return picked;
}

export const PrinterContext = createContext<Printer>(null as unknown as Printer);
export const usePrinter = () => useContext(PrinterContext);
export const useP = <T,>(pick: (s: PrinterState) => T): T => useStore(usePrinter(), pick);

export type ScreenName = "home" | "files" | "control" | "filament" | "settings";
interface Nav {
  screen: ScreenName;
  /** the file opened in Files */ file: PrintFile | null;
  /** a print waiting for the filament check and the last yes */ starting: PrintFile | null;
  /** a refusal or a failure, in the printer's words */ notice: string | null;
}
const HOME: Nav = { screen: "home", file: null, starting: null, notice: null };
export const nav = createStore<Nav>(HOME);
export const useNav = <T,>(pick: (n: Nav) => T): T => useStore(nav, pick);
export const go = (screen: ScreenName, file: PrintFile | null = null) => nav.set({ screen, file, starting: null });
export const resetNav = () => nav.set(HOME);

/** Runs an action and shows a message only when the printer refuses it. True when it went through. */
export async function act(action: Promise<unknown>): Promise<boolean> {
  try { await action; return true; } catch (e) { nav.set({ notice: e instanceof Error ? e.message : String(e) }); return false; }
}

export function useSettings(): [ScreenSettings, (next: Partial<ScreenSettings>) => void] {
  const [, bump] = useState(0);
  const now = useRef<ScreenSettings>(null as unknown as ScreenSettings);
  now.current ??= { ...DEFAULT_SETTINGS, ...loadSettings() };
  useEffect(() => onSettings(() => { now.current = loadSettings(); bump((n) => n + 1); }), []);
  return [now.current, (next) => { now.current = { ...now.current, ...next }; saveSettings(now.current); bump((n) => n + 1); }];
}

const over = (s: PrinterState) => s.phase === "idle" || s.phase === "done" || s.phase === "cancelled";
/** Nothing is running or moving, so the printer will take a move, a load or a new print. */
export const isFree = (s: PrinterState) => s.link === "online" && over(s) && !s.filament && !s.moving && !s.stage;
export const isPrinting = (s: PrinterState) => s.phase === "preparing" || s.phase === "printing" || s.phase === "paused";
/** Temperatures belong to the start routine and to a filament change while those run. */
export const canHeat = (s: PrinterState) => s.link === "online" && !s.filament && (over(s) || s.phase === "printing" || s.phase === "paused");
/** A pause is the moment to change filament in the middle of a print. */
export const canFeed = (s: PrinterState) => isFree(s) || (s.link === "online" && s.phase === "paused" && !s.filament && !s.stage);
/** Why the printer will not take a move, load or print right now, or null when it will. */
export const whyBusy = (s: PrinterState): string | null =>
  s.link !== "online" ? "Not connected to the printer" : s.phase === "error" ? "The printer stopped, restart it first" : s.filament ? `Wait, filament is ${s.filament.kind === "load" ? "loading" : "unloading"}`
    : isPrinting(s) ? "Off while printing" : s.moving || s.stage ? `${s.stage ?? "Moving"}, wait a moment` : null;
