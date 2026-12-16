/**
 * Client-side Admin Session Store (In-Memory Only)
 * Never stores admin bearer tokens in localStorage or sessionStorage.
 * All admin API requests attach Authorization: Bearer <token> from memory.
 */

let inMemoryToken: string | null = null;
let inMemoryUsername: string | null = null;
const listeners = new Set<() => void>();

export function getAdminToken(): string | null {
  return inMemoryToken;
}

if (typeof globalThis !== "undefined") {
  (globalThis as any).__tgGetAdminToken = getAdminToken;
}

export function getAdminUsername(): string | null {
  return inMemoryUsername;
}

export function setAdminSession(token: string | null, username?: string | null): void {
  inMemoryToken = token;
  inMemoryUsername = username ?? (token ? inMemoryUsername : null);
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

export function clearAdminSession(): void {
  setAdminSession(null, null);
}

export function subscribeAdminSession(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function adminFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("X-Requested-With", "XMLHttpRequest");
  if (inMemoryToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${inMemoryToken}`);
  }
  if (typeof init.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(input, { ...init, credentials: "include", headers });
  if (res.status === 401 && inMemoryToken) {
    // Token expired or invalidated on server
    clearAdminSession();
  }
  return res;
}

export async function safeAdminJson<T = any>(res: Response): Promise<T> {
  const text = await res.text();
  let parsed: any = null;
  if (text && text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new Error(`Sunucu hatası (HTTP ${res.status}): ${text.slice(0, 140)}`);
      }
      throw new Error("Sunucudan geçersiz JSON yanıtı alındı.");
    }
  }
  if (!res.ok) {
    const errMsg = parsed?.error || parsed?.message || `Sunucu hatası (HTTP ${res.status})`;
    throw new Error(String(errMsg));
  }
  return (parsed ?? {}) as T;
}

export async function adminJson<T = any>(input: RequestInfo | URL, init: RequestInit = {}): Promise<T> {
  const res = await adminFetch(input, init);
  return safeAdminJson<T>(res);
}

