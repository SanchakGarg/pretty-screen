import { useEffect, useState } from "preact/hooks";

/** Works out a scale now and again whenever the window changes size. */
export function useFit(measure: () => number): number {
  const [scale, setScale] = useState(measure);
  useEffect(() => { const on = () => setScale(measure()); on(); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on); }, []);
  return scale;
}
