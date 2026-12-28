import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHost } from "../src/logic/host";
import { createSimHost } from "../src/sim/sim-host";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("createHost", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let events: CustomEvent[];
  beforeEach(() => {
    vi.useFakeTimers();
    events = [];
    fetchMock = vi.fn(async (url: string) => (url.endsWith("/host/wifi") ? json({ ssid: "Home", bars: 3 }) : json({ ok: true })));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("window", { dispatchEvent: (e: CustomEvent) => events.push(e) });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("reads the access and makes a new code over HTTP", async () => {
    const acc = { code: "ABCD2345", address: "x", port: 8883, user: "maker", serial: "M-BK2A" };
    fetchMock.mockImplementation(async () => json(acc));
    const h = createHost("http://127.0.0.1:7130");
    expect(await h.access()).toEqual(acc);
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:7130/host/access", undefined);
    await h.newCode();
    expect(fetchMock.mock.calls.at(-1)![0]).toBe("http://127.0.0.1:7130/host/access/new");
    expect(fetchMock.mock.calls.at(-1)![1].method).toBe("POST");
    h.dispose();
  });

  it("debounces the backlight to the last value", async () => {
    const h = createHost();
    await vi.advanceTimersByTimeAsync(0);
    fetchMock.mockClear();
    h.backlight!(30, true); h.backlight!(40, true); h.backlight!(50, false);
    await vi.advanceTimersByTimeAsync(100);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe("/host/backlight");
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ percent: 50, on: false });
    h.dispose();
  });

  it("polls the wifi every 30 s and sends host-wifi", async () => {
    const h = createHost();
    await vi.advanceTimersByTimeAsync(0);
    expect(events.map((e) => [e.type, e.detail])).toEqual([["host-wifi", { ssid: "Home", bars: 3 }]]);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(events).toHaveLength(2);
    h.dispose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(events).toHaveLength(2);
  });

  it("lists, joins and forgets networks, and shows the service's message on a refusal", async () => {
    const h = createHost();
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/join")) return json({ error: "Wrong password. Back on the old network." }, 409);
      if (url.includes("/networks")) return json([{ ssid: "Home", bars: 4, secure: true, saved: true, joined: true, enterprise: false }]);
      return json({ ok: true });
    });
    expect((await h.wifi(true))[0]!.ssid).toBe("Home");
    expect(fetchMock.mock.calls.at(-1)![0]).toBe("/host/wifi/networks?scan=1");
    await expect(h.joinWifi("Neighbour", "wrongwrong")).rejects.toThrow("Wrong password. Back on the old network.");
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toEqual({ ssid: "Neighbour", password: "wrongwrong" });
    await h.forgetWifi("Old");
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toEqual({ ssid: "Old" });
    h.dispose();
  });

  it("says so when the service is not there", async () => {
    const h = createHost();
    fetchMock.mockRejectedValue(new TypeError("fail"));
    await expect(h.access()).rejects.toThrow("did not answer");
    h.dispose();
  });
});

describe("createSimHost", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const run = async <T>(p: Promise<T>) => { const out = p.then((v) => ({ v }), (e) => ({ e })); await vi.advanceTimersByTimeAsync(3000); return out; };

  it("has no backlight and keeps its code until a new one is made", async () => {
    const h = createSimHost();
    expect(h.backlight).toBeUndefined();
    const a = await h.access();
    expect(a.code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(await h.access()).toEqual(a);
    expect(createSimHost().access()).resolves.toEqual(a);
    const b = await h.newCode();
    expect(b.code).not.toBe(a.code);
    expect((await h.access()).code).toBe(b.code);
  });

  it("lists the joined network first and covers the open, saved, enterprise and wrong-password cases", async () => {
    const h = createSimHost();
    const l = ((await run(h.wifi(true))) as { v: Awaited<ReturnType<typeof h.wifi>> }).v;
    expect(l[0]).toMatchObject({ ssid: "Home", joined: true });
    expect(l.some((n) => !n.secure) && l.some((n) => n.enterprise) && l.some((n) => n.saved && !n.joined)).toBe(true);
    expect(await run(h.joinWifi("Campus-Secure", "letmein123"))).toMatchObject({ e: { message: "Company logins can't be joined here." } });
    expect(await run(h.joinWifi("Neighbour 5G", "nopenopenope"))).toMatchObject({ e: { message: expect.stringContaining("Wrong password") } });
    expect(await run(h.joinWifi("Neighbour 5G"))).toMatchObject({ e: { message: "Password needed." } });
    expect(await run(h.joinWifi("Old Flat"))).toMatchObject({ e: { message: expect.stringContaining("Wrong password") } });
    expect(((await run(h.wifi())) as any).v[0].ssid).toBe("Home");
    expect(await run(h.joinWifi("Cafe Guest"))).toEqual({ v: undefined });
    expect(((await run(h.wifi())) as any).v[0].ssid).toBe("Cafe Guest");
    expect(await run(h.joinWifi("Makerspace Lab"))).toEqual({ v: undefined });
    expect(await run(h.forgetWifi("Makerspace Lab"))).toMatchObject({ e: { message: "That network is joined." } });
    expect(await run(h.forgetWifi("Home"))).toEqual({ v: undefined });
    expect(await run(h.forgetWifi("Home"))).toMatchObject({ e: { message: "Not saved." } });
    expect(await run(h.joinWifi("Neighbour 5G", "letmein123"))).toEqual({ v: undefined });
  });
});
