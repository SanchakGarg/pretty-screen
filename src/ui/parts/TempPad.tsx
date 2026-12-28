import { kindOf } from "../../logic/filaments";
import { act, useP, usePrinter } from "../store";
import { Keypad } from "./controls";

export function TempPad({ which, onClose }: { which: "nozzle" | "bed"; onClose: () => void }) {
  const printer = usePrinter();
  const max = useP((s) => s.limits[which]);
  const target = useP((s) => Math.round(s[which].target));
  const spool = useP((s) => s.spool);
  const set = (c: number) => { onClose(); void act(which === "nozzle" ? printer.setNozzle(c) : printer.setBed(c)); };
  const own = spool && (which === "nozzle" ? spool.nozzle : kindOf(spool.type).bed), usual = which === "nozzle" ? [220, 240, 260] : [60, 80, 100];
  // what the loaded filament wants is always one of the three
  const presets = [...new Set([...(own ? [own] : []), ...usual])].slice(0, 3).sort((a, b) => a - b).map((value) => ({ text: `${value} °C`, value }));
  return <Keypad title={which === "nozzle" ? "Nozzle" : "Bed"} max={max} start={target} presets={presets} onSet={set} onClose={onClose} />;
}
