import type { OpenQuestion } from "./protocol.js";

export const TOKEN_HEADER = "x-mikrobo-token";

export function apiUrl(path: string, tab: string | null): string {
  return `${path}${path.includes("?") ? "&" : "?"}tab=${encodeURIComponent(tab ?? "")}`;
}

export function apiHeaders(token: string, isPost: boolean): Record<string, string> {
  return { [TOKEN_HEADER]: token, ...(isPost ? { "content-type": "application/json" } : {}) };
}

export type Route = { path: "/api/answer"; body: { ids: number[]; text: string } } | { path: "/api/input"; body: { text: string } };

export function routeInput(raw: string, questions: OpenQuestion[]): Route | null {
  const text = raw.trim();
  if (!text) return null;
  const question = questions.find((q) => q.agent === "main");
  if (question && !text.startsWith("/")) return { path: "/api/answer", body: { ids: [question.id], text } };
  return { path: "/api/input", body: { text } };
}

export const noticeAutoHide = (text: string, failed: boolean) => !failed && !text.includes("\n");
