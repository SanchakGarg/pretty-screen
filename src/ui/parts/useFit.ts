import { useEffect, useState } from "preact/hooks";

/** Works out sizes now, and again whenever the window changes. */
export function useFit<T>(measure: () => T): T {
  const [now, setNow] = useState(measure);
  useEffect(() => { const on = () => setNow(measure()); on(); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on); }, []);
  return now;
}
