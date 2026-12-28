import type { Host, Printer } from "../../logic/contract";
import { useFit } from "../parts/useFit";
import { Device } from "./Device";

/** What the printer shows: the screen alone. At 800x480 it is drawn one to one; a bigger window enlarges it. */
export function BareDevice({ printer, host }: { printer: Printer; host: Host }) {
  const scale = useFit(() => Math.min(innerWidth / 800, innerHeight / 480));
  return <div class="bare"><div style={scale === 1 ? undefined : { transform: `scale(${scale})` }}><Device printer={printer} host={host} /></div></div>;
}
