import "@fontsource-variable/figtree/index.css";
import { render } from "preact";
import type { PrinterId } from "./logic/contract";

const query = new URLSearchParams(location.search);
const root = document.getElementById("app")!;
const id: PrinterId = query.get("printer") === "november" ? "november" : "aden";

// ?device=1 is what the printer shows: the bare screen, without a byte of the bench around it.
if (query.get("device") === "1") {
  const [{ BareDevice }, { createSim }] = await Promise.all([import("./ui/device/BareDevice"), import("./sim/sim-printer")]);
  render(<BareDevice printer={createSim(id)} />, root);
} else {
  const { Bench } = await import("./ui/bench/Bench");
  render(<Bench first={id} />, root);
}
