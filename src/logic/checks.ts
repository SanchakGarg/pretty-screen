import type { PrintFile, Spool } from "./contract";
import { kindOf } from "./filaments";

/** "PLA-S", "ABS+", "TPU 95A", "PA12-CF" all reduce to their leading letters. */
const family = (f: string) => /^[A-Z]+/.exec(f.trim().toUpperCase())?.[0] ?? "";

export function checkStart(file: PrintFile, spool: Spool | null): "ok" | "no-spool" | "mismatch" {
  if (!spool) return "no-spool";
  const want = family(file.family ?? "");
  if (!want) return "ok";
  return want === family(kindOf(spool.type).family) ? "ok" : "mismatch";
}
