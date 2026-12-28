import type { Access, Host, WifiNetwork } from "./contract";

export type WifiEvent = { ssid: string; bars: number };

/** The real Host: the small service beside the screen, over HTTP. Also announces the joined network as the window event "host-wifi" every 30 s. */
export function createHost(base = ""): Host & { dispose(): void } {
  const call = async <T>(path: string, body?: unknown, post = false): Promise<T> => {
    let r: Response;
    try {
      r = await fetch(base + path, post ? { method: "POST", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) } : undefined);
    } catch {
      throw new Error("The printer service did not answer.");
    }
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(typeof data?.error === "string" ? data.error : "The printer service refused.");
    return data as T;
  };

  let blTimer: ReturnType<typeof setTimeout> | undefined;
  let blLast = { percent: 100, on: true };
  const poll = () => {
    call<WifiEvent>("/host/wifi")
      .then((d) => typeof window !== "undefined" && window.dispatchEvent(new CustomEvent<WifiEvent>("host-wifi", { detail: { ssid: String(d.ssid), bars: Number(d.bars) } })))
      .catch(() => {});
  };
  poll();
  const pollTimer = setInterval(poll, 30_000);

  return {
    access: () => call<Access>("/host/access"),
    newCode: () => call<Access>("/host/access/new", undefined, true),
    wifi: (scan = false) => call<WifiNetwork[]>("/host/wifi/networks" + (scan ? "?scan=1" : "")),
    joinWifi: async (ssid, password) => { await call("/host/wifi/join", password ? { ssid, password } : { ssid }, true); poll(); },
    forgetWifi: async (ssid) => { await call("/host/wifi/forget", { ssid }, true); },
    backlight(percent, on) {
      blLast = { percent, on };
      clearTimeout(blTimer);
      blTimer = setTimeout(() => { call("/host/backlight", blLast, true).catch(() => {}); }, 150);
    },
    dispose() { clearInterval(pollTimer); clearTimeout(blTimer); },
  };
}
