/**
 * What the screen (src/ui) knows about a printer. The pretend Voron and the
 * real Moonraker link both implement Printer, so the UI never knows which it has.
 */
export type PrinterId = "aden" | "november";
export type FilamentType =
  | "PLA+" | "PLA-Silk" | "PLA Luminous" | "PLA-Marble" | "ABS+" | "PETG"
  | "eTPU-95A" | "eFlex TPU 87A" | "eLastic TPU 83A" | "PA-CF" | "ePA12-CF";

export interface FilamentKind {
  type: FilamentType;
  /** What G-code files call it: "PLA", "ABS", "PETG", "TPU", "PA"… Used for the mismatch check. */
  family: string;
  nozzle: number;
  nozzleMin: number;
  nozzleMax: number;
  bed: number;
}
export interface Spool { brand: string; type: FilamentType; colourName: string; colour: string; nozzle: number }

/** heater temperatures in °C; target 0 is off */
export interface Heat { now: number; target: number }

export type Phase = "idle" | "preparing" | "printing" | "paused" | "done" | "cancelled" | "error";
/** What it is doing in words the UI can show; null while plainly printing or idle. */
export type Stage = "Homing" | "Heating bed" | "Cleaning nozzle" | "Heating nozzle" | "Levelling gantry" | "Bed mesh" | "Purging" | "Pausing" | "Resuming" | "Cancelling" | null;

export interface PrintObject { name: string; /** outline on the bed in mm */ outline: [number, number][]; skipped: boolean; current: boolean }
export interface PrintFile {
  path: string; name: string; modified: number; /** seconds */ estimate: number; grams: number; layers: number;
  /** family as in FilamentKind, or null when the file doesn't say */ family: string | null;
  colour: string | null; nozzleTemp: number; bedTemp: number; thumb: string | null;
}
export interface Job {
  file: PrintFile; /** 0 to 1 */ progress: number; layer: number; layers: number;
  /** seconds */ elapsed: number; remaining: number | null; objects: PrintObject[];
}
export type FilamentStep = "home" | "heat" | "feed" | "purge" | "wipe" | "pull" | "done";
/** A load or unload under way. steps is the list for this printer; it can't be stopped part-way. */
export interface FilamentRun { kind: "load" | "unload"; spool: Spool | null; steps: FilamentStep[]; step: FilamentStep; heatTo: number }

export type SpeedMode = "silent" | "standard" | "sport" | "ludicrous";
export const SPEED_PERCENT: Record<SpeedMode, number> = { silent: 50, standard: 100, sport: 124, ludicrous: 166 };

export interface PrinterState {
  id: PrinterId; name: string; code: string;
  link: "connecting" | "online" | "offline";
  phase: Phase; stage: Stage; /** Klipper's own message when phase is "error" */ error: string | null;
  nozzle: Heat; bed: Heat; /** 0 to 100 */ fan: number; light: boolean; speed: SpeedMode;
  homed: boolean; /** mm, null until homed */ position: { x: number; y: number; z: number } | null;
  limits: { x: number; y: number; z: number; nozzle: number; bed: number };
  /** a jog, home or levelling move is running */ moving: boolean;
  job: Job | null; lastFile: PrintFile | null;
  spool: Spool | null; filament: FilamentRun | null;
  network: { ssid: string; ip: string; /** 0 to 4 */ bars: number };
  versions: { klipper: string; moonraker: string; screen: string };
}

export interface Printer {
  get(): PrinterState;
  /** Called after every change; returns the unsubscribe. */
  subscribe(listener: (s: PrinterState) => void): () => void;
  files(): Promise<PrintFile[]>;
  /** Actions reject with an Error whose message can be shown to a person. */
  print(path: string): Promise<void>;
  pause(): Promise<void>; resume(): Promise<void>; stop(): Promise<void>;
  /** After done, cancelled: back to idle. */ clear(): Promise<void>;
  skipObject(name: string): Promise<void>;
  home(axes?: "xy" | "z"): Promise<void>; jog(axis: "x" | "y" | "z", mm: number): Promise<void>; level(): Promise<void>;
  setNozzle(c: number): Promise<void>; setBed(c: number): Promise<void>; setFan(percent: number): Promise<void>;
  setLight(on: boolean): Promise<void>; setSpeed(mode: SpeedMode): Promise<void>;
  load(spool: Spool): Promise<void>; unload(): Promise<void>;
  /** Fix the saved details without moving any filament; null means nothing is loaded. */
  saveSpool(spool: Spool | null): Promise<void>;
  restart(): Promise<void>;
}

/** The pretend Voron adds the controls for the panel beside the screen. */
export interface SimPrinter extends Printer { setTimeScale(x: number): void; fail(message: string): void; finishSoon(): void; reset(): void; dispose(): void }

/** Kept on the device (localStorage). accent is any "#RRGGBB"; the UI derives the rest. */
export interface ScreenSettings { accent: string; /** 20 to 100 */ brightness: number; /** minutes, 0 is never */ sleepAfter: number }
export const DEFAULT_SETTINGS: ScreenSettings = { accent: "#22C55E", brightness: 100, sleepAfter: 60 };

/*
 * Other exports the UI may import:
 *   logic/filaments.ts  FILAMENTS: FilamentKind[]; COLOURS: Record<FilamentType, { name: string; hex: string }[]>; BRANDS: string[];
 *                       kindOf(type): FilamentKind; loadTemp(old: Spool | null, next: Spool): number  (the hotter of the two)
 *   logic/checks.ts     checkStart(file: PrintFile, spool: Spool | null): "ok" | "no-spool" | "mismatch"
 *   logic/format.ts     duration(seconds): "1h 24m"; grams(g): "14.3 g"; ago(ms): "2 days ago"
 *   logic/settings.ts   loadSettings(): ScreenSettings; saveSettings(s): void; onSettings(listener): () => void
 *   logic/accent.ts     accentVars(hex): Record<`--${string}`, string>  --accent, --accent-ink (readable on it), --accent-soft, --accent-text (readable on the dark page)
 *   sim/sim-printer.ts  createSim(id: PrinterId): SimPrinter
 */
