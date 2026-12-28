import { kindOf } from "../../logic/filaments";
import { act, useP, usePrinter } from "../store";
import { Keypad } from "./controls";

export function TempPad({ which, onClose }: { which: "nozzle" | "bed"; onClose: () => void }) {
  const printer = usePrinter();
  const max = useP((s) => s.limits[which]);
  const target = useP((s) => Math.round(s[which].target));
  const spool = useP((s) => s.spool);
  const set = (c: number) => { onClose(); void act(which === "nozzle" ? printer.setNozzle(c) : printer.setBed(c)); };
  const own = spool && { text: `${spool.type} ${which === "nozzle" ? spool.nozzle : kindOf(spool.type).bed}°`, value: which === "nozzle" ? spool.nozzle : kindOf(spool.type).bed };
  const usual = which === "nozzle" ? [220, 240, 260] : [60, 80, 100];
  const presets = [...(own ? [own] : []), ...usual.filter((v) => v !== own?.value).map((v) => ({ text: `${v}°`, value: v }))].slice(0, 3);
  return <Keypad title={which === "nozzle" ? "Nozzle" : "Bed"} max={max} start={target} presets={presets} onSet={set} onClose={onClose} />;
}
