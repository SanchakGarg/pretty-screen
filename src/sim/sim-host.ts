import type { Access, Host, WifiNetwork } from "../logic/contract";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const KEY = "pretty-screen-code";
const SERIAL = "M-BK2A";
const RIGHT = "letmein123";

const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => ALPHABET[b % ALPHABET.length]).join("");
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A pretend host for the bench: no backlight, the code kept in localStorage, a believable list of networks. */
export function createSimHost(): Host {
  const mem: Record<string, string> = {};
  const store = {
    get: (): string | null => { try { return localStorage.getItem(KEY); } catch { return mem[KEY] ?? null; } },
    set: (v: string) => { try { localStorage.setItem(KEY, v); } catch { mem[KEY] = v; } },
  };
  const access = (): Access => {
    let code = store.get();
    if (!code || !/^[A-Z2-9]{8}$/.test(code)) store.set((code = makeCode()));
    return { code, address: "printer.local", port: 8883, user: "maker", serial: SERIAL };
  };

  // Home is joined. Lab is saved. Cafe is open. Campus is a company login. Neighbour needs a password. Old Flat is saved with a password that no longer works.
  let nets: WifiNetwork[] = [
    { ssid: "Home", bars: 4, secure: true, saved: true, joined: true, enterprise: false },
    { ssid: "Makerspace Lab", bars: 3, secure: true, saved: true, joined: false, enterprise: false },
    { ssid: "Cafe Guest", bars: 2, secure: false, saved: false, joined: false, enterprise: false },
    { ssid: "Neighbour 5G", bars: 2, secure: true, saved: false, joined: false, enterprise: false },
    { ssid: "Campus-Secure", bars: 3, secure: true, saved: false, joined: false, enterprise: true },
    { ssid: "Old Flat", bars: 1, secure: true, saved: true, joined: false, enterprise: false },
  ];
  const sorted = () => [...nets].sort((a, b) => Number(b.joined) - Number(a.joined) || b.bars - a.bars || a.ssid.localeCompare(b.ssid)).map((n) => ({ ...n }));
  const find = (ssid: string) => nets.find((n) => n.ssid === ssid);

  return {
    access: async () => access(),
    newCode: async () => { store.set(makeCode()); return access(); },
    async wifi(scan = false) {
      await sleep(scan ? 1200 : 150);
      return sorted();
    },
    async joinWifi(ssid, password) {
      const n = find(ssid);
      await sleep(900);
      if (!n) throw new Error("Network not in range.");
      if (n.enterprise) throw new Error("Company logins can't be joined here.");
      if (n.joined) return;
      if (n.secure && !password && !n.saved) throw new Error("Password needed.");
      if (n.secure && password && (password.length < 8 || password.length > 63)) throw new Error("Password must be 8 to 63 characters.");
      if (n.secure && (password ? password !== RIGHT : n.ssid === "Old Flat")) throw new Error("Wrong password. Back on the old network.");
      for (const x of nets) x.joined = false;
      n.joined = n.saved = true;
    },
    async forgetWifi(ssid) {
      await sleep(200);
      const n = find(ssid);
      if (!n || n.joined) throw new Error("That network is joined.");
      if (!n.saved) throw new Error("Not saved.");
      n.saved = false;
    },
  };
}
