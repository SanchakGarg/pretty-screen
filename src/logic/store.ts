/** A tiny key-value store over localStorage that never throws (private mode, blocked storage, full disk). */
export interface Store { get(key: string): string | null; set(key: string, value: string): void; remove(key: string): void }

export function browserStore(): Store {
  return {
    get: (k) => { try { return globalThis.localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { globalThis.localStorage.setItem(k, v); } catch { /* blocked or full: carry on without saving */ } },
    remove: (k) => { try { globalThis.localStorage.removeItem(k); } catch { /* as above */ } },
  };
}

export function memoryStore(): Store {
  const m = new Map<string, string>();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v), remove: (k) => void m.delete(k) };
}
