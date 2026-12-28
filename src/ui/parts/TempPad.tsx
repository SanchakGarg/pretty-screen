import { kindOf } from "../../logic/filaments";
import { act, canHeat, useP, usePrinter } from "../store";
import { Keypad } from "./controls";
import { Icon } from "./Icon";

/** How it is doing now, above the keys that change it. */
function Standing({ which }: { which: "nozzle" | "bed" }) {
  const now = useP((s) => Math.round(s[which].now)), target = useP((s) => Math.round(s[which].target)), usable = useP(canHeat);
  const words = target <= 0 ? (now > 45 ? "Off, still hot" : "Off") : now < target - 2 ? `Heating to ${target} °C` : now > target + 3 ? `Cooling to ${target} °C` : `Holding ${target} °C`;
  return <p class={`standing ${target > now + 2 ? "heating" : ""}`} aria-live="polite"><Icon name={which} size={24} /><b>{now}</b><i>°C now</i><span>{usable ? words : "Can't be set right now"}</span></p>;
}

export function TempPad({ which, onClose }: { which: "nozzle" | "bed"; onClose: () => void }) {
  const printer = usePrinter();
  const max = useP((s) => s.limits[which]);
  const target = useP((s) => Math.round(s[which].target));
  const spool = useP((s) => s.spool), usable = useP(canHeat);
  const set = (c: number) => { onClose(); void act(which === "nozzle" ? printer.setNozzle(c) : printer.setBed(c)); };
  const own = spool && (which === "nozzle" ? spool.nozzle : kindOf(spool.type).bed), usual = which === "nozzle" ? [220, 240, 260] : [60, 80, 100];
  // what the loaded filament wants is always one of the three
  const presets = [...new Set([...(own ? [own] : []), ...usual])].slice(0, 3).sort((a, b) => a - b).map((value) => ({ text: `${value} °C`, value }));
  return <Keypad title={which === "nozzle" ? "Nozzle" : "Bed"} max={max} start={target} presets={presets} off={!usable} above={<Standing which={which} />} onSet={set} onClose={onClose} />;
}
