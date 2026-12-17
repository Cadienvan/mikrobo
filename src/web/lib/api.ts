import { apiHeaders, apiUrl } from "@client/requests.js";
import { splitLines } from "@client/ndjson.js";
import type { StreamMessage } from "@client/protocol.js";

const token = new URLSearchParams(location.search).get("token") ?? "";
let currentTab: string | null = location.hash.slice(1) || null;

export const getTab = () => currentTab;
export function setTab(tab: string) {
  currentTab = tab;
  if (location.hash.slice(1) !== tab) location.hash = tab;
}

export async function api<T = Record<string, unknown>>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(apiUrl(path, currentTab), {
    method: body === undefined ? "GET" : "POST",
    headers: apiHeaders(token, body !== undefined),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 403) throw new Error("forbidden");
  return res.json() as Promise<T>;
}

export const safeApi = <T,>(path: string, body?: unknown) =>
  api<T & { error?: string }>(path, body).catch(() => ({ error: "server unreachable" }) as T & { error?: string });

export type StreamStatus = "connecting" | "online" | "offline" | "forbidden";

// fetch instead of EventSource: only this way does the token travel in a header and not in the URL.
export function openStream(onMessages: (messages: StreamMessage[]) => void, onStatus: (status: StreamStatus) => void): () => void {
  let connection: AbortController | null = null;
  let timer = 0;
  let stopped = false;

  async function connect() {
    connection?.abort();
    const mine = (connection = new AbortController());
    let lost = true;
    try {
      const res = await fetch(apiUrl("/api/stream", currentTab), { headers: apiHeaders(token, false), signal: mine.signal });
      if (res.status === 403) return onStatus("forbidden");
      if (!res.ok || !res.body) throw new Error("stream unavailable");
      onStatus("online");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (mine !== connection) return;
        if (done) break;
        const split = splitLines(rest, value);
        rest = split.rest;
        if (split.lines.length) onMessages(split.lines.map((line) => JSON.parse(line) as StreamMessage));
      }
      lost = false;
    } catch (err) {
      if (mine === connection && !stopped) console.warn("stream", err);
    }
    if (mine !== connection || stopped) return;
    if (lost) onStatus("offline");
    timer = window.setTimeout(() => mine === connection && connect(), lost ? 1000 : 100);
  }

  connect();
  return () => {
    stopped = true;
    clearTimeout(timer);
    connection?.abort();
  };
}
