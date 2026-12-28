import type { Host, Printer } from "../../logic/contract";
import { useFit } from "../parts/useFit";
import { Device } from "./Device";

/** How much wider than tall each pixel of a panel is on the glass, close enough to land on whole pixels. The Raspberry Pi 7 inch one is 800x480 on 154.08 x 85.92 mm. */
const PIXEL: Record<string, number> = { pi7: 860 / 800 };
const stretch = PIXEL[new URLSearchParams(location.search).get("panel") ?? ""] ?? 1;

/** Fills the display with the screen, between 800 and 860 wide for its 480 height, squeezed so a circle is round to the eye. */
function fit() {
  const seen = innerWidth * stretch, wide = Math.min(860, Math.max(800, Math.round((480 * seen) / innerHeight)));
  const y = Math.min(seen / wide, innerHeight / 480), x = y / stretch;
  return { wide, transform: `matrix(${x}, 0, 0, ${y}, ${Math.round((innerWidth - wide * x) / 2)}, ${Math.round((innerHeight - 480 * y) / 2)})`, plain: x === 1 && y === 1 };
}

/** What the printer shows: the screen alone. */
export function BareDevice({ printer, host }: { printer: Printer; host: Host }) {
  const { wide, transform, plain } = useFit(fit);
  return <div class="bare"><div style={{ "--wide": `${wide}px`, width: `${wide}px`, ...(plain ? {} : { transform }) }}><Device printer={printer} host={host} /></div></div>;
}
