import "@fontsource-variable/figtree/index.css";
import { render } from "preact";
import type { PrinterId } from "./logic/contract";

const query = new URLSearchParams(location.search);
const root = document.getElementById("app")!;
const id: PrinterId = query.get("printer") === "november" ? "november" : "aden";
const moonraker = query.get("moonraker");

if (moonraker) {
  // On the printer: ?moonraker=7125 is a port on this machine, or give a whole address.
  const base = /^\d+$/.test(moonraker) ? `http://${location.hostname}:${moonraker}` : moonraker;
  const [{ BareDevice }, { createMoonraker }, { createHost }] = await Promise.all([import("./ui/device/BareDevice"), import("./link/moonraker"), import("./logic/host")]);
  render(<BareDevice printer={createMoonraker(base)} host={createHost()} />, root);
} else if (query.get("device") === "1") {
  // The bare screen on a pretend printer.
  const [{ BareDevice }, { createSim }, { createSimHost }] = await Promise.all([import("./ui/device/BareDevice"), import("./sim/sim-printer"), import("./sim/sim-host")]);
  render(<BareDevice printer={createSim(id)} host={createSimHost()} />, root);
} else {
  const { Bench } = await import("./ui/bench/Bench");
  render(<Bench first={id} />, root);
}
