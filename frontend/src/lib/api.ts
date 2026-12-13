import type { Dashboard, Meeting, Preview, Room, Schedule, Session, Summary } from "./types";

const base = process.env.NEXT_PUBLIC_API_BASE ||
  (process.env.NODE_ENV === "development" ? "http://localhost:8000/api/" : "/api/");

export function signalingUrl(id: string) {
  const url = new URL("/ws/meetings/" + id + "/", new URL(base, window.location.href));
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message);
  }
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

interface Failure {
  code: string;
  message: string;
  fields: Record<string, unknown>;
}

// DRF validators may nest field errors inside another field of the same name.
function firstMessage(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") return firstMessage(Object.values(value)[0]);
}

async function request<T>(path: string, method: string, body?: object, csrf?: string): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (csrf) {
    headers["Content-Type"] = "application/json";
    headers["X-CSRFToken"] = csrf;
  }
  let response: Response;
  try {
    response = await fetch(base + path, {
      method, headers, credentials: "include", cache: "no-store",
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("Couldn’t reach the meeting service. Check your connection and retry.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error: Failure | undefined = data?.error;
    const field = Object.entries(error?.fields ?? {})[0];
    const detail = firstMessage(field?.[1]) || error?.message;
    throw new ApiError(error?.code ?? "network", detail || "The meeting service is unavailable.", response.status);
  }
  return data;
}

// All callers wait for the same bootstrap request, including during React Strict Mode.
let pending: Promise<Session> | undefined;
export function session(): Promise<Session> {
  pending ??= request<Session>("session/", "GET").catch(error => {
    pending = undefined;
    throw error;
  });
  return pending;
}

async function call<T>(path: string, body?: object, method = body ? "POST" : "GET"): Promise<T> {
  const { csrf_token } = await session();
  try {
    return await request<T>("meetings/" + path, method, body, body ? csrf_token : undefined);
  } catch (error) {
    if (error instanceof ApiError && error.code === "csrf_failed") pending = undefined;
    throw error;
  }
}

type Detail = { meeting: Meeting };

export const api = {
  async account(action: "signup" | "login" | "logout", credentials?: {username: string; password: string}) {
    const {csrf_token} = await session();
    const next = await request<Session>("account/" + action + "/", "POST", credentials || {}, csrf_token);
    pending = Promise.resolve(next);
    return next;
  },
  async profile(display_name: string) {
    const {csrf_token} = await session();
    const result = await request<Session>("session/", "PATCH", {display_name}, csrf_token);
    pending = Promise.resolve(result);
    return result;
  },
  async owned() {
    await call<{status: "ok"}>("reconcile/", {});
    return call<Dashboard>("owned/");
  },
  async summaries() {
    await call<{status: "ok"}>("reconcile/", {});
    return call<{summaries: Summary[]}>("summaries/");
  },
  async dashboard() {
    await call<{ status: "ok" }>("reconcile/", {});
    return call<Dashboard>("");
  },
  calendar: (from: string, to: string) =>
    call<{ events: Meeting[] }>("calendar/?" + new URLSearchParams({ from, to })),
  instant: () => call<Room>("", { kind: "instant" }),
  schedule: (data: Schedule) => call<Detail>("", { kind: "scheduled", ...data }),
  edit: (id: string, data: Schedule) => call<Detail>(id + "/", data, "PATCH"),
  cancel: (id: string) => call<Detail>(id + "/cancel/", {}),
  start: (id: string) => call<Room>(id + "/start/", {}),
  resolve: (meeting: string) => call<Preview>("resolve/", { meeting }),
  join: (id: string, display_name: string) => call<Room>(id + "/join/", { display_name }),
  room: (id: string) => call<Room>(id + "/room/"),
  heartbeat: (id: string) => call<Preview>(id + "/heartbeat/", {}),
  leave: (id: string) => call<Preview>(id + "/leave/", {}),
  end: (id: string) => call<Preview>(id + "/end/", {}),
};
