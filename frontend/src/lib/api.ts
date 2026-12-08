const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const TOKEN_KEY = "shorty_token";

export interface User {
  id: number;
  email: string;
  createdAt: string;
}

export interface Link {
  id: number;
  shortCode: string;
  shortUrl: string;
  longUrl: string;
  createdAt: string;
  userId: number | null;
}

export interface Stats {
  linkId: number;
  shortCode: string;
  totalClicks: number;
  periodDays: number;
  clicksInPeriod: number;
  clicksByDay: { date: string; clicks: number }[];
  topReferrers: { referrer: string; clicks: number }[];
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const tokenStore = {
  get: () => (typeof window === "undefined" ? null : window.localStorage.getItem(TOKEN_KEY)),
  set: (t: string) => window.localStorage.setItem(TOKEN_KEY, t),
  clear: () => window.localStorage.removeItem(TOKEN_KEY),
};

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = tokenStore.get();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Is the API running?");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  signup: (email: string, password: string) =>
    request<{ user: User; token: string }>("/api/auth/signup", { method: "POST", body: { email, password } }),
  login: (email: string, password: string) =>
    request<{ user: User; token: string }>("/api/auth/login", { method: "POST", body: { email, password } }),
  me: () => request<User>("/api/auth/me"),
  createLink: (longUrl: string, customAlias?: string) =>
    request<Link>("/api/links", { method: "POST", body: { longUrl, ...(customAlias ? { customAlias } : {}) } }),
  listLinks: (cursor?: number | null) =>
    request<{ links: Link[]; nextCursor: number | null }>(`/api/links?limit=20${cursor ? `&cursor=${cursor}` : ""}`),
  deleteLink: (id: number) => request<void>(`/api/links/${id}`, { method: "DELETE" }),
  stats: (id: number, days: number) => request<Stats>(`/api/links/${id}/stats?days=${days}`),
};
