import { DEFAULT_SETTINGS, type ScreenSettings } from "./contract";
import { parseHex, toHex } from "./accent";
import { browserStore } from "./store";

const KEY = "pretty-screen.settings";
const listeners = new Set<(s: ScreenSettings) => void>();
let remembered: ScreenSettings | null = null; // used when storage is blocked, so a change still lasts until reload

function clean(raw: unknown): ScreenSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rgb = typeof r.accent === "string" ? parseHex(r.accent) : null;
  const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback);
  return {
    accent: rgb ? toHex(rgb) : DEFAULT_SETTINGS.accent,
    brightness: num(r.brightness, 20, 100, DEFAULT_SETTINGS.brightness),
    sleepAfter: num(r.sleepAfter, 0, 1440, DEFAULT_SETTINGS.sleepAfter),
  };
}

export function loadSettings(): ScreenSettings {
  const raw = browserStore().get(KEY);
  if (raw !== null) { try { return clean(JSON.parse(raw)); } catch { /* broken: fall through */ } }
  return remembered ?? { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: ScreenSettings): void {
  const next = clean(s);
  remembered = next;
  browserStore().set(KEY, JSON.stringify(next));
  listeners.forEach((l) => l(next));
}

let watching = false;
export function onSettings(listener: (s: ScreenSettings) => void): () => void {
  listeners.add(listener);
  // another tab or window changed it
  if (!watching && typeof globalThis.addEventListener === "function") {
    watching = true;
    globalThis.addEventListener("storage", (e) => { if ((e as StorageEvent).key === KEY) { const s = loadSettings(); listeners.forEach((l) => l(s)); } });
  }
  return () => void listeners.delete(listener);
}
