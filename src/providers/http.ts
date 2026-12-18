export type Headers = Record<string, string>;

// What a server says about an error, whatever the shape: {"error": "..."}, {"error": {"message": "..."}}, {"message": "..."}.
function detail(text: string): string {
  try {
    const parsed = JSON.parse(text);
    const found = parsed?.error?.message ?? parsed?.error ?? parsed?.message;
    if (typeof found === "string" && found) return found;
  } catch {}
  return text.trim().slice(0, 300) || "empty response";
}

const reason = (err: any): string => err?.cause?.code ?? err?.cause?.message ?? err?.message ?? "unknown error";

export async function request(
  provider: string,
  url: string,
  options: { method?: string; headers?: Headers; body?: unknown; signal?: AbortSignal },
): Promise<Response> {
  const { method = options.body === undefined ? "GET" : "POST", headers = {}, body, signal } = options;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err: any) {
    if (signal?.aborted) throw err;
    throw new Error(`${provider}: cannot reach ${new URL(url).origin} (${reason(err)})`);
  }
  if (!response.ok) throw new Error(`${provider}: ${detail(await response.text().catch(() => ""))} (HTTP ${response.status})`);
  return response;
}

export const requestJson = async (provider: string, url: string, options: Parameters<typeof request>[2] = {}): Promise<any> =>
  await (await request(provider, url, options)).json();

export const trimSlash = (url: string): string => url.replace(/\/+$/, "");

export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "::1" || /^127\./.test(host);
  } catch {
    return false;
  }
}
