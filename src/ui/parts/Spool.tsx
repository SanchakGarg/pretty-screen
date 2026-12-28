import { useBeat } from "../store";

/** A spool from the front, wound with the filament's own colour. It ticks round while filament moves. */
export function SpoolArt({ colour, size, turning }: { colour: string | null; size: number; turning?: "in" | "out" | null }) {
  const turn = useBeat(!!turning) * (turning === "out" ? -20 : 20);
  return (
    <svg class="spool" width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
      {colour === null ? <>
        <circle cx="100" cy="100" r="94" fill="none" stroke="#5b6066" stroke-width="4" stroke-dasharray="10 9" />
        <circle cx="100" cy="100" r="30" fill="none" stroke="#5b6066" stroke-width="4" />
      </> : <g transform={turn ? `rotate(${turn % 360} 100 100)` : undefined}>
        <circle cx="100" cy="100" r="96" fill="#15171a" />
        <circle cx="100" cy="100" r="96" fill="none" stroke="#6b7178" stroke-width="3" />
        <circle cx="100" cy="100" r="82" fill={colour} />
        <g fill="none" stroke="#000" stroke-opacity=".16" stroke-width="1.6">{[76, 70, 64, 58, 52, 46].map((r) => <circle key={r} cx="100" cy="100" r={r} />)}</g>
        <path d="M100 18a82 82 0 0 1 71 41L135 80a40 40 0 0 0-35-20z" fill="#fff" opacity=".16" />
        {/* the flange: a rim, a hub and three arms, with the windings showing between them */}
        <circle cx="100" cy="100" r="88" fill="none" stroke="#34383d" stroke-width="13" />
        <g stroke="#34383d" stroke-width="20">{[0, 120, 240].map((a) => <path key={a} d="M100 60V14" transform={`rotate(${a} 100 100)`} />)}</g>
        <circle cx="100" cy="100" r="42" fill="#34383d" />
        <circle cx="100" cy="100" r="82" fill="none" stroke="#fff" stroke-opacity=".1" stroke-width="1.5" />
        <circle cx="100" cy="100" r="20" fill="#1b1d20" stroke="#6b7178" stroke-width="3" />
      </g>}
    </svg>
  );
}
