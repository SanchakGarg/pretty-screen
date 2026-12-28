import type { ComponentChildren } from "preact";

/* Drawn for this screen on a 24 grid, one stroke weight. A filled shape marks the part of the machine that matters. */
const ICONS = {
  home: <><path d="M4 11 12 4.5 20 11v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" /><path d="M9.5 20v-5.5h5V20" /></>,
  files: <><path d="M12 3.5 19.5 7.6v8.8L12 20.5l-7.5-4.1V7.6z" /><path d="M4.8 7.8 12 11.8l7.2-4M12 11.8v8.4" /></>,
  control: <><path d="M12 3.5v17M3.5 12h17" /><path d="m9.5 6 2.5-2.5L14.5 6M9.5 18l2.5 2.5 2.5-2.5M6 9.5 3.5 12 6 14.5M18 9.5l2.5 2.5-2.5 2.5" /></>,
  filament: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="2.5" /><path d="M12 6.5a5.5 5.5 0 0 1 5.5 5.5M20.5 12v8.5" /></>,
  settings: <><path d="M4 7h7M17 7h3M4 17h3M13 17h7" /><circle cx="14" cy="7" r="2.7" /><circle cx="10" cy="17" r="2.7" /></>,
  nozzle: <><path d="M7 4h10v7l-3.5 4.5h-3L7 11z" /><path d="M7 8h10" /><path d="M12 18.5v2" /></>,
  bed: <><path d="M3.5 17.5h17" /><path d="M6 20.5h12" /><path d="M8 13.5c-1.6-1.8 1.6-3 0-5M12 13.5c-1.6-1.8 1.6-3 0-5M16 13.5c-1.6-1.8 1.6-3 0-5" /></>,
  fan: <><circle cx="12" cy="12" r="1.8" /><path d="M12 10.2c-2.6-2-2.4-6 .6-6.4 2.8-.3 3.6 3 1 5.4M13.8 12c2-2.6 6-2.4 6.4.6.3 2.8-3 3.6-5.4 1M12 13.8c2.6 2 2.4 6-.6 6.4-2.8.3-3.6-3-1-5.4M10.2 12c-2 2.6-6 2.4-6.4-.6-.3-2.8 3-3.6 5.4-1" /></>,
  light: <><path d="M8.5 15.5a6 6 0 1 1 7 0c-.6.5-.9 1.2-.9 2H9.4c0-.8-.3-1.5-.9-2z" /><path d="M10 20.5h4" /></>,
  speed: <><path d="M5.5 18.5a9 9 0 1 1 13 0" /><path d="m12 13 4-4.5" /><circle cx="12" cy="13" r="1.2" /></>,
  skip: <><path d="M4 6.5h8M4 12h5M4 17.5h8" /><path d="m15 9 5.5 6M20.5 9 15 15" /></>,
  pause: <path d="M8 5.5v13M16 5.5v13" stroke-width="3.4" />,
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />,
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" fill="currentColor" />,
  search: <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></>,
  back: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  next: <path d="M9.5 5.5 16 12l-6.5 6.5" />,
  up: <path d="M12 19V5.5M6 11.5l6-6 6 6" />,
  down: <path d="M12 5v13.5M6 12.5l6 6 6-6" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  warn: <><path d="M12 4 21 19.5H3z" /><path d="M12 10v4.5M12 17v.1" /></>,
  erase: <><path d="M9 6h11v12H9l-5.5-6z" /><path d="m12 9.5 5 5M17 9.5l-5 5" /></>,
  hide: <><path d="M4 5h16v9H4z" /><path d="M7.5 8h.1M12 8h.1M16.5 8h.1M8.5 11h7M9.5 17.5l2.5 2.5 2.5-2.5" /></>,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></>,
  layers: <><path d="m12 4.5 8 4-8 4-8-4z" /><path d="m4 12.5 8 4 8-4M4 16l8 4 8-4" /></>,
  weight: <><path d="M6.5 9h11l2 10.5h-15z" /><circle cx="12" cy="6.5" r="2.5" /></>,
  level: <><path d="M3.5 16.5h17M3.5 16.5v3M20.5 16.5v3" /><path d="M7 5v7M12 5v7M17 5v7M5.5 10.5 7 12l1.5-1.5M10.5 10.5 12 12l1.5-1.5M15.5 10.5 17 12l1.5-1.5" /></>,
  restart: <><path d="M19 12a7 7 0 1 1-2.3-5.2" /><path d="M19.5 4v4.5H15" /></>,
  load: <><path d="M12 3.5v9M8 9l4 4 4-4" /><path d="M7 16h10l-3 4.5h-4z" /></>,
  unload: <><path d="M12 13V4M8 7.5l4-4 4 4" /><path d="M7 16h10l-3 4.5h-4z" /></>,
  edit: <><path d="M5 19l1-4L16 5l3 3L9 18z" /><path d="m14 7 3 3" /></>,
  key: <><circle cx="8" cy="12" r="4" /><path d="M12 12h8.5v4M16.5 12v3" /></>,
  wifi: <><path d="M4 10a11.5 11.5 0 0 1 16 0M7 13.3a7.3 7.3 0 0 1 10 0" /><circle cx="12" cy="17" r="1.3" /></>,
  lock: <><rect x="5.5" y="10.5" width="13" height="9.5" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>,
  eye: <><path d="M3 12c2.5-4.2 5.5-6 9-6s6.5 1.8 9 6c-2.5 4.2-5.5 6-9 6s-6.5-1.8-9-6z" /><circle cx="12" cy="12" r="2.6" /></>,
  code: <><path d="M4 5h16v14H4z" /><path d="m7.5 9.5 3 2.5-3 2.5M12.5 15h4" /></>,
  screen: <><path d="M3.5 5h17v11.5h-17zM9 20h6M12 16.5V20" /></>,
  machine: <><path d="M4.5 4h15v16h-15zM4.5 9h15M8 16.5h8" /><path d="M10.5 9v2.5l1.5 1.5 1.5-1.5V9" /></>,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.6v.1" /></>,
  shift: <path d="M12 4.5 19.5 12H15.5v6.5h-7V12H4.5z" />,
  halt: <><path d="M8.300 3.5h7.400l4.8 4.8v7.400l-4.8 4.8H8.300l-4.8-4.8V8.300z" /><path d="M12 8v4.5M12 16v.1" /></>,
  motor: <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 15.5v-7l3.5 4 3.5-4v7" /></>,
  plug: <><path d="M9 4v4M15 4v4M7 8h10v3.5a5 5 0 0 1-10 0zM12 16.5V20" /></>,
} satisfies Record<string, ComponentChildren>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 28 }: { name: IconName; size?: number }) {
  return <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{ICONS[name]}</svg>;
}

export function WifiBars({ bars }: { bars: number }) {
  return <svg class="icon" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    {[0, 1, 2, 3].map((i) => <rect key={i} x={3.5 + i * 4.6} y={15.5 - i * 3.6} width="3.2" height={4.5 + i * 3.6} rx="1" opacity={i < bars ? 1 : 0.28} />)}
  </svg>;
}
