const HOLES = [30, 90, 150, 210, 270, 330].map((a) => [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)] as const);

/** A drawn spool, wound with the filament's own colour. With nothing saved it is bare. */
export function SpoolArt({ colour, size }: { colour: string | null; size: number }) {
  return (
    <svg class="spool" width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
      <ellipse cx="134" cy="100" rx="60" ry="92" fill="#4a5058" />
      {colour ? <>
        <path d="M78 22H134A52 78 0 0 1 134 178H78Z" fill={colour} />
        <path d="M98 22A52 78 0 0 1 98 178M110 22A52 78 0 0 1 110 178M122 22A52 78 0 0 1 122 178" fill="none" stroke="#000" stroke-opacity=".16" stroke-width="2.5" />
        <path d="M152 40Q172 62 176 92" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="6" stroke-linecap="round" />
      </> : <path d="M78 58H134A28 42 0 0 1 134 142H78Z" fill="#5d646d" />}
      <ellipse cx="72" cy="100" rx="62" ry="94" fill="#565d66" />
      <ellipse cx="68" cy="100" rx="60" ry="92" fill="#7b838c" />
      {HOLES.map(([s, c]) => <ellipse key={`${s} ${c}`} cx={68 + 39 * s} cy={100 - 60 * c} rx="11" ry="17" fill={colour ?? "#23262a"} stroke="#565d66" stroke-width="4" />)}
      <ellipse cx="68" cy="100" rx="20" ry="30" fill="#565d66" /><ellipse cx="68" cy="100" rx="13" ry="20" fill="#1b1d20" />
    </svg>
  );
}
